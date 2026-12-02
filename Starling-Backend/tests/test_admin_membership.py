"""Group-scoped direct membership management; all external services are mocked."""

import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from routes import admin
from services.admin_activity_logs_repo import AdminActivityLogsRepo
from services.admin_assignments_repo import AdminAssignmentsRepo
from services.group_membership_requests_repo import GroupMembershipRequestsRepo
from services.partner_groups_repo import PartnerGroupsRepo


@pytest.fixture
def membership(monkeypatch):
    ctx = {
        "role": "group_admin", "mail": "admin@example.com",
        "displayName": "Site Admin", "managedGroupIds": ["group-1"],
    }
    monkeypatch.setattr(admin, "get_admin_context", AsyncMock(return_value=ctx))
    monkeypatch.setattr(admin, "rate_limit", lambda *_: True)
    monkeypatch.setattr(admin, "get_client_ip", lambda *_: "192.0.2.1")
    graph = MagicMock(base_url="https://graph.example.test/v1.0")
    user = {"id": "user-1", "mail": "user@example.com", "displayName": "Test User"}
    graph.search_user = AsyncMock(return_value=user)
    graph.check_user_in_group = AsyncMock(return_value=False)
    graph.add_user_to_group = AsyncMock(return_value=True)
    graph.get_app_token = AsyncMock(return_value="test-token")
    monkeypatch.setattr(admin, "external_graph_client", graph)
    monkeypatch.setattr(admin, "_get_user_details_by_id", AsyncMock(return_value=user))
    monkeypatch.setattr(admin, "_get_group_display_name", AsyncMock(return_value="Test Site"))
    domains = MagicMock(return_value=["example.com"])
    monkeypatch.setattr(admin, "_get_group_allowed_domains", domains)
    sync_add = AsyncMock(return_value={"applied": True})
    sync_remove = AsyncMock(return_value={"applied": True, "status": "removed_from_org"})
    monkeypatch.setattr(admin, "_apply_site_group_user_sync", sync_add)
    monkeypatch.setattr(admin, "_apply_jsm_partner_group_membership_sync", sync_remove)
    http_client = MagicMock()
    http_client.delete = AsyncMock(return_value=SimpleNamespace(status_code=204))
    http_context = MagicMock()
    http_context.__aenter__ = AsyncMock(return_value=http_client)
    http_context.__aexit__ = AsyncMock(return_value=False)
    monkeypatch.setattr(admin.httpx, "AsyncClient", MagicMock(return_value=http_context))

    # Exercise the actual audit record construction, replacing only storage.
    logs = AdminActivityLogsRepo.__new__(AdminActivityLogsRepo)
    logs.table = MagicMock()
    logs.partition_key = "ADMIN_ACTIVITY"
    monkeypatch.setattr(admin, "get_admin_activity_logs_repo", lambda: logs)
    requests = GroupMembershipRequestsRepo.__new__(GroupMembershipRequestsRepo)
    requests.table = MagicMock()
    monkeypatch.setattr(admin, "get_group_membership_requests_repo", lambda: requests)
    assignments = MagicMock()
    assignments.get_assignment_for_admin.return_value = {
        "adminEmail": ctx["mail"], "groupId": "group-1", "role": "group_admin",
    }
    monkeypatch.setattr(admin, "get_admin_assignments_repo", lambda: assignments)
    return SimpleNamespace(
        ctx=ctx, graph=graph, logs=logs, requests=requests, assignments=assignments,
        domains=domains, sync_add=sync_add, sync_remove=sync_remove, http=http_client,
        request=Request({"type": "http", "headers": []}),
    )


def change_member(membership, action, group_id="group-1"):
    if action == "add_user":
        return asyncio.run(admin.add_user_to_group(
            membership.request,
            admin.AddUserToGroupRequest(groupId=group_id, userEmail="user@example.com"),
        ))
    return asyncio.run(admin.remove_user_from_group(
        membership.request,
        admin.RemoveUserFromGroupRequest(groupId=group_id, userId="user-1"),
    ))


@pytest.mark.parametrize("action", ["add_user", "remove_user"])
@pytest.mark.parametrize("role", ["group_admin", "super_admin"])
def test_direct_membership_change_and_audit(membership, action, role):
    membership.ctx["role"] = role
    result = change_member(membership, action)
    assert "successfully" in result["message"]
    membership.logs.table.put_item.assert_called_once()
    log = membership.logs.table.put_item.call_args.kwargs["Item"]
    assert log["actorEmail"] == "admin@example.com"
    assert log["actorName"] == "Site Admin"
    assert log["targetEmail"] == "user@example.com"
    assert log["targetName"] == "Test User"
    assert log["groupId"] == "group-1"
    assert log["groupName"] == "Test Site"
    assert log["action"] == action
    assert log["outcome"] == "success"
    assert log["timestamp"]
    assert log["ipAddress"] == "192.0.2.1"
    assert log["metadata"]["source"] == "direct_admin_action"
    membership.requests.table.put_item.assert_not_called()
    if action == "add_user":
        membership.graph.add_user_to_group.assert_awaited_once_with("user-1", "group-1")
        membership.sync_add.assert_awaited_once()
    else:
        assert membership.http.delete.call_args.args[0].endswith("/groups/group-1/members/user-1/$ref")
        membership.sync_remove.assert_awaited_once_with(
            group_id="group-1", user_email="user@example.com", action="remove",
        )


