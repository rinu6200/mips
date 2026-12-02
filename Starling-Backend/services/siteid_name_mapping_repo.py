from __future__ import annotations

from typing import Any, Dict, List, Optional
from boto3.dynamodb.conditions import Attr

from services.dynamodb_crud_template import DynamoCrudTemplateRepo


class SiteIdNameMappingRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_SITEID_NAME_MAPPING_TABLE",
            table_default_name="starling-siteid-name-mapping",
        )

    def get_by_id(self, item_id: str) -> Optional[Dict[str, Any]]:
        return self.get_item(key={"id": str(item_id)})

    def batch_get_by_ids(self, item_ids: List[str]) -> List[Dict[str, Any]]:
        keys = [{"id": str(item_id)} for item_id in item_ids]
        return self.batch_get_items(keys)

    def get_mappings_for_ids_with_children(self, item_ids: List[str]) -> List[Dict[str, Any]]:
        """
        Fetch mappings for given IDs, their parent records (if they have parentId),
        and any child records whose parentId is in the given list.
        Returns a combined deduplicated list.
        """
        if not item_ids:
            return []

        # Step 1: Get records for the user's account IDs (fast BatchGetItem)
        records = self.batch_get_by_ids(item_ids)

        # Step 2: Collect parentIds from fetched records that need parent lookup
        id_set = set(str(i) for i in item_ids)
        parent_ids_to_fetch = set()
        for rec in records:
            pid = rec.get("parentId")
            if pid and str(pid) not in id_set:
                parent_ids_to_fetch.add(str(pid))

        # Step 3: Fetch parent records if any
        parent_records = []
        if parent_ids_to_fetch:
            parent_records = self.batch_get_by_ids(list(parent_ids_to_fetch))

        # Step 4: Single scan with OR filter for children whose parentId is in item_ids
        id_list = list(id_set)
        filter_expr = Attr("parentId").eq(id_list[0])
        for pid in id_list[1:]:
            filter_expr = filter_expr | Attr("parentId").eq(pid)

        children = []
        response = self.table.scan(FilterExpression=filter_expr)
        children.extend(response.get("Items", []))
        while "LastEvaluatedKey" in response:
            response = self.table.scan(
                FilterExpression=filter_expr,
                ExclusiveStartKey=response["LastEvaluatedKey"],
            )
            children.extend(response.get("Items", []))

        # Merge + deduplicate by id
        seen = set()
        merged = []
        for item in records + parent_records + children:
            item_id = item.get("id")
            if item_id and item_id not in seen:
                seen.add(item_id)
                merged.append(item)
        return merged


_repo: Optional[SiteIdNameMappingRepo] = None


def get_siteid_name_mapping_repo() -> SiteIdNameMappingRepo:
    global _repo
    if _repo is None:
        _repo = SiteIdNameMappingRepo()
    return _repo
