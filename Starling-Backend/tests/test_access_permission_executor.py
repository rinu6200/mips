"""Provisioning regressions; Graph and notification operations are mocked."""

import copy
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from services import access_permission_executor as executor
from utils.graph_client import GraphAPIClient


def permission(key, status="approved"):
    return {
        "sk": f"PERMISSION#{key}", "permissionKey": key, "requestId": "request-1",
        "requesterEmail": "requester@example.com", "status": status, "approvals": [],
    }


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv("ACCESS_MIPS_VIEW_PRODUCTS_GROUP_ID", "test-mips-view-group")
    monkeypatch.setenv("ACCESS_MIPS_DOWNLOAD_PRODUCTS_GROUP_ID", "test-mips-download-group")
    monkeypatch.setenv("ACCESS_ATLAS_EXPLORER_GROUP_ID", "test-explorer-group")
    monkeypatch.setenv("ACCESS_OBSERVX_VIEWERS_GROUP_ID", "test-observx-group")
    repo = MagicMock()
    client = MagicMock()
    client.check_user_in_group = AsyncMock(return_value=False)
    client.add_user_to_group = AsyncMock(return_value=True)
    client.update_user = AsyncMock(return_value=True)
    resolve = AsyncMock(return_value=(client, {"id": "user-1"}, "external"))
    monkeypatch.setattr(executor, "resolve_graph_client_and_user_for_email", resolve)
    monkeypatch.setattr(executor, "_find_group_id_by_name", AsyncMock(return_value="shared-group"))
    notify = MagicMock()
    monkeypatch.setattr(executor, "notify_requester", notify)
    monkeypatch.setattr(executor, "fire_and_forget", MagicMock())
    return repo, client, resolve, notify


@pytest.mark.asyncio
async def test_final_approval_applies_shared_group_once(setup, monkeypatch):
    repo, client, _, notify = setup
    # Synthetic overlap: the production support and product groups are distinct.
    monkeypatch.setitem(executor.PERMISSIONS, "view_support_cases", {
        **executor.PERMISSIONS["view_support_cases"],
        "actions": copy.deepcopy(executor.PERMISSIONS["view_product_downloads"]["actions"]),
    })
    items = [permission("view_product_downloads"), permission("view_support_cases")]
    repo.get_request_items.return_value = items
    assert await executor.execute_request_if_decided(repo, "request-1") is True
    assert client.add_user_to_group.await_count == 2
    client.add_user_to_group.assert_any_await("user-1", "shared-group")
    client.add_user_to_group.assert_any_await("user-1", "test-mips-view-group")
    assert all(p["status"] == "executed" for p in items)
    assert all(action["reusedInBatch"] for action in items[1]["executionResult"]["actions"])
    assert repo.save_meta.call_args.args[0]["status"] == "completed"
    notify.assert_called_once()


@pytest.mark.asyncio
async def test_support_and_product_permissions_provision_distinct_groups(setup, monkeypatch):
    repo, client, _, _ = setup
    groups = {
        "partner-ReadOnly-pyrenees-GFTEST100001": "product-group",
        "AtlasPortalTicketsReadOnly": "ticket-group",
    }
    lookup = AsyncMock(side_effect=lambda _client, name: groups[name])
    monkeypatch.setattr(executor, "_find_group_id_by_name", lookup)
    items = [permission("view_product_downloads"), permission("view_support_cases")]
    repo.get_request_items.return_value = items
    await executor.execute_request_if_decided(repo, "request-1")
    assert client.add_user_to_group.await_count == 3
    client.add_user_to_group.assert_any_await("user-1", "product-group")
    client.add_user_to_group.assert_any_await("user-1", "ticket-group")
    client.add_user_to_group.assert_any_await("user-1", "test-mips-view-group")
    assert all(item["status"] == "executed" for item in items)
    assert items[1]["executionResult"]["actions"][0]["value"] == "AtlasPortalTicketsReadOnly"


