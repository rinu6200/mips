import asyncio
import base64
import copy
import hashlib
import hmac
import re
import time
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from config.constants import (
    ACCOUNT_TYPE_AGENT,
    ACCOUNT_TYPE_CUSTOMER,
    CHANGELOG_FIELDS_IGNORED,
    EMAIL_LIST_ALLOWED_DOMAINS,
    CUSTOM_LABEL_MAX_LENGTH,
    CUSTOM_LABELS_MAX_COUNT,
    EMAIL_LIST_MAX_COUNT,
    CUSTOMER_LOGO_CUSTOM_FIELD,
    EVAL_DURATION_CUSTOM_FIELD,
    EVAL_LICENSE_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    SUPPORT_CASE_CUSTOM_FIELD,
    LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS,
    RESUBMITTED_FOR_REVIEW,
)
from config.settings import settings
from services.product_service import ProductSearchService
from services.user_directory_registry import get_user_directory_registry
from utils.comment_author_matching import (
    apply_resolved_author_emails,
    build_scoped_name_map,
    candidate_email,
    resolve_author_email,
    scoped_candidate_emails,
)
from utils.graph_client import (
    external_graph_client,
    resolve_graph_client_and_user_for_email,
)
from utils.jira_client import extract_starling_comment_author_name, is_portal_or_un_ticket, is_relates_link
from utils.logger import logger


def _is_gtc_user(email: Optional[str]) -> bool:
    """Server-side GTC (trade compliance) membership check. Gates access to
    export-control data (ECCN) — must stay backend-only, never exposed via a
    NEXT_PUBLIC_ env var the way the frontend's own GTC check is."""
    if not email:
        return False
    raw = settings.TRADE_COMPLIANCE_USERS or ""
    allowed = {e.strip().lower() for e in raw.split(",") if e.strip()}
    return email.strip().lower() in allowed


def _normalize_workflow_status(status: Optional[str]) -> str:
    return (status or "").strip().lower()


def _normalize_tracking_number(value: Any) -> Optional[str]:
    """Normalize Tracking Number to a plain string. Empty clears the field."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


async def _filter_linked_issues_for_customer(
    linked_issues: List[Dict[str, Any]],
    account_id: Optional[str],
    jira_client
) -> List[Dict[str, Any]]:
    if not account_id or not linked_issues:
        return linked_issues
    try:
        org_res = await jira_client.get_user_organizations(account_id)
        cust_org_names = set()
        if org_res.get("success") and org_res.get("organizations"):
            for o in org_res["organizations"]:
                name = o.get("name") if isinstance(o, dict) else str(o)
                if name:
                    cust_org_names.add(name.strip().lower())
        if not cust_org_names:
            return linked_issues

        filtered = []
        for it in linked_issues:
            key = it.get("jiraId") or it.get("id") or ""
            if not is_portal_or_un_ticket(key):
                filtered.append(it)
                continue
            item_org = (it.get("organization") or "").strip().lower()
            if not item_org or any(co in item_org for co in cust_org_names):
                filtered.append(it)
        return filtered
    except Exception as ex:
        logger.warning(f"[helper] [_filter_linked_issues_for_customer][{account_id}] Error filtering linked issues for customer: {ex}")
        return linked_issues


def _parse_field_values(raw_value: Any) -> List[str]:
    """Parse a Jira custom field value (string, list, or dict) into a list of non-empty strings."""
    if not raw_value:
        return []
    if isinstance(raw_value, str):
        return [v.strip() for v in raw_value.split(",") if v.strip()]
    if isinstance(raw_value, list):
        items = []
        for item in raw_value:
            if isinstance(item, str):
                items.extend([v.strip() for v in item.split(",") if v.strip()])
            elif isinstance(item, dict):
                val = item.get("name") or item.get("value") or ""
                if val:
                    items.append(str(val).strip())
        return items
    if isinstance(raw_value, dict):
        val = raw_value.get("name") or raw_value.get("value") or ""
        if val:
            return [str(val).strip()]
    return [str(raw_value).strip()]


async def _populate_linked_issue_custom_fields(
    jira_client,
    parent_ticket_key: str,
    linked_issue_key: str,
    org_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    Populate Customer Logo and Support Case custom fields on a linked Jira issue.
    - Customer Logo: Organization name of the parent ATLPORTAL ticket.
      If the field already has value(s), appends the new organization with a comma.
    - Support Case: Ticket number/key of the parent ATLPORTAL ticket.
      If the field already has value(s), appends the new ticket key with a comma.
    """
    try:
        clean_linked = linked_issue_key.strip().upper()
        if is_portal_or_un_ticket(clean_linked):
            return {"success": True, "message": "Portal tickets do not have R&D custom fields"}

        resolved_org = (org_name or "").strip()
        if not resolved_org:
            try:
                parent_ticket = await jira_client.get_ticket_by_key(parent_ticket_key)
                if parent_ticket and parent_ticket.get("organizations"):
                    orgs = parent_ticket["organizations"]
                    if isinstance(orgs, list) and orgs:
                        first_org = orgs[0]
                        resolved_org = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                    elif isinstance(orgs, str):
                        resolved_org = orgs
            except Exception as ex:
                logger.warning(f"[helper] [_populate_linked_issue_custom_fields][{parent_ticket_key}] Could not fetch parent ticket {parent_ticket_key} for organization name: {ex}")

        # Fetch existing values of Customer Logo and Support Case on linked issue
        current_fields = {}
        try:
            fields_to_fetch = [f for f in [CUSTOMER_LOGO_CUSTOM_FIELD, SUPPORT_CASE_CUSTOM_FIELD] if f]
            if hasattr(jira_client, "get_issue_fields"):
                res = await jira_client.get_issue_fields(linked_issue_key, fields_to_fetch)
                if isinstance(res, dict):
                    current_fields = res
            elif hasattr(jira_client, "_make_request"):
                res = await jira_client._make_request(
                    "GET",
                    f"/rest/api/3/issue/{linked_issue_key}",
                    params={"fields": ",".join(fields_to_fetch)},
                    force_basic=True
                )
                if isinstance(res, dict) and "fields" in res:
                    current_fields = res.get("fields") or {}
        except Exception as ex:
            logger.warning(f"[helper] [_populate_linked_issue_custom_fields][{linked_issue_key}] Could not fetch existing custom fields for {linked_issue_key}: {ex}")

        fields_to_update = {}

        if SUPPORT_CASE_CUSTOM_FIELD and parent_ticket_key:
            existing_cases = _parse_field_values(current_fields.get(SUPPORT_CASE_CUSTOM_FIELD))
            clean_parent = parent_ticket_key.strip()
            parent_digits = clean_parent.split("-")[-1] if "-" in clean_parent else clean_parent

            def _is_case_present(c_val: str) -> bool:
                c_clean = c_val.strip().upper()
                if c_clean == clean_parent.upper():
                    return True
                if "-" in c_clean and c_clean.split("-")[-1] == parent_digits:
                    return True
                return False

            if clean_parent and not any(_is_case_present(c) for c in existing_cases):
                existing_cases.append(clean_parent)
            fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = ", ".join(existing_cases) if existing_cases else clean_parent

        if CUSTOMER_LOGO_CUSTOM_FIELD and resolved_org:
            existing_logos = _parse_field_values(current_fields.get(CUSTOMER_LOGO_CUSTOM_FIELD))
            clean_org = resolved_org.strip()
            if clean_org and not any(l.strip().lower() == clean_org.lower() for l in existing_logos):
                existing_logos.append(clean_org)
            fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = ", ".join(existing_logos) if existing_logos else clean_org

        if not fields_to_update:
            return {"success": True, "data": {}}

        logger.info(f"[helper] [_populate_linked_issue_custom_fields][{linked_issue_key}] Populating custom fields on {linked_issue_key} from {parent_ticket_key}: {fields_to_update}")
        update_res = await jira_client.update_issue(linked_issue_key, fields_to_update)
        return update_res
    except Exception as e:
        logger.error(f"[helper] [_populate_linked_issue_custom_fields][{linked_issue_key}] Error populating custom fields on linked issue {linked_issue_key}: {e}")
        return {"success": False, "error": str(e)}


