"""
Eval License Trade Compliance Automation

Orchestrates provisioning steps when an Eval License Request ticket
transitions to "Trade Compliance Approved" in JIRA.

Three scenarios are handled:
  Scenario 1 — User does NOT belong to any partner-*-pyrenees-* group.
               A new group, FNO subaccount, and all access assignments
               are created from scratch.

  Scenario 2 — User ALREADY belongs to the exact EVAL group for this ticket.
               Existing account is verified and Artifactory access is
               extended for the new material code.

  Scenario 3 — User belongs to one or more real (non-EVAL) partner-<numeric>-pyrenees-*
               groups. No new group is created; the best existing SiteID group
               is reused for all subsequent actions.
"""

from __future__ import annotations

import asyncio
import re
import httpx
from typing import List, Optional, Dict, Any, Tuple

from utils.graph_client import external_graph_client
from utils.logger import logger
from services.partner_groups_repo import get_partner_groups_repo
from services.product_downloads_repo import get_product_downloads_repo
from services.component_files_repo import get_component_files_repo
from routes.admin import (
    _fno_create_account,
    _fno_add_sub_account,
    _fno_account_exists,
    _normalize_group_identifier,
    _build_group_description,
    _assign_group_to_enterprise_app,
    _enterprise_app_targets,
    FNO_PORTAL_USERS_PROD_GROUP_ID,
)
from config.constants import EVAL_LICENSE_PARENT_ACCOUNT_ID
from config.settings import settings


def _ticket_key_to_site_id(ticket_key: str, is_gf_eval: bool = False) -> str:
    """
    Convert ticket key to Site ID:
    - GF Eval request: 'UN-3133' -> 'GF_EVAL_UN-3133'
    - Standard Eval request: 'UN-3133' -> 'UN_3133'
    """
    key_upper = ticket_key.upper().strip().replace("-", "_")
    if is_gf_eval:
        return f"GF_EVAL_{key_upper}" if not key_upper.startswith("GF_EVAL_") else key_upper
    return key_upper


def _extract_product_code(label: str) -> Optional[str]:
    """Extract trailing parenthesized code, e.g. 'ASIP Programmer (NXP) (C166-0)' → 'C166-0'."""
    match = re.search(r'\(([^()]+)\)\s*$', label)
    return match.group(1) if match else None


# Matches any partner-<CompanyID>-pyrenees-<SiteID> group.
# CompanyID can be numeric, alphanumeric, or contain other characters — captured by [^-]+.
_REAL_PARTNER_GROUP_RE = re.compile(
    r"^partner-([^-]+)-pyrenees-([A-Za-z0-9_-]+)$", re.IGNORECASE
)

# Logo/CompanyID values used by this automation's own EVAL groups — excluded from real SiteID groups
_EVAL_LOGO_IDS: frozenset = frozenset({EVAL_LICENSE_PARENT_ACCOUNT_ID.upper()})


def _extract_real_site_id_groups(group_names: List[str]) -> List[Tuple[str, str]]:
    """Return [(group_name, site_id), ...] for all non-EVAL partner-pyrenees groups."""
    result = []
    for name in group_names:
        m = _REAL_PARTNER_GROUP_RE.match(name)
        if m and m.group(1).upper() not in _EVAL_LOGO_IDS:
            result.append((name, m.group(2)))
    return result


