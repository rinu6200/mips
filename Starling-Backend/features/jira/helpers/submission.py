"""Safe ticket creation behind slow proxies.

The frontend reaches FastAPI through the Next.js /api rewrite proxy (and the hosting CDN),
which can give up on a long create while the backend keeps working and creates the ticket.
`run_idempotent` lets the client repeat the call with the same Idempotency-Key and get the
first result back instead of a duplicate ticket. Agreement acceptance comments are written
here as well, so they no longer depend on the browser receiving the create response.
"""

import json
import re
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, Optional
from zoneinfo import ZoneInfo

from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from utils.logger import logger

IDEMPOTENCY_KEY_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
IN_PROGRESS_ERROR = "This request is still being submitted. Please wait a few minutes, then check My Tickets before submitting again."


def _draft_store():
    from features.jira.services.evaluation.intake_repo import get_draft_store

    return get_draft_store()


def _successful_body(result: Any) -> Optional[Dict[str, Any]]:
    if result is None:
        return None
    if isinstance(result, JSONResponse):
        if result.status_code >= 300:
            return None
        try:
            body = json.loads(result.body)
        except ValueError:
            return None
    else:
        body = jsonable_encoder(result)
    if not isinstance(body, dict) or body.get("success") is False:
        return None
    if body.get("error") and not body.get("success"):
        return None
    return body


def _issue_key(body: Dict[str, Any]) -> str:
    data = body.get("data") if isinstance(body.get("data"), dict) else {}
    ticket = body.get("ticket") if isinstance(body.get("ticket"), dict) else {}
    return str(body.get("issueKey") or data.get("issueKey") or body.get("key") or ticket.get("key") or "")


async def run_idempotent(
    scope: str,
    idempotency_key: Optional[str],
    session_data: Optional[Dict[str, Any]],
    handler: Callable[[], Awaitable[Any]],
) -> Any:
    """Run a create handler at most once per (user, scope, Idempotency-Key).

    A repeat returns the stored successful response (with `duplicateSubmission: true`), or 409
    while the first call is still running. Failed calls release the key so the user can retry.
    Without a key, or if the store is unavailable, the handler simply runs.
    """
    owner = ((session_data or {}).get("email") or "").strip().lower()
    # Direct (non-HTTP) callers leave FastAPI's Header() default in place of a missing key.
    if not isinstance(idempotency_key, str) or not idempotency_key or not owner:
        return await handler()
    if not IDEMPOTENCY_KEY_RE.match(idempotency_key):
        return JSONResponse(status_code=400, content={"success": False, "error": "Invalid Idempotency-Key header"})

    submission_id = f"{scope}#{idempotency_key}"
    store = _draft_store()
    try:
        existing = store.claim_submission(owner, submission_id)
    except Exception as exc:
        logger.error(f"[submission] [run_idempotent] ✗ claim scope={scope} {exc}")
        return await handler()

    if existing is not None:
        if existing.get("status") == "created":
            stored = existing.get("response")
            body = json.loads(stored) if isinstance(stored, str) and stored else {"success": True}
            if existing.get("issueKey") and not _issue_key(body):
                body["issueKey"] = existing["issueKey"]
            body["duplicateSubmission"] = True
            logger.info(f"[submission] [run_idempotent][{existing.get('issueKey')}] scope={scope} repeated; returning stored result")
            return body
        return JSONResponse(status_code=409, content={"success": False, "code": "submission_in_progress", "error": IN_PROGRESS_ERROR})

    result = None
    raised = False
    try:
        result = await handler()
    except BaseException:
        raised = True
        raise
    finally:
        body = _successful_body(result)
        try:
            if body is not None:
                store.complete_submission(owner, submission_id, _issue_key(body), response=body)
            elif not raised:
                store.release_submission(owner, submission_id)
            # An unhandled error may have struck after the ticket was created: keep the key pending
            # so repeats get 409 until its lease expires rather than possibly creating it again.
        except Exception as exc:
            logger.error(f"[submission] [run_idempotent] ✗ record scope={scope} {exc}")
    return result


def format_agreement_timestamp(created_raw: Optional[str], time_zone: Optional[str]) -> str:
    """Jira created time in the requester's time zone, e.g. "Dec 21, 2026, 03:15:14 PM IST"."""
    moment = None
    if created_raw:
        for fmt in ("%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%dT%H:%M:%S%z"):
            try:
                moment = datetime.strptime(created_raw, fmt)
                break
            except ValueError:
                continue
    moment = moment or datetime.now(timezone.utc)
    try:
        zone = ZoneInfo(time_zone) if time_zone else timezone.utc
    except Exception:
        zone = timezone.utc
    local = moment.astimezone(zone)
    return f"{local:%b} {local.day}, {local.year}, {local:%I:%M:%S %p} {local.tzname() or 'UTC'}"


async def post_agreement_acceptance_comment(
    jira_client: Any,
    issue_key: str,
    session_data: Dict[str, Any],
    agreement_name: str,
    agreement_version: str,
    created_raw: Optional[str],
    time_zone: Optional[str],
) -> bool:
    """Public "<email> accepted the <agreement> on <time> (Agreement Version: <v>)" comment. Never raises."""
    from features.jira.helpers.adf_helper import _build_add_comment_adf
    from services.activity_logger import ActivityLogger, log_comment_activity

    email = session_data.get("email") or ""
    text = f"{email} accepted the {agreement_name} on {format_agreement_timestamp(created_raw, time_zone)} (Agreement Version: {agreement_version})"
    try:
        adf_body = await _build_add_comment_adf(
            text,
            has_file_uploads=False,
            jira_client=jira_client,
            attachment_map={},
            this_comment_attachment_map={},
            user_name=session_data.get("displayName") or "User",
            user_email=email,
            ticket_key=issue_key,
        )
        result = await jira_client.add_platform_comment(issue_key=issue_key, body_adf=adf_body, public=True)
        if not result.get("success"):
            logger.error(f"[submission] [post_agreement_acceptance_comment][{issue_key}] ✗ {result.get('error')}")
            return False
        await log_comment_activity(
            ActivityLogger(),
            ticket_id=issue_key,
            session_data=session_data,
            adf_body=adf_body,
            public=True,
            mentions=[],
        )
        return True
    except Exception as exc:
        logger.error(f"[submission] [post_agreement_acceptance_comment][{issue_key}] ✗ {exc}")
        return False