async def reconcile_linked_issue_custom_fields(
    jira_client,
    linked_issue_key: str,
    unlinked_support_ticket_key: Optional[str] = None
) -> Dict[str, Any]:
    """
    Reconcile Customer Logo and Support Case custom fields on a linked R&D Jira issue
    so they accurately reflect the active relates links in Jira.
    """
    try:
        clean_linked = linked_issue_key.strip().upper()
        if is_portal_or_un_ticket(clean_linked):
            return {"success": True, "message": "Portal tickets do not have R&D custom fields"}

        needed_fields = ["issuelinks"]
        if CUSTOMER_LOGO_CUSTOM_FIELD:
            needed_fields.append(CUSTOMER_LOGO_CUSTOM_FIELD)
        if SUPPORT_CASE_CUSTOM_FIELD:
            needed_fields.append(SUPPORT_CASE_CUSTOM_FIELD)

        fields_res = {}
        if hasattr(jira_client, "get_issue_fields"):
            res = await jira_client.get_issue_fields(clean_linked, needed_fields)
            if isinstance(res, dict):
                fields_res = res
        elif hasattr(jira_client, "_make_request"):
            res = await jira_client._make_request(
                "GET",
                f"/rest/api/3/issue/{clean_linked}",
                params={"fields": ",".join(needed_fields)},
                force_basic=True
            )
            if isinstance(res, dict) and "fields" in res:
                fields_res = res.get("fields") or {}

        # 1. Determine remaining linked support tickets from issuelinks
        raw_links = fields_res.get("issuelinks", [])
        clean_unlinked = unlinked_support_ticket_key.strip().upper() if unlinked_support_ticket_key else ""
        unlinked_digits = clean_unlinked.split("-")[-1] if "-" in clean_unlinked else clean_unlinked

        def _is_unlinked_match(rel_k: str) -> bool:
            if not clean_unlinked:
                return False
            k = rel_k.strip().upper()
            if k == clean_unlinked:
                return True
            if "-" in k and k.split("-")[-1] == unlinked_digits:
                return True
            return False

        remaining_linked_support_keys = []
        for link in raw_links:
            if not is_relates_link(link):
                continue
            for direction in ("inwardIssue", "outwardIssue"):
                related = link.get(direction)
                if not related:
                    continue
                rel_key = (related.get("key") or "").strip().upper()
                if not rel_key or rel_key == clean_linked or _is_unlinked_match(rel_key):
                    continue
                if is_portal_or_un_ticket(rel_key):
                    if rel_key not in remaining_linked_support_keys:
                        remaining_linked_support_keys.append(rel_key)

        logger.info(
            f"[helper] [reconcile_linked_issue_custom_fields][{clean_linked}] Active linked support tickets on {clean_linked}: {remaining_linked_support_keys}"
        )

        fields_to_update = {}

        def _normalize_csv(val: Any) -> Optional[str]:
            parsed = _parse_field_values(val)
            return ", ".join(parsed) if parsed else None

        if not remaining_linked_support_keys:
            # All support requests are unlinked -> clear both fields if currently populated
            if SUPPORT_CASE_CUSTOM_FIELD and _normalize_csv(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD)) is not None:
                fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = None
            if CUSTOMER_LOGO_CUSTOM_FIELD and _normalize_csv(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD)) is not None:
                fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = None
        else:
            # Some support tickets remain linked
            existing_cases = _parse_field_values(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD))
            existing_logos = _parse_field_values(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD))

            # New cases: keep existing that are still active, plus any active remaining support keys
            new_cases = [c for c in existing_cases if not _is_unlinked_match(c) and c.strip().upper() in remaining_linked_support_keys]
            for rk in remaining_linked_support_keys:
                if rk not in [c.strip().upper() for c in new_cases]:
                    new_cases.append(rk)

            # Resolve organizations for active remaining support tickets
            remaining_ticket_orgs = {}
            for rk in remaining_linked_support_keys:
                try:
                    t_info = await jira_client.get_ticket_by_key(rk)
                    if t_info:
                        ret_key = str(t_info.get("key") or "").strip().upper()
                        # Guard against static mocks returning mismatched keys
                        if not ret_key or ret_key == rk or ret_key.split("-")[-1] == rk.split("-")[-1]:
                            orgs = t_info.get("organizations")
                            if isinstance(orgs, list) and orgs:
                                first_org = orgs[0]
                                org_val = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                                if org_val:
                                    remaining_ticket_orgs[rk] = org_val.strip()
                            elif isinstance(orgs, str):
                                remaining_ticket_orgs[rk] = orgs.strip()
                except Exception as ex:
                    logger.warning(f"[helper] [reconcile_linked_issue_custom_fields][{clean_linked}] Could not fetch remaining ticket {rk} for org: {ex}")

            remaining_orgs_clean = {o.lower() for o in remaining_ticket_orgs.values() if o}

            # Detect any support tickets that were removed (either explicitly unlinked or unlinked in Jira UI)
            removed_tickets = []
            if clean_unlinked:
                removed_tickets.append(clean_unlinked)
            for c in existing_cases:
                c_clean = c.strip().upper()
                if c_clean not in remaining_linked_support_keys and c_clean not in removed_tickets:
                    removed_tickets.append(c_clean)

            # Resolve organizations for the removed tickets
            unlinked_orgs = set()
            for ut in removed_tickets:
                try:
                    ut_info = await jira_client.get_ticket_by_key(ut)
                    if ut_info:
                        ret_key = str(ut_info.get("key") or "").strip().upper()
                        if not ret_key or ret_key == ut or ret_key.split("-")[-1] == ut.split("-")[-1]:
                            orgs = ut_info.get("organizations")
                            if isinstance(orgs, list) and orgs:
                                first_org = orgs[0]
                                org_val = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                                if org_val:
                                    unlinked_orgs.add(org_val.strip().lower())
                            elif isinstance(orgs, str) and orgs:
                                unlinked_orgs.add(orgs.strip().lower())
                except Exception as ex:
                    logger.warning(f"[helper] [reconcile_linked_issue_custom_fields][{clean_linked}] Could not fetch unlinked ticket {ut} for org: {ex}")

            # Reconcile new logos:
            # 1. Start from existing logos
            # 2. Only remove a logo if it belonged to an unlinked ticket AND no remaining ticket belongs to that same institution
            new_logos = []
            for logo in existing_logos:
                logo_clean = logo.strip().lower()
                if logo_clean in unlinked_orgs and logo_clean not in remaining_orgs_clean:
                    continue
                if logo not in new_logos:
                    new_logos.append(logo)

            # Fallback for 1:1 case if ticket orgs could not be fetched
            if not unlinked_orgs and len(existing_logos) == len(existing_cases):
                new_logos = [
                    logo for idx, logo in enumerate(existing_logos)
                    if existing_cases[idx].strip().upper() in remaining_linked_support_keys
                ]

            # Ensure all resolved remaining ticket organizations are present
            for org in remaining_ticket_orgs.values():
                if org and not any(l.strip().lower() == org.lower() for l in new_logos):
                    new_logos.append(org)

            # Point 2: Only populate fields_to_update if the value ACTUALLY changed
            desired_cases_str = ", ".join(new_cases) if new_cases else None
            current_cases_str = _normalize_csv(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD))
            if SUPPORT_CASE_CUSTOM_FIELD and desired_cases_str != current_cases_str:
                fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = desired_cases_str

            desired_logos_str = ", ".join(new_logos) if new_logos else None
            current_logos_str = _normalize_csv(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD))
            if CUSTOMER_LOGO_CUSTOM_FIELD and desired_logos_str != current_logos_str:
                fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = desired_logos_str

        if fields_to_update:
            logger.info(f"[helper] [reconcile_linked_issue_custom_fields][{clean_linked}] Reconciling custom fields on {clean_linked}: {fields_to_update}")
            return await jira_client.update_issue(clean_linked, fields_to_update)

        logger.debug(f"[helper] [reconcile_linked_issue_custom_fields][{clean_linked}] Custom fields on {clean_linked} are already up to date, skipping write.")
        return {"success": True, "data": {}, "updated": False}
    except Exception as e:
        logger.error(f"[helper] [reconcile_linked_issue_custom_fields][{linked_issue_key}] Error reconciling custom fields for {linked_issue_key}: {e}")
        return {"success": False, "error": str(e)}


