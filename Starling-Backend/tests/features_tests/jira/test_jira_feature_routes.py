"""
Unit tests for features/jira/routes.py
"""
import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from fastapi.testclient import TestClient
from application import app
from config.settings import settings

client = TestClient(app, raise_server_exceptions=False)

MOCK_SESSION = {
    "email": "user@example.com",
    "displayName": "Test User",
    "groups": ["site-support-core"],
}


# ============================================================================
# GET /api/jira/requesttype/{request_type_id}/field/eval-license-products/options
# ============================================================================

def test_get_eval_license_products():
    with patch("features.jira.routes.validate_user_session") as mock_val, \
         patch("features.jira.routes.fetch_eval_license_products", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = [{"id": "1", "name": "ProdA"}]
        res = client.get("/api/jira/requesttype/101/field/eval-license-products/options", cookies={"user_session": "abc"})
        assert res.status_code == 200
        assert res.json() == [{"id": "1", "name": "ProdA"}]
        mock_val.assert_called_once_with("abc")
        mock_fetch.assert_called_once_with("101")


# ============================================================================
# GET /api/jira/requesttype/{request_type_id}/field/gf-eval-license-products/options
# ============================================================================

def test_get_gf_eval_product_options():
    with patch("features.jira.routes.validate_user_session") as mock_val, \
         patch("features.jira.routes.fetch_gf_eval_product_options", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = [{"id": "gf1", "name": "GFProd"}]
        res = client.get("/api/jira/requesttype/202/field/gf-eval-license-products/options", cookies={"user_session": "xyz"})
        assert res.status_code == 200
        assert res.json() == [{"id": "gf1", "name": "GFProd"}]
        mock_val.assert_called_once_with("xyz")
        mock_fetch.assert_called_once_with("202")


# ============================================================================
# GET /api/jira/eval-request/eligibility
# ============================================================================

def test_get_eval_request_eligibility_no_session():
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.get("/api/jira/eval-request/eligibility")
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid or expired session"


def test_get_eval_request_eligibility_success():
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.get_eval_request_eligibility_result", new_callable=AsyncMock) as mock_elig:
        mock_elig.return_value = {"isEligible": True}
        res = client.get("/api/jira/eval-request/eligibility", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"isEligible": True}
        mock_elig.assert_called_once_with(MOCK_SESSION)


# ============================================================================
# GET /api/jira/evaluation-agreement
# ============================================================================

def test_get_evaluation_agreement_no_session():
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.get("/api/jira/evaluation-agreement")
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid or expired session"


def test_get_evaluation_agreement_success():
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.fetch_evaluation_agreement", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = {"version": "v1.0", "content": "Agreement text"}
        res = client.get("/api/jira/evaluation-agreement?version=v1.0", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"version": "v1.0", "content": "Agreement text"}
        mock_fetch.assert_called_once_with("v1.0")


# ============================================================================
# POST /api/jira/eval-request
# ============================================================================

def test_create_eval_request_no_session():
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "requestFieldValues": {"summary": "Eval request"},
    }
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.post("/api/jira/eval-request", json=payload)
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid or expired session"


def test_create_eval_request_success():
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "requestFieldValues": {"summary": "Eval request"},
    }
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.create_eval_license_request", new_callable=AsyncMock) as mock_create:
        mock_create.return_value = {"issueKey": "STAR-999"}
        res = client.post("/api/jira/eval-request", json=payload, cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"issueKey": "STAR-999"}


# ============================================================================
# PUT /api/jira/tickets/{ticket_key}/eval-form
# ============================================================================

def test_update_eval_form_no_session():
    payload = {
        "summary": "Updated summary",
        "evalProductId": "prod-1",
        "licenseType": "Standard",
        "evalDuration": 30,
        "answers": {},
    }
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.put("/api/jira/tickets/STAR-123/eval-form", json=payload)
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid or expired session"