@pytest.mark.parametrize("action", ["add_user", "remove_user"])
@pytest.mark.parametrize("role,group_id", [
    ("group_admin", "other-group"),
    ("read_only_admin", "group-1"),
    ("user", "group-1"),
])
def test_direct_changes_require_current_group_authority(membership, action, role, group_id):
    membership.ctx["role"] = role
    with pytest.raises(HTTPException) as exc:
        change_member(membership, action, group_id)
    assert exc.value.status_code == 403
    membership.graph.add_user_to_group.assert_not_awaited()
    membership.http.delete.assert_not_awaited()
    membership.logs.table.put_item.assert_not_called()


@pytest.mark.parametrize("domains", [[], ["other.example"]])
def test_site_admin_cannot_bypass_domain_policy(membership, domains):
    membership.domains.return_value = domains
    with pytest.raises(HTTPException) as exc:
        change_member(membership, "add_user")
    assert exc.value.status_code == 403
    membership.graph.add_user_to_group.assert_not_awaited()


def test_sync_failure_still_records_successful_membership_change(membership):
    membership.sync_add.side_effect = RuntimeError("Sync unavailable")
    result = change_member(membership, "add_user")
    assert result["postAddSync"]["status"] == "error"
    log = membership.logs.table.put_item.call_args.kwargs["Item"]
    assert log["metadata"]["postAddSync"]["status"] == "error"
    assert log["outcome"] == "success"


@pytest.mark.parametrize("action", ["add_user", "remove_user"])
def test_failed_graph_change_does_not_log_success(membership, action):
    membership.graph.add_user_to_group.return_value = False
    membership.http.delete.return_value = SimpleNamespace(status_code=500, text="Failed")
    with pytest.raises(HTTPException) as exc:
        change_member(membership, action)
    assert exc.value.status_code == 500
    membership.logs.table.put_item.assert_not_called()


@pytest.mark.parametrize("role", ["group_admin", "super_admin"])
@pytest.mark.parametrize("action", ["add_user", "remove_user"])
def test_legacy_create_executes_without_dual_approval(membership, role, action):
    membership.ctx["role"] = role
    result = asyncio.run(admin.create_group_membership_request(
        membership.request, admin.CreateMembershipRequestRequest(
            groupId="group-1", action=action, targetUserEmail="user@example.com",
        ),
    ))
    item = result["request"]
    assert item["status"] == "executed"
    assert item["requestedByRole"] == role
    assert item["executedBy"] == "admin@example.com"
    assert item["approvals"] == []
    stored = membership.requests.table.put_item.call_args.kwargs["Item"]
    for key in ("requestedByType", "internalApprovals", "externalApprovals"):
        assert key not in item
        assert key not in stored
    assert membership.logs.table.put_item.call_args.kwargs["Item"]["metadata"]["requestId"] == item["requestId"]


def test_existing_pending_request_can_be_executed_by_requester(membership):
    item = membership.requests.create_request(
        group_id="group-1", action="add_user", target_user_email="user@example.com",
        requested_by="admin@example.com", requested_by_role="group_admin",
    )
    # Model a pre-unification stored request; its history must remain intact.
    del item["requestedByRole"]
    item["requestedByType"] = "external"
    item["externalApprovals"] = ["admin@example.com"]
    membership.requests.table.get_item.return_value = {"Item": item}
    result = asyncio.run(admin.approve_group_membership_request(
        membership.request,
        admin.MembershipRequestActionRequest(groupId="group-1", requestId=item["requestId"]),
    ))
    assert result["request"]["status"] == "executed"
    assert result["request"]["requestedByRole"] == "group_admin"
    assert result["request"]["approvals"] == ["admin@example.com"]
    assert "externalApprovals" not in result["request"]
    assert item["externalApprovals"] == ["admin@example.com"]
    membership.logs.table.put_item.assert_called_once()


