"""
DynamoDB repository for admin panel activity logs.

Data model:
- pk = ADMIN_ACTIVITY
- sk = <ISO8601 timestamp>#<logId>

This keeps writes simple and supports reverse chronological listing via
Query on the partition key with ScanIndexForward=False.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import boto3

from utils.logger import logger


# Hardcoded admin activity log table config.
ADMIN_ACTIVITY_LOGS_TABLE_NAME = "starling-admin-activity-logs"
ADMIN_ACTIVITY_LOGS_REGION = "us-west-2"


class AdminActivityLogsRepo:
    def __init__(self):
        region = ADMIN_ACTIVITY_LOGS_REGION
        table_name = ADMIN_ACTIVITY_LOGS_TABLE_NAME
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)
        self.partition_key = "ADMIN_ACTIVITY"

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def _normalize_email(self, value: Optional[str]) -> str:
        return (value or "").strip().lower()

    def create_log(
        self,
        *,
        action: str,
        actor_email: str,
        actor_name: Optional[str],
        target_email: Optional[str],
        target_name: Optional[str],
        group_id: Optional[str],
        group_name: Optional[str],
        outcome: str,
        performed_at: Optional[str] = None,
        ip_address: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        timestamp = performed_at or self._now_iso()
        log_id = str(uuid.uuid4())

        item: Dict[str, Any] = {
            "pk": self.partition_key,
            "sk": f"{timestamp}#{log_id}",
            "logId": log_id,
            "entityType": "admin_activity",
            "timestamp": timestamp,
            "action": action,
            "actorEmail": self._normalize_email(actor_email),
            "actorName": (actor_name or "").strip(),
            "targetEmail": self._normalize_email(target_email),
            "targetName": (target_name or "").strip(),
            "groupId": (group_id or "").strip(),
            "groupName": (group_name or "").strip(),
            "outcome": (outcome or "success").strip().lower(),
            "ipAddress": (ip_address or "").strip(),
            "metadata": metadata or {},
        }

        self.table.put_item(Item=item)
        return item

    def list_logs(
        self,
        *,
        limit: int = 50,
        next_key: Optional[Dict[str, Any]] = None,
        group_id: Optional[str] = None,
        action: Optional[str] = None,
        query: Optional[str] = None,
        actor_emails: Optional[set[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:

        normalized_group = (group_id or "").strip()
        normalized_action = (action or "").strip().lower()
        normalized_query = (query or "").strip().lower()

        collected: List[Dict[str, Any]] = []
        last_key = next_key

        while len(collected) < limit:

            # Ask DynamoDB for more records than we ultimately need,
            # because some records may be removed by our filters.
            query_kwargs: Dict[str, Any] = {
                "IndexName": "logs_by_group",

                # GSI partition key
                "KeyConditionExpression": "groupId = :group_id",

                "ExpressionAttributeValues": {
                    ":group_id": normalized_group,
                },

                # IMPORTANT:
                # False = descending order on timestamp
                # newest -> oldest
                "ScanIndexForward": False,

                # Number of records DynamoDB reads in this page
                "Limit": limit,
            }

            if last_key:
                query_kwargs["ExclusiveStartKey"] = last_key

            response = self.table.query(**query_kwargs)

            for item in response.get("Items", []):

                # Group filter
                if normalized_group:
                    if item.get("groupId") != normalized_group:
                        continue

                # Action filter
                if normalized_action:
                    item_action = str(
                        item.get("action") or ""
                    ).strip().lower()

                    if item_action != normalized_action:
                        continue

                # Text search
                if normalized_query:
                    haystack = " ".join(
                        str(item.get(field) or "")
                        for field in (
                            "actorEmail",
                            "actorName",
                            "targetEmail",
                            "targetName",
                            "groupId",
                            "groupName",
                            "action",
                        )
                    ).lower()

                    if normalized_query not in haystack:
                        continue

                collected.append(item)
                
                if len(collected) >= limit:
                    break

            # VERY IMPORTANT:
            # Continue from the DynamoDB page we just consumed.
            last_key = response.get("LastEvaluatedKey")

            if not last_key:
                break

        return collected[:limit], last_key
    
    def list_logs_old(
        self,
        *,
        limit: int = 50,
        next_key: Optional[Dict[str, Any]] = None,
        group_id: Optional[str] = None,
        action: Optional[str] = None,
        query: Optional[str] = None,
        actor_emails: Optional[set[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        normalized_group = (group_id or "").strip()
        normalized_action = (action or "").strip().lower()
        normalized_query = (query or "").strip().lower()
        normalized_actor_emails = (
            {self._normalize_email(email) for email in actor_emails}
            if actor_emails is not None
            else None
        )

        collected: List[Dict[str, Any]] = []
        last_key = next_key
        max_rounds = 10
        rounds = 0

        while len(collected) < limit and rounds < max_rounds:
            rounds += 1
            query_kwargs: Dict[str, Any] = {
                "KeyConditionExpression": "pk = :pk",
                "ExpressionAttributeValues": {":pk": self.partition_key},
                "Limit": max(limit * 2, 50),
                "ScanIndexForward": False,
            }
            if last_key:
                query_kwargs["ExclusiveStartKey"] = last_key

            response = self.table.query(**query_kwargs)
            items = response.get("Items", [])

            for item in items:
                if normalized_group and item.get("groupId") != normalized_group:
                    continue
                if normalized_action and item.get("action", "").strip().lower() != normalized_action:
                    continue
                if normalized_actor_emails is not None and item.get("actorEmail") not in normalized_actor_emails:
                    continue
                if normalized_query:
                    haystack = " ".join(
                        [
                            str(item.get("actorEmail") or ""),
                            str(item.get("actorName") or ""),
                            str(item.get("targetEmail") or ""),
                            str(item.get("targetName") or ""),
                            str(item.get("groupId") or ""),
                            str(item.get("groupName") or ""),
                            str(item.get("action") or ""),
                        ]
                    ).lower()
                    if normalized_query not in haystack:
                        continue

                collected.append(item)
                if len(collected) >= limit:
                    break

            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                break

        return collected[:limit], last_key


_admin_activity_logs_repo: Optional[AdminActivityLogsRepo] = None


def get_admin_activity_logs_repo() -> AdminActivityLogsRepo:
    global _admin_activity_logs_repo
    if _admin_activity_logs_repo is None:
        _admin_activity_logs_repo = AdminActivityLogsRepo()
    return _admin_activity_logs_repo
