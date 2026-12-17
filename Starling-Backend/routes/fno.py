"""
FNO (FlexNet Operations) API Router

Handles all FNO-related endpoints (entitlements, products, etc.).
"""
import json
import posixpath
import traceback
from collections import defaultdict
from typing import Optional
from fastapi import APIRouter, Cookie, HTTPException, Query
from fastapi.encoders import jsonable_encoder

from pydantic import BaseModel
from fastapi.responses import JSONResponse
from itsdangerous import URLSafeSerializer
from utils.logger import logger
from utils.fno_client import get_fno_client, FNOError, extract_part_ids_from_entitlement_orders, fetch_downloads_for_part_ids, resolve_account_id, sort_fno_products, extract_entitlements_from_line_items
from utils.session import decode_session_token
from services.product_downloads_repo import get_product_downloads_repo
from services.component_files_repo import get_component_files_repo
from services.siteid_name_mapping_repo import get_siteid_name_mapping_repo
from services.mips_entitlements_repo import get_mips_entitlements_repo
from services.mips_products_repo import get_mips_products_repo
from services.mips_components_repo import get_mips_components_repo
from utils.token_verification import (
    get_account_ids_from_groups,
    is_mips_site_for_user,
    is_pyrenees_site_for_user,
)
from utils.jira_client import get_jira_client
from services.dynamo_db_service import DynamoDbService
from config.settings import settings
import uuid
router = APIRouter()



class AtlasEntitlementOrdersRequest(BaseModel):
    accountIds: list[str]


def get_user_session_data(user_session: Optional[str]) -> dict:
    """
    Extract and validate user session from cookie
    """
    if not user_session:
        raise HTTPException(status_code=401, detail="Not authenticated")

    try:
        session_data = decode_session_token(user_session)
        return session_data
    except ValueError as e:
        logger.warning(f"Invalid session: {e}")
        raise HTTPException(status_code=401, detail="Invalid or expired session")


def _is_agent(session_data: dict) -> bool:
    """Helper to check if authenticated user is an agent / internal staff member."""
    if not session_data:
        return False
    account_type = (session_data.get("accountType") or "").strip().lower()
    if account_type in ("atlassian", "readonlyagent"):
        return True
    email = (session_data.get("email") or "").strip().lower()
    if email.endswith("@mips.com"):
        return True
    groups = session_data.get("groups") or []
    readonly_group_id = (getattr(settings, "READONLY_AGENT_GROUP_ID", None) or "").strip().lower()
    if readonly_group_id and any(str(g).strip().lower() == readonly_group_id for g in groups):
        return True
    return False


def _unwrap_val(v):
    """Helper to unwrap raw DynamoDB JSON types if present."""
    if isinstance(v, dict):
        if "S" in v:
            return v["S"]
        if "N" in v:
            return v["N"]
        if "BOOL" in v:
            return v["BOOL"]
        if "NULL" in v:
            return None
        if "M" in v:
            return _unwrap_val(v["M"])
        if "L" in v:
            return [_unwrap_val(x) for x in v["L"]]
        if "SS" in v:
            return list(v["SS"])
        if "NS" in v:
            return list(v["NS"])
        return {k: _unwrap_val(val) for k, val in v.items()}
    if isinstance(v, list):
        return [_unwrap_val(x) for x in v]
    if isinstance(v, set):
        return [_unwrap_val(x) for x in v]
    return v

def _normalize_component_ids(raw_components) -> list:
    """Normalize a product's components field to a list of ID strings.
    Handles native lists/sets from the boto3 resource API and residual
    DynamoDB AttributeValue wrappers (`{"S": "..."}`, `{"L": [...]}`, `SS`).
    """
    unwrapped = _unwrap_val(raw_components)
    if isinstance(unwrapped, (list, tuple, set)):
        return [str(component_id) for component_id in unwrapped if component_id is not None]
    if unwrapped is None or unwrapped == "":
        return []
    return [str(unwrapped)]


def _build_product_tree(downloads: dict) -> list:
    """Build product_line → product_family tree from downloads dict."""
    tree = defaultdict(lambda: defaultdict(list))
    for dl_list in downloads.values():
        items = dl_list if isinstance(dl_list, list) else [dl_list]
        for item in items:
            pl = item.get("product_line", "Unknown Product Line")
            pf = item.get("product_family", "Unknown Family")
            tree[pl][pf].append({
                "name": item.get("product_name", ""),
                "productId": item.get("product_id", ""),
            })

    return [
        {
            "name": pl_name,
            "family": [
                {"name": fam_name, "products": products}
                for fam_name, products in families.items()
            ],
        }
        for pl_name, families in tree.items()
    ]


def _get_artifact_folder_paths(folders_data: list) -> list[str]:
    paths = {
        posixpath.dirname(file_entry.get("path", "").rstrip("/"))
        for folder in folders_data
        for file_entry in folder.get("files", [])
        if isinstance(file_entry, dict) and file_entry.get("path")
    }
    return sorted(path for path in paths if path)


