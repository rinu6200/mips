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


class MipsProductsRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_MIPS_PRODUCTS_TABLE",
            table_default_name="starling-mips-products",
        )

    def _normalize_product(self, item: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not item:
            return None
        unwrapped = _unwrap_dynamo_val(item)
        
        # Standardize field names
        product_number = (
            unwrapped.get("ProductNumber")
            or unwrapped.get("productNumber")
            or unwrapped.get("product_id")
            or unwrapped.get("ProductNum")
            or ""
        )
        product_name = (
            unwrapped.get("ProductName")
            or unwrapped.get("productName")
            or unwrapped.get("product_name")
            or str(product_number)
        )
        product_line = (
            unwrapped.get("ProductLine")
            or unwrapped.get("productLine")
            or unwrapped.get("product_line")
            or "MIPS Products"
        )
        product_family = (
            unwrapped.get("ProductFamily")
            or unwrapped.get("productFamily")
            or unwrapped.get("product_family")
            or "MIPS Packages"
        )
        product_description = (
            unwrapped.get("ProductDescription")
            or unwrapped.get("productDescription")
            or unwrapped.get("product_description")
            or ""
        )

        # ComponentIds is a list of strings in the new starling-mips-products table.
        # boto3.resource auto-deserializes DynamoDB types, so elements arrive as plain strings.
        raw_components = (
            unwrapped.get("ComponentIds")
            or unwrapped.get("componentIds")
            or unwrapped.get("components")
            or []
        )
        if isinstance(raw_components, str):
            component_ids = [c.strip() for c in raw_components.split(",") if c.strip()]
        elif isinstance(raw_components, list):
            component_ids = [str(c).strip() for c in raw_components if c is not None and str(c).strip()]
        else:
            component_ids = []


        return {
            **unwrapped,
            "product_id": str(product_number),
            "ProductNumber": str(product_number),
            "product_name": product_name,
            "ProductName": product_name,
            "product_line": product_line,
            "product_family": product_family,
            "product_description": product_description,
            "components": component_ids,
            "ComponentIds": component_ids,
        }

    def get_product_by_number(self, product_number: str) -> Optional[Dict[str, Any]]:
        """Fetch a single product by ProductNumber (partition key of starling-mips-products)."""
        if not product_number:
            return None
        item = self.get_item(key={"ProductNumber": str(product_number)})
        return self._normalize_product(item)

    def get_products_by_numbers(self, product_numbers: List[str]) -> List[Dict[str, Any]]:
        """Fetch multiple products by ProductNumbers (partition key: ProductNumber)."""
        if not product_numbers:
            return []
        keys = [{"ProductNumber": str(p)} for p in product_numbers if str(p).strip()]
        items = self.batch_get_items(keys)
        return [self._normalize_product(it) for it in items if it]

    def get_all_products(self) -> List[Dict[str, Any]]:
        """Scan all products in table."""
        items = self.scan_all()
        return [self._normalize_product(it) for it in items if it]


_repo: Optional[MipsProductsRepo] = None


def get_mips_products_repo() -> MipsProductsRepo:
    global _repo
    if _repo is None:
        _repo = MipsProductsRepo()
    return _repo
