from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set
from boto3.dynamodb.conditions import Attr

from services.dynamodb_crud_template import DynamoCrudTemplateRepo

_SEARCH_FIELDS = ("product_id", "product_name", "product_line", "product_family")

_PRODUCTS_PROJECTION = (
    "product_id, product_name, product_line, product_family, components"
)

COUNT_SCAN_SEGMENTS = 8

MAX_FILTER_COMPONENT_IDS = 40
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

    def get_products_page(
        self,
        *,
        limit: int,
        last_evaluated_key: Optional[Dict[str, Any]] = None,
        query: Optional[str] = None,
        component_ids: Optional[List[str]] = None,
        lmd: Optional[str] = None,
    ) -> Dict[str, Any]:
        normalized_component_ids = [str(cid) for cid in (component_ids or []) if cid is not None]
        post_filter_components = (
            set(normalized_component_ids)
            if len(normalized_component_ids) > MAX_FILTER_COMPONENT_IDS
            else None
        )
        filter_component_ids = (
            None if post_filter_components is not None else normalized_component_ids
        )
        filter_expression = self._build_search_filter(
            query,
            component_ids=filter_component_ids,
            lmd=lmd,
            include_product_fields=post_filter_components is None,
        )
        if post_filter_components is not None:
            filter_expression = self._build_lmd_filter(lmd)

        scan_kwargs: Dict[str, Any] = {
            "ProjectionExpression": _PRODUCTS_PROJECTION,
        }
        if filter_expression is not None:
            scan_kwargs["FilterExpression"] = filter_expression
        if last_evaluated_key:
            scan_kwargs["ExclusiveStartKey"] = last_evaluated_key

        items: List[Dict[str, Any]] = []
        cursor = last_evaluated_key
        while True:
            remaining = limit - len(items)
            if remaining <= 0:
                break
            scan_kwargs["Limit"] = remaining
            response = self.table.scan(**scan_kwargs)
            page_items = response.get("Items", [])
            if post_filter_components is not None:
                page_items = [
                    item
                    for item in page_items
                    if self._item_matches_search(item, query, post_filter_components, lmd)
                ]
            items.extend(page_items)
            cursor = response.get("LastEvaluatedKey")
            if len(items) >= limit or not cursor:
                break
            scan_kwargs["ExclusiveStartKey"] = cursor

        if len(items) > limit:
            items = items[:limit]
            cursor = {"product_id": items[-1]["product_id"]}

        return {
            "items": items,
            "last_evaluated_key": cursor,
        }
    
    @staticmethod
    def _build_lmd_filter(lmd: Optional[str]):
        normalized = (lmd or "").strip().upper()
        if normalized == "MIPS":
            return Attr("product_id").contains("-1")
        if normalized == "SNPS":
            return Attr("product_id").contains("-0")
        return None
    @classmethod
    def _build_search_filter(
        cls,
        query: Optional[str],
        component_ids: Optional[List[str]] = None,
        lmd: Optional[str] = None,
        *,
        include_product_fields: bool = True,
    ):
        """Substring / exact match on product fields, plus component-id / LMD filters."""
        conditions = []
        search_query = (query or "").strip() if include_product_fields else ""
        if search_query:
            normalized_lmd = search_query.upper()
            if normalized_lmd == "MIPS":
                conditions.append(Attr("product_id").contains("-1"))
            elif normalized_lmd == "SNPS":
                conditions.append(Attr("product_id").contains("-0"))
            else:
                partial_fields = ("product_id", "product_name")
                upper_query = search_query.upper()
                variants = list(dict.fromkeys((search_query, upper_query)))
                for variant in variants:
                    conditions.extend(
                        Attr(field).contains(variant) for field in partial_fields
                    )
                exact_fields = ("product_line", "product_family")
                for field in exact_fields:
                    for variant in variants:
                        conditions.append(Attr(field).eq(variant))
        conditions.extend(Attr("components").contains(cid) for cid in component_ids or [])
        expression = None
        if conditions:
            expression = conditions[0]
            for condition in conditions[1:]:
                expression = expression | condition
        lmd_filter = cls._build_lmd_filter(lmd)
        if lmd_filter is not None and expression is not None:
            return expression & lmd_filter
        if lmd_filter is not None:
            return lmd_filter
        return expression

    @staticmethod
    def _item_matches_search(
        item: Dict[str, Any],
        query: Optional[str],
        component_ids: Set[str],
        lmd: Optional[str] = None,
    ) -> bool:
        product_id = str(item.get("product_id") or "")
        normalized_lmd = (lmd or "").strip().upper()
        if normalized_lmd == "MIPS" and "-1" not in product_id:
            return False
        if normalized_lmd == "SNPS" and "-0" not in product_id:
            return False
        search_query = (query or "").strip()
        if search_query:
            normalized = search_query.upper()
            if normalized == "MIPS":
                return "-1" in product_id
            if normalized == "SNPS":
                return "-0" in product_id
            upper_query = search_query.upper()
            variants = {search_query, upper_query}
            product_name = str(item.get("product_name") or "")
            if any(v in product_id or v in product_name for v in variants):
                return True
            product_line = str(item.get("product_line") or "")
            product_family = str(item.get("product_family") or "")
            if any(v == product_line or v == product_family for v in variants):
                return True
        raw_components = item.get("components") or []
        if isinstance(raw_components, (list, set, tuple)):
            item_component_ids = {str(cid) for cid in raw_components}
        else:
            item_component_ids = set()
        return bool(item_component_ids & component_ids)

    
    def count_products(self, segments: int = COUNT_SCAN_SEGMENTS) -> int:
        """Exact, live number of products in the table.."""
        if segments <= 1:
            return self._count_segment(segment=0, total_segments=1)
        with ThreadPoolExecutor(max_workers=segments) as executor:
            futures = [
                executor.submit(
                    self._count_segment,
                    segment=segment,
                    total_segments=segments,
                )
                for segment in range(segments)
            ]
            return sum(future.result() for future in futures)
        
    def _count_segment(self, *, segment: int, total_segments: int) -> int:
        """Count one segment of the table, following its scan cursor."""
        scan_kwargs: Dict[str, Any] = {
            "Select": "COUNT",
            "Segment": segment,
            "TotalSegments": total_segments,
        }
        total = 0
        while True:
            response = self.table.scan(**scan_kwargs)
            total += response["Count"]
            cursor = response.get("LastEvaluatedKey")
            if not cursor:
                break
            scan_kwargs["ExclusiveStartKey"] = cursor
        return total


_repo: Optional[ProductDownloadsRepo] = None


def get_product_downloads_repo() -> ProductDownloadsRepo:
    global _repo
    if _repo is None:
        _repo = ProductDownloadsRepo()
    return _repo