@pytest.mark.parametrize("request_status", ["executed", "rejected"])
def test_finished_requests_cannot_be_executed_again(membership, request_status):
    membership.requests.table.get_item.return_value = {"Item": {"status": request_status}}
    with pytest.raises(HTTPException) as exc:
        asyncio.run(admin.approve_group_membership_request(
            membership.request,
            admin.MembershipRequestActionRequest(groupId="group-1", requestId="old-request"),
        ))
    assert exc.value.status_code == 400
    membership.graph.add_user_to_group.assert_not_awaited()


@pytest.mark.parametrize("endpoint", ["create", "approve", "reject"])
def test_legacy_requests_cannot_modify_other_groups(membership, endpoint):
    if endpoint == "create":
        body = admin.CreateMembershipRequestRequest(
            groupId="other-group", action="add_user", targetUserEmail="user@example.com",
        )
    else:
        body = admin.MembershipRequestActionRequest(groupId="other-group", requestId="request-1")
    with pytest.raises(HTTPException) as exc:
        asyncio.run(getattr(admin, f"{endpoint}_group_membership_request")(membership.request, body))
    assert exc.value.status_code == 403
    membership.requests.table.get_item.assert_not_called()
    membership.requests.table.put_item.assert_not_called()


def test_site_admin_cannot_assign_other_admins(membership):
    with pytest.raises(HTTPException) as exc:
        asyncio.run(admin.set_group_admin_assignments(
            membership.request, admin.SetGroupAdminsRequest(groupId="group-1", admins=[]),
        ))
    assert exc.value.status_code == 403
    membership.assignments.set_group_admins.assert_not_called()


def test_activity_logs_are_scoped_to_managed_groups(membership):
    with pytest.raises(HTTPException) as exc:
        asyncio.run(admin.list_admin_activity_logs(
            membership.request, admin.ListAdminActivityLogsRequest(groupId="other-group"),
        ))
    assert exc.value.status_code == 403
    membership.logs.table.query.assert_not_called()


def test_site_admin_only_sees_logs_from_co_site_admins(membership):
    membership.assignments.get_admins_for_group.return_value = [
        "admin@example.com", "co-admin@example.com",
    ]
    membership.logs.table.query.return_value = {"Items": [
        {"logId": "1", "actorEmail": "admin@example.com", "groupId": "group-1", "action": "add_user", "timestamp": "t1"},
        {"logId": "2", "actorEmail": "co-admin@example.com", "groupId": "group-1", "action": "add_user", "timestamp": "t2"},
        {"logId": "3", "actorEmail": "super@example.com", "groupId": "group-1", "action": "add_user", "timestamp": "t3"},
    ]}
    result = asyncio.run(admin.list_admin_activity_logs(
        membership.request, admin.ListAdminActivityLogsRequest(groupId="group-1"),
    ))
    returned_ids = {log["logId"] for log in result["logs"]}
    assert returned_ids == {"1", "2", "3"}
    membership.assignments.get_admins_for_group.assert_called_once_with("group-1")


def test_super_admin_sees_all_activity_logs_unfiltered(membership):
    membership.ctx["role"] = "super_admin"
    membership.logs.table.query.return_value = {"Items": [
        {"logId": "1", "actorEmail": "admin@example.com", "groupId": "group-1", "action": "add_user", "timestamp": "t1"},
        {"logId": "2", "actorEmail": "super@example.com", "groupId": "group-1", "action": "add_user", "timestamp": "t2"},
    ]}
    result = asyncio.run(admin.list_admin_activity_logs(
        membership.request, admin.ListAdminActivityLogsRequest(groupId="group-1"),
    ))
    returned_ids = {log["logId"] for log in result["logs"]}
    assert returned_ids == {"1", "2"}
    membership.assignments.get_admins_for_group.assert_not_called()


@pytest.mark.parametrize("count", [0, 1, 2])
def test_group_can_have_any_number_of_group_admins(count):
    repo = AdminAssignmentsRepo.__new__(AdminAssignmentsRepo)
    repo.table = MagicMock()
    repo.table.query.return_value = {"Items": [{"adminEmail": "old@example.com"}]}
    repo.set_group_admins(
        "group-1",
        [{"email": f"admin-{i}@example.com"} for i in range(count)],
        "super@example.com",
    )
    batch = repo.table.batch_writer.return_value.__enter__.return_value
    assert batch.put_item.call_count == count
    batch.delete_item.assert_called_once()
    for call in batch.put_item.call_args_list:
        item = call.kwargs["Item"]
        assert item["groupId"] == "group-1"
        assert item["updatedBy"] == "super@example.com"
        assert item["updatedAt"]
        assert item["role"] == "group_admin"
        assert "adminType" not in item
        assert "availableDomains" not in item


