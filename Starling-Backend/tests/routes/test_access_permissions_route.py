import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from services.access_permissions import PERMISSIONS, STATUS_PENDING, STATUS_EXECUTION_FAILED

client = TestClient(app, raise_server_exceptions=False)

MOCK_MIPS_SESSION = {
    "email": "staff@mips.com",
    "displayName": "Staff Member",
    "groups": ["site-support-core"],
}

MOCK_APPROVER_SESSION = {
    "email": "approver@mips.com",
    "displayName": "Approver User",
    "groups": ["approver-group-id"],
}


# ============================================================================
# GET /api/access-permissions/me
# ============================================================================

def test_get_my_access_permissions_success():
    mock_repo = MagicMock()
    mock_repo.list_by_requester.return_value = [
        {
            "requestId": "req-1",
            "sk": "META",
            "createdAt": "2026-11-01T00:00:00Z",
            "status": "pending",
            "permissions": ["jira_agent"],
        },
        {
            "requestId": "req-1",
            "sk": "PERMISSION#jira_agent",
            "permissionKey": "jira_agent",
            "status": "pending",
            "requesterEmail": "staff@mips.com",
            "createdAt": "2026-11-01T00:00:00Z",
        }
    ]

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_MIPS_SESSION), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo):

        res = client.get("/api/access-permissions/me", cookies={"user_session": "valid"})
        assert res.status_code == 200
        data = res.json()
        assert "canRequest" in data
        assert "requests" in data
        assert len(data["requests"]) == 1
        assert data["requests"][0]["requestId"] == "req-1"


# ============================================================================
# POST /api/access-permissions/requests
# ============================================================================

def test_create_access_permission_ineligible_requester():
    with patch("routes.access_permissions.validate_user_session", return_value={"email": "external@gmail.com"}):
        res = client.post(
            "/api/access-permissions/requests",
            json={"permissions": ["jira_agent"]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 403
        assert "Only MIPS or GlobalFoundries" in res.json()["detail"]


def test_create_access_permission_unknown_or_conflicting_permission():
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_MIPS_SESSION):
        # Unknown
        res_unknown = client.post(
            "/api/access-permissions/requests",
            json={"permissions": ["invalid_permission_xyz"]},
            cookies={"user_session": "valid"}
        )
        assert res_unknown.status_code == 400

        # Conflicting permissions
        conflict_keys = ["view_product_downloads", "download_products"]
        res_conflict = client.post(
            "/api/access-permissions/requests",
            json={"permissions": conflict_keys},
            cookies={"user_session": "valid"}
        )
        assert res_conflict.status_code == 400
        assert "cannot be requested together" in res_conflict.json()["detail"]


def test_create_access_permission_success():
    valid_key = list(PERMISSIONS.keys())[0]

    mock_repo = MagicMock()
    mock_repo.list_by_requester.return_value = []
    mock_repo.create_request.return_value = None

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_MIPS_SESSION), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo), \
         patch("routes.access_permissions.requestable_permission_keys", return_value=[valid_key]), \
         patch("routes.access_permissions.build_permission_item", return_value={"permissionKey": valid_key, "status": STATUS_PENDING}), \
         patch("routes.access_permissions.execute_request_if_decided", new_callable=AsyncMock), \
         patch("routes.access_permissions.fire_and_forget"):

        res = client.post(
            "/api/access-permissions/requests",
            json={"permissions": [valid_key]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert mock_repo.create_request.called


# ============================================================================
# Approver Endpoints: List Approvals, Decision, Retry, History
# ============================================================================

def test_require_approver_forbidden():
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_MIPS_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["unrelated-grp"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}):

        res = client.get("/api/access-permissions/approvals", cookies={"user_session": "valid"})
        assert res.status_code == 403


def test_list_access_permission_approvals_success():
    mock_repo = MagicMock()
    mock_repo.list_pending_for_group.return_value = [
        {
            "requestId": "req-1",
            "sk": "PERMISSION#jira_agent",
            "permissionKey": "jira_agent",
            "status": "pending",
            "requesterEmail": "other@mips.com",
            "createdAt": "2026-11-01T00:00:00Z"
        }
    ]
    mock_repo.list_by_status.return_value = []

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo):

        res = client.get("/api/access-permissions/approvals", cookies={"user_session": "valid"})
        assert res.status_code == 200
        data = res.json()
        assert len(data["pending"]) == 1
        assert data["pending"][0]["requestId"] == "req-1"


