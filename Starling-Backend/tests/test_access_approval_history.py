"""Isolated approval API regressions; no Graph, SES or DynamoDB calls."""

import ast
import base64
import copy
import json
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional
from unittest.mock import AsyncMock, MagicMock

from fastapi import APIRouter, FastAPI, HTTPException, Query, Request
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field
import pytest

from services import access_permissions as workflow
from services.access_permission_approvals_repo import AccessPermissionApprovalsRepo, ConcurrentUpdateError


ACTOR = "approver@mips.com"


def approved_item(email=ACTOR, decision="approved", status="pending"):
    return {
        "pk": "REQUEST#r1", "sk": "PERMISSION#write_support_cases", "requestId": "r1",
        "permissionKey": "write_support_cases", "requesterEmail": "alice@mips.com",
        "status": status, "currentStage": "C", "currentApproverGroupId": "group-c",
        "requiredStages": ["A", "C"], "createdAt": "2026-10-01T00:00:00Z",
        "approvals": [{"approverEmail": email, "decision": decision, "stage": "A", "decidedAt": "2026-10-02T00:00:00Z"}],
    }


@pytest.fixture
def api():
    source = Path(__file__).parents[1] / "routes" / "access_permissions.py"
    names = {"AccessPermissionDecisionRequest", "_serialize_permission", "list_access_permission_history", "decide_access_permission", "list_access_permission_approvals"}
    tree = ast.parse(source.read_text())
    tree.body = [node for node in tree.body if getattr(node, "name", None) in names]
    repo = MagicMock()
    namespace = {
        **vars(workflow), "base64": base64, "json": json,
        "Optional": Optional, "Dict": Dict, "List": List, "Any": Any, "Literal": Literal,
        "BaseModel": BaseModel, "Field": Field, "Request": Request,
        "Query": Query, "HTTPException": HTTPException, "router": APIRouter(),
        "_require_approver": AsyncMock(return_value=(ACTOR, ["group-a", "group-c"], ["group-a", "group-c"])),
        "_require_approver_or_viewer": AsyncMock(return_value=(ACTOR, ["group-a", "group-c"], ["group-a", "group-c"], True)),
        "get_access_permission_approvals_repo": lambda: repo,
        "execute_request_if_decided": AsyncMock(return_value=False),
        "ConcurrentUpdateError": ConcurrentUpdateError,
        "logger": MagicMock(), "fire_and_forget": MagicMock(), "notify_approvers": MagicMock(),
    }
    exec(compile(tree, str(source), "exec"), namespace)
    app = FastAPI()
    app.include_router(namespace["router"])
    with TestClient(app) as client:
        yield client, repo, namespace


def test_repository_includes_any_approver_decision_and_preserves_cursor():
    repo = AccessPermissionApprovalsRepo.__new__(AccessPermissionApprovalsRepo)
    repo.table = MagicMock()
    cursor = {"pk": "REQUEST#r1", "sk": "META"}
    repo.table.scan.return_value = {
        "Items": [approved_item(), approved_item("APPROVER@MIPS.COM", status="execution_failed"), approved_item("other@mips.com"), approved_item(decision="declined"), approved_item(decision="auto_approved")],
        "LastEvaluatedKey": cursor,
    }
    items, next_key = repo.list_all_decided_by_page(cursor)
    # All items with an approved/declined decision are included, regardless of actor; auto_approved is excluded.
    assert len(items) == 4
    assert next_key == cursor
    assert repo.table.scan.call_args.kwargs["ExclusiveStartKey"] == cursor
    assert repo.table.scan.call_args.kwargs["Limit"] == 100
    repo.table.scan.return_value = {"Items": [], "LastEvaluatedKey": cursor}
    assert repo.list_all_decided_by_page() == ([], cursor)


