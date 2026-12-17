"""
Immutable audit trail for Software Evaluation Agreement acceptances.

Data model:
- S3 (Object Lock, Compliance mode): one JSON object per acceptance, keyed by
  acceptanceId. This is the source of truth - the actual legal record.
- DynamoDB: pk = AGREEMENT_ACCEPTANCE, sk = <ISO8601 timestamp>#<acceptanceId>.
  A queryable index over the S3 records (via GSI1 on ticketId, GSI2 on
  userEmail) - not itself the immutable record, just fast lookup.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import boto3
from botocore.config import Config

from config.settings import settings
from utils.logger import logger


def jira_timestamp_to_utc_iso(jira_ts: str) -> Optional[str]:
    """
    Converts Jira's native 'created' format (e.g. "2026-09-02T00:45:52.135-0700")
    to the UTC ISO8601 ("...Z") format used throughout the audit trail.
    """
    try:
        return (
            datetime.strptime(jira_ts, "%Y-%m-%dT%H:%M:%S.%f%z")
            .astimezone(timezone.utc)
            .isoformat()
            .replace("+00:00", "Z")
        )
    except (ValueError, TypeError) as e:
        logger.error(f"Could not parse Jira timestamp '{jira_ts}': {e}")
        return None


class AgreementAcceptanceAuditService:
    # Caps the ticketId+userEmail path, which reads a ticket's GSI-1 rows in
    # full before filtering. A ticket normally has one acceptance record, so
    # this is a runaway guard rather than an expected limit.
    MAX_TICKET_FILTER_PAGES = 20

    def __init__(
        self,
        *,
        bucket_name: Optional[str] = None,
        table_name: Optional[str] = None,
    ):
        region = settings.AWS_REGION or "us-west-2"

        client_kwargs: Dict[str, Any] = {"region_name": region}
        if settings.AWS_ACCESS_KEY_ID and settings.AWS_SECRET_ACCESS_KEY:
            client_kwargs["aws_access_key_id"] = settings.AWS_ACCESS_KEY_ID
            client_kwargs["aws_secret_access_key"] = settings.AWS_SECRET_ACCESS_KEY

        self.bucket_name = bucket_name or settings.S3_EVAL_AGREEMENT_AUDIT_BUCKET
        self.s3 = boto3.client(
            "s3", config=Config(signature_version="s3v4"), **client_kwargs
        )

        dynamodb = boto3.resource("dynamodb", **client_kwargs)
        self.table = dynamodb.Table(table_name or settings.DYNAMODB_EVAL_AGREEMENT_AUDIT_TABLE)
        self.partition_key = "AGREEMENT_ACCEPTANCE"

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def record_acceptance(
        self,
        *,
        ticket_id: str,
        user_email: str,
        account_id: Optional[str],
        agreement_version: str,
        accepted_at: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Writes the immutable S3 record first (source of truth), then the
        DynamoDB index row pointing to it. Raises on failure - callers should
        not treat this as best-effort, since a silently-dropped write defeats
        the purpose of the audit trail.

        accepted_at: UTC ISO8601 ("...Z") to align with the Jira ticket's own
        created time; falls back to the current time if not supplied (e.g. the
        Jira lookup failed).
        """
        acceptance_id = str(uuid.uuid4())
        created_at = accepted_at or self._now_iso()

        payload = {
            "acceptanceId": acceptance_id,
            "ticketId": ticket_id,
            "userEmail": (user_email or "").strip().lower(),
            "accountId": account_id or "",
            "acceptedAt": created_at,
            "agreementVersion": agreement_version,
        }
        payload_bytes = json.dumps(payload, sort_keys=True).encode("utf-8")
        checksum = hashlib.sha256(payload_bytes).hexdigest()
        object_key = f"{acceptance_id}.json"

        put_object_response = self.s3.put_object(
            Bucket=self.bucket_name,
            Key=object_key,
            Body=payload_bytes,
            ContentType="application/json",
        )
        s3_version_id = put_object_response.get("VersionId")

        item = {
            "pk": self.partition_key,
            "sk": f"{created_at}#{acceptance_id}",
            "acceptanceId": acceptance_id,
            "ticketId": ticket_id,
            "userEmail": (user_email or "").strip().lower(),
            "accountId": account_id or "",
            "agreementVersion": agreement_version,
            "createdAt": created_at,
            "s3Bucket": self.bucket_name,
            "s3Key": object_key,
            "s3VersionId": s3_version_id or "",
            "sha256Checksum": checksum,
        }
        self.table.put_item(Item=item)

        logger.info(
            f"Agreement acceptance recorded: acceptanceId={acceptance_id}, "
            f"ticketId={ticket_id}, userEmail={payload['userEmail']}"
        )
        return item

    def count_acceptances(
        self,
        *,
        ticket_id: Optional[str] = None,
        user_email: Optional[str] = None,
    ) -> int:
        """
        Exact total matching the given filters (mirrors list_acceptances'
        index selection). Paginates through Select=COUNT queries rather than
        a single page, so it stays accurate as the table grows - this is
        low-volume audit data, so a full count scan per search is cheap.

        Both filters given: no single index covers ticketId+userEmail
        together, so this queries GSI-1 (ticketId) across all pages and
        counts matches in-memory, same approach list_acceptances uses for
        a single page.
        """
        normalized_ticket_id = (ticket_id or "").strip()
        normalized_email = (user_email or "").strip().lower()

        if normalized_ticket_id and normalized_email:
            total = 0
            exclusive_start_key = None
            while True:
                query_kwargs: Dict[str, Any] = {
                    "IndexName": "GSI-1",
                    "KeyConditionExpression": "ticketId = :v",
                    "ExpressionAttributeValues": {":v": normalized_ticket_id},
                    "ProjectionExpression": "userEmail",
                }
                if exclusive_start_key:
                    query_kwargs["ExclusiveStartKey"] = exclusive_start_key
                response = self.table.query(**query_kwargs)
                total += sum(
                    1 for item in response.get("Items", [])
                    if item.get("userEmail") == normalized_email
                )
                exclusive_start_key = response.get("LastEvaluatedKey")
                if not exclusive_start_key:
                    break
            return total

        query_kwargs = {"Select": "COUNT"}
        if normalized_ticket_id:
            query_kwargs["IndexName"] = "GSI-1"
            query_kwargs["KeyConditionExpression"] = "ticketId = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": normalized_ticket_id}
        elif normalized_email:
            query_kwargs["IndexName"] = "GSI-2"
            query_kwargs["KeyConditionExpression"] = "userEmail = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": normalized_email}
        else:
            query_kwargs["KeyConditionExpression"] = "pk = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": self.partition_key}

        total = 0
        exclusive_start_key = None
        while True:
            if exclusive_start_key:
                query_kwargs["ExclusiveStartKey"] = exclusive_start_key
            response = self.table.query(**query_kwargs)
            total += response.get("Count", 0)
            exclusive_start_key = response.get("LastEvaluatedKey")
            if not exclusive_start_key:
                break
        return total

    def list_acceptances(
        self,
        *,
        limit: int = 50,
        next_key: Optional[Dict[str, Any]] = None,
        ticket_id: Optional[str] = None,
        user_email: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """
        No filter: query the base table (pk=AGREEMENT_ACCEPTANCE), newest first.
        ticket_id given: query GSI-1 (ticketId).
        user_email given: query GSI-2 (userEmail).
        Both given: no index covers both, so every GSI-1 row for the ticket is
        read, filtered by userEmail, then sliced. DynamoDB applies Limit to the
        rows it reads *before* any filtering, so capping the query up front
        could hand back an empty page while matches sat further in - and a
        ticket's acceptance set is small enough (normally one row) to read
        whole. That path pages on an {"offset": n} cursor instead of a
        DynamoDB key.
        """
        normalized_ticket_id = (ticket_id or "").strip()
        normalized_email = (user_email or "").strip().lower()

        if normalized_ticket_id and normalized_email:
            matching: List[Dict[str, Any]] = []
            exclusive_start_key = None
            pages = 0
            while True:
                ticket_query_kwargs: Dict[str, Any] = {
                    "ScanIndexForward": False,
                    "IndexName": "GSI-1",
                    "KeyConditionExpression": "ticketId = :v",
                    "ExpressionAttributeValues": {":v": normalized_ticket_id},
                }
                if exclusive_start_key:
                    ticket_query_kwargs["ExclusiveStartKey"] = exclusive_start_key
                response = self.table.query(**ticket_query_kwargs)
                matching.extend(
                    item for item in response.get("Items", [])
                    if item.get("userEmail") == normalized_email
                )
                exclusive_start_key = response.get("LastEvaluatedKey")
                pages += 1
                if not exclusive_start_key or pages >= self.MAX_TICKET_FILTER_PAGES:
                    break

            offset = 0
            if next_key:
                try:
                    offset = max(int(next_key.get("offset", 0)), 0)
                except (TypeError, ValueError):
                    offset = 0

            next_offset = offset + limit
            last_key = {"offset": next_offset} if next_offset < len(matching) else None
            return matching[offset:next_offset], last_key

        query_kwargs: Dict[str, Any] = {"ScanIndexForward": False, "Limit": limit}
        if normalized_ticket_id:
            query_kwargs["IndexName"] = "GSI-1"
            query_kwargs["KeyConditionExpression"] = "ticketId = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": normalized_ticket_id}
        elif normalized_email:
            query_kwargs["IndexName"] = "GSI-2"
            query_kwargs["KeyConditionExpression"] = "userEmail = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": normalized_email}
        else:
            query_kwargs["KeyConditionExpression"] = "pk = :v"
            query_kwargs["ExpressionAttributeValues"] = {":v": self.partition_key}

        if next_key:
            query_kwargs["ExclusiveStartKey"] = next_key

        response = self.table.query(**query_kwargs)
        return response.get("Items", []), response.get("LastEvaluatedKey")