def test_decide_access_permission_success_and_errors():
    valid_key = list(PERMISSIONS.keys())[0]

    mock_repo = MagicMock()
    item = {
        "sk": f"PERMISSION#{valid_key}",
        "permissionKey": valid_key,
        "status": "pending",
        "currentStage": "stage-1"
    }
    mock_repo.get_request_items.return_value = [item]
    mock_repo.save_permission.return_value = None

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo), \
         patch("routes.access_permissions.apply_decision"), \
         patch("routes.access_permissions.execute_request_if_decided", new_callable=AsyncMock, return_value=True), \
         patch("routes.access_permissions.fire_and_forget"):

        # 1. Unknown permissionKey
        res_bad_key = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": "bad_key", "decision": "approve"},
            cookies={"user_session": "valid"}
        )
        assert res_bad_key.status_code == 400

        # 2. Stage mismatch 409
        res_mismatch = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": valid_key, "decision": "approve", "expectedStage": "wrong-stage"},
            cookies={"user_session": "valid"}
        )
        assert res_mismatch.status_code == 409

        # 3. Successful decision
        res_ok = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": valid_key, "decision": "approve", "reason": "Looks good"},
            cookies={"user_session": "valid"}
        )
        assert res_ok.status_code == 200
        assert res_ok.json()["success"] is True
        assert res_ok.json()["executed"] is True


