from functools import reduce
from typing import Any
from operator import or_

from config.settings import settings
from services.dynamodb_crud_template import DynamoCrudTemplateRepo
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError
from utils.logger import logger


# ---------------- BASE ----------------
def build_filter_expression(query: str, search_fields: list[str]):

    conditions = []

    # Always treat as string
    str_query = str(query).strip()

    for field in search_fields:

        #  1. String match (contains)
        conditions.append(Attr(field).contains(str_query))

        #  2. Exact string match
        conditions.append(Attr(field).eq(str_query))

    return reduce(or_, conditions) if conditions else None


def build_contains_filter(query: str, search_fields: list[str]):
    """OR of `contains(field, query)` across the given fields."""

    conditions = [Attr(field).contains(query) for field in search_fields]

    return reduce(or_, conditions) if conditions else None


class BaseProductRepo(DynamoCrudTemplateRepo):

    # Last Teamcenter message applied to a record (its `Request.Time`, ISO UTC).
    FEED_TIME_COLUMN = "TeamcenterMessageTime"

    def feed_update(
        self,
        *,
        key: dict[str, str],
        columns: dict[str, Any],
        defaults: dict[str, str],
        message_time: str,
    ) -> str:
        """
        Create or partially update one record from the Teamcenter feed, in a single
        atomic write. Returns "Created", "Updated" or "Ignored".

        `columns` are overwritten. `defaults` only fill columns the record does not
        have yet, so existing values are never touched. A message older than the last
        one applied (FEED_TIME_COLUMN) is ignored, so a late retry cannot undo a newer
        change. DynamoDB errors propagate so the caller can retry.
        """
        names = {"#time": self.FEED_TIME_COLUMN}
        values = {":time": message_time}
        assignments = ["#time = :time"]

        for i, (column, value) in enumerate(columns.items()):
            names[f"#c{i}"] = column
            values[f":c{i}"] = value
            assignments.append(f"#c{i} = :c{i}")

        missing = {k: v for k, v in defaults.items() if k not in columns}
        for i, (column, value) in enumerate(missing.items()):
            names[f"#d{i}"] = column
            values[f":d{i}"] = value
            assignments.append(f"#d{i} = if_not_exists(#d{i}, :d{i})")

        try:
            response = self.table.update_item(
                Key=key,
                UpdateExpression="SET " + ", ".join(assignments),
                ConditionExpression="attribute_not_exists(#time) OR #time <= :time",
                ExpressionAttributeNames=names,
                ExpressionAttributeValues=values,
                ReturnValues="ALL_OLD",
            )
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return "Ignored"
            raise

        return "Updated" if response.get("Attributes") else "Created"


    def search_all(
        self,
        query: str | None = None,
        limit: int | None = None,
        last_evaluated_key: dict | None = None,
        search_fields: list[str] | None = None
    ):
        all_items = []

        scan_kwargs = {}

        # Add limit only if provided
        if limit:
            scan_kwargs["Limit"] = limit

        if query and search_fields:
            scan_kwargs["FilterExpression"] = build_contains_filter(query, search_fields)

        if last_evaluated_key:
            scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

        while True:

            response = self.table.scan(**scan_kwargs)

            all_items.extend(response.get("Items", []))

            last_key = response.get("LastEvaluatedKey")

            # stop when no more data
            if not last_key:
                break

            # continue from next page
            scan_kwargs["ExclusiveStartKey"] = last_key

        return {
            "items": all_items,
            "last_evaluated_key": None
        }
    
    
    def search_paginated_v1_new_new_normal(
        self,
        query: str | None = None,
        limit: int | None = None,
        last_evaluated_key: dict | None = None,
        search_fields: list[str] | None = None
    ):

        limit = limit or 7000

        scan_kwargs = {
            "Limit": limit
        }

        if query and search_fields:
            scan_kwargs["FilterExpression"] = build_contains_filter(query, search_fields)

        if last_evaluated_key:
            scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

        response = self.table.scan(**scan_kwargs)

        return {
            "items": response.get("Items", []),
            "last_evaluated_key": response.get("LastEvaluatedKey")
        }
   
    def search_paginated(
        self,
        query: str | None = None,
        limit: int | None = None,
        last_evaluated_key: dict | None = None,
        search_fields: list[str] | None = None
    ):

        limit = limit or 7000

        scan_kwargs = {
            "Limit": limit
        }

        if last_evaluated_key:
            scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

        if query and search_fields:
            scan_kwargs["FilterExpression"] = build_filter_expression(query, search_fields)

        response = self.table.scan(**scan_kwargs)

        return {
            "items": response.get("Items", []),
            "last_evaluated_key": response.get("LastEvaluatedKey")
        }
    
    
    def search_paginated_master(
        self,
        query: str | None = None,
        limit: int | None = None,
        last_evaluated_key: dict | None = None,
        search_fields: list[str] | None = None
    ):

        limit = limit or 7000

        scan_kwargs = {
            "Limit": limit
        }

        if last_evaluated_key:
            scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

        if query and search_fields:

            query = query.strip()

            conditions = [
                Attr(field).contains(query)
                for field in search_fields
            ]

            scan_kwargs["FilterExpression"] = reduce(or_, conditions)

        response = self.table.scan(**scan_kwargs)

        return {
            "items": response.get("Items", []),
            "last_evaluated_key": response.get("LastEvaluatedKey")
        }
    
    