@pytest.mark.parametrize("legacy_type", ["internal", "external", None])
def test_existing_admin_assignments_are_all_group_admins(legacy_type):
    repo = AdminAssignmentsRepo.__new__(AdminAssignmentsRepo)
    repo.table = MagicMock()
    record = {
        "groupId": "group-1", "adminEmail": "admin@example.com",
        "adminType": legacy_type, "availableDomains": ["old.example"],
    }
    repo.table.scan.return_value = {"Items": [record, {"groupId": "group-1", "sk": "CONFIG#GROUP_DOMAINS"}]}
    assert repo.get_all_assignments_dict() == {
        "group-1": [{"email": "admin@example.com", "role": "group_admin"}],
    }
    repo.table.query.return_value = {"Items": [record]}
    repo.set_group_admins("group-1", [record], "super@example.com")
    batch = repo.table.batch_writer.return_value.__enter__.return_value
    saved = batch.put_item.call_args.kwargs["Item"]
    assert saved["role"] == "group_admin"
    assert "adminType" not in saved
    assert "availableDomains" not in saved
    batch.delete_item.assert_not_called()


@pytest.mark.parametrize("legacy_type", ["internal", "external", None])
def test_legacy_assignment_authorizes_by_presence_not_type(membership, legacy_type):
    membership.assignments.get_assignment_for_admin.return_value = {"adminType": legacy_type}
    admin._assert_group_admin_assigned("group-1", "admin@example.com")
    membership.assignments.get_assignment_for_admin.assert_called_once_with("group-1", "admin@example.com")


def test_missing_assignment_is_denied(membership):
    membership.assignments.get_assignment_for_admin.return_value = None
    with pytest.raises(HTTPException) as exc:
        admin._assert_group_admin_assigned("group-1", "admin@example.com")
    assert exc.value.status_code == 403


@pytest.mark.parametrize("assignment", [
    {"email": "ADMIN@example.com"},
    {"email": "ADMIN@example.com", "adminType": "internal"},
    {"email": "ADMIN@example.com", "adminType": "external", "availableDomains": ["old.example"]},
])
def test_assignment_payload_needs_only_email(assignment):
    body = admin.SetGroupAdminsRequest(groupId="group-1", admins=[assignment])
    assert admin._normalize_assignment_payload(body) == [{"email": "admin@example.com"}]


def test_empty_admin_list_takes_precedence_over_legacy_emails():
    body = admin.SetGroupAdminsRequest(groupId="group-1", admins=[], adminEmails=["old@example.com"])
    assert admin._normalize_assignment_payload(body) == []


def test_historical_approvals_are_combined_without_type_labels():
    item = {
        "requestedByType": "internal", "approvals": ["first@example.com"],
        "internalApprovals": ["first@example.com"], "externalApprovals": ["second@example.com"],
    }
    result = admin._serialize_request(item)
    assert result["requestedByRole"] == "group_admin"
    assert result["approvals"] == ["first@example.com", "second@example.com"]
    assert "requestedByType" not in result
    assert "internalApprovals" not in result
    assert "externalApprovals" not in result


@pytest.mark.parametrize("query", [None, "Assigned"])
def test_group_list_returns_assigned_group_without_scanning_unrelated_pages(membership, monkeypatch, query):
    repo = PartnerGroupsRepo.__new__(PartnerGroupsRepo)
    repo.table = MagicMock()
    repo.table.get_item.return_value = {"Item": {"groupId": "group-1", "groupName": "Assigned Group"}}
    repo.table.scan.return_value = {
        "Items": [{"groupId": "other-group", "groupName": "Other Group"}],
        "LastEvaluatedKey": {"groupId": "other-group"},
    }
    monkeypatch.setattr(admin, "get_partner_groups_repo", lambda: repo)
    monkeypatch.setattr(admin, "_ensure_special_group_in_admin_panel_list", AsyncMock())
    result = asyncio.run(admin.get_groups(membership.request, admin.AdminGroupsRequest(query=query)))
    assert [group["id"] for group in result["groups"]] == ["group-1"]
    assert result["nextCursor"] is None
    repo.table.scan.assert_not_called()


@pytest.mark.parametrize("role", ["super_admin", "read_only_admin"])
def test_global_admin_group_list_remains_unrestricted(membership, monkeypatch, role):
    membership.ctx["role"] = role
    repo = MagicMock()
    repo.list_groups_page.return_value = ([{"id": "other-group"}], None)
    monkeypatch.setattr(admin, "get_partner_groups_repo", lambda: repo)
    monkeypatch.setattr(admin, "_ensure_special_group_in_admin_panel_list", AsyncMock())
    result = asyncio.run(admin.get_groups(membership.request, admin.AdminGroupsRequest()))
    assert result["groups"] == [{"id": "other-group"}]
    repo.list_groups_page.assert_called_once_with(limit=100, next_key=None, allowed_group_ids=None)