def test_update_eval_form_success():
    payload = {
        "summary": "Updated summary",
        "evalProductId": "prod-1",
        "licenseType": "Standard",
        "evalDuration": 30,
        "answers": {},
    }
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.update_eval_form_answers", new_callable=AsyncMock) as mock_update:
        mock_update.return_value = {"status": "updated"}
        res = client.put("/api/jira/tickets/STAR-123/eval-form", json=payload, cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"status": "updated"}


# ============================================================================
# POST /api/jira/gf-eval-request
# ============================================================================

def test_create_gf_eval_request_disabled():
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "summary": "GF request",
    }
    res = client.post("/api/jira/gf-eval-request", json=payload)
    assert res.status_code == 403
    assert "temporarily disabled" in res.json()["detail"]


def test_create_gf_eval_request_enabled_no_session(monkeypatch):
    import features.jira.routes as routes_mod
    monkeypatch.setattr(routes_mod, "ENABLE_GF_EVAL", True)
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "summary": "GF request",
    }
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.post("/api/jira/gf-eval-request", json=payload)
        assert res.status_code == 401


def test_create_gf_eval_request_enabled_with_schedule(monkeypatch):
    import features.jira.routes as routes_mod
    monkeypatch.setattr(routes_mod, "ENABLE_GF_EVAL", True)
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "summary": "GF request",
    }
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.create_gf_eval_ticket", new_callable=AsyncMock) as mock_create, \
         patch("features.jira.routes._update_gf_eval") as mock_update_task:
        mock_create.return_value = {
            "issueKey": "STAR-888",
            "_schedule_gf_eval": ("STAR-888", "target@example.com", MagicMock()),
        }
        res = client.post("/api/jira/gf-eval-request", json=payload, cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"issueKey": "STAR-888"}


