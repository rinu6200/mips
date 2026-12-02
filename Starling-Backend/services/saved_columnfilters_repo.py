"""
DynamoDB repository for user-saved preferences (e.g. ticket table column visibility).

Table model:
  Partition key: email (String)
  No sort key.

Item structure:
  {
    "email": "user@company.com",
    "preferences": {
      "ticketsTableColumns": ["type", "id", "caseNumber", ...]
    }
  }
"""

from __future__ import annotations

import os
from typing import Any, Dict, Optional

import boto3
from botocore.exceptions import ClientError

from config.settings import settings
from utils.logger import logger


class SavedFiltersRepo:
    def __init__(self):
        region = settings.AWS_REGION
        table_name = settings.DYNAMODB_SAVED_COLUMN_FILTERS_TABLE
        access_key = settings.AWS_ACCESS_KEY_ID
        secret_key = settings.AWS_SECRET_ACCESS_KEY

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)
        self._table_name = table_name
        logger.info(f"SavedFiltersRepo initialized with table: {table_name}")

    def _normalize_email(self, email: str) -> str:
        return email.strip().lower()

    def get_saved_preferences(self, email: str) -> Dict[str, Any]:
        """
        Look up user preferences by authenticated user's email.
        Returns preferences dict, or {} if item doesn't exist.
        """
        normalized_email = self._normalize_email(email)
        try:
            response = self.table.get_item(Key={"email": normalized_email})
            item = response.get("Item")
            if not item:
                return {}
            prefs = item.get("preferences")
            return prefs if isinstance(prefs, dict) else {}
        except ClientError as e:
            logger.error(f"Error reading saved preferences for {email} from {self._table_name}: {e}")
            raise

    def update_saved_preference(self, email: str, pref_key: str, value: Any) -> Dict[str, Any]:
        """
        Update a specific preference key under `preferences` map for the given email.
        If value is None, removes the preference key from the map without deleting the item.
        Preserves other preference keys under the `preferences` map.
        """
        normalized_email = self._normalize_email(email)

        if value is None:
            return self.remove_saved_preference(normalized_email, pref_key)

        try:
            # Step 1: Ensure top-level preferences map exists
            self.table.update_item(
                Key={"email": normalized_email},
                UpdateExpression="SET #p = if_not_exists(#p, :empty_map)",
                ExpressionAttributeNames={"#p": "preferences"},
                ExpressionAttributeValues={":empty_map": {}},
            )

            # Step 2: Set specific preference key inside the preferences map
            response = self.table.update_item(
                Key={"email": normalized_email},
                UpdateExpression="SET #p.#k = :val",
                ExpressionAttributeNames={
                    "#p": "preferences",
                    "#k": pref_key,
                },
                ExpressionAttributeValues={
                    ":val": value,
                },
                ReturnValues="ALL_NEW",
            )
            item = response.get("Attributes", {})
            prefs = item.get("preferences")
            return prefs if isinstance(prefs, dict) else {}
        except ClientError as e:
            logger.error(f"Error updating saved preference for {email} in {self._table_name}: {e}")
            raise

    def remove_saved_preference(self, email: str, pref_key: str) -> Dict[str, Any]:
        """
        Remove a specific preference key from the `preferences` map without deleting
        the item or any other preference keys.
        """
        normalized_email = self._normalize_email(email)

        try:
            response = self.table.update_item(
                Key={"email": normalized_email},
                UpdateExpression="REMOVE #p.#k",
                ExpressionAttributeNames={
                    "#p": "preferences",
                    "#k": pref_key,
                },
                ReturnValues="ALL_NEW",
            )
            item = response.get("Attributes", {})
            prefs = item.get("preferences")
            return prefs if isinstance(prefs, dict) else {}
        except ClientError as e:
            code = e.response.get("Error", {}).get("Code")
            # If the item or preferences attribute does not exist yet, removing a path is a no-op
            if code in ("ValidationException", "ResourceNotFoundException"):
                logger.info(f"Remove preference for non-existent path/item for {email}: {e}")
                return self.get_saved_preferences(normalized_email)
            logger.error(f"Error removing saved preference for {email} in {self._table_name}: {e}")
            raise


_saved_filters_repo: Optional[SavedFiltersRepo] = None


def get_saved_filters_repo() -> SavedFiltersRepo:
    global _saved_filters_repo
    if _saved_filters_repo is None:
        _saved_filters_repo = SavedFiltersRepo()
    return _saved_filters_repo
