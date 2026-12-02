from __future__ import annotations

from typing import Any, Dict, List, Optional
from services.dynamodb_crud_template import DynamoCrudTemplateRepo
from utils.logger import logger


def _unwrap_dynamo_val(val: Any) -> Any:
    """Helper to unwrap raw DynamoDB JSON types if present."""
    if isinstance(val, dict):
        if "S" in val:
            return val["S"]
        if "N" in val:
            try:
                return int(val["N"]) if "." not in val["N"] else float(val["N"])
            except ValueError:
                return val["N"]
        if "L" in val:
            return [_unwrap_dynamo_val(x) for x in val["L"]]
        if "M" in val:
            return {k: _unwrap_dynamo_val(v) for k, v in val["M"].items()}
        return {k: _unwrap_dynamo_val(v) for k, v in val.items()}
    if isinstance(val, list):
        return [_unwrap_dynamo_val(x) for x in val]
    return val


class MipsComponentsRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_MIPS_COMPONENTS_TABLE",
            table_default_name="starling-mips-components",
        )

    def _normalize_component(self, item: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not item:
            return None
        unwrapped = _unwrap_dynamo_val(item)

        component_id = str(
            unwrapped.get("componentId")
            or unwrapped.get("ComponentId")
            or unwrapped.get("id")
            or ""
        )
        link = (
            unwrapped.get("Link")
            or unwrapped.get("link")
            or unwrapped.get("url")
            or unwrapped.get("path")
            or ""
        )
        friendly_name = (
            unwrapped.get("component_friendly_name")
            or unwrapped.get("componentFriendlyName")
            or unwrapped.get("name")
            or unwrapped.get("ComponentName")
            or f"Component {component_id}"
        )

        return {
            **unwrapped,
            "componentId": component_id,
            "Link": link,
            "component_friendly_name": friendly_name,
        }

    def get_component_by_id(self, component_id: str) -> Optional[Dict[str, Any]]:
        """Fetch a single component by componentId (partition key of starling-mips-components)."""
        if not component_id:
            return None
        item = self.get_item(key={"componentId": str(component_id)})
        return self._normalize_component(item)

    def get_components_by_ids(self, component_ids: List[str]) -> List[Dict[str, Any]]:
        """Fetch multiple components by componentIds (partition key: componentId)."""
        if not component_ids:
            return []
        keys = [{"componentId": str(cid)} for cid in component_ids if str(cid).strip()]
        items = self.batch_get_items(keys)
        return [self._normalize_component(it) for it in items if it]


_repo: Optional[MipsComponentsRepo] = None


def get_mips_components_repo() -> MipsComponentsRepo:
    global _repo
    if _repo is None:
        _repo = MipsComponentsRepo()
    return _repo