def test_create_gf_eval_request_enabled_without_schedule(monkeypatch):
    import features.jira.routes as routes_mod
    monkeypatch.setattr(routes_mod, "ENABLE_GF_EVAL", True)
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "summary": "GF request",
    }
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.create_gf_eval_ticket", new_callable=AsyncMock) as mock_create:
        mock_create.return_value = {"issueKey": "STAR-888"}
        res = client.post("/api/jira/gf-eval-request", json=payload, cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == {"issueKey": "STAR-888"}


# ============================================================================
# GET /api/jira/eval-approval/generate-links
# ============================================================================

def test_generate_approval_links_unauthorized():
    res = client.get("/api/jira/eval-approval/generate-links?issue_key=STAR-123&approver_email=app@example.com")
    assert res.status_code == 403
    assert "Invalid or missing secret" in res.json()["detail"]


def test_generate_approval_links_success():
    with patch.object(settings, "INTERNAL_API_SECRET", "secret-test"), \
         patch("features.jira.routes.build_approval_links", new_callable=AsyncMock) as mock_build:
        mock_build.return_value = {"approve": "http://app", "decline": "http://dec"}
        res = client.get(
            "/api/jira/eval-approval/generate-links?issue_key=STAR-123&approver_email=app@example.com",
            headers={"X-Internal-Secret": "secret-test"}
        )
        assert res.status_code == 200
        assert res.json() == {"approve": "http://app", "decline": "http://dec"}
        mock_build.assert_called_once_with("STAR-123", "app@example.com")


# ============================================================================
# GET /api/jira/eval-approval/action
# ============================================================================

def test_approval_action_success():
    with patch("features.jira.routes.process_approval_action", new_callable=AsyncMock) as mock_proc:
        mock_proc.return_value = {"status": "approved"}
        res = client.get("/api/jira/eval-approval/action?token=dummy-token")
        assert res.status_code == 200
        assert res.json() == {"status": "approved"}
        mock_proc.assert_called_once_with("dummy-token")


# ============================================================================
# POST /api/jira/eval-license/trade-compliance-approved
# ============================================================================

def test_eval_license_trade_compliance_approved_unauthorized():
    payload = {"issue_key": "STAR-123", "reporter_email": "rep@example.com"}
    res = client.post("/api/jira/eval-license/trade-compliance-approved", json=payload)
    assert res.status_code == 403


def test_eval_license_trade_compliance_approved_success():
    payload = {"issue_key": "STAR-123", "reporter_email": "rep@example.com"}
    with patch.object(settings, "INTERNAL_API_SECRET", "secret-test"), \
         patch("features.jira.routes.run_trade_compliance_approved", new_callable=AsyncMock) as mock_run:
        mock_run.return_value = {"status": "ok"}
        res = client.post(
            "/api/jira/eval-license/trade-compliance-approved",
            json=payload,
            headers={"X-Internal-Secret": "secret-test"}
        )
        assert res.status_code == 200
        assert res.json() == {"status": "ok"}
        mock_run.assert_called_once()


# ============================================================================
# POST /api/jira/eval-license/set-artifactory-permissions
# ============================================================================

def test_eval_license_set_artifactory_permissions_unauthorized():
    payload = {"issue_key": "STAR-123"}
    res = client.post("/api/jira/eval-license/set-artifactory-permissions", json=payload)
    assert res.status_code == 403


def test_eval_license_set_artifactory_permissions_success():
    payload = {"issue_key": "STAR-123"}
    with patch.object(settings, "INTERNAL_API_SECRET", "secret-test"), \
         patch("features.jira.routes.set_eval_artifactory_permissions", new_callable=AsyncMock) as mock_set:
        mock_set.return_value = {"artifactory": "configured"}
        res = client.post(
            "/api/jira/eval-license/set-artifactory-permissions",
            json=payload,
            headers={"X-Internal-Secret": "secret-test"}
        )
        assert res.status_code == 200
        assert res.json() == {"artifactory": "configured"}
        mock_set.assert_called_once()


def test_create_gf_eval_request_non_dict_result(monkeypatch):
    import features.jira.routes as routes_mod
    monkeypatch.setattr(routes_mod, "ENABLE_GF_EVAL", True)
    payload = {
        "serviceDeskId": "1",
        "requestTypeId": "2",
        "summary": "GF request",
    }
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.create_gf_eval_ticket", new_callable=AsyncMock) as mock_create:
        mock_create.return_value = "non-dict-result"
        res = client.post("/api/jira/gf-eval-request", json=payload, cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json() == "non-dict-result"


# ============================================================================
# GET /api/jira/labels & GET/PUT /api/jira/tickets/{ticket_key}/labels
# ============================================================================

def test_get_available_ticket_labels_no_session():
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.get("/api/jira/labels")
        assert res.status_code == 401


def test_get_available_ticket_labels_success():
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.fetch_available_labels", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = {"success": True, "labels": ["Board Bringup", "SDK Issue"]}
        res = client.get("/api/jira/labels?ticket_key=UN-101", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json()["labels"] == ["Board Bringup", "SDK Issue"]
        mock_fetch.assert_called_once_with(session_data=MOCK_SESSION, ticket_key="UN-101")


def test_get_ticket_labels_no_session():
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.get("/api/jira/tickets/UN-101/labels")
        assert res.status_code == 401


def test_get_ticket_labels_success():
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.fetch_ticket_custom_labels", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = {"success": True, "ticket_id": "UN-101", "labels": ["Label 1"]}
        res = client.get("/api/jira/tickets/UN-101/labels", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json()["labels"] == ["Label 1"]


def test_update_ticket_labels_no_session():
    with patch("features.jira.routes.get_user_session_data", return_value=None):
        res = client.put("/api/jira/tickets/UN-101/labels", json={"labels": ["Label 1"]})
        assert res.status_code == 401


def test_update_ticket_labels_success():
    with patch("features.jira.routes.get_user_session_data", return_value=MOCK_SESSION), \
         patch("features.jira.routes.update_ticket_custom_labels", new_callable=AsyncMock) as mock_update:
        mock_update.return_value = {"success": True, "ticket_id": "UN-101", "labels": ["Label 1", "Label 2"]}
        res = client.put(
            "/api/jira/tickets/UN-101/labels",
            json={"labels": ["Label 1", "Label 2"]},
            cookies={"user_session": "valid"},
        )
        assert res.status_code == 200
        assert res.json()["labels"] == ["Label 1", "Label 2"]