def _get_partner_groups_site_mapping() -> dict:
    """
    Fetches siteId -> siteName mapping from the starling-partner-groups DynamoDB table.
    """
    mapping = {}
    items = []
    # 1. Try using existing partner_groups_repo if available
    try:
        from services.partner_groups_repo import get_partner_groups_repo
        repo = get_partner_groups_repo()
        if hasattr(repo, "get_all_partner_groups"):
            items = repo.get_all_partner_groups()
        elif hasattr(repo, "get_all"):
            items = repo.get_all()
        elif hasattr(repo, "table"):
            response = repo.table.scan()
            items = response.get("Items", [])
            while "LastEvaluatedKey" in response:
                response = repo.table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
                items.extend(response.get("Items", []))
    except Exception:
        items = []
    # 2. Fallback: Direct boto3 scan of starling-partner-groups
    if not items:
        try:
            import boto3
            import os
            region = os.environ.get("AWS_REGION", "us-west-2")
            dynamodb = boto3.resource("dynamodb", region_name=region)
            table = dynamodb.Table("starling-partner-groups")
            response = table.scan()
            items = response.get("Items", [])
            while "LastEvaluatedKey" in response:
                response = table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
                items.extend(response.get("Items", []))
        except Exception as scan_err:
            logger.warning(f"Failed to scan starling-partner-groups: {scan_err}")
            items = []
    for item in items:
        site_id = item.get("siteId")
        # If siteId is not explicitly set, try extracting from groupName (e.g. partner-*-*-<siteId>)
        if site_id is None and "groupName" in item:
            parts = str(item.get("groupName", "")).split("-")
            if len(parts) >= 4 and parts[0] == "partner":
                site_id = parts[-1]
        site_name = item.get("siteName")
        if site_id is not None and site_name:
            clean_name = str(site_name).strip()
            if clean_name and clean_name.upper() != "N/A":
                mapping[str(site_id).strip()] = clean_name
    return mapping

_SEARCH_CURSOR_COMPONENT_IDS_KEY = "_component_ids"


@router.get("/fno/atlas/products/count", response_model=dict)
def get_atlas_products_count(user_session: Optional[str] = Cookie(None)):
    """Exact, live total number of products (independent of any search)."""
    get_user_session_data(user_session)
    try:
        return JSONResponse(content={
            "success": True,
            "totalCount": get_product_downloads_repo().count_products(),
        })
    except Exception as err:
        logger.error(f"[get_atlas_products_count] Failed to count products: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to count products")

    
@router.get("/fno/atlas/products", response_model=dict)
def get_atlas_products(
    query: Optional[str] = Query(
        None,
        description="Substring search across material ID, product name, product line, and family",
    ),
    lmd: Optional[str] = Query(
        None,
        description="Optional LMD filter: MIPS (-1) or SNPS (-0)",
    ),
    limit: int = Query(50, ge=1, le=100, description="Maximum matching products returned per response"),
    last_key: Optional[str] = Query(
        None,
        description="JSON-encoded lastEvaluatedKey returned by the previous page",
    ),
    user_session: Optional[str] = Cookie(None),
):
    """List Atlas product metadata with mapped component names."""
    get_user_session_data(user_session)
    parsed_last_key = None
    if last_key:
        try:
            parsed_last_key = json.loads(last_key)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="last_key must be valid JSON")
        if not isinstance(parsed_last_key, dict):
            raise HTTPException(status_code=400, detail="last_key must be a JSON object")
        
    normalized_lmd = (lmd or "").strip().upper() or None
    if normalized_lmd not in (None, "MIPS", "SNPS"):
        raise HTTPException(status_code=400, detail="lmd must be MIPS or SNPS")

    try:
        cursor_component_ids = None
        if parsed_last_key and _SEARCH_CURSOR_COMPONENT_IDS_KEY in parsed_last_key:
            carried = parsed_last_key.pop(_SEARCH_CURSOR_COMPONENT_IDS_KEY)
            if isinstance(carried, list) and all(isinstance(c, str) for c in carried):
                cursor_component_ids = carried

        matching_component_ids = []
        normalized_query = (query or "").strip().upper()
        is_lmd_search = normalized_query in ("MIPS", "SNPS")
        if query and query.strip() and not is_lmd_search:
            if cursor_component_ids is not None:
                matching_component_ids = cursor_component_ids
            else:
                matching_component_ids = get_component_files_repo().find_component_ids_by_name(query)
        result = get_product_downloads_repo().get_products_page(
            limit=limit,
            last_evaluated_key=parsed_last_key,
            query=query,
            component_ids=matching_component_ids,
            lmd=normalized_lmd,
        )
        component_ids_by_product = [
            _normalize_component_ids(item.get("components"))
            for item in result["items"]
        ]
        all_component_ids = list(dict.fromkeys(
            component_id
            for component_ids in component_ids_by_product
            for component_id in component_ids
        ))

        components_by_id = {}
        if all_component_ids:
            component_items = get_component_files_repo().get_components_by_ids(all_component_ids)
            components_by_id = {
                str(component.get("componentId")): component
                for component in component_items
                if component.get("componentId") is not None
            }

        products = []
        for item, component_ids in zip(result["items"], component_ids_by_product):
            products.append({
                "productId": item.get("product_id", ""),
                "name": item.get("product_name", ""),
                "productLine": item.get("product_line", ""),
                "productFamily": item.get("product_family", ""),
                "componentIds": component_ids,
                "componentCount": len(component_ids),
                "componentsMapped": [
                    {
                        "componentId": component_id,
                        "componentName": (
                            components_by_id.get(str(component_id), {})
                            .get("component_friendly_name")
                        ),
                    }
                    for component_id in component_ids
                ],
            })

        returned_key = result["last_evaluated_key"]
        if (
            isinstance(returned_key, dict)
            and query
            and query.strip()
            and _SEARCH_CURSOR_COMPONENT_IDS_KEY not in returned_key
        ):
            returned_key = {
                **returned_key,
                _SEARCH_CURSOR_COMPONENT_IDS_KEY: list(matching_component_ids),
            }

        return JSONResponse(content=jsonable_encoder({
            "success": True,
            "count": len(products),
            "products": products,
            "lastEvaluatedKey": returned_key,
        }))
    except Exception as err:
        logger.error(f"[get_atlas_products] Failed to fetch product catalog: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to fetch product catalog")


