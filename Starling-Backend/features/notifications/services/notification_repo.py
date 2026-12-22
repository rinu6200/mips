"""
DynamoDB repository for the per-user "What's New" feed.

Table model (single table, on-demand billing, TTL attribute ``ttl``):
- pk (partition key, S): lower-cased email of the authenticated portal user.
- sk (sort key, S):
    * ``N#<created_at ISO-8601 UTC>#<dedupe_key>`` -> one notification.
      ``dedupe_key`` is deterministic per source event (e.g. the ticket
      activity_id), so re-processing an event never creates a duplicate.
    * ``STATE#<name>`` -> per-user bookkeeping (e.g. visit tracking).
      State items never carry a TTL.

Every read/write takes the owner email as an explicit argument; callers must
pass the email from the authenticated session, never from client input.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from config.settings import settings

# Partition key attribute name of the provisioned tables (staging and production);
# the sort key is "sk".
PARTITION_KEY = "pk"

NOTIFICATION_SK_PREFIX = "N#"
STATE_SK_PREFIX = "STATE#"

# Hard cap on items touched by bulk operations so one request stays bounded.
MAX_BULK_ITEMS = 500


def normalize_email(email: Optional[str]) -> str:
    return (email or "").strip().lower()


def build_notification_sk(created_at: str, dedupe_key: str) -> str:
    return f"{NOTIFICATION_SK_PREFIX}{created_at}#{dedupe_key}"


def is_notification_sk(sk: Any) -> bool:
    return isinstance(sk, str) and sk.startswith(NOTIFICATION_SK_PREFIX) and len(sk) <= 512


class NotificationRepo:
    def __init__(self, table: Any = None):
        if table is not None:
            self.table = table
            return

        region = os.environ.get("AWS_REGION") or settings.AWS_REGION
        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs: Dict[str, Any] = {"region_name": region}
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(settings.DYNAMODB_USER_NOTIFICATIONS_TABLE)

    # ------------------------------------------------------------------ writes

    def put_notification(self, user_email: str, notification: Dict[str, Any]) -> bool:
        """Insert a notification once. Returns False when it already exists (dedupe)."""
        owner = normalize_email(user_email)
        if not owner:
            return False

        created_at = notification["created_at"]
        sk = build_notification_sk(created_at, notification["dedupe_key"])
        retention_days = max(int(settings.USER_NOTIFICATIONS_RETENTION_DAYS or 90), 1)
        expires = datetime.now(timezone.utc) + timedelta(days=retention_days)

        item = {
            **notification,
            PARTITION_KEY: owner,
            "sk": sk,
            "ttl": int(expires.timestamp()),
        }
        try:
            self.table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(sk)",
            )
            return True
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def mark_read(self, user_email: str, sks: Iterable[str], read_at: str) -> int:
        owner = normalize_email(user_email)
        updated = 0
        for sk in list(sks)[:MAX_BULK_ITEMS]:
            if not is_notification_sk(sk):
                continue
            try:
                self.table.update_item(
                    Key={PARTITION_KEY: owner, "sk": sk},
                    UpdateExpression="SET read_at = :read_at",
                    ConditionExpression="attribute_exists(sk) AND attribute_not_exists(read_at)",
                    ExpressionAttributeValues={":read_at": read_at},
                )
                updated += 1
            except ClientError as e:
                if e.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
        return updated

    def mark_all_read(self, user_email: str, read_at: str) -> int:
        unread_sks: List[str] = []
        start_key = None
        while len(unread_sks) < MAX_BULK_ITEMS:
            kwargs: Dict[str, Any] = {
                "KeyConditionExpression": Key(PARTITION_KEY).eq(normalize_email(user_email))
                & Key("sk").begins_with(NOTIFICATION_SK_PREFIX),
                "FilterExpression": Attr("read_at").not_exists(),
                "ProjectionExpression": "sk",
            }
            if start_key:
                kwargs["ExclusiveStartKey"] = start_key
            response = self.table.query(**kwargs)
            unread_sks.extend(item["sk"] for item in response.get("Items", []))
            start_key = response.get("LastEvaluatedKey")
            if not start_key:
                break
        return self.mark_read(user_email, unread_sks, read_at)

    # ------------------------------------------------------------------- reads

    def query_notifications(
        self,
        user_email: str,
        limit: int,
        exclusive_start_sk: Optional[str] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[str]]:
        """Newest-first page of the owner's notifications and the sk to resume after."""
        owner = normalize_email(user_email)
        kwargs: Dict[str, Any] = {
            "KeyConditionExpression": Key(PARTITION_KEY).eq(owner)
            & Key("sk").begins_with(NOTIFICATION_SK_PREFIX),
            "ScanIndexForward": False,
            "Limit": limit,
        }
        if exclusive_start_sk:
            kwargs["ExclusiveStartKey"] = {PARTITION_KEY: owner, "sk": exclusive_start_sk}
        response = self.table.query(**kwargs)
        last_key = response.get("LastEvaluatedKey") or {}
        return response.get("Items", []), last_key.get("sk")

    def list_unread(self, user_email: str) -> List[Dict[str, Any]]:
        """Unread notifications (bounded); callers apply visibility rules before counting."""
        items: List[Dict[str, Any]] = []
        start_key = None
        while len(items) < MAX_BULK_ITEMS:
            kwargs: Dict[str, Any] = {
                "KeyConditionExpression": Key(PARTITION_KEY).eq(normalize_email(user_email))
                & Key("sk").begins_with(NOTIFICATION_SK_PREFIX),
                "FilterExpression": Attr("read_at").not_exists(),
            }
            if start_key:
                kwargs["ExclusiveStartKey"] = start_key
            response = self.table.query(**kwargs)
            items.extend(response.get("Items", []))
            start_key = response.get("LastEvaluatedKey")
            if not start_key:
                break
        return items[:MAX_BULK_ITEMS]

    # ------------------------------------------------------------------- state

    def get_state(self, user_email: str, name: str) -> Dict[str, Any]:
        response = self.table.get_item(
            Key={PARTITION_KEY: normalize_email(user_email), "sk": f"{STATE_SK_PREFIX}{name}"},
            ConsistentRead=True,
        )
        return response.get("Item") or {}

    def put_state(self, user_email: str, name: str, attributes: Dict[str, Any]) -> None:
        self.table.put_item(
            Item={
                **attributes,
                PARTITION_KEY: normalize_email(user_email),
                "sk": f"{STATE_SK_PREFIX}{name}",
            }
        )


_notification_repo: Optional[NotificationRepo] = None


def get_notification_repo() -> NotificationRepo:
    global _notification_repo
    if _notification_repo is None:
        _notification_repo = NotificationRepo()
    return _notification_repo
