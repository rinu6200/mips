"""
Ticket/request updates for the "What's New" feed.

Hooked into ``ActivityLogger.send_email_notification`` after the email
recipients are resolved, so the in-app feed reuses exactly the same
recipient/visibility routing as the emails (reporter, watchers, assignee,
internal CC, email list, public vs internal comments) instead of duplicating it.
Only user-meaningful changes become notifications.
"""

from __future__ import annotations

import html
import re
from typing import Any, Dict, Iterable, List, Optional

from config.constants import RESTRICTED_LABEL, SENT_BACK_FOR_REWORK
from features.notifications.services.notification_service import (
    SOURCE_TICKETS,
    VISIBILITY_ALL,
    VISIBILITY_INTERNAL,
    describe_error,
    publish_notification,
)
from utils.logger import logger

_LOG_PREFIX = "[notifications.ticket_publisher]"

CATEGORY_CREATED = "ticket_created"
CATEGORY_COMMENT = "ticket_comment"
CATEGORY_MENTION = "ticket_mention"
CATEGORY_STATUS = "ticket_status"
CATEGORY_APPROVED = "request_approved"
CATEGORY_REJECTED = "request_rejected"
CATEGORY_SENT_BACK = "request_sent_back"
CATEGORY_ATTACHMENT = "ticket_attachment"
CATEGORY_ASSIGNED = "ticket_assigned"
CATEGORY_PRIORITY = "ticket_priority"

CREATED_ACTIONS = {
    "CREATED_TICKET",
    "EVAL_REQUEST_CREATED",
    "GF_EVAL_REQUEST_CREATED",
    "TRAINING_REQUEST_CREATED",
}

_TICKET_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]*-\d+$")
_TAG_RE = re.compile(r"<[^>]+>")
_SENT_BACK_MARKERS = (SENT_BACK_FOR_REWORK, "awaiting information", "information required", "more information")
_REJECTED_MARKERS = ("declined", "rejected", "denied")