@router.post("/fno/atlas/entitlement-orders", response_model=dict)
async def atlas_entitlement_orders(
    user_session: Optional[str] = Cookie(None),
    request_body: AtlasEntitlementOrdersRequest = None,
    batchSize: int = Query(50, gt=0),
    pageNumber: int = Query(1, gt=0)
):
    """
    POST to FNO entitlementOrders using the FNO client.
    Returns a product tree grouped by product_line → product_family.
    """
    session_data = get_user_session_data(user_session)

    if not request_body or not request_body.accountIds or len(request_body.accountIds) == 0:
        logger.warning("[atlas_entitlement_orders] No accountIds provided in request payload")
        raise HTTPException(status_code=400, detail="accountIds must be a non-empty list")

    account_id = request_body.accountIds[0].strip()
    if not account_id:
        raise HTTPException(status_code=400, detail="accountIds[0] must not be empty")
    logger.info(f"[atlas_entitlement_orders] received accountId from accountIds[0]: {account_id}")

    # Verify user has access to the requested account ID (or is an agent)
    try:
        is_agent = _is_agent(session_data)
        if not is_agent:
            user_account_ids = await get_account_ids_from_groups(session_data)
            if not user_account_ids or account_id not in user_account_ids:
                logger.warning(f"[atlas_entitlement_orders] User {session_data.get('email')} unauthorized for account {account_id}")
                raise HTTPException(status_code=403, detail="Access denied for this account")
        logger.info(f"[atlas_entitlement_orders] User authorized for account {account_id} (is_agent={is_agent})")
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"[atlas_entitlement_orders] Authorization check failed: {err}")
        raise HTTPException(status_code=502, detail="Failed to verify user authorization")

    # Check if this account/site is a MIPS customer
    is_mips = await is_mips_site_for_user(session_data, request_body.accountIds if request_body and request_body.accountIds else account_id)
    if is_mips:
        logger.info(f"[atlas_entitlement_orders] MIPS customer identified for account {account_id} - querying DynamoDB instead of FNO")
        try:
            mips_ent_repo = get_mips_entitlements_repo()
            product_numbers = mips_ent_repo.get_active_product_numbers_for_site(account_id)
            logger.info(f"[atlas_entitlement_orders] Found {len(product_numbers)} active MIPS product numbers for account {account_id}: {product_numbers}")

            downloads = {}
            if product_numbers:
                mips_prod_repo = get_mips_products_repo()
                products_list = mips_prod_repo.get_products_by_numbers(product_numbers)
                for item in products_list:
                    pid = item.get("product_id")
                    downloads.setdefault(pid, []).append(item)

            response = _build_product_tree(downloads)
            return JSONResponse(content=response)
        except Exception as err:
            logger.error(f"[atlas_entitlement_orders] Failed to process MIPS entitlements: {err}\n{traceback.format_exc()}")
            raise HTTPException(status_code=500, detail="Failed to process MIPS entitlements")

    try:
        fno_client = get_fno_client()
        if not fno_client:
            raise HTTPException(status_code=500, detail="FNO client not configured")

        data = await fno_client.fetch_entitlement_orders(account_id, batchSize, pageNumber)
        logger.info(f"[atlas_entitlement_orders] fetch_entitlement_orders succeeded for account {account_id}")
    except HTTPException:
        raise
    except FNOError as err:
        logger.error(f"[atlas_entitlement_orders] FNO error: {err}")
        raise HTTPException(status_code=err.status_code, detail=err.detail)
    except Exception as err:
        logger.error(f"[atlas_entitlement_orders] HTTP request failed: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to fetch entitlement due to network timeout")

    try:
       
        part_ids = extract_part_ids_from_entitlement_orders(data)
        logger.info(f"[atlas_entitlement_orders] extract_part_ids succeeded: {len(part_ids)} part(s)")
        
        downloads = fetch_downloads_for_part_ids(part_ids)
        logger.info(f"[atlas_entitlement_orders] fetch_downloads succeeded: {len(downloads)} product(s)")
        
        response = _build_product_tree(downloads)
        logger.info(f"[atlas_entitlement_orders] _build_product_tree succeeded: {len(response)} product line(s)")
        
        # For Pyrenees users: always show license utilities if site has any entitlements
        is_pyrenees = await is_pyrenees_site_for_user(session_data, request_body.accountIds if request_body and request_body.accountIds else account_id)
        if is_pyrenees:
            has_entitlements = len(part_ids) > 0
            has_dash_1 = has_entitlements
            has_dash_0 = has_entitlements
        else:
            has_dash_1 = any(str(pid).endswith("-1") for pid in part_ids)
            has_dash_0 = any(str(pid).endswith("-0") for pid in part_ids)

        daemon_products = []
        if has_dash_1:
            daemon_products.append({"name": "MIPSLMD", "productId": "MIPSLMD"})
        if has_dash_0:
            daemon_products.append({"name": "SNYPS", "productId": "SNYPS"})

        if daemon_products:
            response.append(
                {
                    "name": "Installer-Files",
                    "family": [
                        {
                            "name": "Daemons",
                            "products": daemon_products,
                        }
                    ],
                }
            )

        # this will return only the product tree (original behavior)
        return JSONResponse(content=response)
    
    except Exception as err:
        logger.error(f"[atlas_entitlement_orders] Failed to process response: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to process entitlement orders response")