async def set_artifactory_permissions(
    group_display_name: str,
    product_labels: List[str],
    issue_key: str = "",
) -> dict:
    """
    Build JFrog Artifactory permission target for an eval license group.

    Accepts one or more product labels. Derives includesPattern entries by:
      1. Extracting product_code from each label
      2. Looking up component IDs in starling-product-downloads for all codes
      3. Fetching file paths from starling-component-files for all components
      4. Converting each path's directory to a /** pattern
    Then PUTs the permission target via the JFrog REST API.
    """
    product_codes = [
        code for label in product_labels
        if (code := _extract_product_code(label)) is not None
    ]
    logger.info(f"[EvalLicenseAutomation] [{issue_key}] Product codes: {product_codes}")
    if not product_codes:
        return {"status": "error", "error": f"Could not extract product code from any label: {product_labels}"}

    products = get_product_downloads_repo().get_downloads_by_product_ids(product_codes)
    if not products:
        return {"status": "error", "error": f"No products found for codes: {product_codes}"}

    all_component_ids = list({cid for product in products for cid in product.get("components", [])})
    logger.info(f"[EvalLicenseAutomation] [{issue_key}] Component ids: {all_component_ids}")
    if not all_component_ids:
        return {"status": "error", "error": f"No components found for products: {product_codes}"}

    components = get_component_files_repo().get_components_by_ids(all_component_ids)
    patterns: set = set()
    for comp in components:
        folders = comp.get("file_metadata", {}).get("folders", {}) or {}
        for version_files in folders.values():
            for file_entry in (version_files if isinstance(version_files, list) else []):
                path = file_entry.get("path")
                if not path:
                    continue
                parts = path.strip("/").split("/")
                if len(parts) < 3:
                    logger.warning(f"[EvalLicenseAutomation] Unexpected file path format: {path}")
                    continue
                if parts[0] == "ARC":
                    folder_path = "/".join(parts[:-1])
                else:
                    folder_path = "/".join(parts[:-2])
                if folder_path:
                    patterns.add(f"{folder_path}/**")
    # Always include LMD access
    patterns.add("LMD/**")
    if not patterns:
        return {"status": "error", "error": "No file paths found in component data"}

    jfrog_base = (settings.JFROG_BASE_URL or "").rstrip("/")
    if not jfrog_base or not settings.JFROG_TOKEN:
        return {"status": "error", "error": "JFROG_BASE_URL or JFROG_TOKEN not configured"}

    group_permission_name = f"{group_display_name}-Access"
    repository = settings.ARTIFACTORY_PERMISSION_REPO_NAME.split(",") if settings.ARTIFACTORY_PERMISSION_REPO_NAME else []

    payload = {
        "name": group_permission_name,
        "repositories": repository,
        "includesPattern": ",".join(sorted(patterns)),
        "principals": {
            "groups": {group_display_name: ["r", "w", "n"]},
        },
    }

    logger.info(f"[EvalLicenseAutomation][{issue_key}] JFrog API Payload: {payload}")

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.put(
            f"{jfrog_base}/api/security/permissions/{group_permission_name}",
            json=payload,
            headers={
                "Authorization": f"Bearer {settings.JFROG_TOKEN}",
                "Content-Type": "application/json",
                "accept": "application/json",
            },
        )
    logger.info(f"[EvalLicenseAutomation] [{issue_key}] JFrog permissions response code and text: {response.status_code} — {response.text[:500]}")

    if response.status_code in {200, 201}:
        return {
            "status": "ok",
            "permission_target": group_permission_name,
            "patterns": sorted(patterns),
        }
    return {
        "status": "error",
        "error": f"HTTP {response.status_code}: {response.text[:300]}",
    }


def _build_adf_paragraph(text: str) -> Dict[str, Any]:
    """Minimal ADF document with a single paragraph."""
    return {
        "version": 1,
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": text}],
            }
        ],
    }


async def _get_entra_group_by_display_name(display_name: str) -> Optional[Dict[str, Any]]:
    """
    Look up an Entra group by exact display name.
    Returns the group dict (with at least 'id' and 'displayName') or None if not found.
    """
    token = await external_graph_client.get_app_token()
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/groups",
            params={"$filter": f"displayName eq '{display_name}'", "$select": "id,displayName"},
            headers={"Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        logger.warning(f"[EvalLicenseAutomation] Group lookup failed: HTTP {response.status_code}")
        return None
    groups = response.json().get("value", [])
    return groups[0] if groups else None


async def _find_entra_group_by_site_id(site_id: str, issue_key: str = "") -> Optional[Dict[str, Any]]:
    """
    Search Entra for any partner-*-pyrenees-{site_id} group using endsWith filter.
    Requires ConsistencyLevel: eventual + $count=true (advanced query).
    Returns the first match or None.
    """
    token = await external_graph_client.get_app_token()
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/groups",
            params={
                "$filter": f"endsWith(displayName,'-pyrenees-{site_id}')",
                "$select": "id,displayName",
                "$count": "true",
            },
            headers={
                "Authorization": f"Bearer {token}",
                "ConsistencyLevel": "eventual",
            },
        )
    if response.status_code != 200:
        logger.warning(
            f"[EvalLicenseAutomation][{issue_key}] Group search by siteId failed: "
            f"HTTP {response.status_code} — {response.text[:200]}"
        )
        return None
    groups = response.json().get("value", [])
    if groups:
        logger.info(
            f"[EvalLicenseAutomation][{issue_key}] Found group for siteId='{site_id}': "
            f"{groups[0].get('displayName')}"
        )
    return groups[0] if groups else None


