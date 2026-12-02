"""
DynamoDB repository for inbound email reply logs.

Data model:
- inbound_message_id (Partition Key, String) — SES/MIME Message-ID, used for deduplication
- timestamp (ISO 8601 UTC string)
- ttl (Number, Unix epoch timestamp in seconds for 30-day auto-deletion)
- ticket_key (String, Optional)
- sender_email (String)
- status (String: "PROCESSING" | "ACCEPTED" | "ACCEPTED_PARSER_WARN" | "REJECTED" | "UNAUTHENTICATED" | "FORBIDDEN" | "NO_MATCH" | "COMMENT_AMBIGUOUS")
- reason (String, Optional error or rejection explanation)
- subject (String, Optional)
- s3_bucket (String, Optional)
- s3_key (String, Optional)
"""

from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import boto3
from boto3.dynamodb.conditions import Attr
from utils.logger import logger


DEFAULT_INBOUND_EMAIL_LOGS_TABLE = "starling-inbound-email-logs-dev"
RETENTION_PERIOD_SECONDS = 30 * 24 * 60 * 60  # 30 Days


class InboundEmailLogsRepo:
    """Repository for managing inbound email reply logs and deduplication in DynamoDB."""

    def __init__(self, table_name: Optional[str] = None):
        region = os.environ.get("AWS_REGION", "us-west-2")
        self.table_name = (
            table_name
            or os.environ.get("DYNAMODB_INBOUND_EMAIL_LOGS_TABLE")
            or DEFAULT_INBOUND_EMAIL_LOGS_TABLE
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

    def is_message_processed(self, inbound_message_id: str) -> bool:
        """
        Check if an inbound email message ID has already been logged / processed (ACCEPTED or REJECTED).
        Used for SQS / SNS at-least-once delivery deduplication.
        """
        if not inbound_message_id:
            return False

        clean_id = inbound_message_id.strip("<> ").strip()
        if not clean_id:
            return False

        try:
            response = self.table.scan(
                FilterExpression=Attr("inbound_message_id").eq(clean_id) & Attr("status").eq("ACCEPTED"),
                Limit=1,
            )
            return len(response.get("Items", [])) > 0
        except Exception as ex:
            logger.error(f"Failed to check deduplication log for message_id '{clean_id}': {ex}")
            return False

    def claim_processing(
        self,
        *,
        inbound_message_id: str,
        sender_email: str,
        ticket_key: Optional[str] = None,
        subject: Optional[str] = None,
        s3_bucket: Optional[str] = None,
        s3_key: Optional[str] = None,
    ) -> bool:
        """
        Atomically claim this inbound_message_id for processing using a conditional write.
        Returns True if the claim was acquired (this worker should proceed).
        Returns False if another worker already claimed it (duplicate — skip).

        Uses attribute_not_exists(inbound_message_id) so only one concurrent worker wins.
        The record is written with status=PROCESSING and updated to a terminal status
        (ACCEPTED / REJECTED / COMMENT_AMBIGUOUS) once the outcome is known.
        """
        clean_id = (inbound_message_id or "").strip("<> ").strip()
        if not clean_id:
            return True  # No ID to deduplicate on; let processing continue.

        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        ttl = self.calculate_ttl()

        item: Dict[str, Any] = {
            "inbound_message_id": clean_id,
            "sender_email": (sender_email or "").lower().strip(),
            "status": "PROCESSING",
            "timestamp": now_iso,
            "ttl": ttl,
            "ticket_key": ticket_key or "",
            "subject": subject or "",
            "s3_bucket": s3_bucket or "",
            "s3_key": s3_key or "",
        }

        try:
            self.table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(inbound_message_id)",
            )
            return True
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            logger.info(f"claim_processing: inbound_message_id '{clean_id}' already claimed — duplicate.")
            return False
        except Exception as ex:
            logger.error(f"claim_processing: DynamoDB write failed for '{clean_id}': {ex}")
            raise

    def update_claim_status(
        self,
        *,
        inbound_message_id: str,
        status: str,
        reason: Optional[str] = None,
        ticket_key: Optional[str] = None,
    ) -> None:
        """
        Update the status of an existing PROCESSING claim to its terminal state.
        Silently logs on failure — the claim record already exists so deduplication
        is still effective even if this update does not land.
        """
        clean_id = (inbound_message_id or "").strip("<> ").strip()
        if not clean_id:
            return
        try:
            self.table.update_item(
                Key={"inbound_message_id": clean_id},
                UpdateExpression="SET #s = :s, reason = :r, ticket_key = :tk",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={
                    ":s": status,
                    ":r": reason or "",
                    ":tk": ticket_key or "",
                },
            )
        except Exception as ex:
            logger.error(f"update_claim_status: failed to update '{clean_id}' to '{status}': {ex}")

    def create_log(
        self,
        *,
        inbound_message_id: str,
        sender_email: str,
        status: str,
        ticket_key: Optional[str] = None,
        reason: Optional[str] = None,
        subject: Optional[str] = None,
        s3_bucket: Optional[str] = None,
        s3_key: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Record an inbound email log entry with a 30-day TTL policy.
        """
        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        ttl = self.calculate_ttl()
        clean_msg_id = (inbound_message_id or "").strip("<> ").strip()

        item: Dict[str, Any] = {
            "inbound_message_id": clean_msg_id,
            "sender_email": (sender_email or "").lower().strip(),
            "status": status,
            "timestamp": now_iso,
            "ttl": ttl,
            "ticket_key": ticket_key or "",
            "reason": reason or "",
            "subject": subject or "",
            "s3_bucket": s3_bucket or "",
            "s3_key": s3_key or "",
            "details": details or {},
        }

        try:
            self.table.put_item(Item=item)
            logger.info(
                f"Logged inbound email: sender='{sender_email}' ticket='{ticket_key}' "
                f"status={status} msg_id={clean_msg_id}"
            )
        except Exception as ex:
            logger.error(f"Failed to write inbound email log to DynamoDB table '{self.table_name}': {ex}")

        return item
