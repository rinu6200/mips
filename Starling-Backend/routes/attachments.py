from fastapi import APIRouter, HTTPException, Cookie, Body, Header, Query, Request
from fastapi.responses import RedirectResponse
from urllib.parse import quote, urlparse, parse_qs
from typing import List, Dict, Any, Optional, Literal, Tuple
from datetime import datetime, timezone
from pydantic import BaseModel, Field
from utils.s3_client import s3_client
from utils.session import get_user_session_data
from utils.logger import logger
from utils.jira_client import get_jira_client
from config.settings import settings
from config.constants import (
    ATTACHMENT_VIEWED,
    ATTACHMENT_DOWNLOADED,
    ATTACHMENTS_DOWNLOADED_ALL,
    RESTRICTED_LABEL,
    RESTRICTED_ORG_AGENT_GROUP,
)
from features.jira.helpers.helper import _resolve_account_info, _is_gtc_user
from routes.jira import (
    _comment_is_internal_from_jira,
    _collect_media_attrs_by_id,
    _get_site_ids_from_entra,
)
import asyncio
import re
import uuid
import os
import time
from collections import OrderedDict

router = APIRouter(prefix="/jira/attachments")

# Cache verified ticket access decisions for 5 minutes (300s) to avoid rate-limiting Jira/Entra
# during multipart chunk uploads. Key: (norm_email, norm_ticket_key, groups_tuple), Value: expiration_timestamp
_TICKET_ACCESS_CACHE: OrderedDict[Tuple[str, str, Tuple[str, ...]], float] = OrderedDict()
_TICKET_ACCESS_CACHE_TTL = 300
_TICKET_ACCESS_CACHE_MAX_SIZE = 5000


def clear_ticket_access_cache() -> None:
    """Clear ticket access cache (used primarily by test suites)."""
    _TICKET_ACCESS_CACHE.clear()


def _cache_ticket_access(cache_key: Tuple[str, str, Tuple[str, ...]], now: float) -> None:
    """Store ticket access decision with TTL and bounded LRU eviction."""
    _TICKET_ACCESS_CACHE[cache_key] = now + _TICKET_ACCESS_CACHE_TTL
    _TICKET_ACCESS_CACHE.move_to_end(cache_key)
    if len(_TICKET_ACCESS_CACHE) > _TICKET_ACCESS_CACHE_MAX_SIZE:
        expired_keys = [k for k, exp in _TICKET_ACCESS_CACHE.items() if now >= exp]
        for k in expired_keys:
            _TICKET_ACCESS_CACHE.pop(k, None)
        while len(_TICKET_ACCESS_CACHE) > _TICKET_ACCESS_CACHE_MAX_SIZE:
            _TICKET_ACCESS_CACHE.popitem(last=False)


def _sanitize_attachment_filename(raw_name: Optional[str]) -> str:
    """
    Normalize attachment filenames consistently across initiate and complete:
    strip path components, control/newline characters, and Jira Wikitext delimiters.
    """
    name = os.path.basename((raw_name or "").replace("\\", "/"))
    name = re.sub(r"[\r\n\x00-\x1f\x7f]", "", name).strip()
    name = name.replace("[[", "_").replace("]]", "_").replace("|", "_").strip()
    return name

_S3_COMMENT_ID_PATTERN = re.compile(r"^s3-(\d+)-")


def parse_attachment_id(attachment_id: str) -> Dict[str, Any]:
    """
    Classify an attachment_id into the storage mechanism it refers to:
      - {"kind": "s3_prop"}                     hidden s3_attachments issue property (including GTC items)
      - {"kind": "s3_comment", "comment_id": X}  S3 file referenced via a Jira comment
      - {"kind": "jira"}                         standard Jira attachment (real Jira attachment id)
      - {"kind": "invalid"}                      an "s3-" id that doesn't match the expected shape
    """
    if attachment_id.startswith("s3-prop-") or attachment_id.startswith("gtc-"):
        return {"kind": "s3_prop"}
    if attachment_id.startswith("s3-"):
        match = _S3_COMMENT_ID_PATTERN.match(attachment_id)
        if not match:
            return {"kind": "invalid"}
        return {"kind": "s3_comment", "comment_id": match.group(1)}
    return {"kind": "jira"}


def _strip_s3_marker_from_body(body: Any, filename: str) -> "tuple[Any, bool]":
    """
    Remove the [[S3_ATTACHMENT|filename|url]] marker for `filename` from a Jira
    comment body (legacy plain-string or ADF doc), leaving any other text in
    the comment untouched. The comment itself is never deleted, even if this
    leaves it with no visible text left.

    Returns (new_body, whether a marker was found and removed).
    """
    marker_re = re.compile(r"\[\[S3_ATTACHMENT\|" + re.escape(filename) + r"\|[^\]]*\]\]")

    if isinstance(body, str):
        new_body = marker_re.sub("", body).strip()
        return new_body, new_body != body.strip()

    if not (isinstance(body, dict) and body.get("type") == "doc"):
        return body, False

    found = False
    new_content = []
    for node in body.get("content", []) or []:
        if isinstance(node, dict) and node.get("type") == "paragraph":
            new_para_content = []
            for text_node in node.get("content", []) or []:
                if isinstance(text_node, dict) and text_node.get("type") == "text":
                    original = text_node.get("text", "")
                    stripped = marker_re.sub("", original).strip()
                    if stripped != original.strip():
                        found = True
                    if stripped:
                        new_para_content.append({**text_node, "text": stripped})
                else:
                    new_para_content.append(text_node)
            if new_para_content:
                new_content.append({**node, "content": new_para_content})
        else:
            new_content.append(node)

    if not new_content:
        # Jira requires a non-empty content array on a doc node.
        new_content = [{"type": "paragraph", "content": []}]
    return {**body, "content": new_content}, found


