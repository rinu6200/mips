"""
"What's New" feed: generic publish/read API shared by every update source.

Publishing
    Any portal module calls ``publish_notification(recipients, notification)``.
    Push publishers (today: tickets) call it when an event happens. Future pull
    providers (e.g. Download Hub) register with ``register_pull_provider`` and
    publish from ``sync_pull_providers`` when they detect a change.

Reading
    ``list_feed`` only ever reads the partition of the authenticated session's
    email and re-applies per-reader visibility rules (internal-only items,
    restricted-org tickets and any registered source-specific filters) before
    anything, including unread counts, is returned.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, Iterable, List, Optional

from botocore.exceptions import BotoCoreError, ClientError

from config.constants import RESTRICTED_ORG_AGENT_GROUP
from features.notifications.services.notification_repo import (
    get_notification_repo,
    is_notification_sk,
    normalize_email,
)
from utils.logger import logger

_LOG_PREFIX = "[notifications.service]"

SOURCE_TICKETS = "tickets"
# Sources the feed API accepts as a filter; extend when a new publisher is added.
KNOWN_SOURCES = frozenset({SOURCE_TICKETS})

# AWS error codes meaning the table is missing, IAM denies the action, or the table's
# key schema differs from the code: configuration problems rather than request problems.
STORE_MISCONFIGURED_CODES = frozenset({"ResourceNotFoundException", "AccessDeniedException", "ValidationException"})

VISIBILITY_ALL = "all"
VISIBILITY_INTERNAL = "internal"

AGENT_ACCOUNT_TYPES = {"atlassian", "readonlyagent"}

MAX_PAGE_SIZE = 50
MAX_QUERY_ROUNDS = 5
MAX_MARK_READ_IDS = 100
MAX_TITLE_LENGTH = 160
MAX_MESSAGE_LENGTH = 280
VISIT_STATE = "visit"
# Page reloads inside this window belong to the same visit.
VISIT_GAP = timedelta(minutes=30)

_REQUIRED_FIELDS = ("source", "category", "title", "url", "created_at", "dedupe_key")

# source -> factory(session_data) returning a per-item predicate; lets each source
# re-check its own access rules at read time without the feed knowing the details.
SourceFilterFactory = Callable[[Dict[str, Any]], Awaitable[Callable[[Dict[str, Any]], bool]]]
_source_filters: Dict[str, SourceFilterFactory] = {}

# Pull providers: async callables(session_data) -> number of notifications published.
PullProvider = Callable[[Dict[str, Any]], Awaitable[int]]
_pull_providers: Dict[str, PullProvider] = {}


class InvalidCursorError(ValueError):
    pass


def register_source_filter(source: str, factory: SourceFilterFactory) -> None:
    _source_filters[source] = factory


def register_pull_provider(source: str, provider: PullProvider) -> None:
    _pull_providers[source] = provider


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def is_agent_session(session_data: Dict[str, Any]) -> bool:
    return (session_data.get("accountType") or "").strip().lower() in AGENT_ACCOUNT_TYPES


def is_safe_relative_url(url: Any) -> bool:
    return isinstance(url, str) and url.startswith("/") and not url.startswith("//") and "\\" not in url


def _truncate(value: Any, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


# ---------------------------------------------------------------- publishing

def describe_error(error: Exception) -> str:
    """
    Log-safe summary of an exception. For AWS errors only the error code is kept,
    because AWS messages can include account ids and role/table ARNs.
    """
    if isinstance(error, ClientError):
        return f"ClientError({error.response.get('Error', {}).get('Code', 'Unknown')})"
    if isinstance(error, BotoCoreError):
        return type(error).__name__
    return f"{type(error).__name__}: {str(error)[:200]}"


def _put_for_recipients(recipients: List[str], notification: Dict[str, Any]) -> int:
    repo = get_notification_repo()
    created = 0
    for recipient in recipients:
        try:
            if repo.put_notification(recipient, notification):
                created += 1
        except Exception as e:
            logger.error(
                f"{_LOG_PREFIX} Failed to store notification source={notification.get('source')} "
                f"dedupe_key={notification.get('dedupe_key')}: {describe_error(e)}"
            )
            code = e.response.get("Error", {}).get("Code") if isinstance(e, ClientError) else None
            if code in STORE_MISCONFIGURED_CODES:
                # Same failure for every remaining recipient; don't repeat it per user.
                break
    return created


async def publish_notification(recipients: Iterable[str], notification: Dict[str, Any]) -> int:
    """
    Store ``notification`` for each recipient email (deduplicated by
    ``dedupe_key`` per recipient). Returns how many new items were created.

    Required keys: source, category, title, url (relative), created_at (ISO UTC),
    dedupe_key. Optional: message, resource_type, resource_id, actor_name,
    visibility ("all" | "internal"), restricted (bool), metadata (small dict).
    """
    missing = [field for field in _REQUIRED_FIELDS if not notification.get(field)]
    if missing:
        raise ValueError(f"Notification missing required fields: {missing}")
    if not is_safe_relative_url(notification["url"]):
        raise ValueError("Notification url must be an application-relative path")

    unique_recipients = []
    seen = set()
    for recipient in recipients or []:
        email = normalize_email(recipient)
        if email and "@" in email and email not in seen:
            seen.add(email)
            unique_recipients.append(email)
    if not unique_recipients:
        return 0

    item = {
        **notification,
        "title": _truncate(notification["title"], MAX_TITLE_LENGTH),
        "message": _truncate(notification.get("message"), MAX_MESSAGE_LENGTH),
        "visibility": notification.get("visibility") or VISIBILITY_ALL,
        "restricted": bool(notification.get("restricted")),
    }
    return await asyncio.to_thread(_put_for_recipients, unique_recipients, item)


async def sync_pull_providers(session_data: Dict[str, Any]) -> int:
    """Run every registered pull provider for the session user; failures are isolated."""
    published = 0
    for source, provider in list(_pull_providers.items()):
        try:
            published += await provider(session_data)
        except Exception as e:
            logger.error(f"{_LOG_PREFIX} Pull provider {source} failed: {describe_error(e)}")
    return published


# ------------------------------------------------------------------- reading

def encode_cursor(sk: str) -> str:
    return base64.urlsafe_b64encode(json.dumps({"sk": sk}).encode()).decode()


def decode_cursor(cursor: Optional[str]) -> Optional[str]:
    if not cursor:
        return None
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        sk = json.loads(base64.urlsafe_b64decode(padded.encode()).decode()).get("sk")
    except (ValueError, binascii.Error, AttributeError, UnicodeDecodeError) as e:
        raise InvalidCursorError("Invalid cursor") from e
    if not is_notification_sk(sk):
        raise InvalidCursorError("Invalid cursor")
    return sk


def _base_visibility(session_data: Dict[str, Any], item: Dict[str, Any]) -> bool:
    is_agent = is_agent_session(session_data)
    if item.get("visibility") == VISIBILITY_INTERNAL and not is_agent:
        return False
    # Mirrors ticket_query_service.fetch_ticket_detail: restricted_org tickets are hidden
    # from agents outside the restricted-org group; customers keep their own tickets.
    if item.get("restricted") and is_agent and RESTRICTED_ORG_AGENT_GROUP not in (session_data.get("groups") or []):
        return False
    return True


async def _build_visibility_predicate(
    session_data: Dict[str, Any], sources: Iterable[str]
) -> Callable[[Dict[str, Any]], bool]:
    source_predicates: Dict[str, Callable[[Dict[str, Any]], bool]] = {}
    for source in set(sources):
        factory = _source_filters.get(source)
        if factory:
            source_predicates[source] = await factory(session_data)

    def predicate(item: Dict[str, Any]) -> bool:
        if not _base_visibility(session_data, item):
            return False
        source_check = source_predicates.get(item.get("source"))
        return source_check(item) if source_check else True

    return predicate


def _serialize(item: Dict[str, Any], previous_visit_at: Optional[str]) -> Dict[str, Any]:
    created_at = item.get("created_at")
    return {
        "id": item["sk"],
        "source": item.get("source"),
        "category": item.get("category"),
        "title": item.get("title") or "",
        "message": item.get("message") or "",
        "url": item.get("url") if is_safe_relative_url(item.get("url")) else None,
        "resourceType": item.get("resource_type"),
        "resourceId": item.get("resource_id"),
        "actorName": item.get("actor_name"),
        "createdAt": created_at,
        "read": bool(item.get("read_at")),
        "isNew": bool(previous_visit_at and created_at and created_at > previous_visit_at),
    }


def _list_feed_sync(
    session_data: Dict[str, Any],
    limit: int,
    start_sk: Optional[str],
    source: Optional[str],
    unread_only: bool,
    predicate: Callable[[Dict[str, Any]], bool],
) -> Dict[str, Any]:
    repo = get_notification_repo()
    email = session_data["email"]

    collected: List[Dict[str, Any]] = []
    next_sk: Optional[str] = None
    cursor_sk = start_sk
    # Items hidden by filters can leave a page short, so read a few more pages.
    for _ in range(MAX_QUERY_ROUNDS):
        items, last_sk = repo.query_notifications(email, limit, cursor_sk)
        for index, item in enumerate(items):
            if source and item.get("source") != source:
                continue
            if unread_only and item.get("read_at"):
                continue
            if not predicate(item):
                continue
            collected.append(item)
            if len(collected) == limit:
                has_more = index < len(items) - 1 or bool(last_sk)
                next_sk = item["sk"] if has_more else None
                break
        if len(collected) == limit:
            break
        next_sk = last_sk
        if not last_sk:
            break
        cursor_sk = last_sk

    unread_count = sum(1 for item in repo.list_unread(email) if predicate(item))

    visit = repo.get_state(email, VISIT_STATE)
    previous_visit_at = visit.get("previous_visit_at")

    return {
        "items": [_serialize(item, previous_visit_at) for item in collected],
        "nextCursor": encode_cursor(next_sk) if next_sk else None,
        "unreadCount": unread_count,
        "previousVisitAt": previous_visit_at,
    }


async def list_feed(
    session_data: Dict[str, Any],
    limit: int = 20,
    cursor: Optional[str] = None,
    source: Optional[str] = None,
    unread_only: bool = False,
) -> Dict[str, Any]:
    start_sk = decode_cursor(cursor)
    limit = max(1, min(int(limit), MAX_PAGE_SIZE))

    # Source filters may be async (e.g. load a snapshot); resolve them up front so
    # the synchronous DynamoDB loop can apply them to every page.
    predicate = await _build_visibility_predicate(session_data, _source_filters.keys())

    return await asyncio.to_thread(
        _list_feed_sync, session_data, limit, start_sk, source, unread_only, predicate
    )


# --------------------------------------------------------------- read state

async def mark_read(session_data: Dict[str, Any], ids: List[str]) -> int:
    if session_data.get("isImpersonating"):
        return 0
    valid_ids = [sk for sk in (ids or [])[:MAX_MARK_READ_IDS] if is_notification_sk(sk)]
    if not valid_ids:
        return 0
    return await asyncio.to_thread(
        get_notification_repo().mark_read, session_data["email"], valid_ids, utc_now_iso()
    )


async def mark_all_read(session_data: Dict[str, Any]) -> int:
    if session_data.get("isImpersonating"):
        return 0
    return await asyncio.to_thread(
        get_notification_repo().mark_all_read, session_data["email"], utc_now_iso()
    )


def _record_visit_sync(email: str, now: datetime) -> Optional[str]:
    repo = get_notification_repo()
    state = repo.get_state(email, VISIT_STATE)
    last_visit_at = state.get("last_visit_at")
    previous_visit_at = state.get("previous_visit_at")

    starts_new_visit = True
    if last_visit_at:
        try:
            starts_new_visit = now - datetime.fromisoformat(last_visit_at) > VISIT_GAP
        except ValueError:
            starts_new_visit = True

    if starts_new_visit:
        previous_visit_at = last_visit_at
    repo.put_state(
        email,
        VISIT_STATE,
        {"last_visit_at": now.isoformat(), **({"previous_visit_at": previous_visit_at} if previous_visit_at else {})},
    )
    return previous_visit_at


async def record_visit(session_data: Dict[str, Any]) -> Optional[str]:
    """
    Track visits server-side so "new since your last visit" survives devices and
    browsers. Returns the start of the previous visit. Impersonation never mutates
    the customer's state.
    """
    email = session_data["email"]
    if session_data.get("isImpersonating"):
        state = await asyncio.to_thread(get_notification_repo().get_state, email, VISIT_STATE)
        return state.get("previous_visit_at")
    return await asyncio.to_thread(_record_visit_sync, email, datetime.now(timezone.utc))
