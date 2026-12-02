import boto3
import os
from typing import List, Dict, Optional
from datetime import datetime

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

    def update_notification_preferences(
        self,
        account_id: str,
        notification_preferences: List[Dict]
    ) -> None:
        """
        Update notification preferences for an agent.
        """
        if not account_id:
            raise ValueError("accountId is required")

        normalized_preferences = []

        for preference in notification_preferences:

            l1_id = str(preference.get("l1Id", "")).strip()

            if not l1_id:
                raise ValueError("l1Id is required")

            all_l2 = bool(preference.get("allL2"))

            item = {
                "l1Id": l1_id,
                "allL2": all_l2,
            }

            if not all_l2:
                item["l2Ids"] = [
                    str(l2_id)
                    for l2_id in preference.get("l2Ids", [])
                    if str(l2_id).strip()
                ]

            normalized_preferences.append(item)

        now_iso = datetime.utcnow().isoformat() + "Z"

        try:
            self.table.update_item(
                Key={
                    "accountId": account_id
                },
                UpdateExpression="""
                    SET notificationPreferences = :preferences,
                        updatedAt = :updatedAt
                """,
                ExpressionAttributeValues={
                    ":preferences": normalized_preferences,
                    ":updatedAt": now_iso,
                },
            )

            logger.info(
                f"Updated notification preferences for account {account_id}"
            )

        except Exception as e:
            logger.error(
                f"Error updating notification preferences for account {account_id}: {str(e)}"
            )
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