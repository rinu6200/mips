"""
DynamoDB repository for application-managed user IDs.

Table model (simple + extensible):
- pk = EMAIL#<email-lowercase>
- userId = app-generated UUID (stable per email)

You can add more top-level attributes over time (e.g., preferences, metadata).
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

import boto3
from botocore.exceptions import ClientError

from utils.logger import logger


class AppUsersRepo:
    def __init__(self):
        region = os.environ.get("AWS_REGION")
        table_name = os.environ.get("DYNAMODB_APP_USERS_TABLE", "starling-app-users")
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    def _normalize_email(self, email: str) -> str:
        return email.strip().lower()

    def _pk(self, email: str) -> str:
        return f"EMAIL#{self._normalize_email(email)}"

    def get_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        response = self.table.get_item(Key={"pk": self._pk(email)})
        return response.get("Item")

    def create_user(self, email: str) -> Dict[str, Any]:
        now_iso = datetime.utcnow().isoformat() + "Z"
        normalized_email = self._normalize_email(email)
        item = {
            "pk": self._pk(normalized_email),
            "email": normalized_email,
            "userId": str(uuid.uuid4()),
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }

        # Protect against accidental overwrite in concurrent requests
        self.table.put_item(
            Item=item,
            ConditionExpression="attribute_not_exists(pk)",
        )
        return item

    def get_or_create_user(self, email: str) -> Dict[str, Any]:
        existing = self.get_by_email(email)
        if existing:
            return existing

        try:
            return self.create_user(email)
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                # Another request created it between get and put
                existing = self.get_by_email(email)
                if existing:
                    return existing
            logger.error(f"Error creating app user record for {email}: {str(e)}")
            raise




_app_users_repo: Optional[AppUsersRepo] = None


def get_app_users_repo() -> AppUsersRepo:
    global _app_users_repo
    if _app_users_repo is None:
        _app_users_repo = AppUsersRepo()
    return _app_users_repo
