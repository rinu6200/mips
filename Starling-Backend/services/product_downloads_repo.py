from __future__ import annotations

from typing import Any, Dict, List, Optional

from services.dynamodb_crud_template import DynamoCrudTemplateRepo


class ProductDownloadsRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_PRODUCT_DOWNLOADS_TABLE",
            table_default_name="starling-product-downloads",
        )

    def get_product_by_id(self, product_id: str, fallback_suffix: bool = True) -> Optional[Dict[str, Any]]:
        item = self.get_item(key={"product_id": product_id})
        if not item and fallback_suffix and product_id:
            alt_id = None
            if product_id.endswith("-1"):
                alt_id = product_id[:-2] + "-0"
            elif product_id.endswith("-0"):
                alt_id = product_id[:-2] + "-1"
            if alt_id:
                item = self.get_item(key={"product_id": alt_id})
                if item:
                    item = dict(item)
                    item["product_id"] = product_id
        return item

    def get_downloads_by_product_ids(self, product_ids: List[str]) -> List[Dict[str, Any]]:
        keys = [{"product_id": pid} for pid in product_ids]
        items = self.batch_get_items(keys)
        found_pids = {it.get("product_id") for it in items if it.get("product_id")}
        missing_pids = [pid for pid in product_ids if pid not in found_pids]
        if missing_pids:
            alt_map = {}
            for pid in missing_pids:
                if pid.endswith("-1"):
                    alt_map[pid[:-2] + "-0"] = pid
                elif pid.endswith("-0"):
                    alt_map[pid[:-2] + "-1"] = pid
            if alt_map:
                alt_keys = [{"product_id": alt_pid} for alt_pid in alt_map.keys()]
                alt_items = self.batch_get_items(alt_keys)
                for alt_item in alt_items:
                    alt_pid = alt_item.get("product_id")
                    requested_pid = alt_map.get(alt_pid)
                    if requested_pid:
                        cloned = dict(alt_item)
                        cloned["product_id"] = requested_pid
                        items.append(cloned)
        return items
    
    def get_all_products(self) -> List[Dict[str, Any]]:
        return self.scan_all()


_repo: Optional[ProductDownloadsRepo] = None


def get_product_downloads_repo() -> ProductDownloadsRepo:
    global _repo
    if _repo is None:
        _repo = ProductDownloadsRepo()
    return _repo