def html_to_text(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(html.unescape(_TAG_RE.sub(" ", value)).split())


def request_kind(jira_ticket: Dict[str, Any]) -> str:
    if jira_ticket.get("trainingProduct"):
        return "Training request"
    type_text = f"{jira_ticket.get('issueType') or ''} {jira_ticket.get('requestType') or ''}".lower()
    if jira_ticket.get("evalLicenseProduct") or "eval" in type_text:
        return "Evaluation request"
    return "Request"


def _status_category(to_status: str) -> str:
    status = to_status.strip().lower()
    if any(marker in status for marker in _SENT_BACK_MARKERS):
        return CATEGORY_SENT_BACK
    if any(marker in status for marker in _REJECTED_MARKERS):
        return CATEGORY_REJECTED
    if "approved" in status:
        return CATEGORY_APPROVED
    return CATEGORY_STATUS


def _first_field(metadata: List[Dict[str, Any]], *fields: str) -> Optional[Dict[str, Any]]:
    for field in fields:
        for entry in metadata:
            if isinstance(entry, dict) and entry.get("field") == field:
                return entry
    return None


def build_ticket_notification(
    *,
    action: str,
    metadata: Any,
    jira_ticket: Dict[str, Any],
    ticket_key: str,
    actor_name: str,
) -> Optional[Dict[str, Any]]:
    """
    Map one activity to a notification (without recipient/timestamp), or None when
    the change is not something a user needs to act on.
    """
    entries = metadata if isinstance(metadata, list) else [metadata] if isinstance(metadata, dict) else []
    kind = request_kind(jira_ticket)
    summary = jira_ticket.get("summary") or ""
    actor = actor_name or "Someone"

    if action in CREATED_ACTIONS:
        return {
            "category": CATEGORY_CREATED,
            "title": f"New {kind.lower()} {ticket_key}",
            "message": summary,
            "visibility": VISIBILITY_ALL,
        }

    # Most significant change first when one activity carries several fields
    status = _first_field(entries, "status")
    if status:
        to_status = str(status.get("to") or "").strip()
        if not to_status:
            return None
        category = _status_category(to_status)
        titles = {
            CATEGORY_APPROVED: f"{kind} {ticket_key} was approved",
            CATEGORY_REJECTED: f"{kind} {ticket_key} was declined",
            CATEGORY_SENT_BACK: f"{kind} {ticket_key} needs your attention",
            CATEGORY_STATUS: f"{ticket_key} moved to {to_status}",
        }
        return {
            "category": category,
            "title": titles[category],
            "message": f"Status: {to_status}" + (f" · {summary}" if summary else ""),
            "visibility": VISIBILITY_ALL,
            "metadata": {"status": to_status},
        }

    comment = _first_field(entries, "comment")
    if comment:
        is_internal = comment.get("public") is False
        return {
            "category": CATEGORY_COMMENT,
            "title": f"{'Internal note' if is_internal else 'New reply'} on {ticket_key} from {actor}",
            "message": html_to_text(comment.get("summary")) or summary,
            "visibility": VISIBILITY_INTERNAL if is_internal else VISIBILITY_ALL,
        }

    attachment = _first_field(entries, "file")
    if attachment:
        if attachment.get("is_gtc") or attachment.get("source") == "creation_or_comment":
            return None
        filename = html_to_text(attachment.get("filename"))
        return {
            "category": CATEGORY_ATTACHMENT,
            "title": f"New attachment on {ticket_key}",
            "message": f"{actor} uploaded {filename}" if filename else summary,
            "visibility": VISIBILITY_ALL,
        }

    assignee = _first_field(entries, "assignee")
    if assignee:
        return {
            "category": CATEGORY_ASSIGNED,
            "title": f"{ticket_key} was assigned to {assignee.get('to') or 'you'}",
            "message": summary,
            "visibility": VISIBILITY_INTERNAL,
        }

    priority = _first_field(entries, "priority")
    if priority and priority.get("to"):
        return {
            "category": CATEGORY_PRIORITY,
            "title": f"{ticket_key} priority changed to {priority.get('to')}",
            "message": summary,
            "visibility": VISIBILITY_ALL,
        }

    return None


async def publish_ticket_activity_notifications(
    *,
    item: Dict[str, Any],
    jira_ticket: Dict[str, Any],
    ticket_key: str,
    recipients: Iterable[str],
    mention_emails: Iterable[str],
    actor_email: Optional[str],
) -> int:
    """
    Publish one activity to everyone who was emailed about it (and anyone
    mentioned), except the person who performed it. Never raises.
    """
    try:
        if not _TICKET_KEY_RE.match(ticket_key or ""):
            return 0

        base = build_ticket_notification(
            action=item.get("action") or "",
            metadata=item.get("metadata"),
            jira_ticket=jira_ticket or {},
            ticket_key=ticket_key,
            actor_name=item.get("username") or "",
        )
        mentioned = {e.strip().lower() for e in mention_emails or [] if isinstance(e, str) and e.strip()}
        if base is None and not mentioned:
            return 0

        actor = (actor_email or "").strip().lower()
        common = {
            "source": SOURCE_TICKETS,
            "url": f"/tickets/{ticket_key}",
            "resource_type": "ticket",
            "resource_id": ticket_key,
            "actor_name": item.get("username") or "",
            "created_at": item.get("timestamp"),
            # One notification per activity per user; reprocessing is a no-op.
            "dedupe_key": item.get("activity_id"),
            "restricted": RESTRICTED_LABEL in (jira_ticket.get("labels") or []),
        }

        created = 0
        regular = [r for r in recipients or [] if isinstance(r, str) and r.strip().lower() not in mentioned]
        if base is not None:
            created += await publish_notification(
                [r for r in regular if r.strip().lower() != actor], {**common, **base}
            )

        mention_recipients = [m for m in mentioned if m != actor]
        if mention_recipients:
            comment = _first_field(item.get("metadata") if isinstance(item.get("metadata"), list) else [], "comment")
            is_internal = bool(comment and comment.get("public") is False)
            created += await publish_notification(
                mention_recipients,
                {
                    **common,
                    "category": CATEGORY_MENTION,
                    "title": f"{item.get('username') or 'Someone'} mentioned you on {ticket_key}",
                    "message": html_to_text(comment.get("summary")) if comment else jira_ticket.get("summary") or "",
                    "visibility": VISIBILITY_INTERNAL if is_internal else VISIBILITY_ALL,
                },
            )
        return created
    except Exception as e:
        logger.error(f"{_LOG_PREFIX} Failed for ticket={ticket_key}: {describe_error(e)}")
        return 0
