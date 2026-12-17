"""
Unit tests for routes/impersonation_audit.py
"""

import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient
from application import app
from routes.impersonation_audit import (
    _resolve_page_title,
    _require_admin,
    PAGE_TITLE_MAP,
)
from services.impersonation_audit_service import (
    EVENT_SESSION_START,
    EVENT_PAGE_VIEW,
)
from utils.session import create_session_token

client = TestClient(app)


@pytest.fixture(autouse=True)
def cleanup_overrides():
    yield
    app.dependency_overrides.clear()


def test_resolve_page_title():
    # Known pre-mapped routes
    for path, title in PAGE_TITLE_MAP.items():
        assert _resolve_page_title(path, None) == title
        assert _resolve_page_title(path + "/", None) == title

    # Dynamic routes
    assert _resolve_page_title("/tickets/STAR-9999", None) == "Ticket Details (STAR-9999)"
    assert _resolve_page_title("/knowledge-base/articles/123", None) == "Knowledge Base Article"

    # Custom title provided by client
    assert _resolve_page_title("/custom/route", "My Custom Screen") == "My Custom Screen"
    # URL titles ignored
    assert _resolve_page_title("/custom/route", "http://localhost/custom") == "/custom/route"


@pytest.mark.asyncio
async def test_require_admin():
    req = MagicMock()
    with patch("routes.admin.get_admin_context", new_callable=AsyncMock) as mock_get_ctx:
        mock_get_ctx.return_value = {"mail": "admin@mips.com", "role": "super_admin"}
        ctx = await _require_admin(req)
        assert ctx["mail"] == "admin@mips.com"
        assert ctx["role"] == "super_admin"


