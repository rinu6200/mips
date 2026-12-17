import re

from services.product_repo import (
    ProductMasterRepo,
    ProductBomRepo,
    ProductBofRepo
)
from boto3.dynamodb.conditions import Attr

_EVAL_PRODUCT_ID_PATTERN = re.compile(r"\(([A-Za-z0-9]+-\d+)\)\s*$")


# "Sa.Status" is deliberately excluded: boto3 treats the dot as a nested-attribute path,
# so a filter on it never matches.
BOF_SEARCH_FIELDS = [
    "Material",
    "Feature_Name",
    "Versions",
    "Version_Description"
]


class ProductSearchService:

    def __init__(self):
        self.master = ProductMasterRepo()
        self.bom = ProductBomRepo()
        self.bof = ProductBofRepo()

    def get_eccn_for_eval_product(self, eval_license_product: str | None) -> dict | None:
        """
        Resolve the ECCN for an Eval License Product field value.
        Returns None only when the ticket has no eval product at all (not an eval
        request). Otherwise always returns a dict — productId/eccn are None when
        the product couldn't be matched, so the caller can show an explicit
        "unknown" state rather than silently omitting the field.
        """
        if not eval_license_product:
            return None

        match = _EVAL_PRODUCT_ID_PATTERN.search(eval_license_product.strip())
        if not match:
            return {"productId": None, "eccn": None}

        product_id = match.group(1)
        item = self.master.get_by_id(product_id)
        if not item:
            return {"productId": product_id, "eccn": None}

        return {
            "productId": product_id,
            "eccn": item.get("ExportControl_ECCN") or None
        }

    def search_master(self,
        query: str | None,
        limit: int,
        last_evaluated_key: dict | None = None
    ):

        result = self.master.search_paginated_master(
            query=query,
            limit=limit,
            last_evaluated_key=last_evaluated_key,
            search_fields=[
                "ProductId",
                "Name",
                "Recommended Name",
                "Description",
                "MIPS_Business_Unit",
                "Line",
                "Family",
                "Support_Product L1",
                "ProductType",
                "Lifecycle",
                "SalesStatus"
            ]
        )

        items = result["items"]

        return {
            "success": len(items) > 0,
            "message": (
                "MASTER data fetched successfully"
                if items else
                "No MASTER data found"
            ),
            "count": len(items),
            "products": items,
            "lastEvaluatedKey": result["last_evaluated_key"]
        }


    def search_bom(self,
        query: str | None,
        limit: int | None = None,
        last_evaluated_key: dict | None = None
    ):

        result = self.bom.search_paginated(
            query=query,
            limit=limit,
            last_evaluated_key=last_evaluated_key,
            search_fields=[
                "ParentProductId",
                "ComponentProductId",
                "ComponentDescription",
                "Item_Number"
            ]
        )

        items = result["items"]

        return {
            "success": len(items) > 0,
            "message": (
                "BOM data fetched successfully"
                if items else
                "No BOM data found"
            ),
            "count": len(items),
            "products": items,
            "lastEvaluatedKey": result["last_evaluated_key"]
        }
    
        
    def search_paginated_v1_new(
        self,
        query: str | None,
        limit: int | None,
        last_evaluated_key: dict | None = None
    ):

        # result = self.bof.search_paginated_v1_new(
        result = self.bof.search_paginated_v1_new_new_normal(
            query=query,
            limit=limit,
            last_evaluated_key=last_evaluated_key,
            search_fields=BOF_SEARCH_FIELDS
        )

        items = result["items"]

        return {
            "success": len(items) > 0,
            "message": (
                "BOF data fetched successfully"
                if items else
                "No BOF data found"
            ),
            "count": len(items),
            "features": items,
            "lastEvaluatedKey": result["last_evaluated_key"]
        }
        
        
    def search_bof_all(
        self,
        query: str | None,
        limit: int,
        last_evaluated_key: dict | None = None
    ):

        result = self.bof.search_all(
            query=query,
            limit=limit,
            last_evaluated_key=last_evaluated_key,
            search_fields=BOF_SEARCH_FIELDS
        )

        items = result.get("items", [])

        return {
            "success": True,
            "count": len(items),
            "features": items,
            "lastEvaluatedKey": result.get("last_evaluated_key")
        }
    
    def get_bof_features_by_material(self, material: str) -> dict:
        """Return normalized, active BOF features for an exact Material ID."""
        clean_material = str(material or "").strip()
        if not clean_material:
            return {
                "success": False,
                "material": "",
                "count": 0,
                "features": [],
            }

        raw_items = self.bof.get_features_by_material(clean_material)

        deleted_values = {"Y", "YES", "TRUE", "1"}
        features = []
        seen = set()

        for item in raw_items:
            deleted = str(item.get("IsDeleted") or "").strip().upper()
            if deleted in deleted_values:
                continue

            name = str(item.get("Feature_Name") or "").strip()
            versions = str(item.get("Versions") or "").strip()
            version_description = str(item.get("Version_Description") or "").strip()

            status = (
                item.get("Feature_Status")
                or item.get("BOF_Status")
                or item.get("Version_Status")
                or item.get("Sa.Status")
                or ""
            )
            primary_daemon = str(item.get("Primary_Daemon") or "").strip()
            primary_feature = str(item.get("Primary_Fe") or "").strip()

            feature = {
                "name": name,
                "versions": versions,
                "versionDescription": version_description,
                "status": str(status).strip(),
                "primaryDaemon": primary_daemon,
                "primaryFeature": primary_feature,
            }

            identity = (
                name,
                versions,
                version_description,
                feature["status"],
                primary_daemon,
                primary_feature,
            )
            if identity in seen:
                continue
            seen.add(identity)
            features.append(feature)

        features.sort(key=lambda feature: (
            feature["name"].casefold(),
            feature["versions"].casefold(),
            feature["versionDescription"].casefold(),
        ))

        return {
            "success": True,
            "material": clean_material,
            "count": len(features),
            "features": features,
        }