def test_history_exposes_decisions_made_by_any_approver(api):
    client, repo, _ = api
    own = approved_item(status="declined")  # A later decline does not erase this actor's approval.
    own["approvals"].append({"approverEmail": "other@mips.com", "decision": "declined", "stage": "C"})
    repo.list_all_decided_by_page.return_value = ([own, approved_item("other@mips.com")], None)
    response = client.get("/access-permissions/approvals/history")
    assert response.status_code == 200
    data = response.json()
    assert len(data["history"]) == 2
    assert data["history"][0]["decisions"] or data["history"][1]["decisions"]
    # The item with two decisions (by two different approvers) surfaces both.
    multi = next(i for i in data["history"] if len(i["decisions"]) == 2)
    assert {d["approverEmail"] for d in multi["decisions"]} == {ACTOR, "other@mips.com"}
    repo.list_all_decided_by_page.assert_called_once_with(None)


def test_history_cursor_round_trip_on_empty_page(api):
    client, repo, _ = api
    cursor = {"pk": "REQUEST#r1", "sk": "META"}
    repo.list_all_decided_by_page.return_value = ([], cursor)
    data = client.get("/access-permissions/approvals/history").json()
    assert data["history"] == [] and data["nextCursor"]
    assert client.get("/access-permissions/approvals/history", params={"cursor": data["nextCursor"]}).status_code == 200
    repo.list_all_decided_by_page.assert_called_with(cursor)


@pytest.mark.parametrize("cursor", ["invalid!", base64.urlsafe_b64encode(b'[]').decode(), base64.urlsafe_b64encode(b'{"pk":"OTHER","sk":"META"}').decode()])
def test_invalid_history_cursor_rejected(api, cursor):
    client, repo, _ = api
    assert client.get("/access-permissions/approvals/history", params={"cursor": cursor}).status_code == 400
    repo.list_all_decided_by_page.assert_not_called()


def test_history_requires_approver(api):
    client, repo, namespace = api
    namespace["_require_approver_or_viewer"].side_effect = HTTPException(403, "Not an approver")
    assert client.get("/access-permissions/approvals/history").status_code == 403
    repo.list_all_decided_by_page.assert_not_called()


def test_stale_stage_does_not_approve_later_stage(api):
    client, repo, namespace = api
    repo.get_request_items.return_value = [approved_item()]
    response = client.post("/access-permissions/approvals/decision", json={
        "requestId": "r1", "permissionKey": "write_support_cases", "decision": "approve", "expectedStage": "A",
    })
    assert response.status_code == 409
    repo.save_permission.assert_not_called()
    namespace["execute_request_if_decided"].assert_not_called()


def test_current_stage_still_approves(api):
    client, repo, _ = api
    repo.get_request_items.return_value = [copy.deepcopy(approved_item())]
    response = client.post("/access-permissions/approvals/decision", json={
        "requestId": "r1", "permissionKey": "write_support_cases", "decision": "approve", "expectedStage": "C",
    })
    assert response.status_code == 200
    assert response.json()["permission"]["status"] == "approved"
    assert repo.save_permission.call_args.kwargs == {"expected_status": "pending", "expected_stage": "C"}


def test_recorded_execution_failure_is_reported(api):
    client, repo, namespace = api
    repo.get_request_items.side_effect = [[approved_item()], [approved_item(status="execution_failed")]]
    namespace["execute_request_if_decided"].return_value = True
    response = client.post("/access-permissions/approvals/decision", json={
        "requestId": "r1", "permissionKey": "write_support_cases", "decision": "approve", "expectedStage": "C",
    })
    assert response.status_code == 200
    assert response.json()["executed"] is True
    assert response.json()["executionError"] is True


def test_pending_omits_self_approval(api):
    client, repo, _ = api
    own = approved_item()
    own["requesterEmail"] = ACTOR.upper()
    repo.list_pending_for_group.side_effect = [[own], [approved_item()]]
    repo.list_by_status.return_value = []
    data = client.get("/access-permissions/approvals").json()
    assert len(data["pending"]) == 1
    assert data["pending"][0]["requesterEmail"] == "alice@mips.com"