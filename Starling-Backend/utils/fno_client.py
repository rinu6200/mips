import re
"""
FNO (FlexNet Operations) API Client

Handles all logic for constructing base URLs, setting up tokens, and making async API calls to FNO.
"""

import httpx
import xml.etree.ElementTree as ET
from typing import Optional, Dict, Any, List
from config.settings import settings
from utils.logger import logger
from services.product_downloads_repo import get_product_downloads_repo
import json
from collections import OrderedDict
from typing import Dict, List, Any



class FNOError(Exception):
    """Raised when FNO API returns a non-2xx status or an error payload."""
    def __init__(self, status_code: int, detail: str):
        self.status_code = status_code
        self.detail = detail
        super().__init__(f"FNO {status_code}: {detail}")


class FNOClient:
    def __init__(self):
        self.token = settings.FNO_TOKEN
        self.base_url = settings.FNO_BASE_URL.rstrip("/")
        if not self.token or not self.base_url:
            raise ValueError("FNO_TOKEN or FNO_BASE_URL not configured")

    def _get_headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    async def fetch_entitlement_orders(
        self,
        account_id: str,
        batch_size: int = 50,
        page_number: int = 1,
    ) -> Dict[str, Any]:
        """
        POST to /flexnet/operations/entitlementOrders and return parsed JSON.
        Raises FNOError on auth failures (401/403) or unexpected status codes.
        Raises httpx.HTTPError on transport failures.
        """
        url = f"{self.base_url}/flexnet/operations/entitlementOrders"
        body = {
            "activatableItemSearchCriteria": {
                "accountId": {
                    "value": account_id,
                    "searchType": "EQUALS",
                }
            },
            "batchSize": batch_size,
            "pageNumber": page_number,
        }

        async with httpx.AsyncClient(timeout=180.0) as client:
            response = await client.post(url, json=body, headers=self._get_headers())
            # return response.json()
            if response.status_code in (401, 403):
                logger.error(f"[FNOClient] Auth failure {response.status_code}: {response.text[:200]}")
                raise FNOError(response.status_code, "FNO authentication failed — token may be expired or invalid")

            if response.status_code >= 400:
                logger.error(f"[FNOClient] HTTP {response.status_code}: {response.text[:200]}")
                raise FNOError(response.status_code, f"FNO request failed with status code {response.status_code}")

            try:
                data = response.json()
            except Exception:
                raise FNOError(502, "FNO returned invalid JSON")

            # Validate response contains expected structure
            if "error" in data or "errorMessage" in data:
                err_msg = data.get("errorMessage") or data.get("error") or "Unknown FNO error"
                logger.error(f"[FNOClient] FNO error payload: {err_msg}")
                raise FNOError(502, f"FNO error: {err_msg}")

            return data

    async def fetch_entitlements_by_site(
        self,
        site_id: str,
        batch_size: int = 200,
        page_number: int = 1,
    ) -> Dict[str, Any]:
        """
        Fetch entitlements for a site/account using FNO entitlementOrders endpoint.
        """
        return await self.fetch_entitlement_orders(
            account_id=site_id,
            batch_size=batch_size,
            page_number=page_number,
        )


def _strip_ns(tag: str) -> str:
    """Strip XML namespace from a tag, e.g. '{http://...}lineItem' -> 'lineItem'."""
    return tag.split("}")[-1] if "}" in tag else tag


def _xml_text(element, *tag_path: str) -> Optional[str]:
    """
    Walk a chain of child tag names and return the text of the final element,
    or None if any step is missing.
    """
    current = element
    for tag in tag_path:
        current = next(
            (child for child in current if _strip_ns(child.tag) == tag),
            None,
        )
        if current is None:
            return None
    return (current.text or "").strip() or None


