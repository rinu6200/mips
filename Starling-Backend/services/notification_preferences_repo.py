import boto3
import os
from typing import List, Dict, Optional
from datetime import datetime
from botocore.exceptions import ClientError

from utils.logger import logger


class NotificationPreferencesRepo:
    """
    Repository for managing agent notification preferences.
    """

    def __init__(self):
        region = os.getenv("AWS_REGION")
        table_name = os.getenv(
            "DYNAMODB_STARLING_JSM_AGENTS_TABLE"
        )
        access_key = os.getenv("AWS_ACCESS_KEY_ID")
        secret_key = os.getenv("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs = {"region_name": region}

        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)

        self.table = dynamodb.Table(table_name)

    def _fetch_agent_item(self, account_id: str) -> Dict:
        try:
            response = self.table.get_item(
                Key={"accountId": account_id},
                ConsistentRead=True,
            )
            return (response.get("Item") if isinstance(response, dict) else {}) or {}
        except Exception as e:
            logger.error(
                f"Error fetching existing agent item for account {account_id} before update: {str(e)}"
            )
            raise

    @staticmethod
    def _build_update_kwargs(
        account_id: str,
        normalized_preferences: List[Dict],
        now_iso: str,
        metadata_fields: List[tuple],
        existing_item: Dict,
    ) -> Dict:
        update_clauses = [
            "notificationPreferences = :preferences",
            "updatedAt = :updatedAt",
        ]
        condition_clauses = []
        expr_values = {
            ":preferences": normalized_preferences,
            ":updatedAt": now_iso,
        }
        expr_names = {}

        for expr_attr, attr_name, value in metadata_fields:
            if not value:
                continue

            current = existing_item.get(attr_name)
            if current is not None and str(current).strip():
                continue

            val_key = f":{attr_name}"
            update_clauses.append(f"{expr_attr} = {val_key}")
            checks = [
                f"attribute_not_exists({expr_attr})",
                f"attribute_type({expr_attr}, :nullType)",
                f"{expr_attr} = :emptyStr",
            ]
            if isinstance(current, str) and current:
                prev_key = f":prev_{attr_name}"
                checks.append(f"{expr_attr} = {prev_key}")
                expr_values[prev_key] = current
            condition_clauses.append("(" + " OR ".join(checks) + ")")

            expr_values[val_key] = value
            if expr_attr.startswith("#"):
                expr_names[expr_attr] = attr_name

        update_kwargs = {
            "Key": {"accountId": account_id},
            "UpdateExpression": "SET " + ", ".join(update_clauses),
            "ExpressionAttributeValues": expr_values,
        }
        if expr_names:
            update_kwargs["ExpressionAttributeNames"] = expr_names
        if condition_clauses:
            expr_values[":nullType"] = "NULL"
            expr_values[":emptyStr"] = ""
            update_kwargs["ConditionExpression"] = " AND ".join(condition_clauses)

        return update_kwargs

    def update_notification_preferences(
        self,
        account_id: str,
        notification_preferences: List[Dict],
        display_name: Optional[str] = None,
        email: Optional[str] = None,
        role: str = "Agent",
    ) -> None:
        """
        Update notification preferences for an agent.
        If no entry exists yet for the accountId (or agent metadata is missing/blank),
        populates displayName, email, and role without overwriting existing values.
        """
        if not account_id:
            raise ValueError("accountId is required")

        normalized_preferences = []
        for preference in notification_preferences:
            l1_id = str(preference.get("l1Id", "")).strip()
            if not l1_id:
                raise ValueError("l1Id is required")

            all_l2 = bool(preference.get("allL2"))
            item = {"l1Id": l1_id, "allL2": all_l2}
            if not all_l2:
                item["l2Ids"] = [
                    str(l2_id)
                    for l2_id in preference.get("l2Ids", [])
                    if str(l2_id).strip()
                ]
            normalized_preferences.append(item)

        now_iso = datetime.utcnow().isoformat() + "Z"
        metadata_fields = [
            ("#role", "role", (role or "").strip()),
            ("displayName", "displayName", (display_name or "").strip()),
            ("email", "email", (email or "").strip()),
        ]

        max_attempts = 3
        for attempt in range(max_attempts):
            existing_item = self._fetch_agent_item(account_id)
            update_kwargs = self._build_update_kwargs(
                account_id=account_id,
                normalized_preferences=normalized_preferences,
                now_iso=now_iso,
                metadata_fields=metadata_fields,
                existing_item=existing_item,
            )

            try:
                self.table.update_item(**update_kwargs)
                logger.info(f"Updated notification preferences for account {account_id}")
                return
            except ClientError as e:
                error_code = e.response.get("Error", {}).get("Code")
                if error_code == "ConditionalCheckFailedException" and attempt < max_attempts - 1:
                    logger.info(
                        f"Concurrent metadata update detected for account {account_id}; "
                        f"retrying ({attempt + 1}/{max_attempts})"
                    )
                    continue
                logger.error(f"Error updating notification preferences for account {account_id}: {str(e)}")
                raise
            except Exception as e:
                logger.error(f"Error updating notification preferences for account {account_id}: {str(e)}")
                raise

    def get_notification_preferences(
        self,
        account_id: str
        ) -> List:
        """
        Get notification preferences for an agent.
        """

        if not account_id:
            raise ValueError("accountId is required")

        try:
            response = self.table.get_item(
            Key={
                "accountId": account_id
                }
             )
            item = response.get("Item", {})
            return item.get("notificationPreferences", [])
            
        except Exception as e:
            logger.error(
            f"Error fetching notification preferences for account {account_id}: {str(e)}"
        )
        raise


_notification_preferences_repo: Optional[
    NotificationPreferencesRepo
] = None


def get_notification_preferences_repo() -> NotificationPreferencesRepo:
    global _notification_preferences_repo

    if _notification_preferences_repo is None:
        _notification_preferences_repo = NotificationPreferencesRepo()

    return _notification_preferences_repo