async def _sync_linked_issue_custom_fields_on_unlink(
    jira_client,
    support_ticket_key: str,
    linked_issue_key: str
) -> Dict[str, Any]:
    """
    Update or clear Customer Logo and Support Case custom fields when a support ticket is unlinked.
    - If no remaining support tickets are linked to the R&D issue, clear both fields (set to None).
    - If other support tickets remain linked, remove the unlinked support ticket and its customer logo.
    """
    return await reconcile_linked_issue_custom_fields(
        jira_client=jira_client,
        linked_issue_key=linked_issue_key,
        unlinked_support_ticket_key=support_ticket_key
    )


def _is_ticket_requestor(session_data: Dict[str, Any], issue: Dict[str, Any]) -> bool:
    """True when the session is the ticket reporter (email, or account id when email is absent)."""
    reporter = issue.get("reporter") if isinstance(issue.get("reporter"), dict) else {}
    session_email = (session_data.get("email") or "").strip().lower()
    reporter_email = (
        (reporter.get("emailAddress") or issue.get("reporterEmail") or "")
        .strip()
        .lower()
    )
    if session_email and reporter_email and session_email == reporter_email:
        return True
    session_account = (session_data.get("accountId") or "").strip()
    reporter_account = (
        reporter.get("accountId") or issue.get("reporterAccountId") or ""
    ).strip()
    return bool(
        session_account and reporter_account and session_account == reporter_account
    )


def _normalize_and_validate_email_list(email_list: Optional[str]) -> Optional[str]:
    """Normalize and validate comma-separated emails for configured email_list field."""
    if email_list is None:
        return None

    if not isinstance(email_list, str):
        raise ValueError("Email List must be a comma-separated string")

    raw_entries = [
        entry.strip().lower()
        for entry in email_list.split(",")
        if entry and entry.strip()
    ]
    if not raw_entries:
        return None

    if len(raw_entries) > EMAIL_LIST_MAX_COUNT:
        raise ValueError(f"Maximum {EMAIL_LIST_MAX_COUNT} emails allowed")

    deduped: list[str] = []
    seen = set()
    for email in raw_entries:
        if not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
            raise ValueError(f"Invalid email format: {email}")

        domain = email.split("@")[-1].lower()
        if domain not in EMAIL_LIST_ALLOWED_DOMAINS:
            raise ValueError(
                f"Email '{email}' not allowed. Only @globalfoundries.com or @gf.com or @mips.com are permitted"
            )

        if email not in seen:
            deduped.append(email)
            seen.add(email)

    return ", ".join(deduped)


def _normalize_and_validate_custom_labels(labels: Optional[List[str]]) -> List[str]:
    """
    Normalize and validate custom labels for a Support Request.
    - Spaces are allowed within labels.
    - Leading/trailing whitespace is trimmed and consecutive spaces collapsed.
    - Commas (',') and double quotes ('"') are disallowed because the Jira custom field
      stores labels as a comma-separated string and JQL queries use quoted strings.
    - Max length per label: CUSTOM_LABEL_MAX_LENGTH (50 chars).
    - Max labels per ticket: CUSTOM_LABELS_MAX_COUNT (20).
    - Deduplicated case-insensitively while preserving the first seen casing.
    """
    if not labels:
        return []

    if not isinstance(labels, list):
        raise ValueError("Labels must be a list of strings")

    deduped: List[str] = []
    seen_lower: set[str] = set()

    for raw in labels:
        if not isinstance(raw, str):
            raise ValueError("Each label must be a string")
        # Collapse consecutive whitespace and strip ends
        cleaned = re.sub(r"\s+", " ", raw.strip())
        if not cleaned:
            continue
        if len(cleaned) > CUSTOM_LABEL_MAX_LENGTH:
            raise ValueError(
                f"Label '{cleaned[:20]}...' exceeds maximum length of {CUSTOM_LABEL_MAX_LENGTH} characters"
            )
        if "," in cleaned or '"' in cleaned or "\\" in cleaned:
            raise ValueError(
                f"Label '{cleaned}' cannot contain commas, quotes, or backslashes"
            )
        lower_val = cleaned.lower()
        if lower_val not in seen_lower:
            seen_lower.add(lower_val)
            deduped.append(cleaned)

    if len(deduped) > CUSTOM_LABELS_MAX_COUNT:
        raise ValueError(f"Maximum {CUSTOM_LABELS_MAX_COUNT} labels allowed per ticket")

    return deduped