_agreement_acceptance_audit_service: Optional[AgreementAcceptanceAuditService] = None
_training_nda_audit_service: Optional[AgreementAcceptanceAuditService] = None


def get_agreement_acceptance_audit_service() -> AgreementAcceptanceAuditService:
    global _agreement_acceptance_audit_service
    if _agreement_acceptance_audit_service is None:
        _agreement_acceptance_audit_service = AgreementAcceptanceAuditService()
    return _agreement_acceptance_audit_service


def get_training_nda_audit_service() -> AgreementAcceptanceAuditService:
    global _training_nda_audit_service
    if _training_nda_audit_service is None:
        bucket = settings.S3_TRAINING_NDA_AUDIT_BUCKET
        table = settings.DYNAMODB_TRAINING_NDA_AUDIT_TABLE
        if not bucket or not table:
            logger.error(
                "[agreement_audit] S3_TRAINING_NDA_AUDIT_BUCKET and DYNAMODB_TRAINING_NDA_AUDIT_TABLE must be configured"
            )
            raise RuntimeError(
                "S3_TRAINING_NDA_AUDIT_BUCKET and DYNAMODB_TRAINING_NDA_AUDIT_TABLE must be configured"
            )
        logger.info(
            f"[agreement_audit] Initializing Training NDA audit service bucket={bucket} table={table}"
        )
        _training_nda_audit_service = AgreementAcceptanceAuditService(
            bucket_name=bucket,
            table_name=table,
        )
    return _training_nda_audit_service
