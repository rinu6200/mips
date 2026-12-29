"""
Unit tests for middleware/impersonation.py
"""

import json
import jwt
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from starlette.requests import Request
from starlette.responses import Response
from middleware.impersonation import (
    ImpersonationMiddleware,
    _get_ip,
    _fire_access_denied_audit,
    _fire_write_blocked_audit,
)
from utils.session import create_session_token, decode_session_token
from config.settings import settings


def _build_request(
    method: str = "GET",
    path: str = "/api/jira/tickets",
    headers: list = None,
    cookies: dict = None,
):
    hdrs = list(headers or [])
    if cookies and not any(h[0].lower() == b"cookie" for h in hdrs):
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())
        hdrs.append((b"cookie", cookie_str.encode("latin-1")))

    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "headers": hdrs,
        "_cookies": cookies or {},
    }
    req = Request(scope)
    return req


def test_get_ip():
    req_fwd = _build_request(headers=[(b"x-forwarded-for", b"203.0.113.195, 70.41.3.18")])
    assert _get_ip(req_fwd) == "203.0.113.195"

    req_client = Request({
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [],
        "client": ("192.168.1.1", 12345),
    })
    assert _get_ip(req_client) == "192.168.1.1"

    req_empty = _build_request()
    assert _get_ip(req_empty) == ""


@patch("services.impersonation_audit_service.get_impersonation_audit_service")
def test_fire_access_denied_audit(mock_get_svc):
    mock_svc = MagicMock()
    mock_svc.log_event = AsyncMock()
    mock_get_svc.return_value = mock_svc

    # 1. Skipped path
    _fire_access_denied_audit(
        session_id="s1",
        cae_email="cae@mips.com",
        cae_name="CAE",
        customer_email="cust@test.com",
        customer_name="Cust",
        url_path="/api/health/live",
        http_method="GET",
        http_status=403,
        ip_address="1.1.1.1",
    )
    mock_svc.log_event.assert_not_called()

    # 2. Audited path
    with patch("asyncio.create_task") as mock_task:
        _fire_access_denied_audit(
            session_id="s1",
            cae_email="cae@mips.com",
            cae_name="CAE",
            customer_email="cust@test.com",
            customer_name="Cust",
            url_path="/api/secrets/customer",
            http_method="GET",
            http_status=403,
            ip_address="1.1.1.1",
        )
        assert mock_task.called


@patch("services.impersonation_audit_service.get_impersonation_audit_service")
def test_fire_write_blocked_audit(mock_get_svc):
    mock_svc = MagicMock()
    mock_svc.log_event = AsyncMock()
    mock_get_svc.return_value = mock_svc

    with patch("asyncio.create_task") as mock_task:
        _fire_write_blocked_audit(
            session_id="s1",
            cae_email="cae@mips.com",
            cae_name="CAE",
            customer_email="cust@test.com",
            customer_name="Cust",
            url_path="/api/jira/tickets/create",
            http_method="POST",
            ip_address="1.1.1.1",
        )
        assert mock_task.called


@pytest.mark.asyncio
async def test_impersonation_middleware_passthrough_when_not_impersonating():
    middleware = ImpersonationMiddleware(app=MagicMock())
    req = _build_request("GET", "/api/tickets")
    call_next = AsyncMock(return_value=Response(status_code=200))

    resp = await middleware.dispatch(req, call_next)

    assert resp.status_code == 200
    assert getattr(req.state, "impersonation_token", None) is None
    assert getattr(req.state, "effective_user_id", None) is None


@pytest.mark.asyncio
@pytest.mark.parametrize("original_session", ["missing", "invalid", "expired", "nested"])
@pytest.mark.parametrize("environment", ["development", "production"])
async def test_impersonation_rejects_unusable_original_session(original_session, environment):
    customer_token = create_session_token(
        "customer@example.com", ["customer-grp"], is_impersonating=True,
    )
    cookies = {
        "impersonation_session": customer_token,
        "impersonate": json.dumps({"sub": "customer@example.com"}),
    }
    if original_session == "invalid":
        cookies["user_session"] = "invalid-token"
    elif original_session == "nested":
        cookies["user_session"] = customer_token
    elif original_session == "expired":
        payload = decode_session_token(create_session_token("cae@mips.com", ["admin-grp"]))
        payload["exp"] = 0
        cookies["user_session"] = jwt.encode(
            payload, settings.SESSION_SECRET_KEY, algorithm=settings.SESSION_ALGORITHM,
        )

    req = _build_request(cookies=cookies)
    original_headers = list(req.scope["headers"])
    call_next = AsyncMock()
    middleware = ImpersonationMiddleware(app=MagicMock())

    with patch("middleware.impersonation.settings.ENVIRONMENT", environment):
        response = await middleware.dispatch(req, call_next)

    assert response.status_code == 401
    assert json.loads(response.body)["detail"] == "A valid original session is required for customer view"
    call_next.assert_not_called()
    assert req.scope["headers"] == original_headers
    assert req.scope["_cookies"].get("user_session") == cookies.get("user_session")
    assert getattr(req.state, "impersonation_token", None) is None
    cookie_headers = [value.decode() for key, value in response.raw_headers if key == b"set-cookie"]
    for key in ("impersonation_session", "impersonate"):
        assert any(
            header.startswith(f"{key}=") and "Max-Age=0" in header
            and "Path=/" in header and "Domain=" not in header
            for header in cookie_headers
        )
        if environment == "development":
            assert any(
                header.startswith(f"{key}=") and "Max-Age=0" in header
                and "Domain=localhost" in header
                for header in cookie_headers
            )
    assert not any(header.startswith("user_session=") for header in cookie_headers)