def _strip_media_node_from_body(body: Any, media_id: str) -> "tuple[Any, bool]":
    """
    Remove a media reference (a `media` node, or the `mediaSingle` wrapping it)
    matching `media_id` from an ADF comment body, leaving everything else in
    the comment intact. The comment itself is never deleted.

    Returns (new_body, whether a match was found and removed).
    """
    if not (isinstance(body, dict) and body.get("type") == "doc"):
        return body, False

    target = str(media_id).lower()
    found = False

    def matches(node: dict) -> bool:
        return str((node.get("attrs") or {}).get("id", "")).lower() == target

    def clean(nodes: list) -> list:
        nonlocal found
        cleaned = []
        for node in nodes:
            if not isinstance(node, dict):
                cleaned.append(node)
                continue

            if node.get("type") == "media" and matches(node):
                found = True
                continue

            if node.get("type") == "mediaSingle":
                media_child = next(
                    (c for c in node.get("content", []) or [] if isinstance(c, dict) and c.get("type") == "media"),
                    None,
                )
                if media_child and matches(media_child):
                    found = True
                    continue

            if isinstance(node.get("content"), list):
                node = {**node, "content": clean(node["content"])}
            cleaned.append(node)
        return cleaned

    new_content = clean(body.get("content", []) or [])
    if not new_content:
        new_content = [{"type": "paragraph", "content": []}]
    return {**body, "content": new_content}, found


async def _delete_s3_comment_reference(
    jira_client: Any, ticket_key: str, comment_id: str, filename: str
) -> Dict[str, Any]:
    """
    Remove an S3 attachment's [[S3_ATTACHMENT|...]] marker from the comment
    that referenced it. Edits the comment; never deletes it.
    """
    comment_result = await jira_client.get_issue_comment(ticket_key, comment_id)
    if not comment_result.get("success"):
        status_code = comment_result.get("status_code")
        if status_code == 404:
            return {"success": True, "message": "Attachment reference already removed"}
        if status_code == 401:
            raise HTTPException(status_code=401, detail="Not authorized with Jira to look up this comment")
        if status_code == 403:
            raise HTTPException(status_code=403, detail="Jira denied permission to look up this comment")
        raise HTTPException(status_code=502, detail=comment_result.get("error", "Failed to look up comment"))

    comment_data = comment_result.get("data") or {}
    new_body, found = _strip_s3_marker_from_body(comment_data.get("body"), filename)
    if not found:
        return {"success": True, "message": "Attachment reference already removed"}

    is_public = not _comment_is_internal_from_jira(comment_data)
    update_result = await jira_client.update_platform_comment(ticket_key, comment_id, new_body, public=is_public)
    if not update_result.get("success"):
        status_code = update_result.get("status_code")
        if status_code == 401:
            raise HTTPException(status_code=401, detail="Not authorized with Jira to update this comment")
        if status_code == 403:
            raise HTTPException(status_code=403, detail="Jira denied permission to update this comment")
        raise HTTPException(status_code=502, detail=update_result.get("error", "Failed to update comment in JIRA"))

    return {"success": True, "message": "S3 attachment reference removed from comment"}


async def _delete_comment_referenced_jira_attachment(
    jira_client: Any, ticket_key: str, attachment_id: str, media_id: str
) -> Dict[str, Any]:
    """
    Remove a native Jira attachment embedded in one or more comments (a pasted
    inline image, or a file attached to a reply). Strips the media reference
    from every comment that embeds it - editing, never deleting, those
    comments - then deletes the attachment itself only if it's no longer
    referenced anywhere else on the ticket (another comment, or the
    description).
    """
    ticket_details = await jira_client.get_ticket_full_details(ticket_key)
    if not ticket_details:
        raise HTTPException(status_code=404, detail="Ticket not found")

    target = str(media_id).lower()
    edited_comment_ids: set[str] = set()

    for comment in ticket_details.get("comments", []):
        comment_id = str(comment.get("id") or "")
        body = comment.get("body")
        if not comment_id or target not in _collect_media_attrs_by_id(body if isinstance(body, dict) else {}):
            continue

        new_body, found = _strip_media_node_from_body(body, media_id)
        if not found:
            continue

        is_public = not comment.get("isInternal", False)
        update_result = await jira_client.update_platform_comment(ticket_key, comment_id, new_body, public=is_public)
        if not update_result.get("success"):
            status_code = update_result.get("status_code")
            if status_code == 401:
                raise HTTPException(status_code=401, detail="Not authorized with Jira to update this comment")
            if status_code == 403:
                raise HTTPException(status_code=403, detail="Jira denied permission to update this comment")
            raise HTTPException(status_code=502, detail=update_result.get("error", "Failed to update comment in JIRA"))

        edited_comment_ids.add(comment_id)

    # Safety check: don't delete the attachment if it's still referenced
    # anywhere else on the ticket (the description, or a comment left untouched
    # above because it turned out not to actually embed this media id).
    refreshed = await jira_client.get_ticket_full_details(ticket_key)
    still_referenced = target in _collect_media_attrs_by_id(refreshed.get("description") or {})
    if not still_referenced:
        for comment in refreshed.get("comments", []):
            comment_id = str(comment.get("id") or "")
            if comment_id in edited_comment_ids:
                continue
            body = comment.get("body")
            if target in _collect_media_attrs_by_id(body if isinstance(body, dict) else {}):
                still_referenced = True
                break

    if still_referenced:
        return {
            "success": True,
            "message": "Attachment reference removed; file kept as it's still used elsewhere on the ticket",
        }

    delete_res = await jira_client.delete_attachment(attachment_id)
    if not delete_res.get("success"):
        status_code = delete_res.get("status_code")
        if status_code == 401:
            raise HTTPException(status_code=401, detail="Not authorized with Jira to delete this attachment")
        if status_code == 403:
            raise HTTPException(status_code=403, detail="Jira denied permission to delete this attachment")
        raise HTTPException(status_code=502, detail=delete_res.get("error", "Failed to delete attachment from JIRA"))

    return {"success": True, "message": "Attachment removed from comment and deleted"}


def _extract_object_key(attachment_url: Optional[str]) -> Optional[str]:
    """Pull the S3 objectKey out of an /s3/download?objectKey=... URL, if present."""
    if not attachment_url:
        return None
    try:
        values = parse_qs(urlparse(attachment_url).query).get("objectKey")
        return values[0] if values else None
    except Exception:
        return None


def _is_gtc_object_key(object_key: Optional[str]) -> bool:
    """
    Check if an S3 object key represents a GTC attachment path (e.g. {ticketKey}/gtc/{uuid}/{filename}).
    Uses path segment checks rather than simple substring matching to avoid false positives.
    """
    if not object_key:
        return False
    parts = object_key.strip("/").split("/")
    return len(parts) >= 2 and parts[1].lower() == "gtc"