def test_record_page_view_without_session():
    response = client.post(
        "/api/admin/impersonation-audit/page-view",
        json={"path": "/tickets"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "ignored"


def test_record_page_view_with_active_session():
    impersonation_token = create_session_token(
        email="customer@test.com",
        groups=["cust-grp"],
        is_impersonating=True,
        impersonation_session_id="page-sess-uuid",
    )
    admin_token = create_session_token(
        email="cae@mips.com",
        groups=["admin-grp"],
        display_name="CAE Admin",
    )

    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_svc = MagicMock()
        mock_svc.log_event = AsyncMock()
        mock_get_svc.return_value = mock_svc

        response = client.post(
            "/api/admin/impersonation-audit/page-view",
            json={"path": "/tickets", "title": "Tickets List"},
            cookies={
                "impersonation_session": impersonation_token,
                "user_session": admin_token,
                "impersonate": json.dumps({"sub": "customer@test.com"}),
            },
        )
        assert response.status_code == 200
        assert response.json()["status"] == "recorded"
        assert response.json()["pageTitle"] == "Support Tickets"


def test_list_impersonation_audit_super_admin():
    mock_session = {"mail": "superadmin@mips.com", "role": "super_admin"}
    app.dependency_overrides[_require_admin] = lambda: mock_session

    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_svc = MagicMock()
        mock_svc.list_sessions.return_value = (
            [{"sessionId": "s-1", "caeEmail": "cae@mips.com", "customerEmail": "c@test.com"}],
            None,
        )
        mock_get_svc.return_value = mock_svc

        response = client.get("/api/admin/impersonation-audit?cae_email=cae@mips.com")
        assert response.status_code == 200
        data = response.json()
        assert data["isSuperAdmin"] is True
        assert data["count"] == 1
        assert data["items"][0]["sessionId"] == "s-1"


def test_list_impersonation_audit_cae_option_c_scoping():
    mock_session = {"mail": "cae@mips.com", "role": "group_admin"}
    app.dependency_overrides[_require_admin] = lambda: mock_session

    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_svc = MagicMock()
        mock_svc.list_sessions.return_value = ([], None)
        mock_get_svc.return_value = mock_svc

        # Even if CAE requests another CAE's logs, it must override with cae@mips.com
        response = client.get("/api/admin/impersonation-audit?cae_email=other_cae@mips.com")
        assert response.status_code == 200
        data = response.json()
        assert data["isSuperAdmin"] is False
        assert data["callerEmail"] == "cae@mips.com"

        call_kwargs = mock_svc.list_sessions.call_args[1]
        assert call_kwargs["cae_email"] == "cae@mips.com"


def test_partial_email_search_and_cursor_for_super_admin():
    app.dependency_overrides[_require_admin] = lambda: {
        "mail": "admin@mips.com", "role": "super_admin",
    }
    cursor = {"pk": "SESSION#next", "sk": "next-event"}
    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        service = mock_get_svc.return_value
        service.list_sessions.return_value = ([], cursor)
        response = client.get("/api/admin/impersonation-audit", params={
            "cae_email": "cae1", "customer_email": "@acme.com",
            "partial_match": "true", "limit": 100, "next_key": json.dumps(cursor),
        })

        assert response.status_code == 200
        assert json.loads(response.json()["nextKey"]) == cursor
        kwargs = service.list_sessions.call_args.kwargs
        assert kwargs["cae_email"] is None
        assert kwargs["customer_email"] is None
        assert kwargs["cae_email_search"] == "cae1"
        assert kwargs["customer_email_search"] == "@acme.com"
        assert kwargs["next_key"] == cursor
        assert kwargs["limit"] == 100


def test_session_listing_uses_summaries_and_preserves_caller_scope():
    app.dependency_overrides[_require_admin] = lambda: {
        "mail": "cae@mips.com", "role": "group_admin",
    }
    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        service = mock_get_svc.return_value
        summary = {
            "sessionId": "newest-session", "eventType": EVENT_SESSION_START,
            "summary": {"endedAt": "2026-12-01T10:05:00Z", "pageCount": 100, "blockedCount": 0},
        }
        service.list_session_summaries.return_value = ([summary], {"pk": "next-session"})
        response = client.get("/api/admin/impersonation-audit", params={
            "sessions_only": "true", "partial_match": "true", "limit": 20,
            "cae_email": "other", "customer_email": "@acme.com",
        })
        assert response.status_code == 200
        assert response.json()["items"] == [summary]
        kwargs = service.list_session_summaries.call_args.kwargs
        assert kwargs["limit"] == 20
        assert kwargs["cae_email"] == "cae@mips.com"
        assert kwargs["customer_email_search"] == "@acme.com"
        service.list_sessions.assert_not_called()


def test_partial_email_search_cannot_override_caller_scoping():
    app.dependency_overrides[_require_admin] = lambda: {
        "mail": "cae@mips.com", "role": "group_admin",
    }
    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        service = mock_get_svc.return_value
        service.list_sessions.return_value = ([], None)
        response = client.get("/api/admin/impersonation-audit", params={
            "cae_email": "other", "customer_email": "@acme.com", "partial_match": "true",
        })

        assert response.status_code == 200
        kwargs = service.list_sessions.call_args.kwargs
        assert kwargs["cae_email"] == "cae@mips.com"
        assert kwargs["cae_email_search"] is None
        assert kwargs["customer_email_search"] == "@acme.com"


def test_partial_email_search_requires_a_caller_email():
    app.dependency_overrides[_require_admin] = lambda: {"role": "group_admin"}
    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        response = client.get("/api/admin/impersonation-audit?partial_match=true")
        assert response.status_code == 403
        mock_get_svc.return_value.list_sessions.assert_not_called()


def test_audit_query_failure_returns_error_not_empty_results():
    app.dependency_overrides[_require_admin] = lambda: {
        "mail": "admin@mips.com", "role": "super_admin",
    }
    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_get_svc.return_value.list_sessions.side_effect = RuntimeError("Query unavailable")
        response = client.get("/api/admin/impersonation-audit?partial_match=true")
        assert response.status_code == 500
        assert response.json()["detail"] == "Failed to query impersonation audit log"


def test_list_impersonation_audit_invalid_cursor():
    mock_session = {"mail": "admin@mips.com", "role": "super_admin"}
    app.dependency_overrides[_require_admin] = lambda: mock_session

    response = client.get("/api/admin/impersonation-audit?next_key=invalid-json")
    assert response.status_code == 400
    assert "Invalid next_key cursor format" in response.json()["detail"]


def test_list_impersonation_audit_by_session_id_option_c():
    mock_session = {"mail": "cae1@mips.com", "role": "cae"}
    app.dependency_overrides[_require_admin] = lambda: mock_session

    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_svc = MagicMock()
        mock_svc.get_session_timeline.return_value = (
            [{"sessionId": "foreign-sess", "caeEmail": "cae2@mips.com"}],
            None,
        )
        mock_get_svc.return_value = mock_svc

        response = client.get("/api/admin/impersonation-audit?session_id=foreign-sess")
        assert response.status_code == 403
        assert "Access denied" in response.json()["detail"]


def test_get_session_timeline_endpoint():
    mock_session = {"mail": "superadmin@mips.com", "role": "super_admin"}
    app.dependency_overrides[_require_admin] = lambda: mock_session

    with patch("routes.impersonation_audit.get_impersonation_audit_service") as mock_get_svc:
        mock_svc = MagicMock()
        mock_svc.get_session_timeline.return_value = (
            [
                {"eventType": EVENT_SESSION_START, "timestamp": "2026-01-01T00:00:00Z"},
                {"eventType": EVENT_PAGE_VIEW, "timestamp": "2026-01-01T00:01:00Z"},
            ],
            None,
        )
        mock_get_svc.return_value = mock_svc

        response = client.get("/api/admin/impersonation-audit/session-uuid-101")
        assert response.status_code == 200
        data = response.json()
        assert data["sessionId"] == "session-uuid-101"
        assert data["count"] == 2