@pytest.mark.asyncio
async def test_impersonation_middleware_active_session_cookie_swap():
    middleware = ImpersonationMiddleware(app=MagicMock())

    real_user_token = create_session_token(
        email="cae@mips.com",
        groups=["admin-grp"],
        display_name="CAE Support",
    )
    impersonation_token = create_session_token(
        email="customer@example.com",
        groups=["cust-grp"],
        display_name="Customer User",
        is_impersonating=True,
        impersonation_session_id="sess-uuid-999",
    )

    impersonate_marker = json.dumps({"sub": "customer@example.com", "name": "Customer User"})

    cookies = {
        "user_session": real_user_token,
        "impersonation_session": impersonation_token,
        "impersonate": impersonate_marker,
    }

    req = _build_request(
        method="GET",
        path="/api/jira/tickets",
        cookies=cookies,
    )

    call_next = AsyncMock(return_value=Response(status_code=200))

    resp = await middleware.dispatch(req, call_next)
    assert resp.status_code == 200

    # Verify request.state values
    assert req.state.impersonation_token == impersonation_token
    assert req.state.effective_user_id == "customer@example.com"
    assert req.state.cae_email == "cae@mips.com"
    assert req.state.cae_name == "CAE Support"
    assert req.state.impersonation_session_id == "sess-uuid-999"

    # Verify cookie swap in scope
    assert req.scope["_cookies"]["user_session"] == impersonation_token


@pytest.mark.asyncio
@pytest.mark.parametrize("method,path", [
    ("POST", "/api/jira/create-ticket"),
    ("PUT", "/api/auth/profile"),
    ("PATCH", "/api/auth/profile"),
    ("PUT", "/api/jira/notification-preferences"),
    ("DELETE", "/api/features/example"),
])
async def test_impersonation_middleware_blocks_write_requests(method, path):
    middleware = ImpersonationMiddleware(app=MagicMock())

    impersonation_token = create_session_token(
        email="customer@example.com",
        groups=["cust-grp"],
        display_name="Customer User",
        is_impersonating=True,
        impersonation_session_id="sess-uuid-111",
    )
    impersonate_marker = json.dumps({"sub": "customer@example.com"})

    req = _build_request(
        method=method,
        path=path,
        cookies={
            "user_session": create_session_token("cae@mips.com", ["admin-grp"]),
            "impersonation_session": impersonation_token,
            "impersonate": impersonate_marker,
        },
    )

    call_next = AsyncMock()

    with patch("middleware.impersonation._fire_write_blocked_audit") as mock_audit:
        resp = await middleware.dispatch(req, call_next)

        assert resp.status_code == 403
        data = json.loads(resp.body.decode())
        assert data["error"] == "READ_ONLY_IMPERSONATION"
        assert not call_next.called
        assert mock_audit.called


@pytest.mark.asyncio
async def test_impersonation_middleware_allows_safe_post_requests():
    middleware = ImpersonationMiddleware(app=MagicMock())

    impersonation_token = create_session_token(
        email="customer@example.com",
        groups=["cust-grp"],
        is_impersonating=True,
        impersonation_session_id="sess-uuid-222",
    )
    impersonate_marker = json.dumps({"sub": "customer@example.com"})

    # Check allowed paths like /api/admin/context, /api/jira/tickets/search, and video watch events
    for path in (
        "/api/admin/context", "/api/jira/tickets/search", "/api/clear-impersonation",
        "/api/admin/impersonation-audit/page-view", "/api/admin/partner-groups/site-names",
        "/api/video-hub/videos/123e4567-e89b-12d3-a456-426614174000/watch",
    ):
        req = _build_request(
            method="POST",
            path=path,
            cookies={
                "user_session": create_session_token("cae@mips.com", ["admin-grp"]),
                "impersonation_session": impersonation_token,
                "impersonate": impersonate_marker,
            },
        )
        call_next = AsyncMock(return_value=Response(status_code=200))
        resp = await middleware.dispatch(req, call_next)
        assert resp.status_code == 200
        assert call_next.called


@pytest.mark.asyncio
async def test_permission_probe_denial_is_not_a_blocked_action():
    middleware = ImpersonationMiddleware(app=MagicMock())
    req = _build_request(
        method="POST", path="/api/admin/context",
        cookies={
            "user_session": create_session_token("cae@mips.com", ["admin-grp"]),
            "impersonation_session": create_session_token(
                "customer@example.com", [], is_impersonating=True,
                impersonation_session_id="probe-session",
            ),
            "impersonate": json.dumps({"sub": "customer@example.com"}),
        },
    )
    with patch("middleware.impersonation._fire_access_denied_audit") as access_audit, \
            patch("middleware.impersonation._fire_write_blocked_audit") as write_audit:
        response = await middleware.dispatch(req, AsyncMock(return_value=Response(status_code=403)))
        assert response.status_code == 403
        access_audit.assert_not_called()
        write_audit.assert_not_called()


@pytest.mark.asyncio
async def test_impersonation_middleware_fires_access_denied_on_downstream_403():
    middleware = ImpersonationMiddleware(app=MagicMock())

    impersonation_token = create_session_token(
        email="customer@example.com",
        groups=["cust-grp"],
        is_impersonating=True,
        impersonation_session_id="sess-uuid-333",
    )
    impersonate_marker = json.dumps({"sub": "customer@example.com"})

    req = _build_request(
        method="GET",
        path="/api/forbidden/resource",
        cookies={
            "user_session": create_session_token("cae@mips.com", ["admin-grp"]),
            "impersonation_session": impersonation_token,
            "impersonate": impersonate_marker,
        },
    )
    call_next = AsyncMock(return_value=Response(status_code=403))

    with patch("middleware.impersonation._fire_access_denied_audit") as mock_audit:
        resp = await middleware.dispatch(req, call_next)
        assert resp.status_code == 403
        assert mock_audit.called