@pytest.mark.asyncio
async def test_approval_only_permission_does_not_need_entra_lookup(setup):
    repo, _, resolve, notify = setup
    resolve.side_effect = RuntimeError("Directory unavailable")
    item = permission("write_support_cases")
    repo.get_request_items.return_value = [item]
    await executor.execute_request_if_decided(repo, "request-1")
    resolve.assert_not_awaited()
    assert item["status"] == "executed"
    assert item["executionResult"] == {"success": True, "actions": []}
    notify.assert_called_once()


@pytest.mark.asyncio
async def test_lookup_failure_does_not_fail_approval_only_items(setup):
    repo, _, resolve, notify = setup
    resolve.return_value = None
    items = [permission("write_support_cases"), permission("download_products")]
    repo.get_request_items.return_value = items
    await executor.execute_request_if_decided(repo, "request-1")
    assert items[0]["status"] == "executed"
    assert items[1]["status"] == "execution_failed"
    assert repo.save_meta.call_args.args[0]["status"] == "execution_failed"
    notify.assert_not_called()


@pytest.mark.asyncio
async def test_genuine_graph_write_failure_still_needs_retry(setup):
    repo, client, _, notify = setup
    client.add_user_to_group.return_value = False
    item = permission("download_products")
    repo.get_request_items.return_value = [item]
    await executor.execute_request_if_decided(repo, "request-1")
    assert item["status"] == "execution_failed"
    assert "Failed to add user" in item["executionResult"]["actions"][0]["error"]
    notify.assert_not_called()


@pytest.mark.asyncio
async def test_existing_membership_is_success_without_add(setup):
    repo, client, _, _ = setup
    client.check_user_in_group.return_value = True
    item = permission("download_products")
    repo.get_request_items.return_value = [item]
    await executor.execute_request_if_decided(repo, "request-1")
    assert item["status"] == "executed"
    client.add_user_to_group.assert_not_awaited()


@pytest.mark.asyncio
async def test_ready_permission_executes_even_while_sibling_is_pending(setup):
    """A permission that's already approved is granted immediately - it does not
    wait for sibling permissions in the same request to be decided."""
    repo, client, resolve, _ = setup
    ready = permission("download_products")
    pending = permission("write_support_cases", "pending")
    repo.get_request_items.return_value = [ready, pending]
    assert await executor.execute_request_if_decided(repo, "request-1") is True
    resolve.assert_awaited()
    assert ready["status"] == "executed"
    assert pending["status"] == "pending"  # untouched - still awaiting its own decision
    # Request isn't fully decided yet, so META should not be marked completed.
    assert repo.save_meta.call_count == 0


@pytest.mark.asyncio
async def test_retry_only_reexecutes_failed_permissions(setup):
    repo, client, _, _ = setup
    completed = permission("access_atlas_explorer", "executed")
    original = copy.deepcopy(completed)
    failed = permission("download_products", "execution_failed")
    repo.get_request_items.return_value = [completed, failed]
    await executor.execute_request_if_decided(repo, "request-1", retry=True)
    assert client.add_user_to_group.await_count == 2
    client.add_user_to_group.assert_any_await("user-1", "shared-group")
    client.add_user_to_group.assert_any_await("user-1", "test-mips-download-group")
    assert completed == original
    assert failed["status"] == "executed"