# ---------------- MASTER ----------------
class ProductMasterRepo(BaseProductRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_MASTER",
            table_default_name=settings.DYNAMODB_PRODUCT_MASTER
        )

    def get_by_id(self, product_id: str) -> dict | None:
        """
        Direct lookup by ProductId (the table's partition key).
        Fails safe: a DynamoDB error (missing table, IAM gap, throttling) is
        logged and treated as "not found" rather than propagating and taking
        down the calling endpoint.
        """
        try:
            response = self.table.get_item(Key={"ProductId": product_id})
            return response.get("Item")
        except ClientError as e:
            logger.error(f"DynamoDB error fetching ProductId={product_id}: {e}")
            return None

    def apply_feed_update(
        self,
        *,
        product_id: str,
        columns: dict[str, str],
        defaults: dict[str, str],
        message_time: str,
    ) -> str:
        """Create or partially update one product; see BaseProductRepo.feed_update."""
        return self.feed_update(
            key={"ProductId": product_id},
            columns=columns,
            defaults=defaults,
            message_time=message_time,
        )

# ---------------- BOM ----------------
class ProductBomRepo(BaseProductRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_BOM",
            table_default_name=settings.DYNAMODB_PRODUCT_BOM
        )

    def apply_feed_update(
        self,
        *,
        parent_product_id: str,
        component_product_id: str,
        columns: dict[str, str],
        defaults: dict[str, str],
        message_time: str,
    ) -> str:
        """Create or partially update one BOM row; see BaseProductRepo.feed_update."""
        return self.feed_update(
            key={"ParentProductId": parent_product_id, "ComponentProductId": component_product_id},
            columns=columns,
            defaults=defaults,
            message_time=message_time,
        )
     
# ---------------- BOF ----------------
class ProductBofRepo(BaseProductRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_BOF",
            table_default_name=settings.DYNAMODB_PRODUCT_BOF
        )
    def apply_feed_update(
        self,
        *,
        material: str,
        feature_name: str,
        columns: dict[str, Any],
        defaults: dict[str, str],
        message_time: str,
    ) -> str:
        """Create or partially update one BOF row; see BaseProductRepo.feed_update."""
        return self.feed_update(
            key={"Material": material, "Feature_Name": feature_name},
            columns=columns,
            defaults=defaults,
            message_time=message_time,
        )

    def get_features_by_material(self, material: str) -> list[dict]:
        """Return all BOF rows whose Material equals the requested material."""
        clean_material = str(material or "").strip()
        if not clean_material:
            return []

        items = []
        scan_kwargs = {
            "FilterExpression": Attr("Material").eq(clean_material),
        }

        while True:
            response = self.table.scan(**scan_kwargs)
            items.extend(response.get("Items", []))

            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                break
            scan_kwargs["ExclusiveStartKey"] = last_key

        return items
    