def _s3_prop_item_object_key(item: Dict[str, Any]) -> Optional[str]:
    """
    Resolve an s3_attachments property entry's object key. Newer entries store it
    directly as "objectKey"; older entries (uploaded before that field was added)
    only have it embedded in their "url" — the URL has always encoded it as
    ?objectKey=..., so extract it from there for those records too.
    """
    return item.get("objectKey") or _extract_object_key(item.get("url"))


async def _log_attachment_deletion(ticket_key: str, session_data: dict, filename: str, is_gtc: bool = False) -> None:
    """
    Record a deletion in the ActivityLogger audit trail. Uses a field name that isn't
    handled by the email-notification matrix in ActivityLogger.send_email_notification
    (unlike "file", used for uploads), so this doesn't trigger a misleading
    "file uploaded" email to the ticket's reporter/watchers.
    For GTC attachments, action is GTC_FILE_DELETE and notification emails are skipped.
    """
    try:
        from services.activity_logger import ActivityLogger
        activity_logger = ActivityLogger()
        action = "GTC_FILE_DELETE" if is_gtc else "FILE_DELETE"
        summary = (
            f"GTC View Only file {filename} deleted by {session_data.get('displayName', 'User')}"
            if is_gtc
            else f"Attachment {filename} deleted by {session_data.get('displayName', 'User')}"
        )
        await activity_logger.log(
            ticket_id=ticket_key,
            session_data=session_data,
            action=action,
            skip_email=True,
            metadata=[{
                "field": "attachment_deleted",
                "is_gtc": is_gtc,
                "issue_key": ticket_key,
                "filename": filename,
                "summary": summary
            }]
        )
    except Exception as activity_err:
        logger.error(f"Error logging attachment deletion activity for {filename} on {ticket_key}: {activity_err}")

class InitiateMultipartRequest(BaseModel):
    filename: str
    contentType: str
    ticketKey: str # Required Jira ticket key (e.g. UN-1234 or PROJ-10)
    is_gtc: Optional[bool] = False

class PartETag(BaseModel):
    PartNumber: int
    ETag: str

class CompleteMultipartRequest(BaseModel):
    ticketKey: str
    uploadId: str
    objectKey: str
    parts: List[PartETag]
    filename: str
    skip_comment: Optional[bool] = False
    is_creation: Optional[bool] = False
    is_attachments_tab: Optional[bool] = False
    is_gtc: Optional[bool] = False

class PresignedPartRequest(BaseModel):
    uploadId: str
    objectKey: str
    partNumber: int

class MultipartLogErrorRequest(BaseModel):
    ticketKey: Optional[str] = Field(None, max_length=50)
    filename: Optional[str] = Field(None, max_length=255)
    error: Optional[str] = Field(None, max_length=1000)
    phase: Optional[str] = Field(None, max_length=50)
    partNumber: Optional[int] = None

class AttachmentLogRequest(BaseModel):
    ticket_id: str
    filename: str
    attachment_id: Optional[str] = None
    event: Literal[ATTACHMENT_VIEWED, ATTACHMENT_DOWNLOADED, ATTACHMENTS_DOWNLOADED_ALL]
    is_gtc: Optional[bool] = False

class AttachmentLogUpdateRequest(BaseModel):
    ticket_id: str
    original_timestamp: str

@router.post("/log-event")
async def log_attachment_event(
    request: AttachmentLogRequest,
    user_session: Optional[str] = Cookie(None)
):
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    try:
        from services.activity_logger import ActivityLogger
        activity_logger = ActivityLogger()
        jira_client = get_jira_client()

        # Check if this is a GTC attachment
        is_gtc = bool(request.is_gtc or (request.attachment_id and request.attachment_id.startswith("gtc-")))
        if not is_gtc:
            try:
                prop_res = await jira_client.get_issue_property(request.ticket_id, "s3_attachments")
                if prop_res and isinstance(prop_res.get("value"), list):
                    for item in prop_res.get("value", []):
                        if (item.get("name") or "").lower().strip() == request.filename.lower().strip() and (item.get("isGtc") or _is_gtc_object_key(item.get("objectKey"))):
                            is_gtc = True
                            break
            except Exception as prop_err:
                logger.debug(f"Failed to check s3_attachments property for {request.ticket_id}: {prop_err}")

        if is_gtc:
            if request.event == ATTACHMENT_VIEWED:
                action = "GTC_FILE_VIEW"
            elif request.event == ATTACHMENT_DOWNLOADED:
                action = "GTC_FILE_DOWNLOAD"
            elif request.event == ATTACHMENTS_DOWNLOADED_ALL:
                action = "GTC_ATTACHMENTS_DOWNLOADED_ALL"
            else:
                action = f"GTC_{request.event}"
        else:
            action = request.event

        if request.event == ATTACHMENTS_DOWNLOADED_ALL:
            summary = f"All attachments ({request.filename}) downloaded by {session_data.get('displayName', 'User')}"
        elif is_gtc:
            action_verb = "viewed" if request.event == ATTACHMENT_VIEWED else "downloaded"
            summary = f"GTC View Only file {request.filename} {action_verb} by {session_data.get('displayName', 'User')}"
        else:
            action_verb = "viewed" if request.event == ATTACHMENT_VIEWED else "downloaded"
            summary = f"Attachment '{request.filename}' {action_verb} by {session_data.get('displayName', 'User')}"

        result = await activity_logger.log(
            ticket_id=request.ticket_id,
            session_data=session_data,
            action=action,
            skip_email=True,
            metadata=[{
                "field": "attachment_event",
                "attachment_id": request.attachment_id or "",
                "filename": request.filename,
                "is_gtc": is_gtc,
                "summary": summary
            }]
        )
        return {"activity_id": result["activity_id"], "timestamp": result["timestamp"]}
    except Exception as e:
        logger.error(f"Error logging attachment event: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")

@router.patch("/log-event")
async def update_attachment_log_event(
    request: AttachmentLogUpdateRequest,
    user_session: Optional[str] = Cookie(None)
):
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    try:
        now = datetime.now(timezone.utc).isoformat()
        from services.activity_logger import ActivityLogger
        activity_logger = ActivityLogger()
        activity_logger.table.update_item(
            Key={"ticket_id": request.ticket_id, "timestamp": request.original_timestamp},
            UpdateExpression="SET last_seen_at = :t",
            ExpressionAttributeValues={":t": now}
        )
        return {"updated": True, "last_seen_at": now}
    except Exception as e:
        logger.error(f"Error updating attachment log event: {e}")
        raise HTTPException(status_code=500, detail="Internal server error")