def _parse_xml_entitlement_line_items(xml_body: str) -> Dict[str, Any]:
    """
    Parse FNO's XML entitlementLineItems response into the same dict shape that
    the JSON path produces:

        {"lineItem": [{"lineItemData": {...}}, ...]}

    FNO XML envelope (simplified):
        <entitlementLineItemResponse>
          <lineItem>
            <lineItemData>
              <entitlementId><primaryKeys><id>...</id></primaryKeys></entitlementId>
              <product><primaryKeys><name>...</name></primaryKeys></product>
              <partNumber><primaryKeys><partId>...</partId></primaryKeys></partNumber>
              <state>DEPLOYED</state>
              <expirationDate>...</expirationDate>
              <maintenanceSupportEndDate>...</maintenanceSupportEndDate>
            </lineItemData>
          </lineItem>
          ...
        </entitlementLineItemResponse>
    """
    try:
        root = ET.fromstring(xml_body)
    except ET.ParseError as e:
        raise ValueError(f"XML parse error: {e}")

    all_tags = sorted({_strip_ns(el.tag) for el in root.iter()})
    root_tag = _strip_ns(root.tag)
    first_children = [_strip_ns(c.tag) for c in list(root)[:5]]
    logger.debug(
        f"[_parse_xml_entitlement_line_items] root=<{root_tag}> "
        f"first_children={first_children} "
        f"all_tags_in_doc={all_tags}"
    )

    line_items = []

    # FNO uses different container tag names depending on endpoint version.
    # Try all known variants and use whichever one has elements.
    ITEM_TAG_CANDIDATES = ["lineItem", "activatableItem", "entitlement", "item"]
    DATA_TAG_CANDIDATES = ["lineItemData", "activatableItemData", "entitlementData"]

    # Find which container tag is present in this document
    active_item_tag = next(
        (tag for tag in ITEM_TAG_CANDIDATES if any(_strip_ns(el.tag) == tag for el in root.iter())),
        None,
    )

    if active_item_tag is None:
        logger.warning(
            f"[_parse_xml_entitlement_line_items] None of {ITEM_TAG_CANDIDATES} found in XML. "
            f"all_tags_in_doc={all_tags}"
        )
        return {"lineItem": []}

    logger.info(f"[_parse_xml_entitlement_line_items] Using item container tag: <{active_item_tag}>")

    for li_elem in root.iter():
        if _strip_ns(li_elem.tag) != active_item_tag:
            continue

        # Find the data wrapper inside this item (or fall back to the item itself)
        lid_elem = next(
            (c for c in li_elem if _strip_ns(c.tag) in DATA_TAG_CANDIDATES),
            li_elem,
        )

        def _get_primary_key_field(parent_tag: str, key_tag: str) -> Optional[str]:
            parent = next((c for c in lid_elem if _strip_ns(c.tag) == parent_tag), None)
            if parent is None:
                return None
            pk = next((c for c in parent if _strip_ns(c.tag) == "primaryKeys"), parent)
            field = next((c for c in pk if _strip_ns(c.tag) == key_tag), None)
            return (field.text or "").strip() if field is not None else None

        def _direct_text(tag: str) -> Optional[str]:
            el = next((c for c in lid_elem if _strip_ns(c.tag) == tag), None)
            return (el.text or "").strip() if el is not None else None

        product_name = _get_primary_key_field("product", "name") or ""
        part_number = _get_primary_key_field("partNumber", "partId") or ""
        state = _direct_text("state") or ""
        expiration_date = _direct_text("expirationDate")
        maintenance_support_end_date = _direct_text("maintenanceSupportEndDate")

        line_items.append({
            "lineItemData": {
                "product": {"primaryKeys": {"name": product_name}},
                "partNumber": {"primaryKeys": {"partId": part_number}},
                "state": state,
                "expirationDate": expiration_date,
                "maintenanceSupportEndDate": maintenance_support_end_date,
            }
        })

    logger.info(f"[_parse_xml_entitlement_line_items] Parsed {len(line_items)} line item(s) from XML")
    return {"lineItem": line_items}


def get_fno_client() -> Optional[FNOClient]:
    """
    Get a fresh FNO client instance (No caching)

    Returns:
        FNOClient instance or None if not configured
    """
    try:
        return FNOClient()
    except ValueError as e:
        logger.warning(f"⚠️ FNO not configured: {e}")
        return None


