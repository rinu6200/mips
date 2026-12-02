from __future__ import annotations

from typing import Any, Dict, List, Optional
from datetime import datetime
from boto3.dynamodb.conditions import Attr
from services.dynamodb_crud_template import DynamoCrudTemplateRepo
from utils.logger import logger


class MipsEntitlementsRepo(DynamoCrudTemplateRepo):

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_MIPS_ENTITLEMENTS_TABLE",
            table_default_name="starling-mips-entitlements",
        )

    def get_entitlements_by_site_id(self, site_id: str) -> List[Dict[str, Any]]:
        """
        Scan/query entitlements for a given site_id (handling string & numeric formats).
        """
        if not site_id:
            return []

        target_str = str(site_id).strip()
        target_int = int(target_str) if target_str.isdigit() else None

        if target_int is not None:
            filter_expr = Attr("SiteId").eq(target_str) | Attr("SiteId").eq(target_int) | Attr("siteId").eq(target_str) | Attr("siteId").eq(target_int)
        else:
            filter_expr = Attr("SiteId").eq(target_str) | Attr("siteId").eq(target_str)

        items: List[Dict[str, Any]] = []
        try:
            response = self.table.scan(FilterExpression=filter_expr)
            items.extend(response.get("Items", []))
            while "LastEvaluatedKey" in response:
                response = self.table.scan(
                    FilterExpression=filter_expr,
                    ExclusiveStartKey=response["LastEvaluatedKey"],
                )
                items.extend(response.get("Items", []))
        except Exception as e:
            logger.error(f"[MipsEntitlementsRepo] Error scanning entitlements for site {site_id}: {e}")

        return items

    def get_active_entitlements_by_site_id(self, site_id: str) -> List[Dict[str, Any]]:
        """
        Get entitlements for site_id and filter for active ones: today <= EntitlementEndDate.
        """
        entitlements = self.get_entitlements_by_site_id(site_id)
        today_str = datetime.now().strftime("%Y-%m-%d")
        
        active_items = []
        for item in entitlements:
            end_date = item.get("EntitlementEndDate") or item.get("entitlementEndDate") or ""
            # If end_date is present, verify today <= end_date
            if end_date:
                # Support YYYY-MM-DD string comparison or ISO timestamp
                end_date_str = str(end_date).split("T")[0].strip()
                if today_str <= end_date_str:
                    active_items.append(item)
                else:
                    logger.info(f"[MipsEntitlementsRepo] Entitlement {item.get('EntitlementNumber')} expired on {end_date_str}")
            else:
                # If no end date specified, consider active
                active_items.append(item)

        return active_items

    def get_active_product_numbers_for_site(self, site_id: str) -> List[str]:
        """
        Return unique list of active ProductNumbers for a given site_id.
        """
        active_entitlements = self.get_active_entitlements_by_site_id(site_id)
        product_numbers = set()
        for item in active_entitlements:
            p_num = item.get("ProductNumber") or item.get("productNumber") or item.get("ProductPackage") or item.get("productPackage")
            if p_num:
                product_numbers.add(str(p_num).strip())
        return sorted(list(product_numbers))


_repo: Optional[MipsEntitlementsRepo] = None


def get_mips_entitlements_repo() -> MipsEntitlementsRepo:
    global _repo
    if _repo is None:
        _repo = MipsEntitlementsRepo()
    return _repo