def validate_and_parse_object_key(
    object_key: Optional[str],
    expected_ticket_key: Optional[str] = None,
) -> tuple[str, bool]:
    """
    Validates, normalizes, and strictly enforces the accepted S3 object key format.
    Accepts:
      - {ticketKey}/{uuid}/{filename}        (Standard multipart: 3 segments)
      - {ticketKey}/gtc/{uuid}/{filename}    (GTC multipart: 4 segments)
      - {ticketKey}/{filename}               (Legacy single-part: 2 segments)
      - {ticketKey}/gtc/{filename}           (Legacy GTC: 3 segments)

    Rejects:
      - Empty path segments (e.g. from '//' as in 'PROJ-10//filename.pdf')
      - Path traversal ('..' or backslashes)
      - Malformed or temp ticket keys (must match ^[A-Za-z0-9]+-\\d+$)
      - Arbitrary nested subdirectories (e.g. 'PROJ-10/other/secret.pdf')
      - Ticket key mismatch if expected_ticket_key is provided

    Returns (ticket_key, is_gtc)
    """
    if not object_key or not isinstance(object_key, str):
        raise HTTPException(status_code=400, detail="Missing or invalid objectKey")

    clean_key = object_key.strip("/")
    parts = clean_key.split("/")

    # Reject empty segments (e.g. from '//'), traversal, or backslashes
    if any(not p or p == ".." or "\\" in p for p in parts):
        logger.warning(f"[object_key_validation] Rejected invalid path structure: {object_key}")
        raise HTTPException(status_code=400, detail="Invalid objectKey path structure")

    ticket_key = parts[0]

    if not re.match(r"^[A-Za-z0-9]+-\d+$", ticket_key):
        logger.warning(f"[object_key_validation] Invalid ticket key format in objectKey: {ticket_key}")
        raise HTTPException(status_code=400, detail="Invalid ticket key format in objectKey")

    if expected_ticket_key and ticket_key != expected_ticket_key:
        logger.warning(f"[object_key_validation] Mismatched ticket '{ticket_key}' vs expected '{expected_ticket_key}'")
        raise HTTPException(status_code=400, detail=f"objectKey ticket '{ticket_key}' does not match expected ticket '{expected_ticket_key}'")

    # Format 1: GTC {ticketKey}/gtc/{uuid}/{filename} (4 segments) or legacy {ticketKey}/gtc/{filename} (3 segments)
    if len(parts) >= 2 and parts[1].lower() == "gtc":
        if len(parts) not in (3, 4):
            logger.warning(f"[object_key_validation] Invalid GTC segment count ({len(parts)}): {object_key}")
            raise HTTPException(status_code=400, detail="Invalid GTC objectKey format. Expected {ticketKey}/gtc/{uuid}/{filename}")
        return ticket_key, True

    # Format 2: Standard {ticketKey}/{uuid}/{filename} (3 segments) or legacy {ticketKey}/{filename} (2 segments)
    if len(parts) not in (2, 3):
        logger.warning(f"[object_key_validation] Invalid standard segment count ({len(parts)}): {object_key}")
        raise HTTPException(status_code=400, detail="Invalid objectKey format. Expected {ticketKey}/{uuid}/{filename}")

    return ticket_key, False


def _verify_gtc_access(session_data: Dict[str, Any]) -> None:
    """Verify that the authenticated user is an authorized Trade Compliance (GTC) member."""
    user_email = session_data.get("email")
    if not _is_gtc_user(user_email):
        logger.warning(f"[gtc_access] User {user_email} denied access to GTC attachment")
        raise HTTPException(status_code=403, detail="Only Trade Compliance (GTC) users can access GTC attachments")


async def verify_user_ticket_access(ticket_key: str, session_data: Dict[str, Any]) -> None:
    """
    Security check (S6): Validate that the authenticated user has permission
    to upload to or download from the specified ticket.
    - Requires a valid Jira ticket key (e.g. UN-1234 or PROJ-10).
    - Fail closed (400) if ticket_key is missing or malformed.
    - Fail closed (503) if Jira client is unavailable.
    - Internal agents ('atlassian', 'readonlyagent') have cross-organization access,
      except when the ticket is marked with RESTRICTED_LABEL (requires RESTRICTED_ORG_AGENT_GROUP).
    - External customers must be the reporter, a watcher, match the site ID, or belong
      to an organization associated with the ticket.
    """
    # Strict format check: must look like a valid Jira ticket key (e.g. UN-1234 or PROJ-10)
    # Fail closed on missing, temp, or malformed keys
    if not ticket_key or not re.match(r"^[A-Za-z0-9]+-\d+$", str(ticket_key)):
        logger.warning(f"[ticket_access] Invalid or malformed ticket key rejected: {ticket_key}")
        raise HTTPException(status_code=400, detail="Invalid ticket key format")

    norm_email = (session_data.get("email") or "").strip().lower()
    norm_ticket = str(ticket_key).strip().upper()
    groups_tuple = tuple(sorted(str(g) for g in (session_data.get("groups", []) or [])))
    cache_key = (norm_email, norm_ticket, groups_tuple)
    now = time.time()
    if cache_key in _TICKET_ACCESS_CACHE:
        if now < _TICKET_ACCESS_CACHE[cache_key]:
            _TICKET_ACCESS_CACHE.move_to_end(cache_key)
            return
        _TICKET_ACCESS_CACHE.pop(cache_key, None)

    jira_client = get_jira_client()
    if not jira_client:
        logger.error("[ticket_access] Jira client unavailable during authorization check")
        raise HTTPException(status_code=503, detail="Authorization service unavailable")

    user_email = session_data.get("email")
    account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

    try:
        ticket = await jira_client.get_ticket_full_details(ticket_key)
    except Exception as e:
        logger.error(f"[ticket_access] Error fetching ticket {ticket_key}: {e}")
        ticket = None

    if not ticket:
        logger.warning(f"[ticket_access] Ticket not found: {ticket_key} for {user_email}")
        raise HTTPException(status_code=404, detail="Ticket not found")

    ticket_labels = ticket.get("labels", [])

    # Internal agent access: full cross-org visibility, subject to RESTRICTED_LABEL
    if account_type in ("atlassian", "readonlyagent"):
        if RESTRICTED_LABEL in ticket_labels:
            user_groups = session_data.get("groups", [])
            if RESTRICTED_ORG_AGENT_GROUP not in user_groups:
                logger.warning(
                    f"Agent {user_email} attempted to access restricted ticket {ticket_key} "
                    f"without required group {RESTRICTED_ORG_AGENT_GROUP}"
                )
                raise HTTPException(status_code=404, detail="Ticket not found")
        _cache_ticket_access(cache_key, now)
        return

    # External customer access check
    reporter_account_id = ticket.get("reporterAccountId")
    watcher_ids = [w.get("accountId") for w in ticket.get("watchers", []) if isinstance(w, dict) and w.get("accountId")]

    is_reporter = bool(account_id and account_id == reporter_account_id)
    is_watcher = bool(account_id and account_id in watcher_ids)

    is_site_id_match = False
    ticket_site_id_str = ticket.get("siteId")
    if ticket_site_id_str and user_email:
        ticket_sids = [s.strip().lower() for s in str(ticket_site_id_str).split(",") if s.strip()]
        try:
            user_sids = await _get_site_ids_from_entra(user_email)
            if any(sid in user_sids for sid in ticket_sids):
                is_site_id_match = True
        except Exception as entra_err:
            logger.debug(f"[ticket_access] Entra site id check failed: {entra_err}")

    is_org_match = False
    try:
        user_orgs_resp = await jira_client.get_user_organizations(account_id) if account_id else {}
        allowed_org_names = set(
            org.get("name").strip() for org in user_orgs_resp.get("values", [])
            if isinstance(org, dict) and org.get("name") and org.get("name").strip()
        )
        ticket_orgs = set(
            org.get("name").strip() for org in ticket.get("organizations", [])
            if isinstance(org, dict) and org.get("name") and org.get("name").strip()
        )
        if ticket_orgs and allowed_org_names and ticket_orgs.intersection(allowed_org_names):
            is_org_match = True
    except Exception as org_err:
        logger.debug(f"[ticket_access] User organizations check failed: {org_err}")

    if not (is_reporter or is_watcher or is_site_id_match or is_org_match):
        logger.warning(
            f"Customer {user_email} denied access to ticket {ticket_key} "
            f"(reporter={reporter_account_id}, watchers={watcher_ids})"
        )
        raise HTTPException(status_code=404, detail="Ticket not found")

    _cache_ticket_access(cache_key, now)


