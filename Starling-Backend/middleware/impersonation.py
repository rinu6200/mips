import asyncio
import json
import re
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from utils.logger import logger
from utils.session import decode_session_token
from fastapi.responses import JSONResponse
from config.settings import settings


_VIDEO_WATCH_PATH_RE = re.compile(r"^/api/video-hub/videos/[^/]+/watch$")


class ImpersonationMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        """
        Impersonation middleware.

        If an `impersonation_session` cookie exists along with `impersonate` marker,
        swap the `user_session` cookie in the request scope so all downstream
        routes reading `user_session` (via Cookie(None), request.cookies, or
        validate_user_session) transparently receive the impersonated customer session.

        Additionally:
        - Requires a valid, non-impersonated original session before the swap.
        - Extracts the CAE's real identity BEFORE the swap (from the original
          user_session cookie) and attaches it to request.state.
        - Extracts the impersonation session ID from the impersonation JWT and
          attaches it to request.state.
        - Fires fire-and-forget audit events for PAGE_VIEW and WRITE_BLOCKED.
        """
        impersonation_token = request.cookies.get("impersonation_session")
        impersonate_marker = request.cookies.get("impersonate")

        if (request.method, request.url.path.rstrip("/")) in (
            ("DELETE", "/api/auth/session"),
            ("POST", "/api/clear-impersonation"),
        ):
            return await call_next(request)

        if impersonation_token and impersonate_marker:
            try:
                real_user_session = request.cookies.get("user_session")
                if not real_user_session:
                    raise ValueError("Original session is missing")
                real_data = decode_session_token(real_user_session)
                if real_data.get("isImpersonating"):
                    raise ValueError("Original session cannot be impersonated")
            except ValueError as exc:
                logger.warning(f"Impersonation rejected: {exc}")
                response = JSONResponse(
                    status_code=401,
                    content={"detail": "A valid original session is required for customer view"},
                )
                cookie_domain = None if settings.ENVIRONMENT == "production" else "localhost"
                for key in ("impersonation_session", "impersonate"):
                    response.delete_cookie(key=key, path="/")
                    if cookie_domain:
                        response.delete_cookie(key=key, path="/", domain=cookie_domain)
                return response

            impersonated_email = "unknown"
            try:
                payload = json.loads(impersonate_marker)
                impersonated_email = payload.get("sub", "unknown")
                logger.info(f"Impersonation active for customer {impersonated_email}")
            except Exception:
                pass

            # ----------------------------------------------------------------
            # Extract CAE's real identity BEFORE the swap
            # ----------------------------------------------------------------
            cae_email = real_data.get("email", "unknown")
            cae_name = real_data.get("displayName", "")

            # ----------------------------------------------------------------
            # Extract impersonation session ID from impersonation JWT
            # ----------------------------------------------------------------
            impersonation_session_id = "unknown"
            impersonated_name = ""
            try:
                token_data = decode_session_token(impersonation_token)
                impersonation_session_id = token_data.get("impersonationSessionId", "unknown")
                impersonated_name = token_data.get("displayName", "")
            except Exception:
                pass

            # Attach everything to request.state for downstream use
            request.state.impersonation_token = impersonation_token
            request.state.effective_user_id = impersonated_email
            request.state.cae_email = cae_email
            request.state.cae_name = cae_name
            request.state.impersonation_session_id = impersonation_session_id

            # 1. Update parsed cookies dictionary in request.scope
            if "_cookies" in request.scope:
                request.scope["_cookies"]["user_session"] = impersonation_token
            else:
                request.scope["_cookies"] = {
                    **request.cookies,
                    "user_session": impersonation_token,
                }

            # 2. Update raw Cookie header in request.scope['headers']
            try:
                cookie_headers = []
                for name, val in request.scope.get("headers", []):
                    if name.lower() == b"cookie":
                        cookies_dict = dict(request.scope["_cookies"])
                        cookies_dict["user_session"] = impersonation_token
                        new_cookie_str = "; ".join(f"{k}={v}" for k, v in cookies_dict.items())
                        cookie_headers.append((b"cookie", new_cookie_str.encode("latin1")))
                    else:
                        cookie_headers.append((name, val))
                request.scope["headers"] = cookie_headers
                request.scope.pop("_headers", None)
            except Exception as e:
                logger.warning(f"Failed to update raw cookie header in impersonation middleware: {e}")

            # 3. Block write operations (POST/PUT/PATCH/DELETE) while impersonating a customer
            if request.method in ("POST", "PUT", "PATCH", "DELETE"):
                path = request.url.path.rstrip("/")
                # Allowed read-only POST queries and impersonation management endpoints
                is_allowed_post = request.method == "POST" and (
                    path in (
                        "/api/jira/tickets",
                        "/api/jira/tickets/search",
                        "/api/jira/tickets/search/count",
                        "/api/jira/export-csv",
                        "/api/clear-impersonation",
                        "/api/set-impersonation",
                        "/api/admin/context",
                        "/api/admin/partner-groups/site-names",
                        "/api/admin/impersonation-audit/page-view",
                    )
                    or path.startswith("/api/fno/atlas/entitlement-orders")
                    or path.startswith("/api/features")
                    or path.startswith("/api/feature-flags")
                    or bool(_VIDEO_WATCH_PATH_RE.match(path))
                )
                if not is_allowed_post:
                    logger.warning(
                        f"Blocked write attempt ({request.method} {request.url.path}) "
                        f"by agent impersonating customer {impersonated_email}"
                    )
                    # Fire-and-forget WRITE_BLOCKED audit event
                    _fire_write_blocked_audit(
                        session_id=impersonation_session_id,
                        cae_email=cae_email,
                        cae_name=cae_name,
                        customer_email=impersonated_email,
                        customer_name=impersonated_name,
                        url_path=request.url.path,
                        http_method=request.method,
                        ip_address=_get_ip(request),
                    )
                    return JSONResponse(
                        status_code=403,
                        content={
                            "detail": "Write operations (creating tickets, commenting, uploading/deleting attachments) are not permitted in Customer View mode.",
                            "error": "READ_ONLY_IMPERSONATION",
                        },
                    )

            # 4. Call the actual route
            response = await call_next(request)

            # 5. Log genuine ACCESS_DENIED (403) from backend services if any resource is forbidden
            # (Normal 200 page views are logged cleanly by the frontend route tracker, not here)
            if response.status_code == 403 and request.url.path.rstrip("/") != "/api/admin/context":
                _fire_access_denied_audit(
                    session_id=impersonation_session_id,
                    cae_email=cae_email,
                    cae_name=cae_name,
                    customer_email=impersonated_email,
                    customer_name=impersonated_name,
                    url_path=request.url.path,
                    http_method=request.method,
                    http_status=403,
                    ip_address=_get_ip(request),
                )

            return response

        else:
            request.state.impersonation_token = None
            request.state.effective_user_id = None
            request.state.cae_email = None
            request.state.cae_name = None
            request.state.impersonation_session_id = None

        response = await call_next(request)
        return response