@router.post("/fno/atlas/entitlement-orders-paginated")
async def atlas_entitlement_orders_paginated(
    user_session: Optional[str] = Cookie(None),
    request_body: AtlasEntitlementOrdersRequest = None,
    batchSize: int = Query(50, gt=0),
    pageNumber: int = Query(1, gt=0),
):
    """
    Paginated version of entitlement-orders.
    Returns tree structure with hasMore flag for frontend load-more.
    """
    session_data = get_user_session_data(user_session)
    email = session_data.get("email")


    if not request_body or not request_body.accountIds or len(request_body.accountIds) == 0:
        logger.warning("[entitlement-orders-paginated] No accountIds provided in request payload")
        raise HTTPException(status_code=400, detail="accountIds must be a non-empty list")
    
    account_id = request_body.accountIds[0].strip()

    if not account_id:
        raise HTTPException(status_code=400, detail="accountIds[0] must not be empty")
    logger.info(f"[entitlement-orders-paginated] received accountId from accountIds[0]: {account_id}")
    
    # Verify user has access to the requested account ID (or is an agent)
    try:
        is_agent = _is_agent(session_data)
        if not is_agent:
            user_account_ids = await get_account_ids_from_groups(session_data)
            if not user_account_ids or account_id not in user_account_ids:
                logger.warning(f"[entitlement-orders-paginated] User {session_data.get('email')} unauthorized for account {account_id}")
                raise HTTPException(status_code=403, detail="Access denied for this account")
        logger.info(f"[entitlement-orders-paginated] User authorized for account {account_id} (is_agent={is_agent})")
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"[entitlement-orders-paginated] Graph API failure: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=502, detail="Failed to fetch the user group")

    # Check if this account/site is a MIPS customer
    is_mips = await is_mips_site_for_user(session_data, request_body.accountIds if request_body and request_body.accountIds else account_id)
    if is_mips:
        logger.info(f"[entitlement-orders-paginated] MIPS customer identified for account {account_id} - querying DynamoDB instead of FNO")
        try:
            mips_ent_repo = get_mips_entitlements_repo()
            product_numbers = mips_ent_repo.get_active_product_numbers_for_site(account_id)
            logger.info(f"[entitlement-orders-paginated] Found {len(product_numbers)} active MIPS product numbers for account {account_id}: {product_numbers}")

            products = {}
            secret_key = settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY
            if not secret_key:
                raise HTTPException(status_code=500, detail="SECRET_KEY environment variable is not configured")

            serializer = URLSafeSerializer(f"{secret_key}{email}")

            if product_numbers:
                mips_prod_repo = get_mips_products_repo()
                products_list = mips_prod_repo.get_products_by_numbers(product_numbers)
                for item in products_list:
                    pid = item.get("product_id", "")
                    if not pid:
                        continue
                    token = serializer.dumps({"pid": pid, "nonce": str(uuid.uuid4())})
                    products[pid] = {
                        "productId": token,
                        "productName": item.get("product_name", pid),
                        "productLine": item.get("product_line", "MIPS Products"),
                        "productFamily": item.get("product_family", "MIPS Packages"),
                    }



            return JSONResponse(content={
                "success": True,
                "products": products,
                "pageNumber": pageNumber,
                "batchSize": batchSize,
                "hasMore": False,
            })
        except Exception as err:
            logger.error(f"[entitlement-orders-paginated] Failed to process MIPS entitlements: {err}\n{traceback.format_exc()}")
            raise HTTPException(status_code=500, detail="Failed to process MIPS entitlements")

    try:
        fno_client = get_fno_client()
        if not fno_client:
            raise HTTPException(status_code=500, detail="FNO client not configured")

        # Request one extra item to detect if more pages exist without an extra API call
        data = await fno_client.fetch_entitlement_orders(account_id, batchSize + 1, pageNumber)
        logger.info(f"[entitlement-orders-paginated] fetch_entitlement_orders succeeded for account {account_id}")
    except HTTPException:
        raise
    except FNOError as err:
        logger.error(f"[entitlement-orders-paginated] FNO error: {err}")
        raise HTTPException(status_code=err.status_code, detail=err.detail)
    except Exception as err:
        logger.error(f"[entitlement-orders-paginated] HTTP request failed: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to fetch entitlement due to network timeout")


    try:
        
        activatable_items = data.get("activatableItem", [])
        has_more = len(activatable_items) > batchSize

        #    Trim overflow item before processing
        if has_more:
            data["activatableItem"] = activatable_items[:batchSize]
        
        part_ids = extract_part_ids_from_entitlement_orders(data)
        logger.info(f"[entitlement-orders-paginated] extract_part_ids succeeded: {len(part_ids)} part(s)")
        
        downloads = fetch_downloads_for_part_ids(part_ids)

        #added this function to sort all product name 
        downloads = sort_fno_products(downloads)
        
        logger.info(f"[entitlement-orders-paginated] fetch_downloads succeeded: {len(downloads)} product(s)")
        
        products = {}
        secret_key = settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY
        if not secret_key:
            raise HTTPException(status_code=500, detail="SECRET_KEY environment variable is not configured")

        serializer = URLSafeSerializer(f"{secret_key}{email}")

        for dl_list in downloads.values():
            items = dl_list if isinstance(dl_list, list) else [dl_list]
            for item in items:
                pid = item.get("product_id", "")
                token = serializer.dumps({"pid": pid, "nonce": str(uuid.uuid4())})
                if not pid:
                    continue
                products[pid] = {
                    "productId": token,
                    "productName": item.get("product_name", ""),
                    "productLine": item.get("product_line", "Unknown Product Line"),
                    "productFamily": item.get("product_family", "Unknown Family")
                }

        logger.info(f"[entitlement-orders-paginated] flattened products: {len(products)} product(s)")

        # For Pyrenees users: always show license utilities if site has any entitlements
        is_pyrenees = await is_pyrenees_site_for_user(session_data, request_body.accountIds if request_body and request_body.accountIds else account_id)
        if is_pyrenees:
            has_entitlements = len(part_ids) > 0
            has_dash_1 = has_entitlements
            has_dash_0 = has_entitlements
        else:
            has_dash_1 = any(str(pid).endswith("-1") for pid in part_ids)
            has_dash_0 = any(str(pid).endswith("-0") for pid in part_ids)

        if has_dash_1:
            token = serializer.dumps({"pid": "MIPSLMD-1", "nonce": str(uuid.uuid4())})
            products["MIPSLMD-1"] = {
                "productId": token,
                "productName": "MIPS License Utilities",
                "productLine": "Installer-Files",
                "productFamily": "Daemons",
            }
        if has_dash_0:
            token = serializer.dumps({"pid": "SNYPS-0", "nonce": str(uuid.uuid4())})
            products["SNYPS-0"] = {
                "productId": token,
                "productName": "Synopsys License Utilities",
                "productLine": "Installer-Files",
                "productFamily": "Daemons",
            }
        
        return JSONResponse(content={
            "success": True,
            "products": products,
            "pageNumber": pageNumber,
            "batchSize": batchSize,
            "hasMore": has_more
        })
    
    except Exception as err:
        logger.error(f"[entitlement-orders-paginated] Failed to process response: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to process entitlement orders response")