# --- Utility functions for response processing ---

def normalize_part_id(part_id: Optional[str], product_version: Optional[str] = None) -> Optional[str]:
    """
    Normalize an FNO Part ID based on the authoritative FNO Product Version.

    Rules:
    - If product_version contains 'Legacy' (case-insensitive) -> Synopsys / SNPS -> ends with '-0'
    - If product_version contains 'Standard' (case-insensitive) -> MIPS -> ends with '-1'
    - Strips any existing '-0' or '-1' suffix before appending to avoid duplicate suffixes.
    - If product_version is missing or unrecognized, preserves the original cleaned part_id.
    """
    if not part_id:
        return part_id

    clean_part_id = str(part_id).strip()
    if not clean_part_id:
        return clean_part_id

    # Base part ID by stripping trailing -0 or -1
    base_part_id = re.sub(r"-(?:0|1)$", "", clean_part_id)

    version_str = (product_version or "").strip().lower()

    if "legacy" in version_str:
        return f"{base_part_id}-0"
    elif "standard" in version_str:
        return f"{base_part_id}-1"

    # If product version is not available or unrecognized, return original cleaned part_id
    return clean_part_id


def extract_part_ids_from_entitlement_orders(data: Dict[str, Any]) -> List[str]:
    """
    Extract and normalize all partIds from FNO entitlement orders response.

    Uses FNO Product Version as the authoritative source of truth:
    - Legacy -> Part ID ends with -0 (Synopsys / SNPS)
    - Standard -> Part ID ends with -1 (MIPS)
    """
    if not isinstance(data, dict):
        return []

    seen = set()
    part_ids = []
    items = data.get("activatableItem", [])
    if not isinstance(items, list):
        return []

    for item in items:
        if not isinstance(item, dict):
            continue

        # Item data may be nested under activatableItemData or provided at root
        data_obj = item.get("activatableItemData") if isinstance(item.get("activatableItemData"), dict) else {}

        # Part ID extraction
        part_number_obj = (
            data_obj.get("partNumber")
            or item.get("partNumber")
            or {}
        )
        part_id = None
        if isinstance(part_number_obj, dict):
            primary_keys = part_number_obj.get("primaryKeys")
            if isinstance(primary_keys, dict):
                part_id = primary_keys.get("partId")
            if not part_id:
                part_id = part_number_obj.get("partId")
        if not part_id:
            part_id = data_obj.get("partId") or item.get("partId")

        # Product Version extraction
        product_obj = (
            data_obj.get("product")
            or item.get("product")
            or {}
        )
        product_version = None
        if isinstance(product_obj, dict):
            primary_keys = product_obj.get("primaryKeys")
            if isinstance(primary_keys, dict):
                product_version = primary_keys.get("version")
            if not product_version:
                product_version = product_obj.get("version")
        if not product_version:
            product_version = data_obj.get("version") or item.get("version")

        if part_id:
            normalized_part_id = normalize_part_id(part_id, product_version)
            if normalized_part_id and normalized_part_id not in seen:
                seen.add(normalized_part_id)
                part_ids.append(normalized_part_id)

    return part_ids


def fetch_downloads_for_part_ids(part_ids):
    """
    Fetch downloads for multiple partIds in a single batch call.
    """
    if not part_ids:
        return {}
    obj = get_product_downloads_repo()
    try:
        items = obj.get_downloads_by_product_ids(part_ids)
        downloads = {}
        for item in items:
            pid = item.get("product_id")
            downloads.setdefault(pid, []).append(item)
        return downloads
    except Exception as e:
        logger.error(f"[fno_utils] Error batch fetching downloads: {str(e)}")
        return {}


def resolve_account_id(account_ids) -> str:
    """
    Extract a single account_id from the result of get_account_ids_from_groups().
    Raises ValueError if none found.
    """
    if isinstance(account_ids, str) and account_ids:
        return account_ids
    if isinstance(account_ids, list) and len(account_ids) > 0:
        return account_ids[0]
    raise ValueError("No account IDs found for user")