@router.post("/multipart/initiate")
async def initiate_multipart_upload(
    request: InitiateMultipartRequest,
    user_session: Optional[str] = Cookie(None)
):
    """Initiate a multipart upload to S3"""
    try:
        # 1. Auth check
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        
        # Security check (S6): verify access to ticket and GTC role if applicable
        await verify_user_ticket_access(request.ticketKey, session_data)
        if request.is_gtc:
            _verify_gtc_access(session_data)

        # 2. Sanitize and validate filename
        safe_filename = _sanitize_attachment_filename(request.filename)
        if not safe_filename or safe_filename in (".", ".."):
            raise HTTPException(status_code=400, detail="Invalid filename")
        if not s3_client.is_allowed_file(safe_filename):
            raise HTTPException(status_code=400, detail=f"File type not allowed for: {safe_filename}")
            
        # 3. Generate unique object key
        # Format: {ticketKey}/{short-uuid}/{filename}  e.g. UN-155/7d6b011d/sample.txt
        # If GTC: {ticketKey}/gtc/{short-uuid}/{filename}
        short_id = str(uuid.uuid4())[:8]
        if request.is_gtc:
            object_key = f"{request.ticketKey}/gtc/{short_id}/{safe_filename}"
        else:
            object_key = f"{request.ticketKey}/{short_id}/{safe_filename}"
        
        # 4. Initiate upload
        upload_id = s3_client.initiate_multipart_upload(object_key, request.contentType)
        
        if not upload_id:
            raise HTTPException(status_code=500, detail="Failed to initiate upload with S3")
            
        logger.info(f"[S3 INIT] Initiated upload for {request.filename}. Target S3 Path: {object_key}")
        return {
            "success": True,
            "uploadId": upload_id,
            "objectKey": object_key
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error initiating multipart upload: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@router.post("/multipart/presigned-url")
async def get_presigned_part_url(
    request: PresignedPartRequest,
    user_session: Optional[str] = Cookie(None)
):
    """Generate a presigned URL for a specific part"""
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")

        ticket_key, is_gtc = validate_and_parse_object_key(request.objectKey)
        await verify_user_ticket_access(ticket_key, session_data)
        if is_gtc:
            _verify_gtc_access(session_data)
        
        url = s3_client.generate_presigned_part_url(
            request.objectKey, request.uploadId, request.partNumber
        )
        
        if not url:
            raise HTTPException(status_code=500, detail="Failed to generate presigned URL")
            
        return {"success": True, "url": url}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error generating part URL: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@router.get("/s3/download")
async def download_s3_attachment(
    request: Request,
    objectKey: str,
    redirect: bool = True,
    user_session: Optional[str] = Cookie(None),
    user_session_query: Optional[str] = Query(None, alias="user_session"),
    authorization: Optional[str] = Header(None)
):
    """
    Generate a dynamic, short-lived presigned URL and redirect the user,
    or return it as JSON if redirect=False.
    Requires canonical {ticketKey}/... keys and verified ticket access.
    """
    try:
        # Strip any leading slashes (e.g. /UN-1322/... -> UN-1322/...)
        objectKey = objectKey.lstrip('/')
        
        # Resolve effective user from impersonation middleware or session
        effective_user_id = getattr(request.state, "effective_user_id", None)
        if effective_user_id:
            # Build minimal session_data for downstream usage
            session_data = {"email": effective_user_id}
            auth_source = "impersonation_cookie"
        else:
            # Fallback to regular session validation
            effective_session = user_session or user_session_query
            session_data = get_user_session_data(effective_session, authorization=authorization)
            if not session_data:
                logger.warning(f"Unauthorized S3 download attempt for objectKey: {objectKey}")
                login_url = f"{settings.FRONTEND_URL.rstrip('/')}/login?returnTo={quote(f'/api/jira/attachments/s3/download?objectKey={quote(objectKey)}')}"
                return RedirectResponse(url=login_url)
            auth_source = "cookie" if user_session else ("query" if user_session_query else "header")
        logger.info(f"S3 download requested: objectKey={objectKey} (redirect={redirect}). Authenticated via {auth_source} for {session_data.get('email')}") 
        
        # Security check (S6): verify access to ticket and GTC role if applicable
        ticket_key, is_gtc = validate_and_parse_object_key(objectKey)
        await verify_user_ticket_access(ticket_key, session_data)
        if is_gtc:
            _verify_gtc_access(session_data)

        # 2. Generate a fresh, short-lived presigned URL (1 hour = 3600 seconds)
        # 1 hour is sufficient to cover large file downloads without leaving the URL exposed for too long.
        # Security is enforced by the session check above, not the URL TTL.
        fresh_url = s3_client.generate_download_url(objectKey, expiration=3600)
        if not fresh_url:
            raise HTTPException(status_code=500, detail="Failed to generate download link")

        # 3. Return response based on redirect flag
        if not redirect:
            return {"url": fresh_url}
            
        # Redirect the browser to the fresh S3 URL
        return RedirectResponse(url=fresh_url)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error serving S3 download: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@router.post("/multipart/complete")
async def complete_multipart_upload(
    request: CompleteMultipartRequest,
    user_session: Optional[str] = Cookie(None)
):
    """Complete multipart upload and add a link to the Jira ticket"""
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        
        # Security check (S6): verify access to ticket, objectKey positive format match, and GTC role
        ticket_key, key_is_gtc = validate_and_parse_object_key(request.objectKey, expected_ticket_key=request.ticketKey)
        await verify_user_ticket_access(ticket_key, session_data)

        # B1: Reject mismatched GTC flag vs key structure
        if bool(request.is_gtc) != key_is_gtc:
            logger.warning(f"[gtc_mismatch] request.is_gtc={request.is_gtc} conflicts with key structure (key_is_gtc={key_is_gtc})")
            raise HTTPException(status_code=400, detail="Mismatched GTC flag: objectKey path structure must match is_gtc flag")

        is_gtc = key_is_gtc
        if is_gtc:
            _verify_gtc_access(session_data)

        # B4: Clean filename from objectKey to prevent Wikitext markup corruption or name mismatches
        safe_filename = _sanitize_attachment_filename(request.objectKey.strip("/").split("/")[-1])
        if not safe_filename or safe_filename in (".", ".."):
            raise HTTPException(status_code=400, detail="Invalid filename in objectKey")

        # 1. Complete S3 upload
        # Convert Pydantic models to dicts
        parts_list = [part.model_dump() for part in request.parts]
        success = s3_client.complete_multipart_upload(
            request.objectKey, request.uploadId, parts_list
        )
        
        if not success:
            raise HTTPException(status_code=500, detail="Failed to complete S3 upload")
            
        # 2. Generate the dynamic redirect download URL pointing to our backend API (relative path for multi-environment safety)
        download_url = f"/api/jira/attachments/s3/download?objectKey={quote(request.objectKey)}"
        
        jira_client = get_jira_client()
        if jira_client:
            # 🔹 Notify agents about > 100MB attachment via an internal comment (skip for confidential GTC attachments)
            if not is_gtc:
                try:
                    frontend_base = settings.FRONTEND_URL.rstrip('/')
                    starling_link = f"{frontend_base}/tickets/{request.ticketKey}"
                    internal_msg = (
                        "A large attachment was uploaded to this request. "
                        f"Please visit [Starling ticket |{starling_link}]  to view the attachment."
                    )
                    await jira_client.add_jsm_comment(request.ticketKey, internal_msg, public=False)
                    logger.info(f"Added internal comment for large attachment on ticket {request.ticketKey}")
                except Exception as comment_err:
                    logger.error(f"Error adding internal agent comment for large attachment: {comment_err}")

            if is_gtc or request.is_creation or request.is_attachments_tab:
                # 🔹 Store metadata in a hidden Jira property for ticket creation, attachments tab, or GTC uploads
                # This ensures files are visible as standalone attachments without a noise comment.
                try:
                    # Try to get existing S3 attachments property
                    prop_res = await jira_client.get_issue_property(request.ticketKey, "s3_attachments")
                    logger.info(f"Existing S3 property result: {prop_res}")
                    s3_list = prop_res.get("value") if prop_res.get("success") else []
                    if not isinstance(s3_list, list): s3_list = []
                except Exception as e:
                    logger.error(f"Error fetching existing S3 properties: {e}")
                    s3_list = []
                
                # Append the new attachment
                import datetime
                attachment_meta = {
                    "name": safe_filename,
                    "url": download_url,
                    "objectKey": request.objectKey,
                    "createdAt": datetime.datetime.now().isoformat()
                }
                if is_gtc:
                    attachment_meta["isGtc"] = True
                s3_list.append(attachment_meta)
                
                # Update the property
                res = await jira_client.add_issue_property(request.ticketKey, "s3_attachments", s3_list)
                logger.info(f"Update S3 property result for {request.ticketKey}: {res}")
            elif not request.skip_comment:
                # Add a visible comment (standard behavior for follow-up comments)
                user_name = session_data.get("displayName", "User")
                comment_body = f"{user_name} commented:\n\n[[S3_ATTACHMENT|{safe_filename}|{download_url}]]"
                
                # Use public comment so the customer can see it too
                await jira_client.add_jsm_comment(request.ticketKey, comment_body, public=True)
            
            # Log upload activity
            try:
                from services.activity_logger import ActivityLogger
                activity_logger = ActivityLogger()
                action = "GTC_FILE_UPLOAD" if is_gtc else "FILE_UPLOAD"
                summary = (
                    f"GTC View Only file {safe_filename} uploaded by {session_data.get('displayName', 'User')}"
                    if is_gtc
                    else f"File(s) {safe_filename} uploaded by {session_data.get('displayName', 'User')}"
                )
                source_tag = "gtc_attachments" if is_gtc else ("attachments_tab" if request.is_attachments_tab else "creation_or_comment")
                await activity_logger.log(
                    ticket_id=request.ticketKey,
                    session_data=session_data,
                    action=action,
                    skip_email=bool(is_gtc or not request.is_attachments_tab),
                    metadata=[{
                        "field": "file",
                        "is_gtc": bool(is_gtc),
                        "issue_key": request.ticketKey,
                        "filename": safe_filename,
                        "object_key": request.objectKey,
                        "source": source_tag,
                        "summary": summary
                    }]
                )
            except Exception as activity_err:
                logger.error(f"Error logging multipart upload activity: {activity_err}")

        logger.info(f"[S3 COMPLETE] Successfully uploaded {safe_filename} to {request.objectKey} (is_creation={request.is_creation})")
        return {
            "success": True,
            "message": "File uploaded and linked to ticket",
            "objectKey": request.objectKey,
            "downloadUrl": download_url
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error completing multipart upload: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/multipart/log-error")
async def log_multipart_error(
    request: MultipartLogErrorRequest,
    user_session: Optional[str] = Cookie(None)
):
    """Log client-side S3 multipart upload errors to CloudWatch for observability"""
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    user_email = session_data.get("email", "unknown")

    # Sanitize inputs to prevent CRLF log injection and spoofing
    clean_ticket = re.sub(r'[\r\n]', '', request.ticketKey or '')[:50]
    clean_filename = re.sub(r'[\r\n]', '', request.filename or '')[:255]
    clean_phase = re.sub(r'[\r\n]', '', request.phase or '')[:50]
    clean_error = re.sub(r'[\r\n]', ' ', request.error or '')[:1000]

    logger.error(
        f"[S3 CLIENT ERROR] ticketKey={clean_ticket} user={user_email} "
        f"filename={clean_filename} phase={clean_phase} partNumber={request.partNumber} error={clean_error}"
    )
    return {"success": True}


@router.delete("/{attachment_id}")
async def delete_attachment(
    attachment_id: str,
    ticket_key: str = Query(...),
    filename: str = Query(...),
    attachment_url: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None)
):
    try:
        # 1. Auth check
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        
        user_email = session_data.get("email")
        if not user_email:
            raise HTTPException(status_code=401, detail="User email not found in session")

        # 2. Jira Client
        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        # 3. Role-based access
        account_info = await jira_client.get_user_account_type(user_email)
        account_type = account_info.get("accountType", "customer")

        from config.constants import ACCOUNT_TYPE_AGENT
        if account_type != ACCOUNT_TYPE_AGENT:
            raise HTTPException(status_code=403, detail="Only agents are allowed to delete attachments")

        parsed_id = parse_attachment_id(attachment_id)
        if parsed_id["kind"] == "invalid":
            raise HTTPException(status_code=403, detail="Invalid attachment ID format")

        is_s3_comment = parsed_id["kind"] == "s3_comment"
        object_key = _extract_object_key(attachment_url)

        # 5. Ownership validation via Activity Log & how the file was added
        from services.activity_logger import ActivityLogger
        activity_logger = ActivityLogger()
        activities = await asyncio.to_thread(activity_logger.get_by_ticket, ticket_key)

        uploader_email = None
        uploaded_via_attachments_tab = False
        uploaded_via_comment = False
        uploaded_during_creation = False
        norm_name = filename.lower().strip()

        CREATION_ACTIONS = ("CREATED_TICKET", "CREATE_TICKET", "EVAL_REQUEST_CREATED", "TRAINING_REQUEST_CREATED")
        COMMENT_ACTIONS = ("COMMENT_TICKET", "ADD_COMMENT", "UPDATE_TICKET")

        for activity in activities:
            if activity.get("action") != "FILE_UPLOAD":
                continue
            metadata_list = activity.get("metadata", [])
            if not isinstance(metadata_list, list):
                metadata_list = [metadata_list]

            for meta in metadata_list:
                if not meta or not isinstance(meta, dict) or meta.get("field") != "file":
                    continue
                meta_object_key = meta.get("object_key")
                meta_filename = meta.get("filename")
                meta_summary = meta.get("summary")
                if object_key and meta_object_key:
                    matched = meta_object_key == object_key
                else:
                    matched = (meta_filename and meta_filename.lower().strip() == norm_name) or (meta_summary and norm_name in meta_summary.lower())
                if matched:
                    uploader_email = activity.get("email")
                    source = meta.get("source")
                    if source == "creation_or_comment":
                        # This tag on a FILE_UPLOAD activity only ever comes from a comment
                        # reply upload - ticket-creation attachments never flow through the
                        # endpoint that sets it, so it unambiguously means "via a comment".
                        uploaded_via_comment = True
                    elif not source or source == "attachments_tab":
                        uploaded_via_attachments_tab = True
                    break
            if uploader_email:
                break

        if not uploader_email:
            for activity in activities:
                metadata_list = activity.get("metadata", [])
                if not isinstance(metadata_list, list):
                    metadata_list = [metadata_list]

                for meta in metadata_list:
                    if not meta or not isinstance(meta, dict):
                        continue

                    changes = meta.get("changes", [])
                    if isinstance(changes, list):
                        for change in changes:
                            if isinstance(change, dict) and change.get("field") == "attachment":
                                from_val = str(change.get("from") or "").lower()
                                to_val = str(change.get("to") or "").lower()
                                if norm_name in from_val or norm_name in to_val:
                                    uploader_email = activity.get("email")
                                    action = activity.get("action")
                                    if action in CREATION_ACTIONS:
                                        uploaded_during_creation = True
                                    elif action in COMMENT_ACTIONS:
                                        uploaded_via_comment = True
                                    break
                        if uploader_email:
                            break

                    summary = meta.get("summary")
                    if summary:
                        summaries = summary if isinstance(summary, list) else [summary]
                        for sum_str in summaries:
                            if isinstance(sum_str, str) and norm_name in sum_str.lower():
                                uploader_email = activity.get("email")
                                action = activity.get("action")
                                if action in CREATION_ACTIONS:
                                    uploaded_during_creation = True
                                elif action in COMMENT_ACTIONS:
                                    uploaded_via_comment = True
                                break
                        if uploader_email:
                            break
                if uploader_email:
                    break

        if not uploader_email:
            logger.warning(f"Could not determine uploader email for attachment {filename} in ticket {ticket_key}")
            raise HTTPException(status_code=403, detail="You do not have permission to delete this attachment (uploader cannot be verified)")

        if uploader_email.lower().strip() != user_email.lower().strip():
            logger.warning(f"User {user_email} attempted to delete attachment {filename} uploaded by {uploader_email}")
            raise HTTPException(status_code=403, detail="You can only delete attachments that you personally uploaded")

        if uploaded_during_creation:
            raise HTTPException(status_code=403, detail="Attachments uploaded while creating a ticket cannot be deleted")

        if is_s3_comment:
            uploaded_via_comment = True

        # 6. Enclosure validation
        media_id = None
        if uploaded_via_comment:
            if not is_s3_comment:
                ticket_details = await jira_client.get_ticket_full_details(ticket_key)
                if not ticket_details:
                    raise HTTPException(status_code=404, detail="Ticket not found")
                for a in ticket_details.get("attachments", []):
                    if str(a.get("id")) == str(attachment_id):
                        media_id = a.get("mediaId")
                        break
                if media_id:
                    import json
                    desc_str = json.dumps(ticket_details.get("description", {}))
                    if media_id.lower().strip() in desc_str.lower():
                        raise HTTPException(status_code=403, detail="Attachments enclosed with the Description section cannot be deleted")
        elif not uploaded_via_attachments_tab:
            ticket_details = await jira_client.get_ticket_full_details(ticket_key)
            if not ticket_details:
                raise HTTPException(status_code=404, detail="Ticket not found")

            for a in ticket_details.get("attachments", []):
                if str(a.get("id")) == str(attachment_id):
                    media_id = a.get("mediaId")
                    break

            import json
            desc_str = json.dumps(ticket_details.get("description", {}))
            comments_list = ticket_details.get("comments", [])
            comments_str = json.dumps(comments_list)
            enclosed = False
            targets = [desc_str, comments_str]
            for text in targets:
                if not text:
                    continue
                if media_id and media_id.lower().strip() in text.lower():
                    enclosed = True
                    break
                if filename:
                    fn_lower = filename.lower().strip()
                    s3_pattern = f"s3_attachment|{fn_lower}"
                    if s3_pattern in text.lower() or f"s3-prop-{fn_lower}" in text.lower():
                        enclosed = True
                        break
                    if f'alt=\\"{fn_lower}\\"' in text.lower() or f'alt="{fn_lower}"' in text.lower():
                        enclosed = True
                        break
                    escaped_fn = re.escape(fn_lower)
                    wiki_pattern = rf"!{escaped_fn}(\|.*?)?!"
                    if re.search(wiki_pattern, text.lower()):
                        enclosed = True
                        break
                if attachment_id and f"/attachments/{attachment_id}" in text.lower():
                    enclosed = True
                    break

            if enclosed:
                raise HTTPException(status_code=403, detail="Attachments enclosed with the Description or Comments sections cannot be deleted")

        # 7. Deletion execution
        if is_s3_comment:
            result = await _delete_s3_comment_reference(jira_client, ticket_key, parsed_id["comment_id"], filename)
            await _log_attachment_deletion(ticket_key, session_data, filename)
            return result

        if uploaded_via_comment:
            if not media_id:
                raise HTTPException(status_code=404, detail="Could not resolve this attachment's media reference")
            result = await _delete_comment_referenced_jira_attachment(jira_client, ticket_key, attachment_id, media_id)
            await _log_attachment_deletion(ticket_key, session_data, filename)
            return result

        if parsed_id["kind"] == "s3_prop":
            # Fetch s3_attachments property
            prop_res = await jira_client.get_issue_property(ticket_key, "s3_attachments")

            if not prop_res.get("success"):
                status_code = prop_res.get("status_code")
                if status_code == 404:
                    return {"success": True, "message": "Attachment already deleted"}
                if status_code == 401:
                    raise HTTPException(status_code=401, detail="Not authorized with Jira to look up this attachment")
                if status_code == 403:
                    raise HTTPException(status_code=403, detail="Jira denied permission to look up this attachment")
                raise HTTPException(
                    status_code=502,
                    detail=f"Failed to read attachment metadata from Jira: {prop_res.get('error', 'unknown error')}"
                )

            s3_list = prop_res.get("value") or []
            is_gtc = (
                attachment_id.startswith("gtc-")
                or _is_gtc_object_key(object_key)
                or any((item.get("name") or "").lower().strip() == filename.lower().strip() and item.get("isGtc") for item in s3_list)
            )

            # Safety check: ensure objectKey belongs to the ticket being modified
            def _is_safe_object_key(key: Optional[str], ticket: str) -> bool:
                if not key:
                    return False
                clean = key.strip("/")
                return clean.startswith(f"{ticket}/") or clean.startswith("temp/")

            if object_key:
                new_s3_list = [item for item in s3_list if _s3_prop_item_object_key(item) != object_key]
                if _is_safe_object_key(object_key, ticket_key):
                    if not s3_client.delete_file(object_key):
                        logger.warning(f"Failed to delete S3 file {object_key} or file not found")
                else:
                    logger.warning(f"Skipping S3 deletion: objectKey '{object_key}' does not match ticket {ticket_key}")
            else:
                new_s3_list = list(s3_list)
                for idx, item in enumerate(new_s3_list):
                    if (item.get("name") or "").lower().strip() == filename.lower().strip():
                        matched_key = _s3_prop_item_object_key(item)
                        if matched_key:
                            if _is_safe_object_key(matched_key, ticket_key):
                                if not s3_client.delete_file(matched_key):
                                    logger.warning(f"Failed to delete S3 file {matched_key} or file not found")
                            else:
                                logger.warning(f"Skipping S3 deletion: matchedKey '{matched_key}' does not match ticket {ticket_key}")
                        del new_s3_list[idx]
                        break
            
            # Save it back
            res = await jira_client.add_issue_property(ticket_key, "s3_attachments", new_s3_list)
            logger.info(f"Deleted S3 property attachment {filename} from {ticket_key}. Update result: {res}")
            await _log_attachment_deletion(ticket_key, session_data, filename, is_gtc=is_gtc)
            return {"success": True, "message": "S3 property attachment deleted successfully"}
        else:
            # Standard JIRA attachment
            delete_res = await jira_client.delete_attachment(attachment_id)
            if not delete_res.get("success"):
                status_code = delete_res.get("status_code")
                if status_code == 401:
                    raise HTTPException(status_code=401, detail="Not authorized with Jira to delete this attachment")
                if status_code == 403:
                    raise HTTPException(status_code=403, detail="Jira denied permission to delete this attachment")
                raise HTTPException(status_code=502, detail=delete_res.get("error", "Failed to delete attachment from JIRA"))
            
            logger.info(f"Deleted JIRA attachment {attachment_id} ({filename}) from ticket {ticket_key}")
            await _log_attachment_deletion(ticket_key, session_data, filename)
            return {"success": True, "message": "JIRA attachment deleted successfully"}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in delete_attachment route: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

