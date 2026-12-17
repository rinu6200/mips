"""
Unit tests for routes/auth.py impersonation endpoints:
  - POST /api/set-impersonation
  - POST /api/clear-impersonation
"""

import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException
from fastapi.testclient import TestClient
from application import app
from utils.session import create_session_token

client = TestClient(app)


def test_set_impersonation_unauthorized():
    # Caller is not an admin/CAE
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_ctx:
        mock_ctx.side_effect = HTTPException(status_code=403, detail="Admin permissions required")

        response = client.post(
            "/api/set-impersonation",
            json={"customer_id": "customer@example.com", "idToken": "invalid-token"},
        )
        assert response.status_code == 403


def test_set_impersonation_customer_not_found():
    admin_ctx = {"mail": "admin@mips.com", "displayName": "Admin User"}

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=admin_ctx), \
         patch("routes.auth.resolve_customer_for_impersonation", new_callable=AsyncMock) as mock_resolve:

        mock_resolve.side_effect = HTTPException(status_code=404, detail="Customer user not found in directory")

        response = client.post(
            "/api/set-impersonation",
            json={"customer_id": "nonexistent@customer.com"},
        )
        assert response.status_code == 404
        assert "not found" in response.json()["detail"].lower()


def test_set_impersonation_success_and_session_start_audit():
    admin_ctx = {"mail": "admin@mips.com", "displayName": "Admin User"}
    customer_details = {
        "displayName": "Acme Customer",
        "companyName": "Acme Corp",
        "jobTitle": "Engineer",
        "groups": ["group-acme-1"],
    }

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=admin_ctx), \
         patch("routes.auth.resolve_customer_for_impersonation", new_callable=AsyncMock, return_value=customer_details), \
         patch("utils.jira_client.get_jira_client") as mock_jira, \
         patch("services.impersonation_audit_service.get_impersonation_audit_service") as mock_audit_svc:

        jira_instance = MagicMock()
        jira_instance.get_user_account_type = AsyncMock(return_value={"accountType": "customer", "accountId": "jira-123"})
        mock_jira.return_value = jira_instance

        audit_instance = MagicMock()
        audit_instance.log_event = AsyncMock()
        mock_audit_svc.return_value = audit_instance

        response = client.post(
            "/api/set-impersonation",
            json={"customer_id": "cust@acme.com"},
        )

        assert response.status_code == 200
        assert response.text == "Impersonation set"
        audit_instance.log_event.assert_awaited_once()
        assert audit_instance.log_event.await_args.kwargs["event_type"] == "SESSION_START"

        # Check set-cookie headers
        set_cookies = response.headers.get_list("set-cookie")
        assert any("impersonation_session=" in h for h in set_cookies)
        assert any("impersonate=" in h for h in set_cookies)


def test_set_impersonation_context_switch():
    admin_ctx = {"mail": "admin@mips.com", "displayName": "Admin User"}
    existing_impersonation_token = create_session_token(
        email="cust1@acme.com",
        groups=["group-1"],
        display_name="Customer 1",
        is_impersonating=True,
        impersonation_session_id="prev-sess-uuid",
    )
    existing_impersonate_marker = json.dumps({"sub": "cust1@acme.com"})

    new_customer_details = {
        "displayName": "Customer 2",
        "companyName": "Acme 2",
        "jobTitle": "Dev",
        "groups": ["group-2"],
    }

    with patch("routes.admin.get_admin_context", new_callable=AsyncMock, return_value=admin_ctx), \
         patch("routes.auth.resolve_customer_for_impersonation", new_callable=AsyncMock, return_value=new_customer_details), \
         patch("utils.jira_client.get_jira_client") as mock_jira, \
         patch("services.impersonation_audit_service.get_impersonation_audit_service") as mock_audit_svc:

        jira_instance = MagicMock()
        jira_instance.get_user_account_type = AsyncMock(return_value={"accountType": "customer", "accountId": "jira-456"})
        mock_jira.return_value = jira_instance

        audit_instance = MagicMock()
        audit_instance.log_event = AsyncMock()
        mock_audit_svc.return_value = audit_instance

        response = client.post(
            "/api/set-impersonation",
            json={"customer_id": "cust2@acme.com"},
            cookies={
                "user_session": create_session_token("admin@mips.com", ["admin-grp"]),
                "impersonation_session": existing_impersonation_token,
                "impersonate": existing_impersonate_marker,
            },
        )

        assert response.status_code == 200
        assert response.text == "Impersonation set"


@pytest.mark.parametrize("method,path,reason", [
    ("POST", "/api/clear-impersonation", "MANUAL_EXIT"),
    ("DELETE", "/api/auth/session", "LOGOUT"),
])
def test_clear_impersonation_with_active_session(method, path, reason):
    impersonation_token = create_session_token(
        email="cust@acme.com",
        groups=["group-1"],
        display_name="Acme Customer",
        is_impersonating=True,
        impersonation_session_id="clear-sess-uuid",
    )
    impersonate_marker = json.dumps({"sub": "cust@acme.com"})
    admin_token = create_session_token(
        email="admin@mips.com",
        groups=["admin-grp"],
        display_name="Admin CAE",
    )

    with patch("services.impersonation_audit_service.get_impersonation_audit_service") as mock_audit_svc:
        audit_instance = MagicMock()
        audit_instance.log_event = AsyncMock()
        mock_audit_svc.return_value = audit_instance

        response = client.request(
            method, path,
            cookies={
                "impersonation_session": impersonation_token,
                "impersonate": impersonate_marker,
                "user_session": admin_token,
            },
        )

        assert response.status_code == 200
        audit_instance.log_event.assert_awaited_once()
        event = audit_instance.log_event.await_args.kwargs
        assert event["event_type"] == "SESSION_END"
        assert event["session_id"] == "clear-sess-uuid"
        assert event["cae_email"] == "admin@mips.com"
        assert event["metadata"]["reason"] == reason


def test_clear_impersonation_without_active_session():
    response = client.post("/api/clear-impersonation")
    assert response.status_code == 200
    assert response.text == "Impersonation cleared"


@pytest.mark.parametrize(
    ("method", "path"), [("DELETE", "/api/auth/session"), ("POST", "/api/clear-impersonation")],
)
def test_cleanup_remains_available_without_valid_original_session(method, path):
    token = create_session_token(
        "cust@acme.com", ["customer-grp"], is_impersonating=True,
        impersonation_session_id="cleanup-session",
    )
    audit_service = MagicMock()
    audit_service.log_event = AsyncMock()
    with patch(
        "services.impersonation_audit_service.get_impersonation_audit_service",
        return_value=audit_service,
    ):
        browser = TestClient(app)
        response = browser.request(method, path, cookies={
            "user_session": "invalid-original-token",
            "impersonation_session": token,
            "impersonate": json.dumps({"sub": "cust@acme.com"}),
        })

    assert response.status_code == 200
    cookie_headers = response.headers.get_list("set-cookie")
    for key in ("impersonation_session", "impersonate"):
        assert any(header.startswith(f"{key}=") and "Max-Age=0" in header for header in cookie_headers)