def test_retry_access_permission_execution():
    mock_repo = MagicMock()
    mock_repo.get_request_items.return_value = [{"status": "approved"}]

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo), \
         patch("routes.access_permissions.execute_request_if_decided", new_callable=AsyncMock, return_value=True):

        res = client.post(
            "/api/access-permissions/approvals/retry",
            json={"requestId": "req-1"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert res.json()["success"] is True
        assert res.json()["executed"] is True


# ============================================================================
# Additional coverage for access_permissions
# ============================================================================

import json
import base64
import routes.access_permissions as ap_module
from services.access_permissions import DecisionError
from services.access_permission_approvals_repo import ConcurrentUpdateError


@pytest.mark.asyncio
async def test_get_fresh_group_ids():
    # 1. Success path
    mock_client = AsyncMock()
    mock_client.get_user_group_memberships.return_value = ["grp-fresh-1"]
    mock_resolved = (mock_client, {"id": "user-1"}, "tenant")

    with patch("routes.access_permissions.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=mock_resolved):
        res = await ap_module._get_fresh_group_ids("user@mips.com", ["grp-old"])
        assert res == ["grp-fresh-1"]

    # 2. Exception path returns session_groups
    with patch("routes.access_permissions.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, side_effect=Exception("Graph timeout")):
        res2 = await ap_module._get_fresh_group_ids("user@mips.com", ["grp-old"])
        assert res2 == ["grp-old"]


# ============================================================================
# Read-only viewer group (Access Approvals)
# ============================================================================

MOCK_VIEWER_SESSION = {
    "email": "viewer@mips.com",
    "displayName": "Viewer User",
    "groups": ["viewer-group-id"],
}


def test_viewer_sees_all_pending_but_cannot_act():
    mock_repo = MagicMock()
    mock_repo.list_by_status.return_value = [
        {
            "pk": "REQUEST#r1", "sk": "PERMISSION#view_entitlements", "requestId": "r1",
            "permissionKey": "view_entitlements", "requesterEmail": "someone-else@mips.com",
            "status": "pending", "currentStage": "A", "currentApproverGroupId": "approver-group-id",
            "requiredStages": ["A"], "createdAt": "2026-11-01T00:00:00Z", "updatedAt": "2026-11-01T00:00:00Z",
            "approvals": [],
        },
    ]

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_VIEWER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["viewer-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.configured_viewer_group_ids", return_value=["viewer-group-id"]), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo):

        res = client.get("/api/access-permissions/approvals", cookies={"user_session": "valid"})
        assert res.status_code == 200
        data = res.json()
        assert data["canAct"] is False
        assert data["approverGroupIds"] == []
        assert len(data["pending"]) == 1
        assert data["pending"][0]["requesterEmail"] == "someone-else@mips.com"
        # Fixed point-of-contact for stage A, not a live group-membership lookup.
        assert data["pending"][0]["pendingApproverUsers"] == [
            {"displayName": "Raza Malik", "email": "raza.malik@globalfoundries.com"},
        ]

        # A viewer can decline/approve nothing: the decision endpoint still requires a real approver group.
        decision_res = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "r1", "permissionKey": "view_entitlements", "decision": "approve"},
            cookies={"user_session": "valid"},
        )
        assert decision_res.status_code == 403

        # A viewer can still read approval history.
        mock_repo.list_all_decided_by_page.return_value = ([], None)
        history_res = client.get("/api/access-permissions/approvals/history", cookies={"user_session": "valid"})
        assert history_res.status_code == 200


def test_non_approver_non_viewer_is_denied():
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_MIPS_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["site-support-core"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.configured_viewer_group_ids", return_value=["viewer-group-id"]):

        res = client.get("/api/access-permissions/approvals", cookies={"user_session": "valid"})
        assert res.status_code == 403



def test_access_permission_history():
    # 1. Invalid cursor raises 400
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}):

        res_bad_cursor = client.get(
            "/api/access-permissions/approvals/history?cursor=invalid-cursor",
            cookies={"user_session": "valid"}
        )
        assert res_bad_cursor.status_code == 400

    # 2. Valid cursor and history returned
    mock_repo = MagicMock()
    valid_cursor = base64.urlsafe_b64encode(json.dumps({"pk": "REQUEST#1", "sk": "META"}).encode()).decode()
    mock_repo.list_all_decided_by_page.return_value = (
        [
            {
                "requestId": "req-1",
                "permissionKey": "jira_agent",
                "status": "approved",
                "approvals": [
                    {
                        "decision": "approved",
                        "approverEmail": "approver@mips.com",
                        "decidedAt": "2026-11-01T12:00:00Z",
                    }
                ],
            }
        ],
        {"pk": "REQUEST#2", "sk": "META"}
    )

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo):

        res = client.get(
            f"/api/access-permissions/approvals/history?cursor={valid_cursor}",
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        data = res.json()
        assert len(data["history"]) == 1
        assert data["nextCursor"] is not None


def test_decide_access_permission_error_branches():
    valid_key = list(PERMISSIONS.keys())[0]
    mock_repo = MagicMock()

    # 1. Item not found -> 404
    mock_repo.get_request_items.return_value = []
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo):

        res_404 = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": valid_key, "decision": "approve"},
            cookies={"user_session": "valid"}
        )
        assert res_404.status_code == 404

    # 2. DecisionError -> 400
    mock_item = {"sk": f"PERMISSION#{valid_key}", "status": "pending", "currentStage": "s1"}
    mock_repo.get_request_items.return_value = [mock_item]

    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo), \
         patch("routes.access_permissions.apply_decision", side_effect=DecisionError("Cannot decide", status_code=400)):

        res_err = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": valid_key, "decision": "approve"},
            cookies={"user_session": "valid"}
        )
        assert res_err.status_code == 400

    # 3. ConcurrentUpdateError -> 409
    with patch("routes.access_permissions.validate_user_session", return_value=MOCK_APPROVER_SESSION), \
         patch("routes.access_permissions._get_fresh_group_ids", new_callable=AsyncMock, return_value=["approver-group-id"]), \
         patch("routes.access_permissions.configured_approver_group_ids", return_value={"approver-group-id"}), \
         patch("routes.access_permissions.get_access_permission_approvals_repo", return_value=mock_repo), \
         patch("routes.access_permissions.apply_decision"), \
         patch.object(mock_repo, "save_permission", side_effect=ConcurrentUpdateError()):

        res_concur = client.post(
            "/api/access-permissions/approvals/decision",
            json={"requestId": "req-1", "permissionKey": valid_key, "decision": "approve"},
            cookies={"user_session": "valid"}
        )
        assert res_concur.status_code == 409