def _parse_custom_labels_field(raw_value: Any) -> List[str]:
    """
    Parse the comma-separated custom labels field (customfield_10760) from Jira
    into a list of label strings.
    """
    if not raw_value:
        return []
    if isinstance(raw_value, list):
        result = []
        for item in raw_value:
            if isinstance(item, str) and item.strip():
                result.append(item.strip())
            elif isinstance(item, dict):
                val = item.get("value") or item.get("name") or item.get("label")
                if val and str(val).strip():
                    result.append(str(val).strip())
        return result
    if isinstance(raw_value, str):
        return [part.strip() for part in raw_value.split(",") if part and part.strip()]
    return []


def generate_token(issue_key: str, approver_email: str, decision: str):
    """
    Generate an HMAC-SHA256 signed token containing the approval details.
    Used for external license evaluation approvals.
    """
    # Use current timestamp
    timestamp = int(time.time())
    # Create message string
    message = f"{issue_key}:{approver_email}:{decision}:{timestamp}"

    # HMAC-SHA256 signature
    signature = hmac.new(
        (
            settings.APPROVAL_SECRET.encode("utf-8")
            if settings.APPROVAL_SECRET
            else b"default_secret"
        ),
        message.encode("utf-8"),
        hashlib.sha256,
    ).digest()

    # Combine message and signature
    token_payload = f"{message}|{signature.hex()}"
    # Base64 encode for URL safety
    return base64.urlsafe_b64encode(token_payload.encode("utf-8")).decode("utf-8")


def _eval_form_value(form_data: Dict[str, Any], label: str) -> str:
    """Read one ProForma answer by its question label.

    Saved keys are usually the label itself. When a question also has a
    different description, the key is "[label] description".
    """
    if not isinstance(form_data, dict) or not label:
        return ""
    direct = form_data.get(label)
    if direct:
        return str(direct).strip()
    suffix = f"] {label}"
    prefix = f"[{label}]"
    for key, value in form_data.items():
        if not isinstance(key, str) or not value:
            continue
        if key.endswith(suffix) or key.startswith(prefix):
            return str(value).strip()
    return ""


async def _get_user_account_type_with_retry(
    jira_client: Any,
    identifier: str,
    attempts: int = 5,
    delays_seconds: Optional[List[float]] = None,
) -> Dict[str, Any]:
    """
    Retry the Jira user-type lookup briefly to absorb search-index lag right
    after a brand-new JSM customer account is created (e.g. immediately after
    an Access Request or Eval Access Request submission).
    """
    if delays_seconds is None:
        delays_seconds = [0.0, 0.5, 1.0, 1.5, 2.0]

    max_attempts = max(1, min(attempts, len(delays_seconds)))
    result: Dict[str, Any] = {}
    for idx in range(max_attempts):
        delay = delays_seconds[idx]
        if delay > 0:
            await asyncio.sleep(delay)

        result = await jira_client.get_user_account_type(identifier)
        if isinstance(result, dict) and result.get("accountId"):
            return result

    return result


async def _resolve_jira_account_id_with_retry(
    jira_client: Any,
    user_email: str,
    attempts: int = 5,
    delays_seconds: Optional[List[float]] = None,
) -> Optional[str]:
    """
    Resolve Jira account id with short retries after customer creation.
    Thin wrapper around _get_user_account_type_with_retry (same retry loop) —
    just extracts the accountId instead of returning the full account dict.
    """
    result = await _get_user_account_type_with_retry(
        jira_client, user_email, attempts, delays_seconds
    )
    account_id = (
        str(result.get("accountId") or "").strip() if isinstance(result, dict) else ""
    )
    return account_id or None


async def _resolve_account_info(
    session_data: Optional[Dict[str, Any]],
    jira_client: Any,
    user_email: Optional[str] = None,
) -> tuple[str, Optional[str]]:
    """
    Unified helper to resolve (account_type, account_id) from session_data or Jira API.
    - If account_type in session is 'readonlyagent', returns ('readonlyagent', None) without querying Jira.
    - If account_type and account_id are present in session_data, uses them directly.
    - Otherwise, fetches missing user info from Jira API (jira_client.get_user_account_type).
    - Normalizes account_type to lowercase (defaulting to 'customer').
    """
    session_data = session_data or {}
    session_account_type = session_data.get("accountType")
    session_account_id = session_data.get("accountId")

    if session_account_type == "readonlyagent":
        return "readonlyagent", None

    account_type = session_account_type
    account_id = session_account_id

    email = user_email or session_data.get("email")
    if (not account_type or not account_id) and email and jira_client:
        try:
            account_info = await _get_user_account_type_with_retry(jira_client, email)
            if isinstance(account_info, dict) and "error" not in account_info:
                if not account_type:
                    account_type = account_info.get("accountType")
                if not account_id:
                    account_id = account_info.get("accountId")
        except Exception as e:
            logger.error(f"[helper] [_resolve_account_info][{email}] ✗ {e}")

    normalized_type = str(account_type or "customer").strip().lower()
    normalized_id = str(account_id).strip() if account_id else None

    return normalized_type, normalized_id


async def _add_user_to_entra_group(email: str, group_id: str) -> Dict[str, Any]:
    """Add a user to an Entra group by email; idempotent when already a member."""
    if not external_graph_client:
        return {"status": "failed", "error": "Entra Graph client is not configured"}
    if not group_id:
        return {"status": "failed", "error": "Entra group ID is not configured"}

    try:
        entra_user = await external_graph_client.search_user(email)
        user_id = (entra_user or {}).get("id")
        if not user_id:
            return {"status": "failed", "error": f"Entra user not found for {email}"}
        if await external_graph_client.check_user_in_group(user_id, group_id):
            return {"status": "already_member", "groupId": group_id}
        if await external_graph_client.add_user_to_group(user_id, group_id):
            return {"status": "added", "groupId": group_id}
        return {"status": "failed", "error": "Failed to add user to Entra group"}
    except Exception as exc:
        logger.error(
            f"[helper] [_add_user_to_entra_group][{email}] ✗ group add {exc}",
            exc_info=True,
        )
        return {"status": "failed", "error": str(exc)}


