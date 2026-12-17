"""
DynamoDB repository for inbound email reply logs.

Data model:
- inbound_message_id (Partition Key, String) — SES/MIME Message-ID, used for deduplication
- timestamp (ISO 8601 UTC string)
- ttl (Number, Unix epoch timestamp in seconds for 30-day auto-deletion)
- ticket_key (String, Optional)
- sender_email (String)
- status (String: "PROCESSING" | "RETRYABLE" | "ACCEPTED" | "ACCEPTED_PARSER_WARN" | "REJECTED" | "UNAUTHENTICATED" | "FORBIDDEN" | "NO_MATCH" | "COMMENT_AMBIGUOUS")
- reason (String, Optional error or rejection explanation)
- attachment_progress (Map, Optional per-attachment upload checkpoints)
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
from botocore.exceptions import ClientError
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
            response = self.table.get_item(
                Key={"inbound_message_id": clean_id},
                ConsistentRead=True,
            )
            return (response.get("Item") or {}).get("status") in {
                "ACCEPTED", "ACCEPTED_PARSER_WARN", "REJECTED", "UNAUTHENTICATED",
                "FORBIDDEN", "NO_MATCH", "COMMENT_AMBIGUOUS",
            }
        except Exception as ex:
            logger.error("Inbound deduplication read failed. table=%s msg_id=%s error_type=%s",
                         self.table_name, clean_id, type(ex).__name__)
            raise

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
        RETRYABLE claims can be atomically reacquired for a safe retry. Other existing
        claims are treated as duplicates.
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
            "attachment_progress": {},
        }

        try:
            self.table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(inbound_message_id)",
            )
            return True
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            try:
                self.table.update_item(
                    Key={"inbound_message_id": clean_id},
                    UpdateExpression="SET #s = :processing, sender_email = :sender, "
                    "ticket_key = :tk, subject = :subject, s3_bucket = :bucket, s3_key = :key",
                    ConditionExpression="#s = :retryable",
                    ExpressionAttributeNames={"#s": "status"},
                    ExpressionAttributeValues={
                        ":processing": "PROCESSING",
                        ":retryable": "RETRYABLE",
                        ":sender": item["sender_email"],
                        ":tk": item["ticket_key"],
                        ":subject": item["subject"],
                        ":bucket": item["s3_bucket"],
                        ":key": item["s3_key"],
                    },
                )
                return True
            except self.table.meta.client.exceptions.ConditionalCheckFailedException:
                return False
            except Exception as ex:
                logger.error("Inbound retry claim failed. table=%s msg_id=%s error_type=%s",
                             self.table_name, clean_id, type(ex).__name__)
                raise
        except Exception as ex:
            logger.error("Inbound processing claim failed. table=%s msg_id=%s error_type=%s",
                         self.table_name, clean_id, type(ex).__name__)
            raise

    def get_attachment_progress(self, inbound_message_id: str) -> Dict[str, Any]:
        clean_id = (inbound_message_id or "").strip("<> ").strip()
        if not clean_id:
            return {}
        try:
            response = self.table.get_item(
                Key={"inbound_message_id": clean_id},
                ConsistentRead=True,
            )
        except ClientError as ex:
            error = ex.response.get("Error", {})
            logger.exception(
                "Inbound attachment progress failed. operation=GetItem table=%s msg_id=%s error_code=%s error_message=%s",
                self.table_name, clean_id, error.get("Code"), error.get("Message"),
            )
            raise
        item = response.get("Item") or {}
        progress = item.get("attachment_progress")
        return progress if isinstance(progress, dict) else {}

    def mark_retryable(self, inbound_message_id: str) -> None:
        """Release only pre-comment PROCESSING claims; never reopen a comment submission."""
        clean_id = inbound_message_id.strip("<> ").strip()
        try:
            self.table.update_item(
                Key={"inbound_message_id": clean_id},
                UpdateExpression="SET #s = :retryable",
                ConditionExpression="#s = :processing",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":retryable": "RETRYABLE", ":processing": "PROCESSING"},
            )
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            return

    def update_attachment_progress(
        self,
        inbound_message_id: str,
        attachment_key: str,
        checkpoint: Dict[str, Any],
    ) -> None:
        clean_id = (inbound_message_id or "").strip("<> ").strip()
        if not clean_id:
            raise ValueError("Inbound message ID is required for attachment checkpoint")
        try:
            self.table.update_item(
                Key={"inbound_message_id": clean_id},
                UpdateExpression="SET attachment_progress.#attachment = :checkpoint",
                ExpressionAttributeNames={"#attachment": attachment_key},
                ExpressionAttributeValues={":checkpoint": checkpoint},
            )
        except ClientError as ex:
            error = ex.response.get("Error", {})
            logger.exception(
                "Inbound attachment progress failed. operation=UpdateItem table=%s msg_id=%s error_code=%s error_message=%s",
                self.table_name, clean_id, error.get("Code"), error.get("Message"),
            )
            raise

    def update_claim_status(
        self,
        *,
        inbound_message_id: str,
        status: str,
        reason: Optional[str] = None,
        ticket_key: Optional[str] = None,
        raise_on_error: bool = False,
    ) -> None:
        """
        Update the status of an existing PROCESSING claim to its terminal state.
        Silently logs on failure — the claim record already exists so deduplication
        is still effective even if this update does not land, unless raise_on_error
        is requested by a caller that must not treat a failed update as successful.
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
            logger.error("Inbound status update failed. msg_id=%s status=%s error_type=%s",
                         clean_id, status, type(ex).__name__)
            if raise_on_error:
                raise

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
            logger.error("Inbound audit write failed. table=%s msg_id=%s status=%s error_type=%s",
                         self.table_name, clean_msg_id, status, type(ex).__name__)
            raise

        return item
