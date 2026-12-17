"""Request API tests with all external persistence/notification calls mocked."""

import ast
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import AsyncMock, MagicMock
import uuid

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field
import pytest

from services import access_permissions as workflow


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setenv("ACCESS_APPROVER_DOWNLOAD_GROUP_ID", "group-b")
    source = Path(__file__).parents[1] / "routes" / "access_permissions.py"
    names = {"CreateAccessPermissionRequest", "_serialize_permission", "_group_requests", "_build_me_response", "create_access_permission_request", "get_my_access_permissions"}
    tree = ast.parse(source.read_text())
    tree.body = [node for node in tree.body if getattr(node, "name", None) in names]
    repo = MagicMock()
    items = [
        {"sk": "PERMISSION#view_entitlements", "requestId": "old", "permissionKey": "view_entitlements", "status": "executed", "requesterEmail": "alice@mips.com"},
        {"sk": "PERMISSION#download_products", "requestId": "old", "permissionKey": "download_products", "status": "declined", "requesterEmail": "alice@mips.com"},
    ]
    repo.list_by_requester.side_effect = lambda email: items

    def persist(**kwargs):
        for item in kwargs["permission_items"]:
            items.append({**item, "sk": f"PERMISSION#{item['permissionKey']}"})
    repo.create_request.side_effect = persist
    namespace = {
        **vars(workflow), "uuid": uuid, "Dict": Dict, "Any": Any, "List": List,
        "BaseModel": BaseModel, "Field": Field, "HTTPException": HTTPException,
        "Request": Request, "router": APIRouter(), "logger": MagicMock(),
        "_get_session": MagicMock(return_value={"email": "alice@mips.com", "groups": ["existing-membership"], "displayName": "Alice"}),
        "_get_fresh_group_ids": AsyncMock(return_value=["existing-membership"]),
        "get_access_permission_approvals_repo": lambda: repo,
        "execute_request_if_decided": AsyncMock(),
        "notify_approvers": MagicMock(), "fire_and_forget": MagicMock(),
    }
    exec(compile(tree, str(source), "exec"), namespace)
    app = FastAPI()
    app.include_router(namespace["router"])
    with TestClient(app) as client:
        yield client, repo, namespace


def test_me_exposes_partial_rejection_as_requestable(api):
    client, _, _ = api
    data = client.get("/access-permissions/me").json()
    assert data["canRequest"] is True
    assert "download_products" in data["requestablePermissions"]
    assert "view_entitlements" not in data["requestablePermissions"]


def test_resubmit_rejected_permission_preserves_old_history(api):
    client, repo, _ = api
    response = client.post("/access-permissions/requests", json={"permissions": ["download_products"]})
    assert response.status_code == 200
    repo.create_request.assert_called_once()
    new_request = repo.create_request.call_args.kwargs
    assert new_request["request_id"] != "old"
    assert new_request["permission_items"][0]["currentStage"] == "B"
    assert len(response.json()["requests"]) == 2
    # After resubmission it must no longer be available, even though the old decline remains.
    assert "download_products" not in response.json()["requestablePermissions"]
    assert client.post("/access-permissions/requests", json={"permissions": ["download_products"]}).status_code == 409


def test_cannot_resubmit_granted_permission_with_rejected_one(api):
    client, repo, _ = api
    assert client.post("/access-permissions/requests", json={"permissions": ["view_entitlements", "download_products"]}).status_code == 409
    repo.create_request.assert_not_called()


def test_can_create_another_set_while_previous_request_is_pending(api):
    client, repo, _ = api
    first = client.post("/access-permissions/requests", json={"permissions": ["download_products"]})
    assert first.status_code == 200
    second = client.post("/access-permissions/requests", json={"permissions": ["access_atlas_explorer"]})
    assert second.status_code == 200
    assert repo.create_request.call_count == 2
    requests = second.json()["requests"]
    assert len(requests) == 3
    assert len({request["requestId"] for request in requests}) == 3
    assert any(p["permissionKey"] == "download_products" and p["status"] == "pending"
               for request in requests for p in request["permissions"])


def test_analytics_request_auto_approves_and_starts_execution(api):
    client, repo, namespace = api
    response = client.post("/access-permissions/requests", json={"permissions": ["view_activity_download_analytics"]})
    assert response.status_code == 200
    created = repo.create_request.call_args.kwargs
    item = created["permission_items"][0]
    assert item["status"] == "approved"
    assert item["currentApproverGroupId"] is None
    namespace["execute_request_if_decided"].assert_awaited_once_with(repo, created["request_id"])
    assert "view_activity_download_analytics" not in response.json()["requestablePermissions"]


def test_analytics_mixed_request_grants_auto_approved_permission_immediately(api):
    """A mixed request (one auto-approved + one needing approval) still runs
    execution right away, so the auto-approved permission is granted without
    waiting for the other permission to be decided."""
    client, _, namespace = api
    response = client.post("/access-permissions/requests", json={"permissions": ["view_activity_download_analytics", "download_products"]})
    assert response.status_code == 200
    namespace["execute_request_if_decided"].assert_awaited_once()


def test_external_user_cannot_request_internal_permissions(api):
    client, repo, namespace = api
    namespace["_get_session"].return_value = {"email": "alice@example.com"}
    assert client.get("/access-permissions/me").json()["requestablePermissions"] == []
    assert client.post("/access-permissions/requests", json={"permissions": ["download_products"]}).status_code == 403
    repo.create_request.assert_not_called()