"""
"What's New" feed endpoints for the logged-in portal user.

The owner of every read/write is the authenticated session's email; no user,
customer or site identifier is accepted from the client.
"""

from typing import Optional

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query

from features.notifications.schemas import MarkNotificationsReadRequest
from features.notifications.services.notification_service import (
    KNOWN_SOURCES,
    STORE_MISCONFIGURED_CODES,
    InvalidCursorError,
    describe_error,
    list_feed,
    mark_all_read,
    mark_read,
    record_visit,
)
from utils.logger import logger
from utils.session import require_session

router = APIRouter(prefix="/notifications")

_LOG_PREFIX = "[notifications.routes]"


def _is_store_unavailable(error: Exception) -> bool:
    """Missing table, denied permission or schema mismatch: reads degrade instead of failing."""
    if isinstance(error, ClientError):
        return error.response.get("Error", {}).get("Code") in STORE_MISCONFIGURED_CODES
    # Raised by the repository when AWS is not configured for this environment
    return isinstance(error, ValueError) and "AWS_REGION" in str(error)


def _require_email(session: dict) -> dict:
    if not (session.get("email") or "").strip():
        raise HTTPException(status_code=401, detail="Authentication required")
    return session


@router.get("")
async def get_notifications(
    limit: int = Query(20, ge=1, le=50),
    cursor: Optional[str] = Query(None, max_length=1024),
    source: Optional[str] = Query(None),
    unread_only: bool = Query(False, alias="unreadOnly"),
    session: dict = Depends(require_session),
):
    session = _require_email(session)
    if source and source not in KNOWN_SOURCES:
        raise HTTPException(status_code=400, detail="Unknown source")
    try:
        feed = await list_feed(session, limit=limit, cursor=cursor, source=source, unread_only=unread_only)
        return {**feed, "available": True}
    except InvalidCursorError:
        raise HTTPException(status_code=400, detail="Invalid cursor")
    except Exception as e:
        if _is_store_unavailable(e):
            logger.warning(f"{_LOG_PREFIX} Notification store unavailable: {describe_error(e)}")
            return {"items": [], "nextCursor": None, "unreadCount": 0, "previousVisitAt": None, "available": False}
        logger.error(f"{_LOG_PREFIX} Failed to list notifications: {describe_error(e)}")
        raise HTTPException(status_code=500, detail="Failed to load updates")


@router.post("/read")
async def post_mark_read(body: MarkNotificationsReadRequest, session: dict = Depends(require_session)):
    session = _require_email(session)
    try:
        return {"updated": await mark_read(session, body.ids)}
    except Exception as e:
        logger.error(f"{_LOG_PREFIX} Failed to mark notifications read: {describe_error(e)}")
        status = 503 if _is_store_unavailable(e) else 500
        raise HTTPException(status_code=status, detail="Failed to update notifications")


@router.post("/read-all")
async def post_mark_all_read(session: dict = Depends(require_session)):
    session = _require_email(session)
    try:
        return {"updated": await mark_all_read(session)}
    except Exception as e:
        logger.error(f"{_LOG_PREFIX} Failed to mark all notifications read: {describe_error(e)}")
        status = 503 if _is_store_unavailable(e) else 500
        raise HTTPException(status_code=status, detail="Failed to update notifications")


@router.post("/visit")
async def post_visit(session: dict = Depends(require_session)):
    """Record the visit; returns when the previous visit started ("since your last visit")."""
    session = _require_email(session)
    try:
        return {"previousVisitAt": await record_visit(session)}
    except Exception as e:
        if _is_store_unavailable(e):
            logger.warning(f"{_LOG_PREFIX} Notification store unavailable: {describe_error(e)}")
            return {"previousVisitAt": None}
        logger.error(f"{_LOG_PREFIX} Failed to record visit: {describe_error(e)}")
        raise HTTPException(status_code=500, detail="Failed to record visit")
