"""
Reusable DynamoDB CRUD template for future tables.

How to use:
1) Copy this file and rename class/function names for your table.
2) Set your env var name in `table_env_var`.
3) Define key builders (pk/sk helpers) based on your table model.

Supports:
- Create (with optional conditional create)
- Read by key
- Update (dynamic UpdateExpression)
- Upsert (put)
- Delete
- Query by partition key
- Scan (with pagination)
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

import boto3
from botocore.exceptions import ClientError

from utils.logger import logger


class DynamoCrudTemplateRepo:
    """Generic CRUD repository template for a DynamoDB table."""

    def __init__(
        self,
        *,
        table_env_var: str,
        table_default_name: str,
        region_env_var: str = "AWS_REGION",
    ):
        region = os.environ.get(region_env_var)
        table_name = os.environ.get(table_env_var, table_default_name)
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError(f"{region_env_var} not set in environment")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)
        self.table_name = table_name

    @staticmethod
    def now_iso() -> str:
        return datetime.utcnow().isoformat() + "Z"

    # ----------------------------
    # CREATE
    # ----------------------------
    def create_item(
        self,
        item: Dict[str, Any],
        *,
        condition_expression: Optional[str] = None,
        expression_attribute_names: Optional[Dict[str, str]] = None,
        expression_attribute_values: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Create item in table.

        Pass `condition_expression="attribute_not_exists(pk)"` (or key attrs)
        to avoid accidental overwrite.
        """
        kwargs: Dict[str, Any] = {"Item": item}
        if condition_expression:
            kwargs["ConditionExpression"] = condition_expression
        if expression_attribute_names:
            kwargs["ExpressionAttributeNames"] = expression_attribute_names
        if expression_attribute_values:
            kwargs["ExpressionAttributeValues"] = expression_attribute_values

        self.table.put_item(**kwargs)
        return item

    # ----------------------------
    # READ
    # ----------------------------
    def get_item(self, key: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        response = self.table.get_item(Key=key)
        return response.get("Item")

    def batch_get_items(self, keys: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Batch read up to 100 keys per call chunk."""
        if not keys:
            return []

        items: List[Dict[str, Any]] = []
        for i in range(0, len(keys), 100):
            chunk = keys[i : i + 100]
            response = self.table.meta.client.batch_get_item(
                RequestItems={self.table_name: {"Keys": chunk}}
            )
            items.extend(response.get("Responses", {}).get(self.table_name, []))
        return items

    # ----------------------------
    # UPDATE
    # ----------------------------
    def update_item(
        self,
        *,
        key: Dict[str, Any],
        updates: Dict[str, Any],
        condition_expression: Optional[str] = None,
        return_values: str = "ALL_NEW",
    ) -> Dict[str, Any]:
        """
        Dynamically update attributes from `updates` dict.

        Example:
            update_item(key={"pk": "A", "sk": "B"}, updates={"status": "done"})
        """
        if not updates:
            raise ValueError("updates cannot be empty")

        expr_names: Dict[str, str] = {}
        expr_values: Dict[str, Any] = {}
        set_parts: List[str] = []

        for idx, (field, value) in enumerate(updates.items()):
            name_key = f"#f{idx}"
            value_key = f":v{idx}"
            expr_names[name_key] = field
            expr_values[value_key] = value
            set_parts.append(f"{name_key} = {value_key}")

        update_expression = "SET " + ", ".join(set_parts)

        kwargs: Dict[str, Any] = {
            "Key": key,
            "UpdateExpression": update_expression,
            "ExpressionAttributeNames": expr_names,
            "ExpressionAttributeValues": expr_values,
            "ReturnValues": return_values,
        }
        if condition_expression:
            kwargs["ConditionExpression"] = condition_expression

        response = self.table.update_item(**kwargs)
        return response.get("Attributes", {})

    # ----------------------------
    # UPSERT
    # ----------------------------
    def upsert_item(self, item: Dict[str, Any]) -> Dict[str, Any]:
        """Insert or replace full item."""
        self.table.put_item(Item=item)
        return item

    def batch_upsert_items(self, items: List[Dict[str, Any]]) -> int:
        """Batch upsert up to 25 items per call chunk. Returns count written."""
        if not items:
            return 0

        written = 0
        for i in range(0, len(items), 25):
            chunk = items[i : i + 25]
            with self.table.batch_writer() as batch:
                for item in chunk:
                    batch.put_item(Item=item)
            written += len(chunk)
        return written

    # ----------------------------
    # DELETE
    # ----------------------------
    def delete_item(
        self,
        *,
        key: Dict[str, Any],
        condition_expression: Optional[str] = None,
        expression_attribute_names: Optional[Dict[str, str]] = None,
        expression_attribute_values: Optional[Dict[str, Any]] = None,
    ) -> bool:
        kwargs: Dict[str, Any] = {"Key": key}
        if condition_expression:
            kwargs["ConditionExpression"] = condition_expression
        if expression_attribute_names:
            kwargs["ExpressionAttributeNames"] = expression_attribute_names
        if expression_attribute_values:
            kwargs["ExpressionAttributeValues"] = expression_attribute_values

        self.table.delete_item(**kwargs)
        return True

    # ----------------------------
    # LIST / SEARCH
    # ----------------------------
    def query_by_pk(
        self,
        *,
        pk_name: str,
        pk_value: Any,
        index_name: Optional[str] = None,
        limit: Optional[int] = None,
        scan_index_forward: bool = True,
    ) -> List[Dict[str, Any]]:
        """
        Query items by partition key.
        Works on base table or an index.
        """
        kwargs: Dict[str, Any] = {
            "KeyConditionExpression": f"{pk_name} = :pk",
            "ExpressionAttributeValues": {":pk": pk_value},
            "ScanIndexForward": scan_index_forward,
        }

        if index_name:
            kwargs["IndexName"] = index_name
        if limit:
            kwargs["Limit"] = limit

        items: List[Dict[str, Any]] = []
        while True:
            response = self.table.query(**kwargs)
            items.extend(response.get("Items") or [])
            if limit:
                break
            start_key = response.get("LastEvaluatedKey")
            if not start_key:
                break
            kwargs["ExclusiveStartKey"] = start_key
        return items

    def scan_all(
        self,
        *,
        limit_per_page: int = 100,
        max_pages: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        """Scan all items with pagination safeguards."""
        items: List[Dict[str, Any]] = []
        scan_kwargs: Dict[str, Any] = {"Limit": limit_per_page}
        page_count = 0

        while True:
            response = self.table.scan(**scan_kwargs)
            items.extend(response.get("Items", []))
            page_count += 1

            if max_pages and page_count >= max_pages:
                break

            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                break

            scan_kwargs["ExclusiveStartKey"] = last_key

        return items


# ------------------------------------------------------------------
# Template singleton factory (copy/rename for your actual repo)
# ------------------------------------------------------------------
_table_repos: Dict[str, DynamoCrudTemplateRepo] = {}


def get_table_repo(table_env_var: str, table_default_name: str) -> DynamoCrudTemplateRepo:
    """One shared client per table. Callers pass the env var and its default name."""
    cache_key = f"{table_env_var}:{table_default_name}"
    repo = _table_repos.get(cache_key)
    if repo is None:
        repo = DynamoCrudTemplateRepo(
            table_env_var=table_env_var,
            table_default_name=table_default_name,
        )
        _table_repos[cache_key] = repo
    return repo


_template_repo: Optional[DynamoCrudTemplateRepo] = None


def get_dynamodb_crud_template_repo() -> DynamoCrudTemplateRepo:
    """
    Example factory usage:
    - table_env_var="DYNAMODB_EXAMPLE_TABLE"
    - table_default_name="starling-example"
    """
    global _template_repo
    if _template_repo is None:
        _template_repo = DynamoCrudTemplateRepo(
            table_env_var="DYNAMODB_EXAMPLE_TABLE",
            table_default_name="starling-example",
        )
    return _template_repo


# ------------------------------------------------------------------
# Optional helper patterns you can copy into real repos
# ------------------------------------------------------------------
def safe_create_no_overwrite(repo: DynamoCrudTemplateRepo, item: Dict[str, Any]) -> Tuple[bool, Optional[Dict[str, Any]]]:
    """
    Example: create only if primary key does not exist.
    Returns (created, item_or_none).
    """
    try:
        created = repo.create_item(
            item,
            condition_expression="attribute_not_exists(pk)",
        )
        return True, created
    except ClientError as e:
        code = e.response.get("Error", {}).get("Code")
        if code == "ConditionalCheckFailedException":
            logger.info("Item already exists; skipped create")
            return False, None
        logger.error(f"Error creating item conditionally: {str(e)}")
        raise
