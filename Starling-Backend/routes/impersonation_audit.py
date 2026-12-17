"""
REST API for the Impersonation Audit Log.

Protected: accessible only to users in the ADMIN group.

Endpoints:
  GET /api/admin/impersonation-audit
      List sessions or events, filtered by CAE email, customer email,
      session ID, event type, and date range.

  GET /api/admin/impersonation-audit/{session_id}
      Full chronological timeline for a single impersonation session.
"""

import json
from typing import Any, Dict, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool
from utils.session import decode_session_token, validate_user_session
from utils.security import get_client_ip
from utils.logger import logger
from config.settings import settings
from services.impersonation_audit_service import (
    get_impersonation_audit_service,
    EVENT_PAGE_VIEW,
)

router = APIRouter()


class ImpersonationPageViewRequest(BaseModel):
    path: str
    title: Optional[str] = None


# Friendly labels for portal routes to make audit logs readable
PAGE_TITLE_MAP = {
    "/": "Home",
    "/dashboard": "Dashboard",
    "/tickets": "Support Tickets",
    "/knowledge-base": "Knowledge Base",
    "/download-hub": "Download Hub",
    "/products": "Products",
    "/activity": "Activity",
    "/account-settings": "Account Settings",
    "/customerportal": "Customer Portal",
    "/request-access": "Request Access",
}


def _resolve_page_title(path: str, client_title: Optional[str]) -> str:
    clean_path = path.rstrip("/") or "/"
    if clean_path in PAGE_TITLE_MAP:
        return PAGE_TITLE_MAP[clean_path]
    if clean_path.startswith("/tickets/"):
        ticket_id = clean_path.split("/")[-1]
        return f"Ticket Details ({ticket_id})"
    if clean_path.startswith("/knowledge-base/"):
        return "Knowledge Base Article"
    if client_title and not client_title.startswith("http"):
        return client_title
    return clean_path


async def _require_admin(request: Request) -> Dict[str, Any]:
    """
    Dependency: validates admin role using the codebase-standard get_admin_context.
    Supports Super Admins, Group Admins, and CAEs.
    """
    from routes.admin import get_admin_context
    return await get_admin_context(request)


@router.post("/impersonation-audit/page-view")
async def record_page_view(request: Request, body: ImpersonationPageViewRequest):
    """
    Record a single, human-readable page navigation from the frontend.

    Called by the ImpersonationBanner when the user navigates between portal
    routes (e.g. /tickets -> /knowledge-base), eliminating noisy background API calls.
    """
    session_id = getattr(request.state, "impersonation_session_id", None)
    if not session_id or session_id == "unknown":
        # Check cookie directly as fallback
        token = request.cookies.get("impersonation_session")
        if token:
            try:
                data = decode_session_token(token)
                session_id = data.get("impersonationSessionId")
            except Exception:
                pass

    if not session_id or session_id == "unknown":
        return {"status": "ignored", "reason": "No active impersonation session"}

    cae_email = getattr(request.state, "cae_email", None)
    cae_name = getattr(request.state, "cae_name", "") or ""
    customer_email = getattr(request.state, "effective_user_id", None) or "unknown"

    # Fallback to cookies if not in request.state
    if not cae_email:
        real_user_session = request.cookies.get("user_session")
        if real_user_session:
            try:
                real_data = decode_session_token(real_user_session)
                cae_email = real_data.get("email", "unknown")
                cae_name = real_data.get("displayName", "")
            except Exception:
                pass

    page_title = _resolve_page_title(body.path, body.title)
    service = get_impersonation_audit_service()

    import asyncio
    asyncio.create_task(
        service.log_event(
            event_type=EVENT_PAGE_VIEW,
            session_id=session_id,
            cae_email=cae_email or "unknown",
            cae_name=cae_name,
            customer_email=customer_email,
            customer_name="",
            ip_address=get_client_ip(request),
            url_path=body.path,
            http_method="VIEW",
            http_status=200,
            metadata={"pageTitle": page_title},
        )
    )

    return {"status": "recorded", "pageTitle": page_title}