async def _provision_jsm_customer_on_service_desk(
    jira_client: Any,
    email: str,
) -> Dict[str, Any]:
    """Ensure JSM customer exists (displayName = email) and is on the service desk without organization."""
    result: Dict[str, Any] = {
        "jsmCustomer": {"status": "skipped"},
        "jsmServiceDesk": {"status": "skipped"},
    }

    cleaned_email = (email or "").strip()
    if not cleaned_email:
        failed = {"status": "failed", "error": "missing email"}
        result["jsmCustomer"] = dict(failed)
        result["jsmServiceDesk"] = dict(failed)
        return result

    service_desk_id = str(settings.JIRA_SERVICE_DESK_ID or "").strip()

    # fullName defaults to email in create_service_desk_customer (Access Request pattern).
    customer_res = await jira_client.create_service_desk_customer(cleaned_email)
    account_id: Optional[str] = None
    if customer_res.get("success"):
        customer_payload = customer_res.get("customer") or {}
        account_id = str(customer_payload.get("accountId") or "").strip() or None
        if customer_payload.get("alreadyExists"):
            result["jsmCustomer"] = {
                "status": "already_exists",
                "displayName": cleaned_email,
                "note": "Existing JSM customers keep their prior displayName; new creates use email",
            }
        else:
            result["jsmCustomer"] = {"status": "created", "displayName": cleaned_email}
    else:
        result["jsmCustomer"] = {
            "status": "failed",
            "error": customer_res.get("error"),
        }

    if not account_id:
        account_id = await _resolve_jira_account_id_with_retry(
            jira_client, cleaned_email
        )

    if not account_id:
        result["jsmServiceDesk"] = {
            "status": "failed",
            "error": "Could not resolve Jira accountId",
        }
    elif not service_desk_id:
        result["jsmServiceDesk"] = {
            "status": "failed",
            "error": "JIRA_SERVICE_DESK_ID is not configured",
        }
    else:
        desk_res = await jira_client.add_customers_to_service_desk(
            service_desk_id, [account_id]
        )
        if desk_res.get("success"):
            result["jsmServiceDesk"] = {
                "status": "already_added" if desk_res.get("alreadyAdded") else "added",
                "serviceDeskId": service_desk_id,
                "accountId": account_id,
            }
        else:
            result["jsmServiceDesk"] = {
                "status": "failed",
                "error": desk_res.get("error"),
            }

    return result


async def _ensure_requester_account_id(
    jira_client: Any,
    user_email: str,
) -> Optional[str]:
    """
    Resolve a JSM customer accountId for raiseOnBehalfOf.
    Creates the customer when needed with fullName/displayName = email
    (same pattern as admin.py access provisioning).
    """
    email = (user_email or "").strip()
    if not email:
        return None

    account_id = await _resolve_jira_account_id_with_retry(jira_client, email)
    if account_id:
        return account_id

    # fullName defaults to email in create_service_desk_customer (Access Request pattern).
    customer_res = await jira_client.create_service_desk_customer(email)
    if not customer_res.get("success"):
        logger.warning(
            f"[helper] [_ensure_requester_account_id][{email}] ✗ ensure customer {customer_res.get('error')}"
        )
        return None

    customer_payload = customer_res.get("customer") or {}
    account_id = str(customer_payload.get("accountId") or "").strip() or None
    if account_id:
        return account_id

    return await _resolve_jira_account_id_with_retry(jira_client, email)


async def _provision_access_request_user(
    *,
    jira_client: Any,
    user_email: str,
) -> Dict[str, Any]:
    """
    After a standard access-request ticket is created:
    1) Ensure JSM customer exists and is on the service desk (no organization).
    2) Add the user to the AccessRequestUsers Entra group.
    """
    email = (user_email or "").strip()
    result = await _provision_jsm_customer_on_service_desk(jira_client, email)
    group_id = (settings.ACCESS_REQUEST_USERS_GROUP_ID or "").strip()
    result["entraGroup"] = await _add_user_to_entra_group(email, group_id)
    return result


def submission_label(version: int, kind: str) -> str:
    if kind == "original":
        return "Original"
    return f"Version {version}"


def _plain(value: Any) -> str:
    return "" if value is None else str(value).strip()


def _norm_label(value: str) -> str:
    text = re.sub(r"^\[[^\]]+\]\s*", "", value or "")
    return re.sub(r"\s+", " ", text).strip().lower()


def _plain_dynamo_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        if value == value.to_integral_value():
            return int(value)
        return float(value)
    if isinstance(value, dict):
        return {str(key): _plain_dynamo_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_plain_dynamo_value(item) for item in value]
    return value


def _version_sort_key(item: Dict[str, Any]) -> tuple:
    kind_rank = 0 if item.get("kind") == "original" else 1
    try:
        number = int(item.get("version"))
    except (TypeError, ValueError):
        try:
            number = int(item.get("sk") or 0)
        except (TypeError, ValueError):
            number = 0
    return (kind_rank, number)


def _has_original(versions: List[Dict[str, Any]]) -> bool:
    return any(item.get("kind") == "original" for item in versions)