# ---------------------------------------------------------------------------
# Helpers — keep middleware lean by moving audit calls here
# ---------------------------------------------------------------------------

def _get_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client:
        return request.client.host or ""
    return ""


def _fire_access_denied_audit(
    *,
    session_id: str,
    cae_email: str,
    cae_name: str,
    customer_email: str,
    customer_name: str,
    url_path: str,
    http_method: str,
    http_status: int,
    ip_address: str,
) -> None:
    """Log when an impersonated request receives a 403 Access Denied from a backend route."""
    from services.impersonation_audit_service import (
        get_impersonation_audit_service,
        should_skip_path,
        EVENT_ACCESS_DENIED,
    )

    if should_skip_path(url_path):
        return

    try:
        service = get_impersonation_audit_service()
        asyncio.create_task(
            service.log_event(
                event_type=EVENT_ACCESS_DENIED,
                session_id=session_id,
                cae_email=cae_email,
                cae_name=cae_name,
                customer_email=customer_email,
                customer_name=customer_name,
                ip_address=ip_address,
                url_path=url_path,
                http_method=http_method,
                http_status=http_status,
                metadata={"reason": "FORBIDDEN_403"},
            )
        )
    except Exception as exc:
        logger.warning(f"[ImpersonationAudit] ACCESS_DENIED create_task failed: {exc}")


def _fire_write_blocked_audit(
    *,
    session_id: str,
    cae_email: str,
    cae_name: str,
    customer_email: str,
    customer_name: str,
    url_path: str,
    http_method: str,
    ip_address: str,
) -> None:
    """Schedule a WRITE_BLOCKED audit write as a background task."""
    from services.impersonation_audit_service import (
        get_impersonation_audit_service,
        EVENT_WRITE_BLOCKED,
    )

    try:
        service = get_impersonation_audit_service()
        asyncio.create_task(
            service.log_event(
                event_type=EVENT_WRITE_BLOCKED,
                session_id=session_id,
                cae_email=cae_email,
                cae_name=cae_name,
                customer_email=customer_email,
                customer_name=customer_name,
                ip_address=ip_address,
                url_path=url_path,
                http_method=http_method,
                http_status=403,
                metadata={
                    "reason": "READ_ONLY_IMPERSONATION",
                    "blockedAction": f"{http_method} {url_path}",
                },
            )
        )
    except Exception as exc:
        logger.warning(f"[ImpersonationAudit] WRITE_BLOCKED create_task failed: {exc}")