@router.get("/fno/atlas/account-ids", response_model=dict)
async def get_fno_account_ids(
    email: Optional[str] = Query(None),
    account_id: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None),
):
    """
    Get all FNO account IDs for the authenticated user or specified user email / account_id as a tree.
    Root accounts (no parentId) are top-level; sub-accounts appear as children.
    """
    session_data = get_user_session_data(user_session)
    clean_email = email.strip() if email and email.strip() else None

    if not clean_email and account_id and account_id.strip():
        try:
            jira_client = get_jira_client()
            if jira_client:
                acc_info = await jira_client.get_user_account_info(account_id.strip())
                if not acc_info or not (acc_info.get("emailAddress") or acc_info.get("email")):
                    acc_info = await jira_client.get_user_account_type(account_id.strip())
                if acc_info:
                    clean_email = (acc_info.get("emailAddress") or acc_info.get("email") or "").strip() or None
            if not clean_email:
                dynamo_service = DynamoDbService()
                agent_item = await dynamo_service.get_agent_by_account_id(account_id.strip())
                if agent_item:
                    clean_email = (agent_item.get("email") or agent_item.get("emailAddress") or "").strip() or None
        except Exception as e:
            logger.debug(f"Error resolving account_id to email: {e}")

    target_payload = {"email": clean_email} if clean_email else session_data

    if not target_payload or not target_payload.get("email"):
        raise HTTPException(status_code=401, detail="Invalid session or missing email")

    try:
        account_ids = await get_account_ids_from_groups(target_payload)
        logger.info(f"[atlas_account_ids] get_account_ids_from_groups succeeded for {target_payload.get('email')}: {account_ids}")
    except Exception as err:
        logger.error(f"[atlas_account_ids] Graph API failure: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=502, detail="Failed to fetch the user group")

    if not account_ids:
        logger.warning(f"[atlas_account_ids] No account IDs found for user {target_payload.get('email')}")
        if clean_email:
            return JSONResponse(content={"accountIds": []})
        raise HTTPException(status_code=404, detail="No FNO account found for this user")

    try:
        mapping_repo = get_siteid_name_mapping_repo()
        unique_ids = list(dict.fromkeys(account_ids))
        # Fetch user's accounts + their children from DB
        all_mappings = mapping_repo.get_mappings_for_ids_with_children(unique_ids)
        logger.info(f"[atlas_account_ids] fetched {len(all_mappings)} mapping(s) for tree")

        # Enrich site names from starling-partner-groups
        try:
            partner_mappings = _get_partner_groups_site_mapping()
            # all_mappings is a list of dicts — build a by-ID lookup for efficient access
            mappings_by_id = {m.get("id"): m for m in all_mappings if m.get("id")}
            for aid in unique_ids:
                aid_str = str(aid).strip()
                existing = mappings_by_id.get(aid_str)
                existing_name = existing.get("name") if existing else None
                if not existing_name and aid_str in partner_mappings:
                    if existing:
                        # Mutate in-place so the list entry is updated
                        existing["name"] = partner_mappings[aid_str]
                    else:
                        # No existing record at all — append a new one
                        new_entry = {"id": aid_str, "name": partner_mappings[aid_str]}
                        all_mappings.append(new_entry)
        except Exception as e:
            logger.warning(f"Error enriching site names from partner groups: {e}")

        account_tree = _build_account_tree(unique_ids, all_mappings)

    except Exception as err:
        logger.error(f"[atlas_account_ids] Failed to build account tree: {err}\n{traceback.format_exc()}")
        # Fallback to flat list without tree
        account_tree = [{"id": aid, "name": str(aid), "children": []} for aid in account_ids]

    return JSONResponse(content={"accountIds": account_tree})


def _build_account_tree(user_account_ids: list, all_mappings: list) -> list:
    """
    Build a flat list of accounts for the frontend.
    - If an account has a parentId: show as "parentId-parentName / childId-childName"
    - If an account has children (and is itself a parent): show each child as above
    - If standalone (no parent, no children): show as "id-name"
    The id field is always the leaf-level account ID used for entitlement queries.
    """
    by_id = {m.get("id"): m for m in all_mappings if m.get("id")}
    user_id_set = set(str(i) for i in user_account_ids)

    # Find children for accounts that ARE parents in the user's list
    children_by_parent = defaultdict(list)
    for record in all_mappings:
        rid = record.get("id")
        parent_id = record.get("parentId")
        if rid and parent_id and parent_id in user_id_set:
            children_by_parent[parent_id].append(record)

    result = []
    processed_ids = set()

    for aid in user_account_ids:
        record = by_id.get(aid)
        parent_id = record.get("parentId") if record else None

        if parent_id:
            # This user account IS a child — format with parent prefix
            parent_record = by_id.get(parent_id)
            parent_name = parent_record.get("name", "") if parent_record else ""
            parent_display = f"{parent_id}-{parent_name}" if parent_name else str(parent_id)

            child_name = record.get("name", "") if record else ""
            child_display = f"{aid}-{child_name}" if child_name else str(aid)

            result.append({
                "id": aid,
                "name": f"{parent_display} / {child_display}",
            })
            processed_ids.add(aid)

        elif aid in children_by_parent:
            # This user account IS a parent with children — list each child
            parent_name = record.get("name", "") if record else ""
            parent_display = f"{aid}-{parent_name}" if parent_name else str(aid)

            for child in children_by_parent[aid]:
                cid = child.get("id", "")
                cname = child.get("name", "")
                child_display = f"{cid}-{cname}" if cname else str(cid)
                result.append({
                    "id": cid,
                    "name": f"{parent_display} / {child_display}",
                })
            processed_ids.add(aid)

        else:
            # Standalone account (no parent, no children)
            name = record.get("name", "") if record else ""
            display = f"{aid}-{name}" if name else str(aid)
            result.append({
                "id": aid,
                "name": display,
            })
            processed_ids.add(aid)

    # Sort alphabetically by name
    result.sort(key=lambda r: (r.get("name") or "").lower())
    return result


@router.get("/fno/product/{product_id}")
async def get_product_detail(
    product_id: str,
    user_session: Optional[str] = Cookie(None),
):
    """
    Get product details by product_id.
    Returns description, download friendly name, and artifactory path.
    """
    try:
        session_data = get_user_session_data(user_session)
    except HTTPException:
        raise

    try:
        email = session_data.get("email")
        secret_key = settings.DOWNLOAD_HUB_PART_ID_SECRET_KEY
        if not secret_key:
            raise HTTPException(status_code=500, detail="SECRET_KEY environment variable is not configured")
        
        serializer = URLSafeSerializer(f"{secret_key}{email}")
        try:
            data = serializer.loads(product_id)
            product_id = data.get("pid", product_id)
        except Exception:
            pass

        if product_id in ["MIPSLMD", "SNYPS", "MIPSLMD-1", "SNYPS-0", "198", "195"]:
            component_repo = get_component_files_repo()
            
            PRODUCT_TO_COMPONENT_ID = {
                "MIPSLMD": "198",
                "MIPSLMD-1": "198",
                "198": "198",
                "SNYPS": "195",
                "SNYPS-0": "195",
                "195": "195",
            }
            comp_id = PRODUCT_TO_COMPONENT_ID.get(product_id, "195")
            comp = component_repo.get_component_by_id(comp_id)

            # Map product_id to the actual folder key in file_metadata
            PRODUCT_TO_FOLDER_KEY = {
                "MIPSLMD": "MIPSLMD",
                "MIPSLMD-1": "MIPSLMD",
                "SNYPS": "SCL",
                "SNYPS-0": "SCL",
            }

            components_data = []
            comp_name = product_id
            if comp:
                raw_metadata = comp.get("file_metadata", {})
                file_metadata = _unwrap_val(raw_metadata)
                folders = file_metadata.get("folders", {}) if isinstance(file_metadata, dict) else {}
                
                # Only show the folder matching the product_id
                folder_key = PRODUCT_TO_FOLDER_KEY.get(product_id, "SCL")
                target_folder = folders.get(folder_key)
                if not target_folder or not isinstance(target_folder, dict):
                    target_folder = folders

                folders_data = []
                if isinstance(target_folder, dict):
                    for version, files in target_folder.items():
                        if isinstance(files, list):
                            files_data = sorted(
                                [
                                    {
                                        "name": f.get("name") if isinstance(f, dict) and f.get("name") else (f.get("path", "").split("/")[-1] if isinstance(f, dict) else "file"),
                                        "path": f.get("path", "") if isinstance(f, dict) else "",
                                        "url": f.get("path", "") if isinstance(f, dict) else "",
                                    }
                                    for f in files if isinstance(f, dict)
                                ],
                                key=lambda x: x["name"].lower()
                            )
                            folders_data.append({"version": version, "files": files_data})

                if product_id in ["MIPSLMD", "MIPSLMD-1", "198"]:
                    comp_name = "MIPS License Utilities"
                elif product_id in ["SNYPS", "SNYPS-0", "195"]:
                    comp_name = "Synopsys License Utilities"
                else:
                    comp_name = comp.get("component_friendly_name", product_id) if comp else product_id

                components_data.append({
                    "componentId": comp.get("componentId", comp_id),
                    "componentName": comp_name,
                    "productCode": product_id,
                    "productCodes": [product_id],
                    "folders": folders_data,
                    "artifactPaths": _get_artifact_folder_paths(folders_data),
                })

            return JSONResponse(content={
                "success": True,
                "product": {
                    "productId": product_id,
                    "name": comp_name,
                    "productDescription": comp.get("component_description", "") if comp else "",
                    "components": components_data,
                }
            })

        # Check MIPS product table first
        mips_prod_repo = get_mips_products_repo()
        mips_item = mips_prod_repo.get_product_by_number(product_id)
        if mips_item:
            logger.info(f"[get_product_detail] Found MIPS product: {product_id}")
            component_ids = mips_item.get("components", [])
            logger.info(f"[get_product_detail] Raw mips_item components field: {component_ids!r}")
            logger.info(f"[get_product_detail] Full mips_item keys: {list(mips_item.keys())}")
            components_data = []
            if not component_ids:
                logger.warning(f"[get_product_detail] No component_ids found for product {product_id}. "
                               f"ComponentIds raw: {mips_item.get('ComponentIds')!r}")
            if component_ids:
                mips_comp_repo = get_mips_components_repo()
                mips_comp_items = mips_comp_repo.get_components_by_ids(component_ids)
                logger.info(f"[get_product_detail] component_ids queried: {component_ids}, "
                            f"components returned: {len(mips_comp_items)}")
                for comp in mips_comp_items:
                    # file_metadata is already deserialized by boto3 resource; _unwrap_val handles
                    # any residual raw DynamoDB JSON wrappers for safety.
                    # New structure: file_metadata.folders = { "GA": [{name, path}...], "MIPS": [{name, path}...] }
                    raw_metadata = comp.get("file_metadata", {})
                    file_metadata = _unwrap_val(raw_metadata) if isinstance(raw_metadata, dict) else {}
                    folders = file_metadata.get("folders", {}) if isinstance(file_metadata, dict) else {}
                    folders_data = []

                    posted_date = (
                        comp.get("DeliverablePostedDate")
                        or comp.get("deliverablePostedDate")
                        or comp.get("deliverable_posted_date")
                        or ""
                    )

                    if folders:
                        # Each key is a folder name (e.g. "GA", "MIPS"); value is a list of {name, path} file objects
                        for folder_name, files in folders.items():
                            if not isinstance(files, list):
                                continue
                            files_data = sorted(
                                [
                                    {
                                        "name": f.get("name") if isinstance(f, dict) and f.get("name") else (f.get("path", "").split("/")[-1] if isinstance(f, dict) else "file"),
                                        "path": f.get("path", "") if isinstance(f, dict) else "",
                                        "url": f.get("url", "") or f.get("path", "") if isinstance(f, dict) else "",
                                        "deliverablePostedDate": (f.get("DeliverablePostedDate") or f.get("deliverablePostedDate") or posted_date) if isinstance(f, dict) else posted_date,
                                    }
                                    for f in files if isinstance(f, dict)
                                ],
                                key=lambda x: x["name"].lower()
                            )
                            folders_data.append({
                                "version": folder_name,
                                "deliverablePostedDate": posted_date,
                                "files": files_data,
                            })
                    elif comp.get("files") and isinstance(comp.get("files"), list):
                        files_data = sorted(
                            [
                                {
                                    "name": f.get("name") if isinstance(f, dict) and f.get("name") else (f.get("path", "").split("/")[-1] if isinstance(f, dict) else "file"),
                                    "path": f.get("path", "") or f.get("Link", "") if isinstance(f, dict) else "",
                                    "url": f.get("url", "") or f.get("path", "") or f.get("Link", "") if isinstance(f, dict) else "",
                                    "deliverablePostedDate": (f.get("DeliverablePostedDate") or f.get("deliverablePostedDate") or posted_date) if isinstance(f, dict) else posted_date,
                                }
                                for f in comp.get("files") if isinstance(f, dict)
                            ],
                            key=lambda x: x["name"].lower()
                        )
                        folders_data.append({
                            "version": "files",
                            "deliverablePostedDate": posted_date,
                            "files": files_data,
                        })
                    elif comp.get("Link"):
                        link_val = str(comp.get("Link"))
                        file_name = link_val.split("/")[-1] if "/" in link_val else f"component_{comp.get('componentId', 'file')}"
                        folders_data.append({
                            "version": "files",
                            "deliverablePostedDate": posted_date,
                            "files": [{
                                "name": file_name,
                                "path": link_val,
                                "url": link_val,
                                "deliverablePostedDate": posted_date,
                            }],
                        })

                    # Use the component's own friendly name from the new starling-mips-components table;
                    # fall back to product name if not available.
                    comp_friendly_name = (
                        comp.get("component_friendly_name")
                        or mips_item.get("product_name")
                        or f"Component {comp.get('componentId', '')}"
                    )
                    components_data.append({
                        "componentId": comp.get("componentId", ""),
                        "componentName": comp_friendly_name,
                        "deliverablePostedDate": posted_date,
                        "folders": folders_data,
                        "artifactPaths": _get_artifact_folder_paths(folders_data),
                    })

            return JSONResponse(content={
                "success": True,
                "product": {
                    "productId": mips_item.get("product_id", product_id),
                    "name": mips_item.get("product_name", product_id),
                    "productDescription": mips_item.get("product_description", ""),
                    "components": components_data,
                }
            })

        repo = get_product_downloads_repo()
        item = repo.get_product_by_id(product_id)

        if not item:
            logger.warning(f"[get_product_detail] Product not found: {product_id}")
            raise HTTPException(status_code=404, detail=f"Product {product_id} not found")

        component_ids = item.get("components", [])
        logger.info(f"[get_product_detail] Product {product_id} has {len(component_ids)} component(s)")
        
        components_data = []
        if component_ids:
            component_repo = get_component_files_repo()
            component_items = component_repo.get_components_by_ids(component_ids)

            if len(component_items) != len(component_ids):
                logger.warning(f"[get_product_detail] Expected {len(component_ids)} components, got {len(component_items)} for product {product_id}")

            for comp in component_items:
                file_metadata = comp.get("file_metadata", {})
                folders = file_metadata.get("folders", {})
                visible_versions = comp.get("visible_versions", [])
                folders_data = []
                
                for version, files in folders.items():
                    # If visible_versions is defined for the component, only include those versions in the response or include all versions
                    if visible_versions and version not in visible_versions:
                        continue
                    files_data = sorted(
                        [{"name": f["name"], "path": f['path']} for f in files],
                        key=lambda x: x["name"].lower()
                    )
                    folders_data.append({"version": version, "files": files_data})

                components_data.append({
                    "componentId": comp.get("componentId", ""),
                    "componentName": comp.get("component_friendly_name", ""),
                    "folders": folders_data,
                    "artifactPaths": _get_artifact_folder_paths(folders_data),
                })

        return JSONResponse(content={
            "success": True,
            "product": {
                "productId": item.get("product_id", ""),
                "name": item.get("product_name", ""),
                "productDescription": item.get("product_description", ""),
                "components": components_data,
            }
        })
    
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"[get_product_detail] Failed for product {product_id}: {err} \n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to fetch product details")