@pytest.mark.asyncio
@pytest.mark.parametrize("key,mips_id", [
    ("view_product_downloads", "test-mips-view-group"),
    ("download_products", "test-mips-download-group"),
])
async def test_mips_failure_preserves_pyrenees_success_and_retry_skips_existing_membership(setup, key, mips_id):
    repo, client, _, notify = setup
    item = permission(key)
    repo.get_request_items.return_value = [item]
    client.add_user_to_group.side_effect = [True, False]
    await executor.execute_request_if_decided(repo, "request-1")
    assert item["status"] == "execution_failed"
    results = item["executionResult"]["actions"]
    assert results[0]["success"] is True
    assert results[1]["success"] is False
    assert results[1]["value"] == mips_id
    notify.assert_not_called()

    client.add_user_to_group.reset_mock()
    client.add_user_to_group.side_effect = None
    client.add_user_to_group.return_value = True
    client.check_user_in_group.side_effect = lambda user_id, group_id: group_id == "shared-group"
    await executor.execute_request_if_decided(repo, "request-1", retry=True)
    client.add_user_to_group.assert_awaited_once_with("user-1", mips_id)
    assert item["status"] == "executed"
    assert item["executionResult"]["actions"][0]["alreadyMember"] is True
    notify.assert_called_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("env_var", [
    "ACCESS_MIPS_VIEW_PRODUCTS_GROUP_ID",
    "ACCESS_MIPS_DOWNLOAD_PRODUCTS_GROUP_ID",
    "ACCESS_ATLAS_EXPLORER_GROUP_ID",
    "ACCESS_OBSERVX_VIEWERS_GROUP_ID",
])
@pytest.mark.parametrize("value", [None, "", "   "])
async def test_missing_group_environment_fails_without_graph_calls(setup, monkeypatch, env_var, value):
    _, client, _, _ = setup
    if value is None:
        monkeypatch.delenv(env_var)
    else:
        monkeypatch.setenv(env_var, value)
    result = await executor._run_action(client, "user-1", {"type": "add_group_id", "value_env": env_var})
    assert result["success"] is False
    assert env_var in result["error"]
    client.check_user_in_group.assert_not_awaited()
    client.add_user_to_group.assert_not_awaited()


@pytest.mark.asyncio
async def test_group_environment_is_resolved_at_execution_time(setup, monkeypatch):
    _, client, _, _ = setup
    monkeypatch.setenv("ACCESS_ATLAS_EXPLORER_GROUP_ID", " overridden-group ")
    action = executor.PERMISSIONS["access_atlas_explorer"]["actions"][0]
    result = await executor._run_action(client, "user-1", action)
    assert result["success"] is True
    client.add_user_to_group.assert_awaited_once_with("user-1", "overridden-group")
    assert "value" not in action  # Do not mutate the configuration.


@pytest.mark.asyncio
async def test_activity_analytics_adds_configured_observx_group(setup):
    repo, client, _, notify = setup
    item = permission("view_activity_download_analytics")
    repo.get_request_items.return_value = [item]
    assert await executor.execute_request_if_decided(repo, "request-1") is True
    client.add_user_to_group.assert_awaited_once_with("user-1", "test-observx-group")
    assert item["status"] == "executed"
    assert item["executionResult"]["actions"][0]["resolvedGroupId"] == "test-observx-group"
    notify.assert_called_once()


def graph_with_transport(monkeypatch, handler):
    client = GraphAPIClient("test", "test", "test")
    client.get_app_token = AsyncMock(return_value="test-token")
    async_client = httpx.AsyncClient
    monkeypatch.setattr("utils.graph_client.httpx.AsyncClient", lambda **kwargs: async_client(transport=httpx.MockTransport(handler), **kwargs))
    return client


@pytest.mark.asyncio
@pytest.mark.parametrize("status,body,expected", [(200, {"id": "user-1"}, True), (404, {}, False), (403, {}, False)])
async def test_direct_membership_check(monkeypatch, status, body, expected):
    def handler(request):
        assert request.url.path == "/v1.0/groups/group-1/members/user-1"
        assert not request.url.query
        return httpx.Response(status, json=body)
    client = graph_with_transport(monkeypatch, handler)
    assert await client.check_user_in_group("user-1", "group-1") is expected


@pytest.mark.asyncio
@pytest.mark.parametrize("status,code,message,expected", [
    (204, "", "", True),
    (400, "Request_BadRequest", "One or more added object references already exist for the following modified properties: 'members'.", True),
    (400, "Request_BadRequest", "Invalid object reference", False),
    (403, "Authorization_RequestDenied", "Insufficient privileges", False),
    (429, "TooManyRequests", "Throttled", False),
])
async def test_add_membership_only_accepts_success_or_exact_duplicate(monkeypatch, status, code, message, expected):
    def handler(request):
        assert request.method == "POST"
        assert request.url.path == "/v1.0/groups/group-1/members/$ref"
        return httpx.Response(status, json={"error": {"code": code, "message": message}})
    client = graph_with_transport(monkeypatch, handler)
    assert await client.add_user_to_group("user-1", "group-1") is expected