async def _get_or_create_entra_group(
    display_name: str,
    logo_id: str,
    site_id: str,
    issue_key: str,
) -> Dict[str, Any]:
    """
    Get or create a security group in external Entra ID.

    Checks if the group already exists by display name first.
    If it exists, returns it with status "already_exists".
    If not, creates it and persists metadata to DynamoDB.

    Returns:
        {"status": "created",        "group_id": <id>, "group_data": <graph response>}
        {"status": "already_exists", "group_id": <id>, "group_data": <graph response>}
        {"status": "error",          "error": <message>}
    """
    # Check if group already exists
    existing = await _get_entra_group_by_display_name(display_name)
    if existing:
        group_id = existing["id"]
        logger.info(f"[EvalLicenseAutomation] Entra group already exists: {display_name} ({group_id})")
        return {"status": "already_exists", "group_id": group_id, "group_data": existing}

    # Create new group
    token = await external_graph_client.get_app_token()
    mail_nickname = re.sub(r"[^a-z0-9]", "", display_name.lower())[:64]
    description = _build_group_description(logo_id, site_id, f"Eval License group for {issue_key}")
    group_payload = {
        "displayName": display_name,
        "mailNickname": mail_nickname,
        "mailEnabled": False,
        "securityEnabled": True,
        "description": description,
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            f"{external_graph_client.base_url}/groups",
            json=group_payload,
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code not in {200, 201}:
        raise RuntimeError(f"Failed to create Entra group: HTTP {response.status_code} - {response.text[:300]}")

    group_data = response.json()
    group_id = group_data["id"]
    logger.info(f"[EvalLicenseAutomation] Entra group created: {display_name} ({group_id})")

    # Persist to DynamoDB so group appears in Admin Panel
    try:
        get_partner_groups_repo().upsert_group(
            group_data,
            metadata={
                "logoId": _normalize_group_identifier(logo_id),
                "siteId": _normalize_group_identifier(site_id),
                "logoName": logo_id,
                "siteName": site_id,
                "allowedDomains": [],
            },
        )
    except Exception as ddb_err:
        logger.warning(f"[EvalLicenseAutomation] DynamoDB upsert failed for group {group_id}: {ddb_err}")

    return {"status": "created", "group_id": group_id, "group_data": group_data}


async def run(issue_key: str, reporter_email: str, jira_client, is_gf_eval: bool = False) -> dict:
    """
    Entry point called by the POST endpoint.

    Returns a dict summarising what happened so the endpoint can log it.
    Raises exceptions only for fatal pre-condition failures (user not found).
    All provisioning step errors are caught internally so one failure does
    not abort the rest.
    """
    logger.info(f"[EvalLicenseAutomation] Starting for {issue_key} / {reporter_email} (is_gf_eval={is_gf_eval})")

    if external_graph_client is None:
        raise RuntimeError(
            "external_graph_client is not initialised — "
            "check EXTERNAL_AZURE_TENANT_ID, EXTERNAL_AZURE_CLIENT_ID, EXTERNAL_AZURE_CLIENT_SECRET"
        )

    # --- 1. Resolve user in external Entra ID ---
    user = await external_graph_client.search_user(reporter_email)
    if not user:
        raise ValueError(f"User not found in external Entra ID: {reporter_email}")

    user_id: str = user["id"]
    logger.info(f"[EvalLicenseAutomation] Resolved user {reporter_email} → {user_id}")

    # --- 2. Fetch all group display names for the user ---
    group_names = await external_graph_client.get_user_group_display_names(user_id)
    logger.info(f"[EvalLicenseAutomation] User groups: {group_names}")

    # --- 3. Check for real (non-EVAL) SiteID groups first → Scenario 3 ---
    real_site_id_groups = _extract_real_site_id_groups(group_names)
    logger.info(f"[EvalLicenseAutomation][{issue_key}] Real site ID groups: {real_site_id_groups}")
    if real_site_id_groups:
        logger.info(
            f"[EvalLicenseAutomation][{issue_key}] Found {len(real_site_id_groups)} real "
            f"SiteID group(s) → Scenario 3"
        )
        return await _scenario_3_existing_siteid_user(
            issue_key=issue_key,
            user_id=user_id,
            real_site_id_groups=real_site_id_groups,
            jira_client=jira_client,
        )

    # --- 4. Check for existing EVAL group for this ticket → Scenario 1 or 2 ---
    target_site_id = _ticket_key_to_site_id(issue_key, is_gf_eval=is_gf_eval)
    target_group_name = f"partner-{EVAL_LICENSE_PARENT_ACCOUNT_ID}-pyrenees-{target_site_id}"
    existing_partner_group: Optional[str] = None
    for name in group_names:
        if name == target_group_name:
            existing_partner_group = name
            break
    logger.info(
        f"[EvalLicenseAutomation][{issue_key}] target_group={target_group_name} "
        f"existing_match={existing_partner_group}"
    )

    if existing_partner_group is None:
        logger.info(f"[EvalLicenseAutomation][{issue_key}] No existing partner group → Scenario 1")
        return await _scenario_1_new_user(
            issue_key=issue_key,
            user_id=user_id,
            reporter_email=reporter_email,
            site_id=target_site_id,
            group_display_name=target_group_name,
            jira_client=jira_client,
            is_gf_eval=is_gf_eval,
        )
    else:
        logger.info(
            f"[EvalLicenseAutomation][{issue_key}] Found existing EVAL group "
            f"'{existing_partner_group}' → Scenario 2"
        )
        return await _scenario_2_existing_user(
            issue_key=issue_key,
            user_id=user_id,
            site_id=target_site_id,
            existing_group_name=existing_partner_group,
            jira_client=jira_client,
        )


async def _write_site_id_to_ticket(
    issue_key: str,
    site_id: str,
    jira_client,
) -> dict:
    """Write site_id to the ticket's JIRA_SITEID_CUSTOM_FIELD and return a step-result dict."""
    try:
        site_id_field = settings.JIRA_SITEID_CUSTOM_FIELD
        if not site_id_field or not jira_client:
            logger.warning(
                f"[EvalLicenseAutomation][_write_site_id_to_ticket][{issue_key}] "
                "SiteID write skipped — JIRA_SITEID_CUSTOM_FIELD not configured"
            )
            return {"status": "skipped", "reason": "JIRA_SITEID_CUSTOM_FIELD not configured or jira_client unavailable"}
        update_result = await jira_client.update_issue(issue_key, {site_id_field: site_id})
        status = "ok" if update_result.get("success") else "error"
        logger.info(
            f"[EvalLicenseAutomation][_write_site_id_to_ticket][{issue_key}] "
            f"SiteID field updated to '{site_id}' → {status}"
        )
        return {"status": status, "site_id": site_id}
    except Exception as exc:
        logger.error(f"[EvalLicenseAutomation][_write_site_id_to_ticket][{issue_key}] SiteID write ✗ {exc}")
        return {"status": "error", "error": str(exc)}


# ---------------------------------------------------------------------------
# Scenario 1 — new user, no existing partner group
# ---------------------------------------------------------------------------

async def _scenario_1_new_user(
    issue_key: str,
    user_id: str,
    reporter_email: str,
    site_id: str,
    group_display_name: str,
    jira_client,
    is_gf_eval: bool = False,
) -> dict:
    """
    User has no existing partner group.

    Step 1 — Create Entra group partner-EVAL_LICENSE-pyrenees-<site_id>
    Step 2 — Create FNO subaccount <site_id> and link under EVAL_LICENSE parent
    Step 3 — Post internal JIRA comment confirming FNO account creation
    Step 4 — Add user to the new Entra group
    Step 5 — Update user companyName to site_id
    Step 6 — Add user to FNO-PortalUsersPROD group
    Step 7 — Assign group to JFrog SCIM Cloud app registration
    Step 8 — Assign group to Artifactory-Cloud app registration
    """
    logger.info(
        f"[EvalLicenseAutomation][Scenario1] issue={issue_key} "
        f"site_id={site_id} group={group_display_name} is_gf_eval={is_gf_eval}"
    )

    results: Dict[str, Any] = {
        "scenario": 1,
        "issue_key": issue_key,
        "site_id": site_id,
        "group_display_name": group_display_name,
        "steps": {},
    }

    new_group_id: Optional[str] = None

    # ------------------------------------------------------------------
    # Step 1 — Create Entra group
    # ------------------------------------------------------------------
    try:
        entra_group = await _get_or_create_entra_group(
            display_name=group_display_name,
            logo_id=EVAL_LICENSE_PARENT_ACCOUNT_ID,
            site_id=site_id,
            issue_key=issue_key,
        )
        results["steps"]["create_entra_group"] = {
            "status": entra_group["status"],
            "group_id": entra_group.get("group_id")
        }
        if entra_group["status"] in {"created", "already_exists"}:
            new_group_id = entra_group["group_id"]
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 1 ✓ status={entra_group['status']} group_id={new_group_id}")
        else:
            logger.error(f"[EvalLicenseAutomation][Scenario1] Step 1 ✗ (Get or create Entra group) {entra_group}")
    except Exception as exc:
        results["steps"]["create_entra_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 1 ✗ (Get or create Entra group) {str(exc)}")

    # ------------------------------------------------------------------
    # Step 2 — Create FNO subaccount and link under EVAL_LICENSE parent
    # ------------------------------------------------------------------
    try:
        logger.info(f"[EvalLicenseAutomation][Scenario1] FNO account site_id: {site_id}")
        if is_gf_eval:
            account_already_exists = False
            logger.info(f"[EvalLicenseAutomation][Scenario1] GF Eval request — skipping _fno_account_exists check for '{site_id}'")
        else:
            account_already_exists = await _fno_account_exists(site_id)
            logger.info(f"[EvalLicenseAutomation][Scenario1] FNO account check result: {account_already_exists}")

        if account_already_exists:
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 2 FNO account '{site_id}' already exists, skipping create")
            create_status = "already_exists"
        else:
            create_result = await _fno_create_account(
                account_id=site_id,
                name=site_id,
                description=f"Eval License subaccount for {issue_key}",
            )
            create_status = create_result.get("status")
            logger.info(f"[EvalLicenseAutomation][Scenario1] FNO account created: {create_result}")
        # Always attempt to link — _fno_add_sub_account handles already_linked idempotently
        link_result = await _fno_add_sub_account(
            parent_account_id=EVAL_LICENSE_PARENT_ACCOUNT_ID,
            sub_account_id=site_id,
        )
        logger.info(f"[EvalLicenseAutomation][Scenario1] FNO link result: {link_result}")
        results["steps"]["create_fno_subaccount"] = {
            "status": "ok",
            "account_create": create_status,
            "parent_link": link_result.get("status"),
        }
        logger.info(f"[EvalLicenseAutomation][Scenario1] Step 2 ✓ {results['steps']['create_fno_subaccount']}")
    except Exception as exc:
        results["steps"]["create_fno_subaccount"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 2 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 3 — Internal JIRA comment (text depends on whether account was newly created or already existed)
    # ------------------------------------------------------------------
    try:
        if jira_client:
            fno_create_status = results.get("steps", {}).get("create_fno_subaccount", {}).get("account_create")
            if fno_create_status == "already_exists":
                comment_text = (
                    f"FNO Account {site_id} already exists. "
                    "Please use that account to create Entitlements."
                )
            else:
                comment_text = (
                    f"FNO Account {site_id} has been created. "
                    "Please use that account to create Entitlements."
                )
            comment_result = await jira_client.add_platform_comment(
                issue_key,
                _build_adf_paragraph(comment_text),
                public=False,
            )
            results["steps"]["post_jira_comment"] = {
                "status": "ok" if comment_result.get("success") else "error",
            }
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 3 ✓ internal comment posted")
        else:
            results["steps"]["post_jira_comment"] = {"status": "skipped", "reason": "jira_client unavailable"}
            logger.warning(f"[EvalLicenseAutomation][Scenario1] Step 3 skipped — jira_client unavailable")
    except Exception as exc:
        results["steps"]["post_jira_comment"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 3 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 3b — Write SiteID to JIRA ticket custom field
    # ------------------------------------------------------------------
    results["steps"]["update_jira_site_id"] = await _write_site_id_to_ticket(
        issue_key, site_id, jira_client
    )

    # ------------------------------------------------------------------
    # Steps 4, 7 & 8 require the group ID — skip gracefully if Step 1 failed
    # ------------------------------------------------------------------
    if not new_group_id:
        logger.warning("[EvalLicenseAutomation][Scenario1] Group ID unavailable — skipping steps 4, 7 & 8")
        skipped = {"status": "skipped", "reason": "Entra group ID could not be resolved"}
        results["steps"]["add_user_to_group"] = skipped
        results["steps"]["assign_group_to_cloud_apps"] = skipped
        logger.info(f"[EvalLicenseAutomation][Scenario1] Done (partial) for {issue_key}")
        return results

    # ------------------------------------------------------------------
    # Step 4 — Add user to the new Entra group
    # ------------------------------------------------------------------
    try:
        already_in_group = await external_graph_client.check_user_in_group(user_id, new_group_id)
        if already_in_group:
            results["steps"]["add_user_to_group"] = {"status": "already_member", "group_id": new_group_id}
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 4 ✓ user already in group {new_group_id}")
        else:
            if results["steps"]["create_entra_group"]["status"] == "created":
                logger.info(f"[EvalLicenseAutomation][Scenario1][{issue_key}] Waiting {settings.ENTRA_GROUP_DELAY_SECONDS}s for Entra group propagation before adding user")
                await asyncio.sleep(settings.ENTRA_GROUP_DELAY_SECONDS)
            added = await external_graph_client.add_user_to_group(user_id, new_group_id)
            results["steps"]["add_user_to_group"] = {
                "status": "added" if added else "error",
                "group_id": new_group_id,
            }
            if added:
                logger.info(f"[EvalLicenseAutomation][Scenario1] Step 4 ✓ user added to group {new_group_id}")
            else:
                logger.error(f"[EvalLicenseAutomation][Scenario1] Step 4 ✗ add_user_to_group returned False for group {new_group_id}")
    except Exception as exc:
        results["steps"]["add_user_to_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 4 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 5 — Update user companyName to site_id
    # ------------------------------------------------------------------
    try:
        updated = await external_graph_client.update_user(user_id, {"companyName": site_id})
        if updated:
            results["steps"]["update_company_name"] = {"status": "ok", "companyName": site_id}
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 5 ✓ companyName set to '{site_id}'")
        else:
            results["steps"]["update_company_name"] = {"status": "error", "error": "Failed to update user's companyName"}
            logger.error(f"[EvalLicenseAutomation][Scenario1] Step 5 ✗ Failed to update user's companyName to '{site_id}'")
    except Exception as exc:
        results["steps"]["update_company_name"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 5 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 6 — Add user to FNO-PortalUsersPROD group
    # ------------------------------------------------------------------
    try:
        already_in_fno = await external_graph_client.check_user_in_group(user_id, FNO_PORTAL_USERS_PROD_GROUP_ID)
        if already_in_fno:
            results["steps"]["add_user_to_fno_portal_group"] = {
                "status": "already_member",
                "group_id": FNO_PORTAL_USERS_PROD_GROUP_ID,
            }
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 6 ✓ user already in FNO-PortalUsersPROD")
        else:
            added = await external_graph_client.add_user_to_group(user_id, FNO_PORTAL_USERS_PROD_GROUP_ID)
            results["steps"]["add_user_to_fno_portal_group"] = {
                "status": "added" if added else "error",
                "group_id": FNO_PORTAL_USERS_PROD_GROUP_ID,
            }
            if added:
                logger.info(f"[EvalLicenseAutomation][Scenario1] Step 6 ✓ user added to FNO-PortalUsersPROD")
            else:
                logger.error(f"[EvalLicenseAutomation][Scenario1] Step 6 ✗ add_user_to_group returned False for group {FNO_PORTAL_USERS_PROD_GROUP_ID}")
    except Exception as exc:
        results["steps"]["add_user_to_fno_portal_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario1] Step 6 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Steps 7 & 8 — Assign group to JFrog SCIM Cloud + Artifactory-Cloud
    # ------------------------------------------------------------------
    cloud_apps = _enterprise_app_targets().get("artifactory_cloud", [])
    app_assignment_results = []
    for app in cloud_apps:
        sp_id = (app.get("servicePrincipalId") or "").strip()
        label = app["label"]
        if not sp_id:
            app_assignment_results.append({"application": label, "status": "skipped", "reason": "servicePrincipalId not configured"})
            logger.warning(f"[EvalLicenseAutomation][Scenario1] Step 7/8 skipped '{label}': servicePrincipalId not configured")
            continue
        try:
            if results["steps"]["create_entra_group"]["status"] == "created":
                logger.info(f"[EvalLicenseAutomation][Scenario1][{issue_key}] Waiting {settings.ENTRA_GROUP_DELAY_SECONDS}s for Entra group propagation before assigning enterprise app")
                await asyncio.sleep(settings.ENTRA_GROUP_DELAY_SECONDS)
            assignment = await _assign_group_to_enterprise_app(new_group_id, sp_id, label)
            app_assignment_results.append(assignment)
            logger.info(f"[EvalLicenseAutomation][Scenario1] Step 7/8 ✓ '{label}' → {assignment.get('status')}")
        except Exception as exc:
            app_assignment_results.append({"application": label, "status": "error", "error": str(exc)})
            logger.error(f"[EvalLicenseAutomation][Scenario1] Step 7/8 ✗ '{label}': {str(exc)}")

    results["steps"]["assign_group_to_cloud_apps"] = app_assignment_results

    logger.info(f"[EvalLicenseAutomation][Scenario1] Done (steps 1–8) for {issue_key}")
    return results


# ---------------------------------------------------------------------------
# Scenario 2 — stub (implemented in Task 3)
# ---------------------------------------------------------------------------

async def _scenario_2_existing_user(
    issue_key: str,
    user_id: str,
    site_id: str,
    existing_group_name: str,
    jira_client,
) -> dict:
    """
    User already belongs to the exact partner group for this ticket's site_id.

    Step 1 — Resolve existing Entra group ID from display name
    Step 2 — Check FNO account and post internal JIRA comment
    Step 3 — Assign group to JFrog SCIM Cloud app registration
    Step 4 — Assign group to Artifactory-Cloud app registration
    """
    logger.info(
        f"[EvalLicenseAutomation][Scenario2] issue={issue_key} "
        f"site_id={site_id} existing_group={existing_group_name}"
    )

    results: Dict[str, Any] = {
        "scenario": 2,
        "issue_key": issue_key,
        "site_id": site_id,
        "existing_group": existing_group_name,
        "steps": {},
    }

    existing_group_id: Optional[str] = None

    # ------------------------------------------------------------------
    # Step 1 — Resolve existing Entra group ID
    # ------------------------------------------------------------------
    try:
        group = await _get_entra_group_by_display_name(existing_group_name)
        if group:
            existing_group_id = group["id"]
            results["steps"]["resolve_entra_group"] = {
                "status": "ok",
                "group_id": existing_group_id,
            }
            logger.info(f"[EvalLicenseAutomation][Scenario2] Step 1 ✓ group_id={existing_group_id}")
        else:
            results["steps"]["resolve_entra_group"] = {
                "status": "error",
                "error": f"Group '{existing_group_name}' not found in Entra ID",
            }
            logger.error(f"[EvalLicenseAutomation][Scenario2] Step 1 ✗ group not found: {existing_group_name}")
    except Exception as exc:
        results["steps"]["resolve_entra_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario2] Step 1 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 2 — Check FNO account and post internal JIRA comment
    # ------------------------------------------------------------------
    try:
        account_exists = await _fno_account_exists(site_id)
        logger.info(f"[EvalLicenseAutomation][Scenario2] FNO account check result: {account_exists}")

        if jira_client and account_exists:
            comment_text = (
                f"FNO Account {site_id} already exists. "
                "Please use that account to create Entitlements."
            )
            comment_result = await jira_client.add_platform_comment(
                issue_key,
                _build_adf_paragraph(comment_text),
                public=False,
            )
            results["steps"]["fno_check_and_comment"] = {
                "status": "ok" if comment_result.get("success") else "error",
                "fno_account_exists": account_exists,
            }
            if comment_result.get("success"):
                logger.info(f"[EvalLicenseAutomation][Scenario2] Step 2 ✓ FNO check done, comment posted")
            else:
                logger.error(f"[EvalLicenseAutomation][Scenario2] Step 2 ✗ Comment failed: {comment_result.get('error')}")
        else:
            logger.info(f"FNO Account {site_id} was not found. Skipping comment.")
            results["steps"]["fno_check_and_comment"] = {
                "status": "skipped",
                "fno_account_exists": account_exists,
            }
    except Exception as exc:
        results["steps"]["fno_check_and_comment"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario2] Step 2 ✗ {str(exc)}")

    # ------------------------------------------------------------------
    # Step 2b — Write SiteID to JIRA ticket custom field
    # ------------------------------------------------------------------
    results["steps"]["update_jira_site_id"] = await _write_site_id_to_ticket(
        issue_key, site_id, jira_client
    )

    # ------------------------------------------------------------------
    # Steps 3 & 4 — Assign group to JFrog SCIM Cloud + Artifactory-Cloud
    # Requires group ID from Step 1 — skip if not resolved
    # ------------------------------------------------------------------
    if not existing_group_id:
        logger.warning("[EvalLicenseAutomation][Scenario2] Group ID unavailable — skipping steps 3 & 4")
        results["steps"]["assign_group_to_cloud_apps"] = {
            "status": "skipped",
            "reason": "group ID could not be resolved",
        }
        return results

    cloud_apps = _enterprise_app_targets().get("artifactory_cloud", [])
    app_assignment_results = []
    for app in cloud_apps:
        sp_id = (app.get("servicePrincipalId") or "").strip()
        label = app["label"]
        if not sp_id:
            app_assignment_results.append({
                "application": label,
                "status": "skipped",
                "reason": "servicePrincipalId not configured",
            })
            logger.warning(f"[EvalLicenseAutomation][Scenario2] Step 3/4 skipped '{label}': servicePrincipalId not configured")
            continue
        try:
            assignment = await _assign_group_to_enterprise_app(existing_group_id, sp_id, label)
            app_assignment_results.append(assignment)
            logger.info(f"[EvalLicenseAutomation][Scenario2] Step 3/4 ✓ '{label}' → {assignment.get('status')}")
        except Exception as exc:
            app_assignment_results.append({"application": label, "status": "error", "error": str(exc)})
            logger.error(f"[EvalLicenseAutomation][Scenario2] Step 3/4 ✗ '{label}': {str(exc)}")

    results["steps"]["assign_group_to_cloud_apps"] = app_assignment_results

    logger.info(f"[EvalLicenseAutomation][Scenario2] Done (steps 1–4) for {issue_key}")
    return results


# ---------------------------------------------------------------------------
# Scenario 3 — user already belongs to a real (non-EVAL) partner-pyrenees group
# ---------------------------------------------------------------------------

async def _scenario_3_existing_siteid_user(
    issue_key: str,
    user_id: str,
    real_site_id_groups: List[Tuple[str, str]],
    jira_client,
) -> dict:
    """
    User already belongs to one or more real partner-<numeric>-pyrenees-<SiteID> groups.
    No new group is created. The best SiteID group is selected and reused.

    Step 1 — Select best SiteID group (FNO-first, fallback to first)
    Step 2 — Write selected SiteID to JIRA ticket's SiteID custom field
    Step 3 — Post internal JIRA comment
    Step 4 — Resolve Entra group ID from display name
    Step 5 — Assign group to JFrog SCIM Cloud + Artifactory-Cloud app registrations
    """
    logger.info(
        f"[EvalLicenseAutomation][Scenario3][{issue_key}] issue={issue_key} "
        f"candidates={[g for g, _ in real_site_id_groups]}"
    )

    results: Dict[str, Any] = {
        "scenario": 3,
        "issue_key": issue_key,
        "steps": {},
    }

    # ------------------------------------------------------------------
    # Step 1 — Select best SiteID group (prefer one whose SiteID exists in FNO)
    # ------------------------------------------------------------------
    selected_group_name: str = real_site_id_groups[0][0]
    selected_site_id: str = real_site_id_groups[0][1]
    fno_matched = False
    try:
        for group_name, site_id in real_site_id_groups:
            exists = await _fno_account_exists(site_id)
            if exists:
                selected_group_name, selected_site_id = group_name, site_id
                fno_matched = True
                break
        results["steps"]["select_site_id_group"] = {
            "status": "ok",
            "selected_group": selected_group_name,
            "selected_site_id": selected_site_id,
            "fno_matched": fno_matched,
        }
        logger.info(
            f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 1 ✓ "
            f"selected={selected_group_name} site_id={selected_site_id} fno_matched={fno_matched}"
        )
    except Exception as exc:
        results["steps"]["select_site_id_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 1 ✗ {exc}")

    # ------------------------------------------------------------------
    # Step 2 — Write SiteID to JIRA ticket's SiteID custom field
    # ------------------------------------------------------------------
    results["steps"]["update_jira_site_id"] = await _write_site_id_to_ticket(
        issue_key, selected_site_id, jira_client
    )

    # ------------------------------------------------------------------
    # Step 2c — Update user companyName to selected_site_id
    # ------------------------------------------------------------------
    try:
        user_record = await external_graph_client.get_user(user_id)
        current_company = (user_record or {}).get("companyName") if isinstance(user_record, dict) else None
        if current_company != selected_site_id:
            updated = await external_graph_client.update_user(user_id, {"companyName": selected_site_id})
            results["steps"]["update_company_name"] = {
                "status": "ok" if updated else "error",
                "companyName": selected_site_id,
            }
            logger.info(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 2c ✓ companyName updated to '{selected_site_id}'")
        else:
            results["steps"]["update_company_name"] = {"status": "already_set", "companyName": selected_site_id}
            logger.info(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 2c ✓ companyName already '{selected_site_id}', skipping")
    except Exception as exc:
        results["steps"]["update_company_name"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 2c ✗ {exc}")

    # ------------------------------------------------------------------
    # Step 3 — Post internal JIRA comment (always)
    # ------------------------------------------------------------------
    try:
        comment_text = (
            f"FNO Account {selected_site_id} already exists. "
            "Please use that account to create Entitlements."
        )
        if jira_client:
            comment_result = await jira_client.add_platform_comment(
                issue_key,
                _build_adf_paragraph(comment_text),
                public=False,
            )
            results["steps"]["post_jira_comment"] = {
                "status": "ok" if comment_result.get("success") else "error",
            }
            logger.info(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 3 ✓ internal comment posted")
        else:
            results["steps"]["post_jira_comment"] = {"status": "skipped", "reason": "jira_client unavailable"}
            logger.warning(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 3 skipped — jira_client unavailable")
    except Exception as exc:
        results["steps"]["post_jira_comment"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 3 ✗ {exc}")

    # ------------------------------------------------------------------
    # Step 4 — Resolve Entra group ID
    # ------------------------------------------------------------------
    existing_group_id: Optional[str] = None
    try:
        group = await _get_entra_group_by_display_name(selected_group_name)
        if group:
            existing_group_id = group["id"]
            results["steps"]["resolve_entra_group"] = {"status": "ok", "group_id": existing_group_id}
            logger.info(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 4 ✓ group_id={existing_group_id}")
        else:
            results["steps"]["resolve_entra_group"] = {
                "status": "error",
                "error": f"Group '{selected_group_name}' not found in Entra ID",
            }
            logger.error(
                f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 4 ✗ "
                f"group not found: {selected_group_name}"
            )
    except Exception as exc:
        results["steps"]["resolve_entra_group"] = {"status": "error", "error": str(exc)}
        logger.error(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 4 ✗ {exc}")

    if not existing_group_id:
        logger.warning(
            f"[EvalLicenseAutomation][Scenario3][{issue_key}] "
            f"Group ID unavailable — skipping Step 5"
        )
        results["steps"]["assign_group_to_cloud_apps"] = {
            "status": "skipped",
            "reason": "group ID could not be resolved",
        }
        return results

    # ------------------------------------------------------------------
    # Step 5 — Assign group to JFrog SCIM Cloud + Artifactory-Cloud
    # ------------------------------------------------------------------
    cloud_apps = _enterprise_app_targets().get("artifactory_cloud", [])
    app_assignment_results = []
    for app in cloud_apps:
        sp_id = (app.get("servicePrincipalId") or "").strip()
        label = app["label"]
        if not sp_id:
            app_assignment_results.append({
                "application": label,
                "status": "skipped",
                "reason": "servicePrincipalId not configured",
            })
            logger.warning(
                f"[EvalLicenseAutomation][Scenario3][{issue_key}] "
                f"Step 5 skipped '{label}': servicePrincipalId not configured"
            )
            continue
        try:
            assignment = await _assign_group_to_enterprise_app(existing_group_id, sp_id, label)
            app_assignment_results.append(assignment)
            logger.info(
                f"[EvalLicenseAutomation][Scenario3][{issue_key}] "
                f"Step 5 ✓ '{label}' → {assignment.get('status')}"
            )
        except Exception as exc:
            app_assignment_results.append({"application": label, "status": "error", "error": str(exc)})
            logger.error(
                f"[EvalLicenseAutomation][Scenario3][{issue_key}] Step 5 ✗ '{label}': {exc}"
            )

    results["steps"]["assign_group_to_cloud_apps"] = app_assignment_results

    logger.info(f"[EvalLicenseAutomation][Scenario3][{issue_key}] Done (steps 1–5) for {issue_key}")
    return results
