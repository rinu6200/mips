from config.settings import settings
import os
import uuid
import boto3
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from boto3.dynamodb.conditions import Attr
from utils.logger import logger


class SavedFiltersRepo:
    """
    Repository for saved filters.

    DynamoDB table schema:
        Partition key: id (String)
        No sort key.

    Attributes stored per item:
        id, email, name, tab, filters, createdAt, updatedAt
    """

    def __init__(self):
        region = settings.AWS_REGION
        table_name = settings.DYNAMODB_SAVED_FILTERS_TABLE
        access_key = settings.AWS_ACCESS_KEY_ID
        secret_key = settings.AWS_SECRET_ACCESS_KEY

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

    def _clean_item(self, item: Dict[str, Any]) -> Dict[str, Any]:
        """Return item without internal fields."""
        return {k: v for k, v in item.items() if k != "email"}

    def get_saved_filters(self, email: str) -> List[Dict[str, Any]]:
        normalized = self._normalize_email(email)
        try:
            response = self.table.scan(
                FilterExpression=Attr("email").eq(normalized)
            )
            items = [self._clean_item(item) for item in response.get("Items", [])]
            # Handle DynamoDB pagination
            while "LastEvaluatedKey" in response:
                response = self.table.scan(
                    FilterExpression=Attr("email").eq(normalized),
                    ExclusiveStartKey=response["LastEvaluatedKey"]
                )
                items.extend(self._clean_item(item) for item in response.get("Items", []))
            # Sort by createdAt descending
            items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
            return items
        except Exception as e:
            logger.error(f"Error fetching saved filters for {email}: {e}")
            return []

    def create_saved_filter(self, email: str, name: str, tab: str, filters: Dict[str, str]) -> Dict[str, Any]:
        filter_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat() + "Z"
        item = {
            "id": filter_id,
            "email": self._normalize_email(email),
            "name": name,
            "tab": tab,
            "filters": filters,
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        try:
            self.table.put_item(Item=item)
            return self._clean_item(item)
        except Exception as e:
            logger.error(f"Error creating saved filter for {email}: {e}")
            raise

    def update_saved_filter(self, email: str, filter_id: str, name: str, filters: Optional[Dict[str, str]] = None) -> Optional[Dict[str, Any]]:
        now_iso = datetime.now(timezone.utc).isoformat() + "Z"
        try:
            update_expression = "SET #nm = :name, updatedAt = :updatedAt"
            expression_attribute_names = {"#nm": "name"}
            expression_attribute_values = {
                ":name": name,
                ":updatedAt": now_iso,
            }
            if filters is not None:
                update_expression += ", #fl = :filters"
                expression_attribute_names["#fl"] = "filters"
                expression_attribute_values[":filters"] = filters

            response = self.table.update_item(
                Key={"id": filter_id},
                UpdateExpression=update_expression,
                ConditionExpression=Attr("email").eq(self._normalize_email(email)),
                ExpressionAttributeNames=expression_attribute_names,
                ExpressionAttributeValues=expression_attribute_values,
                ReturnValues="ALL_NEW",
            )
            item = response.get("Attributes")
            if item:
                return self._clean_item(item)
            return None
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            logger.warning(f"Saved filter {filter_id} not found or not owned by {email}")
            return None
        except Exception as e:
            logger.error(f"Error updating saved filter {filter_id} for {email}: {e}")
            raise

    def delete_saved_filter(self, email: str, filter_id: str) -> bool:
        try:
            self.table.delete_item(
                Key={"id": filter_id},
                ConditionExpression=Attr("email").eq(self._normalize_email(email)),
            )
            return True
        except self.table.meta.client.exceptions.ConditionalCheckFailedException:
            logger.warning(f"Saved filter {filter_id} not found or not owned by {email}")
            return False
        except Exception as e:
            logger.error(f"Error deleting saved filter {filter_id} for {email}: {e}")
            raise


_saved_filters_repo = None


def get_saved_filters_repo() -> SavedFiltersRepo:
    global _saved_filters_repo
    if _saved_filters_repo is None:
        _saved_filters_repo = SavedFiltersRepo()
    return _saved_filters_repo