def _latest_snapshot(versions: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    stored = [item for item in versions if item.get("sk") != "PENDING"]
    if not stored:
        return None
    return max(stored, key=_version_sort_key)


def _next_sort_value(versions: List[Dict[str, Any]]) -> int:
    highest = -1
    for item in versions:
        try:
            highest = max(highest, int(item.get("sk")))
        except (TypeError, ValueError):
            continue
    return highest + 1


def _public_submission(item: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(item, dict):
        return None
    try:
        version = int(item.get("version"))
    except (TypeError, ValueError):
        return None
    stored_label = str(item.get("label") or "")
    kind = (
        item.get("kind")
        if item.get("kind") in ("original", "resubmitted")
        else ("original" if "original" in stored_label.lower() else "resubmitted")
    )
    form_data = item.get("formData") if isinstance(item.get("formData"), dict) else {}
    return {
        "version": version,
        "kind": kind,
        "label": submission_label(version, kind),
        "submittedAt": item.get("submittedAt") or "",
        "summary": item.get("summary") or "",
        "evalLicenseProduct": item.get("evalLicenseProduct") or "",
        "licenseType": item.get("licenseType") or "",
        "duration": item.get("duration"),
        "formData": {
            str(key): "" if value is None else str(value)
            for key, value in form_data.items()
        },
    }


def _snapshot_from_ticket(
    ticket: Dict[str, Any], version: int, kind: str
) -> Dict[str, Any]:
    form_data = (
        ticket.get("formData") if isinstance(ticket.get("formData"), dict) else {}
    )
    return {
        "version": version,
        "kind": kind,
        "label": submission_label(version, kind),
        "submittedAt": datetime.now(timezone.utc).isoformat(),
        "summary": ticket.get("summary") or "",
        "evalLicenseProduct": ticket.get("evalLicenseProduct") or "",
        "licenseType": ticket.get("licenseType") or "",
        "duration": ticket.get("duration"),
        "formData": {
            str(key): "" if value is None else str(value)
            for key, value in form_data.items()
        },
    }


def _submission_differs(left: Dict[str, Any], right: Dict[str, Any]) -> bool:
    if _plain(left.get("summary")) != _plain(right.get("summary")):
        return True
    if _plain(left.get("evalLicenseProduct")) != _plain(
        right.get("evalLicenseProduct")
    ):
        return True
    if _plain(left.get("licenseType")) != _plain(right.get("licenseType")):
        return True
    if _plain(left.get("duration")) != _plain(right.get("duration")):
        return True
    left_form = left.get("formData") if isinstance(left.get("formData"), dict) else {}
    right_form = (
        right.get("formData") if isinstance(right.get("formData"), dict) else {}
    )
    keys = set(left_form) | set(right_form)
    return any(
        _plain(left_form.get(key)) != _plain(right_form.get(key)) for key in keys
    )


def _assign_previous_value(
    state: Dict[str, Any], field_name: str, field_id: Optional[str], value: Any
) -> None:
    text = "" if value is None else str(value)
    name = (field_name or "").strip()
    lower = name.lower()
    if lower == "summary" or field_id == "summary":
        state["summary"] = text
        return
    if (
        EVAL_PRODUCT_CUSTOM_FIELD and field_id == EVAL_PRODUCT_CUSTOM_FIELD
    ) or lower in {"eval license product", "eval product"}:
        state["evalLicenseProduct"] = text
        return
    if (
        EVAL_LICENSE_TYPE_CUSTOM_FIELD and field_id == EVAL_LICENSE_TYPE_CUSTOM_FIELD
    ) or lower in {"license type", "eval license type"}:
        state["licenseType"] = text
        return
    if (
        EVAL_DURATION_CUSTOM_FIELD and field_id == EVAL_DURATION_CUSTOM_FIELD
    ) or lower in {"duration", "license duration", "eval duration"}:
        state["duration"] = text
        return

    form = state.setdefault("formData", {})
    if not isinstance(form, dict):
        form = {}
        state["formData"] = form
    target = _norm_label(name)
    if not target:
        return
    exact = [key for key in form if _norm_label(str(key)) == target]
    if len(exact) == 1:
        form[exact[0]] = text
        return
    contains = [
        key
        for key in form
        if target
        and (target in _norm_label(str(key)) or _norm_label(str(key)) in target)
    ]
    if len(contains) == 1:
        form[contains[0]] = text
        return
    if name:
        form[name] = text


def _state_before(
    current: Dict[str, Any], changes: List[Dict[str, Any]], timestamp: str
) -> Dict[str, Any]:
    state = copy.deepcopy(current)
    later = [
        change
        for change in changes
        if (change.get("created") or "") > (timestamp or "")
    ]
    for change in reversed(later):
        _assign_previous_value(
            state,
            change.get("field") or "",
            change.get("fieldId"),
            change.get("fromString"),
        )
    return state


def _merge_submission_versions(
    stored: List[Dict[str, Any]],
    reconstructed: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Keep every distinct past submission, stored rows and changelog rows together."""
    combined: List[Dict[str, Any]] = []
    for item in list(stored or []) + list(reconstructed or []):
        if not isinstance(item, dict):
            continue
        if any(not _submission_differs(item, kept) for kept in combined):
            continue
        combined.append(dict(item))
    combined.sort(key=lambda item: item.get("submittedAt") or "")
    merged: List[Dict[str, Any]] = []
    for index, item in enumerate(combined, start=1):
        kind = "original" if index == 1 else "resubmitted"
        item["version"] = index
        item["kind"] = kind
        item["label"] = submission_label(index, kind)
        merged.append(item)
    return merged


def build_submission_versions(
    current: Dict[str, Any],
    histories: List[Dict[str, Any]],
    created: str = "",
) -> List[Dict[str, Any]]:
    """Rebuild earlier submissions from the issue changelog.

    The live form is overwritten on resubmit. Jira still keeps the previous
    summary, product, and any form answers it recorded, on the issue history.
    The latest resubmitted state is the current submission, so it is left out.
    """
    changes: List[Dict[str, Any]] = []
    resubmitted_at: List[str] = []
    for entry in histories or []:
        if not isinstance(entry, dict):
            continue
        when = entry.get("created") or ""
        for item in entry.get("items") or []:
            if not isinstance(item, dict):
                continue
            field = item.get("field") or ""
            if field.lower() == "status":
                to_status = _plain(item.get("toString") or item.get("to")).lower()
                if to_status == RESUBMITTED_FOR_REVIEW:
                    resubmitted_at.append(when)
                continue
            if field.lower() in CHANGELOG_FIELDS_IGNORED:
                continue
            previous = (
                item.get("fromString")
                if item.get("fromString") is not None
                else item.get("from")
            )
            if previous is None:
                continue
            changes.append(
                {
                    "created": when,
                    "field": field,
                    "fieldId": item.get("fieldId"),
                    "fromString": previous,
                }
            )

    if not resubmitted_at:
        return []

    points = [("original", created or "")]
    for when in resubmitted_at[:-1]:
        points.append(("resubmitted", when))
    latest_state = _state_before(current, changes, resubmitted_at[-1])
    if _submission_differs(latest_state, current):
        points.append(("resubmitted", resubmitted_at[-1]))

    versions: List[Dict[str, Any]] = []
    for kind, when in points:
        snapshot = _state_before(current, changes, when)
        if not _submission_differs(snapshot, current):
            continue
        if versions and not _submission_differs(snapshot, versions[-1]):
            continue
        item = _snapshot_from_ticket(
            snapshot, len(versions) + 1, "original" if not versions else kind
        )
        item["submittedAt"] = when
        versions.append(item)

    for index, item in enumerate(versions, start=1):
        item["version"] = index
        item["kind"] = "original" if index == 1 else "resubmitted"
        item["label"] = submission_label(index, item["kind"])
    return versions


_product_service = ProductSearchService()


async def _resolve_eval_labels_matching_eccn_search(
    jira_client, search_term: str
) -> List[str]:
    """
    ECCN isn't a Jira field, so the list-search JQL can't query it directly.
    Instead, resolve which Eval License Product dropdown options have an ECCN
    matching the search term, and return their labels so the caller can fold
    them into the existing JQL search clause (search by proxy).
    """
    term = (search_term or "").strip().lower()
    if not term:
        return []
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        req_type_id = settings.JIRA_EVAL_REQUEST_TYPE_ID
        fields_resp = await jira_client.get_service_desk_request_type_fields(
            service_desk_id, req_type_id
        )
        if "error" in fields_resp:
            return []
        fields = fields_resp.get("requestTypeFields", [])
        product_field = next(
            (f for f in fields if f.get("fieldId") == EVAL_PRODUCT_CUSTOM_FIELD), None
        )
        if not product_field:
            return []

        matches = []
        for val in product_field.get("validValues", []):
            label = str(val.get("label") or val.get("value") or "")
            if not label:
                continue
            eccn_info = _product_service.get_eccn_for_eval_product(label)
            if (
                eccn_info
                and eccn_info.get("eccn")
                and term in eccn_info["eccn"].lower()
            ):
                matches.append(label)
        return matches
    except Exception as e:
        logger.error(
            f"[helper] [_resolve_eval_labels_matching_eccn_search][{search_term}] Error resolving eval labels for ECCN search '{search_term}': {e}"
        )
        return []


def _ticket_candidate_records(ticket: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    People already on the ticket, in the record shape the matching helpers expect.
    Uses reporterEmail rather than `reporter`, which get_ticket_full_details sets to
    `email or displayName`. The assignee is carried by accountId only; its email is
    filled in from the agent roster by _enrich_records_from_agents.
    """
    records: List[Dict[str, Any]] = []
    reporter_email = ticket.get("reporterEmail")
    if reporter_email:
        records.append({"emailAddress": reporter_email})
    assignee_account_id = ticket.get("assigneeAccountId")
    if assignee_account_id:
        records.append(
            {"accountId": assignee_account_id, "displayName": ticket.get("assignee")}
        )
    for key in ("watchers", "internalCc"):
        entries = ticket.get(key)
        if isinstance(entries, list):
            records.extend(e for e in entries if isinstance(e, dict))
    return records


def _enrich_records_from_agents(
    records: List[Dict[str, Any]], agent_records: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Give records that carry only an accountId (assignee, hidden-email watchers) the roster's email."""
    by_account_id = {
        str(a.get("accountId")): a
        for a in agent_records
        if isinstance(a, dict) and a.get("accountId")
    }
    enriched: List[Dict[str, Any]] = []
    for record in records:
        if (
            isinstance(record, dict)
            and not candidate_email(record)
            and record.get("accountId")
        ):
            agent = by_account_id.get(str(record["accountId"]))
            if agent:
                record = {**record, "email": agent.get("email")}
        enriched.append(record)
    return enriched


async def _resolve_legacy_comment_emails(
    ticket_key: str,
    comments: List[Dict[str, Any]],
    ticket_records: List[Dict[str, Any]],
    organization_ids: List[str],
    jira_client: Any,
) -> None:
    """
    Fill `authorEmail` on legacy Starling comments (pre-STARLINGEX-422, name only).
    The header name was written from the author's Entra display name, so the Entra
    directory is searched by exact name first; a name shared by several Entra users
    is disambiguated against the people connected to this ticket (reporter, watchers,
    internal CC, assignee, organization members, JSM agents); a name absent from
    Entra falls back to those people's own Jira display names. See
    utils.comment_author_matching.resolve_author_email.

    Runs only when some comment lacks authorEmail. Never raises; on any failure
    or on timeout the comments are returned exactly as they were. The directory
    loads are shielded from the timeout so a slow cold scan still fills the cache
    for the next request instead of being cancelled every time.
    """
    try:
        if not any(not c.get("authorEmail") for c in comments if isinstance(c, dict)):
            return

        registry = get_user_directory_registry()
        org_ids = [str(o) for o in organization_ids if o]
        loads = [
            asyncio.ensure_future(registry.get_entra_by_email()),
            asyncio.ensure_future(registry.get_entra_by_name()),
            asyncio.ensure_future(registry.get_agent_records()),
            *[
                asyncio.ensure_future(
                    registry.get_org_member_records(org_id, jira_client)
                )
                for org_id in org_ids
            ],
        ]
        try:
            results = await asyncio.wait_for(
                asyncio.gather(
                    *[asyncio.shield(t) for t in loads], return_exceptions=True
                ),
                timeout=LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS,
            )
        except asyncio.TimeoutError:
            logger.warning(
                f"[helper] [_resolve_legacy_comment_emails][{ticket_key}] directory lookups exceeded "
                f"{LEGACY_AUTHOR_EMAIL_TIMEOUT_SECONDS}s; skipping resolution for this request "
                f"(loads continue in the background to warm the cache)"
            )
            return

        entra_by_email = results[0] if isinstance(results[0], dict) else {}
        entra_by_name = results[1] if isinstance(results[1], dict) else {}
        agent_records = results[2] if isinstance(results[2], list) else []
        org_results = results[3:]
        for i, name in ((0, "entra"), (1, "entra index"), (2, "agents")):
            if isinstance(results[i], Exception):
                logger.warning(
                    f"[helper] [_resolve_legacy_comment_emails][{ticket_key}] {name} lookup failed: {results[i]}"
                )
        for org_id, res in zip(org_ids, org_results):
            if isinstance(res, Exception):
                logger.warning(
                    f"[helper] [_resolve_legacy_comment_emails][{ticket_key}] organization {org_id} lookup failed: {res}"
                )

        # One candidate set across every source so a name shared across two orgs is ambiguous, not "last org wins".
        records: List[Dict[str, Any]] = (
            _enrich_records_from_agents(list(ticket_records), agent_records)
            + agent_records
        )
        for res in org_results:
            if isinstance(res, list):
                records.extend(res)

        exclude = set()
        api_email = getattr(jira_client, "api_email", None)
        if isinstance(api_email, str) and api_email:
            exclude.add(api_email.lower())

        # The service account must not win a name match through the directory either.
        entra_index = (
            {k: (v - exclude) for k, v in entra_by_name.items()}
            if exclude
            else entra_by_name
        )
        entra_index = {k: v for k, v in entra_index.items() if v}
        scoped_emails = scoped_candidate_emails(records, exclude)
        scoped_name_map = build_scoped_name_map(records, entra_by_email, exclude)

        def resolve(name: Optional[str]) -> Optional[str]:
            return resolve_author_email(
                name, entra_index, scoped_emails, scoped_name_map
            )

        resolved, unresolved = apply_resolved_author_emails(comments, resolve)
        logger.info(
            f"[helper] [_resolve_legacy_comment_emails][{ticket_key}] resolved={resolved} unresolved={unresolved}"
        )
    except Exception as e:
        logger.error(
            f"[helper] [_resolve_legacy_comment_emails][{ticket_key}] resolution failed, returning comments unchanged: {e}"
        )


async def _get_site_ids_and_user_existence_from_entra(
    email: str,
) -> tuple[List[str], bool]:
    """
    Query Entra ID groups for a user by email and extract site IDs in lowercase.
    Returns (site_ids, user_exists).
    """
    if not email:
        return [], False
    try:
        resolved = await resolve_graph_client_and_user_for_email(email)
        if not resolved:
            logger.warning(
                f"[helper] [_get_site_ids_and_user_existence_from_entra][{email}] User not found in Graph API for email: {email}"
            )
            return [], False

        g_client, graph_user, _ = resolved
        group_list = await g_client.get_user_group_names(graph_user["id"])
        logger.info(
            f"[helper] [_get_site_ids_and_user_existence_from_entra][{email}] group_list for {email}: {group_list}"
        )
        if not group_list:
            return [], True

        fno_pattern = re.compile(
            r"^partner-.+-(?:pyrenees|mips)-([a-z0-9_-]+)$", re.IGNORECASE
        )
        site_ids = []
        for group in group_list:
            match = fno_pattern.match(group)
            if match:
                site_ids.append(match.group(1).lower())

        logger.info(
            f"[helper] [_get_site_ids_and_user_existence_from_entra][{email}] site_ids : {site_ids} for user {email}"
        )
        return sorted(list(set(site_ids))), True
    except Exception as e:
        logger.error(
            f"[helper] [_get_site_ids_and_user_existence_from_entra][{email}] Error retrieving site IDs from Entra ID for {email}: {e}"
        )
        return [], False


async def _get_site_ids_from_entra(email: str) -> List[str]:
    site_ids, _ = await _get_site_ids_and_user_existence_from_entra(email)
    return site_ids


async def _provision_readonly_agent_for_email_list(emails: Optional[List[str]], jira_client: Any = None) -> None:
    if not emails:
        return
    if not external_graph_client:
        logger.warning("[Jira] [_provision_readonly_agent_for_email_list] Skipping readonly-agent provisioning: Entra Graph client is not configured")
        return

    group_id = (settings.READONLY_AGENT_GROUP_ID or "").strip()
    if not group_id:
        logger.warning("[Jira] [_provision_readonly_agent_for_email_list] Skipping readonly-agent provisioning: READONLY_AGENT_GROUP_ID is not configured")
        return

    async def provision_one(raw_email: str) -> None:
        logger.info(f"[Jira] [_provision_readonly_agent_for_email_list] Processing readonly-agent provisioning for: {raw_email}")
        email = (raw_email or "").strip().lower()
        if not email:
            return
        domain = email.split("@")[-1] if "@" in email else ""
        if domain not in EMAIL_LIST_ALLOWED_DOMAINS:
            logger.warning(f"[Jira] [_provision_readonly_agent_for_email_list] Skipping readonly-agent provisioning for disallowed domain: {email}")
            return

        try:
            if jira_client:
                account_info = await jira_client.get_user_account_type(email)
                if isinstance(account_info, dict) and "error" not in account_info:
                    existing_account_type = account_info.get("accountType")
                    if existing_account_type in (ACCOUNT_TYPE_AGENT, ACCOUNT_TYPE_CUSTOMER):
                        logger.info(
                            f"[Jira] [_provision_readonly_agent_for_email_list] Skipping readonly-agent "
                            f"provisioning for {email}: existing Jira identity found (accountType={existing_account_type})"
                        )
                        return

            entra_user = await external_graph_client.search_user(email)
            if not entra_user:
                entra_user = await external_graph_client.invite_user(email, email)
                logger.info(f"✅ [Jira] [_provision_readonly_agent_for_email_list] Created Entra guest user for Email List recipient: {email}")
            user_id = (entra_user or {}).get("id")
            if not user_id:
                logger.warning(f"[Jira] [_provision_readonly_agent_for_email_list] Readonly-agent provisioning: could not resolve Entra user id for {email}")
                return

            await asyncio.sleep(1)  # Give Entra a moment to propagate the new user before checking group membership
            if await external_graph_client.check_user_in_group(user_id, group_id):
                logger.info(f"[Jira] [_provision_readonly_agent_for_email_list] Skipping readonly-agent provisioning for {email}: already a member of readonly-agent group")
                return
            if await external_graph_client.add_user_to_group(user_id, group_id):
                logger.info(f"✅ [Jira] [_provision_readonly_agent_for_email_list] Provisioned {email} as readonly agent (AtlasPortalTicketsReadOnly)")
            else:
                logger.warning(f"[Jira] [_provision_readonly_agent_for_email_list] Failed to add {email} to readonly-agent group")
        except Exception as exc:
            logger.error(f"[Jira] [_provision_readonly_agent_for_email_list] Readonly-agent provisioning failed for {email}: {exc}", exc_info=True)

    await asyncio.gather(*[provision_one(e) for e in set(emails)])


async def _enrich_ticket_reporter_emails(
    jira_client: Any,
    tickets: List[Dict[str, Any]],
    *,
    session_email: Optional[str] = None,
    session_account_id: Optional[str] = None,
) -> None:
    """
    Jira search often omits reporter emailAddress (especially for customers).
    Resolve email via accountId when missing — same idea as admin.py using
    user_email as the source of truth, not displayName.
    """
    account_ids: set[str] = set()
    for ticket in tickets:
        reporter = ticket.get("reporter")
        if not isinstance(reporter, dict):
            continue
        if (reporter.get("emailAddress") or "").strip():
            continue
        account_id = str(reporter.get("accountId") or "").strip()
        if account_id:
            account_ids.add(account_id)

    email_by_account: Dict[str, Optional[str]] = {}

    async def _resolve_email(account_id: str) -> None:
        email: Optional[str] = None
        try:
            info = await jira_client.get_user_account_info(account_id)
            if isinstance(info, dict) and info.get("emailAddress"):
                email = str(info["emailAddress"]).strip() or None
        except Exception as exc:
            logger.debug(
                f"[helper] [_enrich_ticket_reporter_emails][{account_id}] get_user_account_info failed for {account_id}: {exc}"
            )

        if not email:
            try:
                info = await jira_client.get_user_account_type(account_id)
                if isinstance(info, dict) and info.get("emailAddress"):
                    email = str(info["emailAddress"]).strip() or None
            except Exception as exc:
                logger.debug(
                    f"[helper] [_enrich_ticket_reporter_emails][{account_id}] get_user_account_type failed for {account_id}: {exc}"
                )

        email_by_account[account_id] = email

    if account_ids:
        await asyncio.gather(
            *(_resolve_email(account_id) for account_id in account_ids)
        )

    session_email_clean = (session_email or "").strip().lower()
    session_account_id_clean = str(session_account_id or "").strip()

    for ticket in tickets:
        reporter = ticket.get("reporter")
        if not isinstance(reporter, dict):
            continue
        if (reporter.get("emailAddress") or "").strip():
            continue

        account_id = str(reporter.get("accountId") or "").strip()
        email = email_by_account.get(account_id) if account_id else None

        # Own tickets in My Requests: use session email (admin.py always keys on email).
        if (
            not email
            and session_email_clean
            and session_account_id_clean
            and account_id == session_account_id_clean
        ):
            email = session_email_clean

        if email:
            reporter["emailAddress"] = email


async def _is_agent_user(jira_client, session_data: Dict[str, Any]) -> bool:
    """Returns True if current user is an internal/staff/agent account."""
    if not session_data:
        return False
    account_type, _ = await _resolve_account_info(session_data, jira_client)
    return account_type in ("atlassian", "readonlyagent")


def _comment_is_internal_from_jira(comment_data: dict) -> bool:
    """Return True when a Jira comment is an internal (agent-only) note."""
    is_internal = not comment_data.get("jsmPublic", True)
    for prop in comment_data.get("properties") or []:
        if prop.get("key") == "sd.public.comment":
            val = prop.get("value", {})
            if isinstance(val, dict) and "internal" in val:
                is_internal = val["internal"]
                break
    return is_internal


async def _is_jira_comment_author(
    comment_data: dict,
    session_data: dict,
    jira_client,
) -> bool:
    """Verify the session user authored the Jira comment."""
    session_email = (session_data.get("email") or "").strip().lower()
    session_name = (session_data.get("displayName") or "").strip().lower()

    # Starling API comments are authored by the service account; real author is in the body header.
    starling_author = extract_starling_comment_author_name(comment_data)
    if (
        starling_author
        and session_name
        and starling_author.strip().lower() == session_name
    ):
        return True

    author = comment_data.get("author") or {}
    author_email = (author.get("emailAddress") or "").strip().lower()
    if session_email and author_email and session_email == author_email:
        return True

    author_name = (author.get("displayName") or "").strip().lower()
    if session_name and author_name and session_name == author_name:
        return True

    session_account_id = (session_data.get("accountId") or "").strip()
    if session_account_id and author.get("accountId") == session_account_id:
        return True
    return False
