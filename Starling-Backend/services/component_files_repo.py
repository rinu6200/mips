from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.dynamodb_crud_template import DynamoCrudTemplateRepo


class ComponentFilesRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_COMPONENT_FILES_TABLE",
            table_default_name="starling-component-files",
        )

    def get_component_by_id(self, component_id: str) -> Optional[Dict[str, Any]]:
        return self.get_item(key={"componentId": component_id})

    def get_components_by_ids(self, component_ids: List[str]) -> List[Dict[str, Any]]:
        if not component_ids:
            return []
        keys = [{"componentId": cid} for cid in component_ids]
        return self.batch_get_items(keys)

    def find_component_ids_by_name(self, query: str) -> List[str]:
        """Return every component ID whose friendly name contains `query`.
        Not truncated: callers that build DynamoDB FilterExpressions must batch
        or post-filter when the match list is large. Not cached: renames and
        new components match on the next call.
        """
        needle = (query or "").strip().lower()
        if not needle:
            return []
        scan_kwargs: Dict[str, Any] = {
            "ProjectionExpression": "componentId, component_friendly_name"
        }
        matches: List[str] = []
        while True:
            response = self.table.scan(**scan_kwargs)
            matches.extend(
                str(item["componentId"])
                for item in response.get("Items", [])
                if item.get("componentId") is not None
                and needle in str(item.get("component_friendly_name") or "").lower()
            )
            cursor = response.get("LastEvaluatedKey")
            if not cursor:
                break
            scan_kwargs["ExclusiveStartKey"] = cursor
        return matches
    

_repo: Optional[ComponentFilesRepo] = None


def get_component_files_repo() -> ComponentFilesRepo:
    global _repo
    if _repo is None:
        _repo = ComponentFilesRepo()
    return _repo

