"""
DynamoDB repository for email dispatch logs.

Data model:
- log_id (Partition Key, String UUID)
- timestamp (ISO 8601 UTC string)
- ttl (Number, Unix epoch timestamp in seconds for 30-day auto-deletion)
- ticket_key (String)
- event_type (String: e.g. "ACTIVITY_CHANGE", "COMMENT_MENTION")
- subject (String)
- to_emails (List of Strings)
- cc_emails (List of Strings)
- bcc_emails (List of Strings)
- status (String: "sent" | "failed")
- message_ids (List of Strings)
- error (String, Optional)
"""

from __future__ import annotations

import os
import uuid
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import boto3
from utils.logger import logger


DEFAULT_EMAIL_LOGS_TABLE = "starling-email-logs-dev"
RETENTION_PERIOD_SECONDS = 30 * 24 * 60 * 60  # 30 Days


class EmailLogsRepo:
    """Repository for managing outgoing email notification logs in DynamoDB."""

    def __init__(self, table_name: Optional[str] = None):
        region = os.environ.get("AWS_REGION", "us-west-2")
        self.table_name = (
            table_name
            or os.environ.get("DYNAMODB_EMAIL_LOGS_TABLE")
            or DEFAULT_EMAIL_LOGS_TABLE
        )
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(self.table_name)

    @staticmethod
    def calculate_ttl(retention_seconds: int = RETENTION_PERIOD_SECONDS) -> int:
        """Calculate epoch timestamp in seconds for DynamoDB 30-day TTL auto-deletion."""
        return int(time.time()) + retention_seconds

    def create_log(
        self,
        *,
        ticket_key: str,
        event_type: str,
        subject: str,
        to_emails: Optional[List[str]] = None,
        cc_emails: Optional[List[str]] = None,
        bcc_emails: Optional[List[str]] = None,
        status: str = "sent",
        message_ids: Optional[List[str]] = None,
        error: Optional[str] = None,
        action_by_user_id: Optional[str] = None,
        action_by_email: Optional[str] = None,
        org_id: Optional[str] = None,
        recipient_delivery_details: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Record an email log entry with a 30-day TTL policy.
        """
        log_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        ttl = self.calculate_ttl()

        item: Dict[str, Any] = {
            "log_id": log_id,
            "action_by_user_id": action_by_user_id or "",
            "action_by_email": action_by_email or "",
            "org_id": org_id or "",
            "event_type": event_type or "ACTIVITY_CHANGE",
            "timestamp": now_iso,
            "ttl": ttl,
            "ticket_key": ticket_key or "",
            "subject": subject or "",
            "to_emails": [e for e in (to_emails or []) if e],
            "cc_emails": [e for e in (cc_emails or []) if e],
            "bcc_emails": [e for e in (bcc_emails or []) if e],
            "status": status,
            "message_ids": [m for m in (message_ids or []) if m],
            "recipient_delivery_details": recipient_delivery_details or {},
        }

        if error:
            item["error"] = error

        try:
            self.table.put_item(Item=item)
            logger.info(f"Logged email dispatch {log_id} for ticket '{ticket_key}' (Status: {status}, TTL: {ttl})")
        except Exception as ex:
            logger.error(f"Failed to write email log to DynamoDB table '{self.table_name}': {ex}")

        return item
