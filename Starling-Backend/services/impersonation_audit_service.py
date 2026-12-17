"""
DynamoDB repository for impersonation audit logs.

Records every action a CAE/Admin performs while impersonating a customer:
session start/end, page views, write-blocked attempts, access denied, and
customer context switches.

Data model (per session):
  pk  = SESSION#{sessionId}
  sk  = {ISO8601_timestamp}#{eventId}

GSIs allow querying by CAE email, customer email, or event type.

Design principles (matching the rest of the codebase):
  - Singleton pattern via get_impersonation_audit_service()
  - Background action writes; lifecycle writes are awaited before returning cookies
  - Never raise on audit failure — log warning and continue
  - Cursor-based pagination via DynamoDB LastEvaluatedKey
  - ISO 8601 UTC timestamps
"""

from __future__ import annotations

import asyncio
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import boto3
from boto3.dynamodb.conditions import Key

from utils.logger import logger


# ---------------------------------------------------------------------------
# Table configuration
# ---------------------------------------------------------------------------

IMPERSONATION_AUDIT_TABLE_NAME = "starling-impersonation-audit-log"
IMPERSONATION_AUDIT_REGION = "us-west-2"

# DynamoDB TTL: keep records for 2 years (seconds)
_TTL_SECONDS = 2 * 365 * 24 * 3600

# Paths that are too noisy to log — health-checks, polling, auth internals
_SKIP_PATH_PREFIXES = (
    "/api/health",
    "/api/auth/session",
    "/api/session",
    "/api/impersonation/status",
)

# Valid event types
EVENT_SESSION_START = "SESSION_START"
EVENT_SESSION_END = "SESSION_END"
EVENT_PAGE_VIEW = "PAGE_VIEW"
EVENT_WRITE_BLOCKED = "WRITE_BLOCKED"
EVENT_ACCESS_DENIED = "ACCESS_DENIED"
EVENT_CONTEXT_SWITCH = "CONTEXT_SWITCH"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ttl_epoch() -> int:
    return int(time.time()) + _TTL_SECONDS


def _normalize_email(value: Optional[str]) -> str:
    return (value or "").strip().lower()