import json

def sort_fno_products(
    products: Dict[str, List[Dict[str, Any]]]
) -> Dict[str, List[Dict[str, Any]]]:
    """
    Sort products by product_family, then product_name.

    Args:
        products: Dictionary where the key is product_id and the value is
                  a list containing a product object.

    Returns:
        Dictionary sorted by product_family and product_name.
    """

    sorted_items = sorted(
        products.items(),
        key=lambda item: (
            item[1][0].get("product_name", "").lower(),
        ),
    )

    return dict(sorted_items)


def extract_entitlements_from_line_items(data: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Parse the FNO entitlementLineItems response into a clean list of entitlement dicts.

    Each returned dict contains:
        - product_name: str
        - part_number: str
        - expiration_date: str | None  (ISO date string or None if permanent)
        - maintenance_support_end_date: str | None
        - state: str  (e.g. "Active", "Deployed", "Expired")

    FNO response shape (simplified):
    {
      "lineItem": [
        {
          "lineItemData": {
            "entitlementId": {...},
            "lineItemId": {...},
            "product": {"primaryKeys": {"name": "...", "version": "..."}},
            "partNumber": {"primaryKeys": {"partId": "..."}},
            "startDate": "...",
            "expirationDate": "...",
            "maintenanceSupportEndDate": "...",
            "state": "DEPLOYED" | "ACTIVE" | "EXPIRED" | ...
          }
        },
        ...
      ]
    }
    """
    if not isinstance(data, dict):
        return []

    raw_items = data.get("activatableItem") or data.get("lineItem") or []
    if not isinstance(raw_items, list):
        return []

    # Only surface entitlements that represent live coverage.
    # "ACTIVE" = not yet deployed/activated; "DEPLOYED" = activated and in use.
    # All other states (EXPIRED, TERMINATED, RETURNED, …) are excluded.
    ACTIVE_STATES = {"ACTIVE", "DEPLOYED"}

    entitlements = []

    for item in raw_items:
        if not isinstance(item, dict):
            continue

        # Line item data may be nested under activatableItemData, lineItemData, or at root
        lid = item.get("activatableItemData") or item.get("lineItemData") or item

        # --- State (checked first so we can skip non-active items early) ---
        raw_state = (lid.get("state") or "").strip().upper()
        if raw_state not in ACTIVE_STATES:
            continue
        # Normalize: DEPLOYED → Deployed, ACTIVE → Active
        state = raw_state.capitalize()

        # --- Product Name ---
        product_obj = lid.get("product") or {}
        product_name = ""
        if isinstance(product_obj, dict):
            pk = product_obj.get("primaryKeys") or {}
            product_name = (
                pk.get("name")
                or product_obj.get("name")
                or ""
            )

        # --- Part Number ---
        part_number_obj = lid.get("partNumber") or {}
        part_number = ""
        if isinstance(part_number_obj, dict):
            pk = part_number_obj.get("primaryKeys") or {}
            part_number = (
                pk.get("partId")
                or part_number_obj.get("partId")
                or ""
            )

        # --- Expiration Date ---
        expiration_date = lid.get("expirationDate") or lid.get("expDate") or None
        # FNO uses "Dec 31, 9999" or "9999-12-31" to represent permanent licenses
        if expiration_date and "9999" in str(expiration_date):
            expiration_date = None  # permanent — no expiration

        # --- Maintenance Support End Date ---
        maintenance_support_end_date = (
            lid.get("maintenanceSupportEndDate")
            or lid.get("maintenance_support_end_date")
            or None
        )
        if maintenance_support_end_date and "9999" in str(maintenance_support_end_date):
            maintenance_support_end_date = None

        entitlements.append({
            "product_name": product_name,
            "part_number": part_number,
            "state": state,
            "expiration_date": expiration_date,
            "maintenance_support_end_date": maintenance_support_end_date,
        })

    # Sort by product name for consistent UI display
    entitlements.sort(key=lambda e: (e.get("product_name") or "").lower())
    return entitlements
