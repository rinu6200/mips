from functools import reduce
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

# ---------------- BOM ----------------
class ProductBomRepo(BaseProductRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_BOM",
            table_default_name=settings.DYNAMODB_PRODUCT_BOM
        )
     
# ---------------- BOF ----------------
class ProductBofRepo(BaseProductRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_BOF",
            table_default_name=settings.DYNAMODB_PRODUCT_BOF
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
    