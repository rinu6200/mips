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


_repo: Optional[ComponentFilesRepo] = None


def get_component_files_repo() -> ComponentFilesRepo:
    global _repo
    if _repo is None:
        _repo = ComponentFilesRepo()
    return _repo