@router.get("/impersonation-audit")
async def list_impersonation_audit(
    request: Request,
    _session: Dict = Depends(_require_admin),
    cae_email: Optional[str] = Query(None, description="Filter by CAE/Admin email"),
    customer_email: Optional[str] = Query(None, description="Filter by impersonated customer email"),
    partial_match: bool = Query(False, description="Match email substrings, case-insensitively"),
    sessions_only: bool = Query(False, description="Page newest sessions with complete summaries, not individual events"),
    session_id: Optional[str] = Query(None, description="Fetch the full timeline of a specific session"),
    event_type: Optional[str] = Query(None, description="Filter by event type (SESSION_START, PAGE_VIEW, WRITE_BLOCKED, ...)"),
    from_date: Optional[str] = Query(None, description="ISO 8601 start date (inclusive)"),
    to_date: Optional[str] = Query(None, description="ISO 8601 end date (inclusive)"),
    limit: int = Query(50, ge=1, le=200, description="Page size"),
    next_key: Optional[str] = Query(None, description="DynamoDB pagination cursor (JSON-encoded)"),
):
    """
    List impersonation audit events with optional filters.

    Option C Scoping:
      - Super Admins can search across all CAEs.
      - Group Admins / CAEs can only view their own impersonation sessions.
    """
    service = get_impersonation_audit_service()
    is_super_admin = _session.get("role") == "super_admin"

    # Option C Scoping: non-super-admins are strictly scoped to their own email
    effective_cae_email = cae_email
    if not is_super_admin:
        effective_cae_email = _session.get("mail")
        if not effective_cae_email or not effective_cae_email.strip():
            raise HTTPException(status_code=403, detail="Cannot resolve caller email for audit access")

    # Decode pagination cursor
    decoded_next_key = None
    if next_key:
        try:
            decoded_next_key = json.loads(next_key)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid next_key cursor format")

    try:
        # If a session_id is given, return the full timeline for that session
        if session_id:
            items, last_key = service.get_session_timeline(
                session_id=session_id,
                limit=limit,
                next_key=decoded_next_key,
            )
            # Enforce Option C scoping on specific session
            if not is_super_admin and items:
                session_cae = items[0].get("caeEmail", "").lower()
                if session_cae and session_cae != (_session.get("mail") or "").lower():
                    raise HTTPException(status_code=403, detail="Access denied: You can only view your own impersonation sessions")
        else:
            list_records = service.list_session_summaries if sessions_only else service.list_sessions
            items, last_key = await run_in_threadpool(
                list_records,
                cae_email=effective_cae_email if not (is_super_admin and partial_match) else None,
                customer_email=customer_email if not partial_match else None,
                cae_email_search=cae_email if is_super_admin and partial_match else None,
                customer_email_search=customer_email if partial_match else None,
                event_type=event_type,
                from_date=from_date,
                to_date=to_date,
                limit=limit,
                next_key=decoded_next_key,
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"[ImpersonationAudit] Query failed: {exc}")
        raise HTTPException(status_code=500, detail="Failed to query impersonation audit log")

    return {
        "items": items,
        "nextKey": json.dumps(last_key) if last_key else None,
        "count": len(items),
        "isSuperAdmin": is_super_admin,
        "callerEmail": _session.get("mail"),
    }


@router.get("/impersonation-audit/{session_id}")
async def get_session_timeline(
    session_id: str,
    request: Request,
    _session: Dict = Depends(_require_admin),
    limit: int = Query(200, ge=1, le=500),
    next_key: Optional[str] = Query(None),
):
    """
    Return every audit event for a single impersonation session in
    chronological order (SESSION_START → PAGE_VIEWs → SESSION_END).

    Option C Scoping: non-super-admins can only view timelines of their own sessions.
    """
    service = get_impersonation_audit_service()
    is_super_admin = _session.get("role") == "super_admin"

    decoded_next_key = None
    if next_key:
        try:
            decoded_next_key = json.loads(next_key)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid next_key cursor format")

    try:
        items, last_key = service.get_session_timeline(
            session_id=session_id,
            limit=limit,
            next_key=decoded_next_key,
        )
        if not is_super_admin and items:
            session_cae = items[0].get("caeEmail", "").lower()
            if session_cae and session_cae != (_session.get("mail") or "").lower():
                raise HTTPException(status_code=403, detail="Access denied: You can only view your own impersonation timelines")
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"[ImpersonationAudit] get_session_timeline failed: {exc}")
        raise HTTPException(status_code=500, detail="Failed to fetch session timeline")

    return {
        "sessionId": session_id,
        "items": items,
        "nextKey": json.dumps(last_key) if last_key else None,
        "count": len(items),
    }