class ImpersonationAuditService:
    """
    Write and query impersonation audit events.

    Writes never raise. Action events run in background tasks; session start
    and end events are awaited so lifecycle responses cannot overtake them.
    """

    def __init__(self) -> None:
        from config.settings import settings

        region = (
            os.environ.get("AWS_REGION")
            or getattr(settings, "AWS_REGION", None)
            or IMPERSONATION_AUDIT_REGION
        )
        table_name = (
            getattr(settings, "DYNAMODB_IMPERSONATION_AUDIT_TABLE", None)
            or IMPERSONATION_AUDIT_TABLE_NAME
        )
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")
        session_token = os.environ.get("AWS_SESSION_TOKEN")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key
            if session_token:
                kwargs["aws_session_token"] = session_token

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    # ------------------------------------------------------------------
    # Write
    # ------------------------------------------------------------------

    async def log_event(
        self,
        *,
        event_type: str,
        session_id: str,
        cae_email: str,
        cae_name: str = "",
        customer_email: str,
        customer_name: str = "",
        ip_address: str = "",
        url_path: str = "",
        http_method: str = "GET",
        http_status: int = 200,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        """
        Persist one audit event.  Never raises — catches all exceptions.

        Await session lifecycle writes; schedule navigation/action writes
        via ``asyncio.create_task(service.log_event(...))``.
        """
        try:
            timestamp = _now_iso()
            event_id = str(uuid.uuid4())
            pk = f"SESSION#{session_id}"
            sk = f"{timestamp}#{event_id}"

            item: Dict[str, Any] = {
                "pk": pk,
                "sk": sk,
                "eventId": event_id,
                "sessionId": session_id,
                "eventType": event_type,
                "timestamp": timestamp,
                "caeEmail": _normalize_email(cae_email),
                "caeName": (cae_name or "").strip(),
                "customerEmail": _normalize_email(customer_email),
                "customerName": (customer_name or "").strip(),
                "ipAddress": (ip_address or "").strip(),
                "urlPath": (url_path or "").strip(),
                "httpMethod": (http_method or "GET").upper(),
                "httpStatus": int(http_status),
                "metadata": metadata or {},
                "ttl": _ttl_epoch(),
            }

            self.table.put_item(Item=item)
            logger.debug(
                f"[ImpersonationAudit] {event_type} logged "
                f"(session={session_id}, cae={cae_email}, customer={customer_email})"
            )
        except Exception as exc:
            logger.warning(f"[ImpersonationAudit] Failed to log {event_type}: {exc}")

    # ------------------------------------------------------------------
    # Query: list all sessions (SESSION_START events, newest first)
    # ------------------------------------------------------------------

    def list_sessions(
        self,
        *,
        cae_email: Optional[str] = None,
        customer_email: Optional[str] = None,
        cae_email_search: Optional[str] = None,
        customer_email_search: Optional[str] = None,
        event_type: Optional[str] = None,
        from_date: Optional[str] = None,
        to_date: Optional[str] = None,
        limit: int = 50,
        next_key: Optional[Dict[str, Any]] = None,
        session_starts_only: bool = False,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """
        Query audit events using the appropriate GSI.

        Email filters are combined with AND. The search variants match
        case-insensitive substrings; exact CAE matching remains available
        for caller scoping. Searches without an exact indexed key use a
        bounded scan and may return an empty page with a continuation key.

        Priority:
          1. cae_email      → cae-email-index
          2. customer_email → customer-email-index
          3. event_type     → event-type-index
          4. (none)         → Scan (admin-only, used sparingly)

        Returns (items, last_evaluated_key) for cursor-based pagination.
        """
        try:
            normalized_cae = _normalize_email(cae_email)
            normalized_customer = _normalize_email(customer_email)
            normalized_cae_search = _normalize_email(cae_email_search)
            normalized_customer_search = _normalize_email(customer_email_search)
            normalized_event_type = EVENT_SESSION_START if session_starts_only else (event_type or "").strip()

            query_kwargs: Dict[str, Any] = {
                "Limit": limit,
            }
            if next_key:
                query_kwargs["ExclusiveStartKey"] = next_key

            if session_starts_only:
                query_kwargs["IndexName"] = "event-type-index"
                query_kwargs["KeyConditionExpression"] = Key("eventType").eq(EVENT_SESSION_START)
            elif normalized_cae:
                query_kwargs["IndexName"] = "cae-email-index"
                query_kwargs["KeyConditionExpression"] = Key("caeEmail").eq(normalized_cae)
            elif normalized_customer:
                query_kwargs["IndexName"] = "customer-email-index"
                query_kwargs["KeyConditionExpression"] = Key("customerEmail").eq(normalized_customer)
            elif normalized_event_type:
                query_kwargs["IndexName"] = "event-type-index"
                query_kwargs["KeyConditionExpression"] = Key("eventType").eq(normalized_event_type)

            # DynamoDB applies these filters after evaluating the bounded page.
            filter_parts: List[str] = []
            expr_names: Dict[str, str] = {}
            expr_values: Dict[str, Any] = {}

            if from_date:
                filter_parts.append("#ts >= :from_date")
                expr_names["#ts"] = "timestamp"
                expr_values[":from_date"] = from_date
            if to_date:
                filter_parts.append("#ts <= :to_date")
                expr_names.setdefault("#ts", "timestamp")
                expr_values[":to_date"] = to_date

            if normalized_cae and query_kwargs.get("IndexName") != "cae-email-index":
                filter_parts.append("#cae = :cae")
                expr_names["#cae"] = "caeEmail"
                expr_values[":cae"] = normalized_cae
            if normalized_customer and query_kwargs.get("IndexName") != "customer-email-index":
                filter_parts.append("#customer = :customer")
                expr_names["#customer"] = "customerEmail"
                expr_values[":customer"] = normalized_customer
            if normalized_event_type and query_kwargs.get("IndexName") != "event-type-index":
                filter_parts.append("#event_type = :event_type")
                expr_names["#event_type"] = "eventType"
                expr_values[":event_type"] = normalized_event_type
            if normalized_cae_search:
                filter_parts.append("contains(#cae_search, :cae_search)")
                expr_names["#cae_search"] = "caeEmail"
                expr_values[":cae_search"] = normalized_cae_search
            if normalized_customer_search:
                filter_parts.append("contains(#customer_search, :customer_search)")
                expr_names["#customer_search"] = "customerEmail"
                expr_values[":customer_search"] = normalized_customer_search

            if filter_parts:
                query_kwargs["FilterExpression"] = " AND ".join(filter_parts)
                if expr_names:
                    query_kwargs["ExpressionAttributeNames"] = expr_names
                if expr_values:
                    query_kwargs["ExpressionAttributeValues"] = {
                        **query_kwargs.get("ExpressionAttributeValues", {}),
                        **expr_values,
                    }

            if "IndexName" in query_kwargs:
                query_kwargs["ScanIndexForward"] = False
                response = self.table.query(**query_kwargs)
            else:
                response = self.table.scan(**query_kwargs)

            items = response.get("Items", [])
            last_key = response.get("LastEvaluatedKey")
            return items, last_key

        except Exception as exc:
            logger.warning(f"[ImpersonationAudit] list_sessions failed: {exc}")
            raise

    def list_session_summaries(
        self, *, limit: int = 20,
        next_key: Optional[Dict[str, Any]] = None, **filters: Any,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """Page session starts newest-first, then aggregate each complete timeline."""
        starts = []
        cursor = next_key
        while len(starts) < limit:
            page, cursor = self.list_sessions(
                **filters, session_starts_only=True,
                limit=limit - len(starts), next_key=cursor,
            )
            starts.extend(page)
            if not cursor:
                break

        summaries = []
        for start in starts:
            events = []
            timeline_cursor = None
            while True:
                page, timeline_cursor = self.get_session_timeline(
                    session_id=start["sessionId"], next_key=timeline_cursor,
                )
                events.extend(page)
                if not timeline_cursor:
                    break
            ends = [event["timestamp"] for event in events if event["eventType"] == EVENT_SESSION_END]
            summaries.append({
                **start,
                "summary": {
                    "endedAt": min(ends) if ends else None,
                    "pageCount": sum(event["eventType"] == EVENT_PAGE_VIEW for event in events),
                    "blockedCount": sum(
                        event["eventType"] == EVENT_WRITE_BLOCKED
                        or (event["eventType"] == EVENT_ACCESS_DENIED and not should_skip_path(event.get("urlPath", "")))
                        for event in events
                    ),
                },
            })
        return summaries, cursor

    # ------------------------------------------------------------------
    # Query: full timeline for a single session
    # ------------------------------------------------------------------

    def get_session_timeline(
        self,
        *,
        session_id: str,
        limit: int = 200,
        next_key: Optional[Dict[str, Any]] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """
        Return all audit events for one impersonation session in
        chronological order (oldest first).
        """
        try:
            query_kwargs: Dict[str, Any] = {
                "KeyConditionExpression": Key("pk").eq(f"SESSION#{session_id}"),
                "ScanIndexForward": True,  # chronological order
                "Limit": limit,
                "ConsistentRead": True,
            }
            if next_key:
                query_kwargs["ExclusiveStartKey"] = next_key

            response = self.table.query(**query_kwargs)
            items = response.get("Items", [])
            last_key = response.get("LastEvaluatedKey")
            return items, last_key

        except Exception as exc:
            logger.warning(f"[ImpersonationAudit] get_session_timeline failed: {exc}")
            raise


# ---------------------------------------------------------------------------
# Singleton accessor
# ---------------------------------------------------------------------------

_impersonation_audit_service: Optional[ImpersonationAuditService] = None


def get_impersonation_audit_service() -> ImpersonationAuditService:
    global _impersonation_audit_service
    if _impersonation_audit_service is None:
        _impersonation_audit_service = ImpersonationAuditService()
    return _impersonation_audit_service


def should_skip_path(path: str) -> bool:
    """Return True for paths too noisy to audit (health-checks, polling, etc.)."""
    if path.rstrip("/") == "/api/admin/context":
        return True
    for prefix in _SKIP_PATH_PREFIXES:
        if path.startswith(prefix):
            return True
    return False