@router.get("/fno/atlas/entitlements-by-site")
async def get_entitlements_by_site(
    siteId: str = Query(..., description="The FNO Site/Account ID to fetch entitlements for"),
    user_session: Optional[str] = Cookie(None),
):
    """
    GET /api/fno/atlas/entitlements-by-site?siteId=<id>

    Returns active entitlements for the given site ID, scoped to the authenticated user.

    Authorization: The requested siteId must be in the user's authorized account IDs
    (derived from their Azure AD partner group memberships).

    Response:
        {
            "entitlements": [
                {
                    "product_name": "...",
                    "part_number": "...",
                    "state": "Deployed" | "Active" | "Expired" | ...,
                    "expiration_date": "YYYY-MM-DD" | null,
                    "maintenance_support_end_date": "YYYY-MM-DD" | null
                },
                ...
            ]
        }
    """
    session_data = get_user_session_data(user_session)

    site_id = (siteId or "").strip()
    if not site_id:
        raise HTTPException(status_code=400, detail="siteId query parameter is required and must not be empty")

    logger.info(f"[entitlements-by-site] Request for siteId={site_id} by user={session_data.get('email')}")

    # Verify the user has access to the requested site ID via their partner groups (or is an agent)
    try:
        is_agent = _is_agent(session_data)
        if not is_agent:
            user_account_ids = await get_account_ids_from_groups(session_data)
            if not user_account_ids or site_id not in user_account_ids:
                logger.warning(
                    f"[entitlements-by-site] User {session_data.get('email')} unauthorized for siteId={site_id}. "
                    f"Authorized accounts: {user_account_ids}"
                )
                raise HTTPException(status_code=403, detail="Access denied for this site ID")
        logger.info(f"[entitlements-by-site] User authorized for siteId={site_id} (is_agent={is_agent})")
    except HTTPException:
        raise
    except Exception as err:
        logger.error(f"[entitlements-by-site] Authorization check failed: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=502, detail="Failed to verify user authorization")

    # Check MIPS entitlements repo first (for MIPS customer sites or if active entitlements exist in DynamoDB)
    try:
        mips_ent_repo = get_mips_entitlements_repo()
        m_items = mips_ent_repo.get_active_entitlements_by_site_id(site_id)
        if m_items:
            entitlements = [
                {
                    "product_name": m.get("ProductName") or m.get("productName") or m.get("ProductNumber") or m.get("productNumber") or "—",
                    "part_number": m.get("PartNumber") or m.get("partNumber") or m.get("ProductNumber") or m.get("productNumber") or "—",
                    "state": m.get("Status") or m.get("status") or m.get("state") or "Active",
                    "expiration_date": m.get("ExpirationDate") or m.get("expirationDate") or m.get("EntitlementEndDate") or m.get("entitlementEndDate") or None,
                    "maintenance_support_end_date": m.get("MaintenanceSupportEndDate") or m.get("maintenanceSupportEndDate") or None,
                }
                for m in m_items
            ]
            logger.info(f"[entitlements-by-site] Found {len(entitlements)} MIPS entitlement(s) for siteId={site_id}")
            return JSONResponse(content={"entitlements": entitlements})
    except Exception as err:
        logger.warning(f"[entitlements-by-site] MIPS entitlement lookup failed: {err}")

    # Fetch entitlement line items from FNO
    try:
        fno_client = get_fno_client()
        if not fno_client:
            raise HTTPException(status_code=500, detail="FNO client not configured")

        data = await fno_client.fetch_entitlements_by_site(site_id)
        logger.info(f"[entitlements-by-site] FNO fetch succeeded for siteId={site_id}")
    except HTTPException:
        raise
    except FNOError as err:
        logger.error(f"[entitlements-by-site] FNO error: {err}")
        if is_agent and err.status_code == 404:
            return JSONResponse(content={"entitlements": []})
        raise HTTPException(status_code=err.status_code, detail=err.detail)
    except Exception as err:
        logger.error(f"[entitlements-by-site] FNO request failed: {err}\n{traceback.format_exc()}")
        if is_agent:
            return JSONResponse(content={"entitlements": []})
        raise HTTPException(status_code=500, detail="Failed to fetch entitlements from FNO")

    # Parse and return normalized entitlement list
    try:
        entitlements = extract_entitlements_from_line_items(data)
        logger.info(f"[entitlements-by-site] Parsed {len(entitlements)} entitlement(s) for siteId={site_id}")
        return JSONResponse(content={"entitlements": entitlements})
    except Exception as err:
        logger.error(f"[entitlements-by-site] Failed to parse FNO response: {err}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to process FNO entitlements response")

