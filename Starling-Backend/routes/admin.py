"""
Admin endpoints - group and user management for external Entra ID
"""

import asyncio

from fastapi import APIRouter, Depends, Request, HTTPException, status, UploadFile, File, Form, Query
from pydantic import BaseModel
from typing import Optional, List, Dict, Any, Literal
import asyncio
import base64
import httpx
import json
import uuid
import re
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape
from utils.account_binding import require_token_owns_email
from utils.token_verification import verify_id_token, extract_user_info
from utils.security import rate_limit, get_client_ip, is_valid_email
from utils.graph_client import GraphRequestError, external_extension_attribute, external_graph_client
from utils.session import decode_session_token, require_session
from utils.logger import logger
from config.settings import settings
from services.admin_assignments_repo import get_admin_assignments_repo
from services.admin_activity_logs_repo import get_admin_activity_logs_repo
from services.group_membership_requests_repo import get_group_membership_requests_repo
from services.partner_groups_repo import get_partner_groups_repo
from services.siteid_name_mapping_repo import get_siteid_name_mapping_repo
from services.customer_invitation_service import (
    InvitationNotPending,
    UserNotFound,
    invited_user_attributes,
    resend_customer_invitation,
    send_customer_invitation,
)
from utils.jira_client import get_jira_client

router = APIRouter()

class AdminGroupsRequest(BaseModel):
    idToken: Optional[str] = None
    query: Optional[str] = None
    limit: Optional[int] = 100
    nextCursor: Optional[str] = None

class AdminGroupMembersRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str

class CreateGroupRequest(BaseModel):
    idToken: Optional[str] = None
    displayName: Optional[str] = None
    groupType: Literal["mips", "pyrenees"]
    logoId: str
    siteId: str
    logoName: str
    siteName: str
    description: Optional[str] = None
    allowedDomains: Optional[List[str]] = None

class DeleteGroupRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str

class AddUserToGroupRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    userEmail: str

class RemoveUserFromGroupRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    userId: str


class CreateMembershipRequestRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    action: Literal["add_user", "remove_user"]
    targetUserEmail: str
    targetUserId: Optional[str] = None
    targetUserDisplayName: Optional[str] = None


class ListMembershipRequestsRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: Optional[str] = None


class ListAdminActivityLogsRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: Optional[str] = None
    action: Optional[Literal["add_user", "remove_user", "create_permission", "resend_invitation"]] = None
    query: Optional[str] = None
    limit: Optional[int] = 50
    nextCursor: Optional[str] = None


class MembershipRequestActionRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    requestId: str
    reason: Optional[str] = None

class InviteUserRequest(BaseModel):
    idToken: Optional[str] = None
    displayName: str
    email: str
    groupId: Optional[str] = None


class CreateCustomerLocalAccountRequest(BaseModel):
    idToken: Optional[str] = None
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    email: str
    jobTitle: Optional[str] = None
    streetAddress: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    postalCode: Optional[str] = None
    groupId: Optional[str] = None


class ResendCustomerInvitationRequest(BaseModel):
    idToken: Optional[str] = None
    userId: str
    groupId: str


class AssignGroupToApplicationsRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    target: Literal[
        "artifactory_internal",
        "artifactory_cloud",
        "fno_producer",
        "fno_customer",
        "nova",
    ]


class GroupApplicationStatusRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str


class FnoSiteAccountStatusRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str


class FnoCreateSiteAccountRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str


class UsersSearchRequest(BaseModel):
    idToken: Optional[str] = None
    query: Optional[str] = None
    groupId: Optional[str] = None

class GroupMemberCountsRequest(BaseModel):
    idToken: Optional[str] = None
    groupIds: List[str]

class AdminContextRequest(BaseModel):
    idToken: Optional[str] = None

class GroupAdminAssignmentsRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: Optional[str] = None


class GroupAdminAssignmentInput(BaseModel):
    # Legacy adminType/availableDomains fields are ignored by Pydantic.
    # Every assignment grants the same group-scoped admin role.
    email: str

class SetGroupAdminsRequest(BaseModel):
    idToken: Optional[str] = None
    groupId: str
    admins: Optional[List[GroupAdminAssignmentInput]] = None
    adminEmails: Optional[List[str]] = None
    groupAllowedDomains: Optional[List[str]] = None

# Admin group ID - users must be in this group to use admin endpoints
ADMIN_GROUP_ID = settings.ADMIN_GROUP_ID or '1c4ed51f-f724-4e51-ac82-3bd332876652'
GROUP_ADMIN_GROUP_ID = settings.GROUP_ADMIN_GROUP_ID or ''
READ_ONLY_ADMIN_GROUP_ID = '8b8572fc-8c0d-4057-b487-3ab78131d8e4'
FNO_PORTAL_USERS_PROD_GROUP_NAME = "FNO-PortalUsersPROD"
FNO_PORTAL_USERS_PROD_GROUP_ID = "0748db41-6f72-4f91-852c-6ee8cf33924a"
# Special Entra group with custom handling:
# - Ensure it appears in Admin Panel list via partner_groups upsert.
# - JSM sync is customer-only (no organization membership changes).
SPECIAL_CUSTOMER_ONLY_GROUP_ID = "27c3944d-05cd-4753-bb9c-5b3c187e8dee"
_SITE_ID_GROUP_PATTERN = re.compile(r"partner-[^-]+-pyrenees-([A-Za-z0-9_-]+)", re.IGNORECASE)


def _normalize_email(email: str) -> str:
    return email.strip().lower()


def _resolve_graph_user_email(user: Dict[str, Any]) -> str:
    """
    Resolve best-available email for a Graph user.

    Priority:
      1) mail
      2) identities[*].issuerAssignedId (email-like)
      3) otherMails[0]
      4) userPrincipalName
    """
    mail = _normalize_email(str(user.get("mail") or ""))
    if mail:
        return mail

    identities = user.get("identities") or []
    if isinstance(identities, list):
        for identity in identities:
            if not isinstance(identity, dict):
                continue
            candidate = _normalize_email(str(identity.get("issuerAssignedId") or ""))
            if candidate and "@" in candidate:
                return candidate

    other_mails = user.get("otherMails") or []
    if isinstance(other_mails, list):
        for other in other_mails:
            candidate = _normalize_email(str(other or ""))
            if candidate and "@" in candidate:
                return candidate

    upn = _normalize_email(str(user.get("userPrincipalName") or ""))
    return upn


def _extract_email_domain(email: str) -> str:
    normalized = _normalize_email(email)
    if "@" not in normalized:
        return ""
    return normalized.split("@", 1)[1]


def _normalize_available_domains(domains: Optional[List[str]]) -> List[str]:
    if not domains:
        return []
    normalized = [
        domain.strip().lower().lstrip("@")
        for domain in domains
        if isinstance(domain, str) and domain.strip()
    ]
    return sorted(list(set([domain for domain in normalized if domain])))


def _normalize_group_identifier(value: str) -> str:
    normalized = re.sub(r"[^A-Za-z0-9_-]+", "-", (value or "").strip().lower())
    normalized = re.sub(r"-+", "-", normalized).strip("-_")
    return normalized


def _scoped_rate_limit_identifier(identifier: str, scope: str) -> str:
    return f"{identifier}:{scope}"


def _build_partner_group_display_name(logo_id: str, site_id: str, group_type: Literal["mips", "pyrenees"]) -> str:
    if group_type not in ("mips", "pyrenees"):
        raise ValueError("group_type must be mips or pyrenees")
    normalized_logo_id = _normalize_group_identifier(logo_id)
    normalized_site_id = _normalize_group_identifier(site_id)
    return f"partner-{normalized_logo_id}-{group_type}-{normalized_site_id}"


def _build_group_description(logo_name: str, site_name: str, notes: Optional[str]) -> str:
    parts = [
        f"Logo Name: {logo_name.strip()}",
        f"Site Name: {site_name.strip()}",
    ]
    if notes and notes.strip():
        parts.extend(["", notes.strip()])
    return "\n".join(parts)[:1024]


def _get_group_allowed_domains(group_id: str) -> List[str]:
    return get_partner_groups_repo().get_group_allowed_domains(group_id)


def _is_domain_policy_exempt_group(group_id: str) -> bool:
    return (group_id or "").strip() == SPECIAL_CUSTOMER_ONLY_GROUP_ID


def _get_effective_allowed_domains_for_actor(group_id: str, admin_ctx: Dict[str, Any]) -> List[str]:
    """
    Effective add-user policy for a group.

        Rules:
            - Group-level domains are mandatory for everyone.
            - Super admins and group admins all use group-level domains.
            - If the resulting set is empty, no users can be added.
    """
    group_allowed_domains = _get_group_allowed_domains(group_id)
    if not group_allowed_domains:
        return []

    # Group-level domain policy is the single source of truth for add-user actions.
    return group_allowed_domains


def _assert_domain_policy_allows_target_user(group_id: str, admin_ctx: Dict[str, Any], target_user_email: str) -> List[str]:
    if _is_domain_policy_exempt_group(group_id):
        return []

    allowed_domains = _get_effective_allowed_domains_for_actor(group_id, admin_ctx)
    if not allowed_domains:
        raise HTTPException(
            status_code=403,
            detail="No allowed domains configured for this group. Configure group allowed domains before adding users.",
        )

    target_domain = _extract_email_domain(target_user_email)
    if target_domain not in set(allowed_domains):
        allowed_domains_display = ", ".join([f"@{domain}" for domain in allowed_domains])
        raise HTTPException(
            status_code=403,
            detail=f"Users can only be added from allowed domains for this group: {allowed_domains_display}",
        )
    return allowed_domains


def get_managed_groups_for_admin(admin_email: str) -> List[str]:
    """Get groups managed by this admin from DynamoDB."""
    return get_admin_assignments_repo().get_groups_for_admin(admin_email)


def can_manage_group(admin_context: Dict[str, Any], group_id: str) -> bool:
    if admin_context.get("role") == "super_admin":
        return True
    return (
        admin_context.get("role") == "group_admin"
        and group_id in admin_context.get("managedGroupIds", [])
    )


def can_view_group(admin_context: Dict[str, Any], group_id: str) -> bool:
    if admin_context.get("role") in {"super_admin", "read_only_admin"}:
        return True
    return group_id in admin_context.get("managedGroupIds", [])


def _assert_group_admin_assigned(group_id: str, email: str) -> None:
    # Existing assignments remain valid without inspecting their legacy type.
    if not get_admin_assignments_repo().get_assignment_for_admin(group_id, email):
        raise HTTPException(status_code=403, detail="Admin is not assigned to this group")


def _enterprise_app_targets() -> Dict[str, List[Dict[str, str]]]:
    return {
        "artifactory_internal": [
            {"label": "Artifactory-Internal", "servicePrincipalId": settings.ENTRA_SP_ARTIFACTORY_INTERNAL or ""},
            {"label": "JFrog SCIM Internal", "servicePrincipalId": settings.ENTRA_SP_JFROG_SCIM_INTERNAL or ""},
        ],
        "artifactory_cloud": [
            {"label": "Artifactory-Cloud", "servicePrincipalId": settings.ENTRA_SP_ARTIFACTORY_CLOUD or ""},
            {"label": "JFrog SCIM Cloud", "servicePrincipalId": settings.ENTRA_SP_JFROG_SCIM_CLOUD or ""},
        ],
        "fno_producer": [
            {"label": "FNO- Producer Portal", "servicePrincipalId": settings.ENTRA_SP_FNO_PRODUCER_PORTAL or ""},
        ],
        "fno_customer": [
            {"label": "FNO- Customer Portal", "servicePrincipalId": settings.ENTRA_SP_FNO_CUSTOMER_PORTAL or ""},
        ],
        "nova": [
            {"label": "NOVA External - API", "servicePrincipalId": settings.ENTRA_SP_NOVA_EXTERNAL_API or ""},
        ],
    }


def _fno_base_url() -> str:
    base = str(settings.FNO_BASE_URL or "").strip().rstrip("/")
    if not base:
        raise HTTPException(status_code=500, detail="FNO_BASE_URL is not configured")
    return base


def _fno_headers(content_type: str = "application/json", accept: str = "application/json") -> Dict[str, str]:
    token = str(settings.FNO_TOKEN or "").strip()
    if not token:
        raise HTTPException(status_code=500, detail="FNO_TOKEN is not configured")
    return {
        "Authorization": f"Bearer {token}",
        "Content-Type": content_type,
        "Accept": accept,
    }


def _normalize_nonempty(value: Optional[str]) -> str:
    return str(value or "").strip()


def _resolve_fno_group_account_payload(group_id: str) -> Dict[str, str]:
    group_meta = get_partner_groups_repo().get_group_by_id(group_id) or {}
    logo_id = _normalize_nonempty(group_meta.get("logoId"))
    site_id = _normalize_nonempty(group_meta.get("siteId"))
    logo_name = _normalize_nonempty(group_meta.get("logoName"))
    site_name = _normalize_nonempty(group_meta.get("siteName"))
    display_name = _normalize_nonempty(group_meta.get("displayName"))

    if (not logo_id or not site_id) and display_name:
        match = re.match(r"^partner[-_](?P<logo>[^-_]+)[-_]pyrenees[-_](?P<site>[^-_]+)$", display_name, re.IGNORECASE)
        if match:
            logo_id = logo_id or _normalize_nonempty(match.group("logo"))
            site_id = site_id or _normalize_nonempty(match.group("site"))

    if site_id and not site_name:
        try:
            mapping = get_siteid_name_mapping_repo().get_by_id(site_id) or {}
            site_name = _normalize_nonempty(mapping.get("name"))
        except Exception as exc:
            logger.warning(f"Unable to resolve site name mapping for siteId {site_id}: {exc}")

    return {
        "logoId": logo_id,
        "siteId": site_id,
        "logoName": logo_name,
        "siteName": site_name,
        "groupDisplayName": display_name,
    }


async def _fno_account_exists(account_id: str) -> bool:
    normalized = _normalize_nonempty(account_id)
    if not normalized:
        return False

    base_url = _fno_base_url()
    url = f"{base_url}/users-accounts-api/v1/accounts"
    headers = _fno_headers()

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.get(url, headers=headers, params={"accountId": normalized})

    if response.status_code in {404, 204}:
        return False
    if response.status_code == 200:
        try:
            payload = response.json()
        except Exception:
            logger.warning(f"FNO account lookup returned non-JSON payload for {normalized}")
            return False

        if isinstance(payload, dict):
            accounts = payload.get("accounts")
            if isinstance(accounts, list):
                return len(accounts) > 0
            items = payload.get("items")
            if isinstance(items, list):
                return len(items) > 0
            data = payload.get("data")
            if isinstance(data, list):
                return len(data) > 0
            return False

        if isinstance(payload, list):
            return len(payload) > 0

        return False
    if response.status_code >= 400:
        detail = f"FNO account existence check failed for {normalized}: HTTP {response.status_code}"
        logger.error(f"{detail}. Body: {response.text[:500]}")
        raise HTTPException(status_code=502, detail=detail)

    return False


async def _fno_create_account(account_id: str, name: str, description: str = "") -> Dict[str, Any]:
    normalized_id = _normalize_nonempty(account_id)
    normalized_name = _normalize_nonempty(name) or normalized_id
    if not normalized_id:
        raise HTTPException(status_code=400, detail="account_id is required")

    base_url = _fno_base_url()
    url = f"{base_url}/users-accounts-api/v1/accounts"
    headers = _fno_headers()
    payload = {
        "accountId": normalized_id,
        "name": normalized_name,
        "description": _normalize_nonempty(description),
        "visible": True,
        "accountType": "CUSTOMER",
        "attributes": [],
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(url, headers=headers, json=payload)

    if response.status_code in {200, 201}:
        return {"created": True, "status": "created"}

    response_text = response.text[:1000]
    if response.status_code == 409 or "already exists" in response_text.lower():
        return {"created": False, "status": "already_exists"}

    detail = f"Failed to create FNO account {normalized_id}: HTTP {response.status_code}"
    logger.error(f"{detail}. Body: {response_text}")
    raise HTTPException(status_code=502, detail=detail)


def _detect_soap_fault_message(xml_text: str) -> Optional[str]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return None

    ns = {"soapenv": "http://schemas.xmlsoap.org/soap/envelope/"}
    fault = root.find(".//soapenv:Fault", ns)
    if fault is None:
        return None
    return (fault.findtext("faultstring") or fault.findtext("faultcode") or "SOAP fault").strip()


async def _fno_add_sub_account(parent_account_id: str, sub_account_id: str) -> Dict[str, str]:
    parent_id = _normalize_nonempty(parent_account_id)
    sub_id = _normalize_nonempty(sub_account_id)
    if not parent_id or not sub_id:
        raise HTTPException(status_code=400, detail="parent_account_id and sub_account_id are required")

    base_url = _fno_base_url()
    soap_url = f"{base_url}/flexnet/services/v6/UserAcctHierarchyService"
    headers = _fno_headers(content_type="text/xml; charset=utf-8", accept="text/xml")
    headers["SOAPAction"] = "updateAccount"

    soap_body = f"""<?xml version=\"1.0\" encoding=\"UTF-8\"?>
<soapenv:Envelope xmlns:soapenv=\"http://schemas.xmlsoap.org/soap/envelope/\" xmlns:urn=\"urn:v6.webservices.operations.flexnet.com\">
   <soapenv:Header/>
   <soapenv:Body>
      <urn:updateAccountRequest>
         <urn:acctData>
            <urn:account>
               <urn:primaryKeys>
                  <urn:id>{escape(parent_id)}</urn:id>
               </urn:primaryKeys>
            </urn:account>
            <urn:subAccounts>
               <urn:subAccount>
                  <urn:primaryKeys>
                     <urn:id>{escape(sub_id)}</urn:id>
                  </urn:primaryKeys>
               </urn:subAccount>
               <urn:opType>ADD</urn:opType>
            </urn:subAccounts>
         </urn:acctData>
      </urn:updateAccountRequest>
   </soapenv:Body>
</soapenv:Envelope>"""

    async with httpx.AsyncClient(timeout=45.0) as client:
        response = await client.post(soap_url, headers=headers, content=soap_body)

    response_text = response.text or ""
    fault = _detect_soap_fault_message(response_text)
    if fault:
        if "already" in fault.lower() and "sub" in fault.lower():
            return {"status": "already_linked"}
        detail = f"FNO sub-account link failed: {fault}"
        logger.error(detail)
        raise HTTPException(status_code=502, detail=detail)

    if response.status_code >= 400:
        detail = f"FNO sub-account link failed with HTTP {response.status_code}"
        logger.error(f"{detail}. Body: {response_text[:1000]}")
        raise HTTPException(status_code=502, detail=detail)

    return {"status": "linked"}


def _extract_site_id_from_group_name(group_name: str) -> Optional[str]:
    match = _SITE_ID_GROUP_PATTERN.search((group_name or "").strip())
    if not match:
        return None
    return match.group(1)


async def _get_group_display_name(group_id: str) -> Optional[str]:
    if not external_graph_client:
        return None
    return await external_graph_client.get_group_display_name(group_id)


async def _get_group_details_by_id(group_id: str) -> Optional[Dict[str, Any]]:
    token = await external_graph_client.get_app_token()
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/groups/{group_id}",
            params={"$select": "id,displayName,mail,description"},
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code == 404:
        return None
    if response.status_code != 200:
        logger.warning(f"Could not fetch group details for {group_id}: {response.text}")
        return None
    return response.json()


async def _resolve_admin_panel_special_group() -> Optional[Dict[str, Any]]:
    return await _get_group_details_by_id(SPECIAL_CUSTOMER_ONLY_GROUP_ID)


async def _ensure_special_group_in_admin_panel_list(admin_ctx: Dict[str, Any]) -> None:
    """Ensure the configured special Entra group is represented in partner_groups for Admin Panel listing."""
    special_group = await _resolve_admin_panel_special_group()
    if not special_group:
        return

    group_id = str(special_group.get("id") or "").strip()
    if not group_id:
        return

    if admin_ctx.get("role") != "super_admin" and group_id not in set(admin_ctx.get("managedGroupIds", [])):
        return

    group_payload = {
        "id": group_id,
        "displayName": (special_group.get("displayName") or "").strip(),
        "description": (special_group.get("description") or "").strip(),
        "mail": (special_group.get("mail") or "").strip(),
    }
    get_partner_groups_repo().upsert_group(group_payload)


async def _is_jsm_customer_only_group(group_id: str) -> bool:
    return (group_id or "").strip() == SPECIAL_CUSTOMER_ONLY_GROUP_ID


async def _get_user_details_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    token = await external_graph_client.get_app_token()
    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/users/{user_id}",
            params={"$select": "id,displayName,mail,userPrincipalName,otherMails,identities"},
            headers={"Authorization": f"Bearer {token}"},
        )
        
    if response.status_code == 404:
        return None
    if response.status_code != 200:
        logger.warning(f"Could not fetch user details for {user_id}: {response.text}")
        return None
    return response.json()


async def _log_admin_membership_activity(
    *,
    action: Literal["add_user", "remove_user", "resend_invitation"],
    actor_email: str,
    actor_name: Optional[str],
    target_email: Optional[str],
    target_name: Optional[str],
    group_id: str,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
):
    try:
        group_name = await _get_group_display_name(group_id)
        get_admin_activity_logs_repo().create_log(
            action=action,
            actor_email=actor_email,
            actor_name=actor_name,
            target_email=target_email,
            target_name=target_name,
            group_id=group_id,
            group_name=group_name,
            outcome="success",
            ip_address=ip_address,
            metadata=metadata,
        )
    except Exception as exc:
        # Logging should never block membership operations.
        logger.warning(f"Failed to write admin activity log: {exc}")


async def _resolve_fno_portal_users_prod_group_id() -> Optional[str]:
    return FNO_PORTAL_USERS_PROD_GROUP_ID


def _normalize_org_name(value: Optional[str]) -> str:
    return (value or "").strip()


async def _get_partner_group_org_name(group_id: str) -> Optional[str]:
    try:
        group_meta = get_partner_groups_repo().get_group_by_id(group_id)
    except Exception as exc:
        logger.warning(f"Unable to read partner group metadata for {group_id}: {exc}")
        group_meta = None

    if group_meta:
        logo_name = _normalize_org_name(str(group_meta.get("logoName") or ""))
        if logo_name:
            return logo_name

        site_id = _normalize_org_name(str(group_meta.get("siteId") or ""))
        if site_id:
            try:
                site_map = get_siteid_name_mapping_repo().get_by_id(site_id) or {}
                mapped_name = _normalize_org_name(str(site_map.get("name") or ""))
                if mapped_name:
                    return mapped_name
            except Exception as exc:
                logger.warning(f"Unable to resolve site mapping for {site_id}: {exc}")

    group_name = await _get_group_display_name(group_id)
    if not group_name:
        return None

    parsed = re.match(
        r"^partner[-_](?P<logo>[^-_]+)[-_]pyrenees[-_](?P<site>[^-_]+)$",
        group_name,
        re.IGNORECASE,
    )
    if not parsed:
        return None

    site_id = _normalize_org_name(parsed.group("site"))
    if not site_id:
        return None

    try:
        site_map = get_siteid_name_mapping_repo().get_by_id(site_id) or {}
        mapped_name = _normalize_org_name(str(site_map.get("name") or ""))
        return mapped_name or None
    except Exception as exc:
        logger.warning(f"Unable to resolve site mapping for {site_id}: {exc}")
        return None


async def _find_org_by_name(jira_client: Any, org_name: str) -> Optional[str]:
    start = 0
    limit = 50
    while True:
        page = await jira_client.get_all_organizations(start=start, limit=limit)
        values = page.get("values") if isinstance(page, dict) else None
        if not isinstance(values, list):
            return None

        for org in values:
            if str(org.get("name") or "").strip().lower() == org_name.lower():
                org_id = str(org.get("id") or "").strip()
                return org_id or None

        if page.get("isLastPage", True) or not values:
            return None
        start += len(values)


async def _find_service_desk_org_by_name(jira_client: Any, service_desk_id: str, org_name: str) -> Optional[str]:
    if not service_desk_id:
        return None

    response = await jira_client.get_service_desk_organizations(service_desk_id)
    values = response.get("values") if isinstance(response, dict) else None
    if not isinstance(values, list):
        return None

    for org in values:
        if str(org.get("name") or "").strip().lower() == org_name.lower():
            org_id = str(org.get("id") or "").strip()
            return org_id or None
    return None


async def _ensure_org_for_name(
    jira_client: Any,
    org_name: str,
    service_desk_id: Optional[str],
) -> Dict[str, Any]:
    normalized_name = _normalize_org_name(org_name)
    if not normalized_name:
        return {"success": False, "error": "Organization name is empty", "status": "missing_org_name"}

    org_id = await _find_service_desk_org_by_name(jira_client, service_desk_id or "", normalized_name)
    if org_id:
        return {"success": True, "orgId": org_id, "status": "existing_service_desk_org"}

    org_id = await _find_org_by_name(jira_client, normalized_name)
    if not org_id:
        create_result = await jira_client.create_organization(normalized_name)
        if not create_result.get("success"):
            return {
                "success": False,
                "error": create_result.get("error") or "Failed to create organization",
                "status": "create_org_failed",
            }
        org_payload = create_result.get("organization") or {}
        org_id = str(org_payload.get("id") or "").strip()
        if not org_id:
            return {"success": False, "error": "Organization created without id", "status": "create_org_missing_id"}
        created_status = "created_org"
    else:
        created_status = "existing_global_org"

    if service_desk_id:
        link_result = await jira_client.add_organization_to_service_desk(service_desk_id, org_id)
        if not link_result.get("success"):
            return {
                "success": False,
                "error": link_result.get("error") or "Failed to link organization to service desk",
                "status": "link_org_failed",
                "orgId": org_id,
            }
        if link_result.get("alreadyLinked"):
            return {"success": True, "orgId": org_id, "status": "existing_service_desk_org"}

    return {"success": True, "orgId": org_id, "status": created_status}


async def _resolve_jira_account_id(jira_client: Any, user_email: str) -> Optional[str]:
    details = await jira_client.get_user_account_type(user_email)
    if not isinstance(details, dict):
        return None
    account_id = str(details.get("accountId") or "").strip()
    return account_id or None


async def _resolve_jira_account_id_with_retry(
    jira_client: Any,
    user_email: str,
    attempts: int = 4,
    delays_seconds: Optional[List[float]] = None,
) -> Optional[str]:
    """
    Resolve Jira account id with short retries to handle eventual consistency
    immediately after customer creation.
    """
    if delays_seconds is None:
        delays_seconds = [0.0, 0.6, 1.2, 2.0]

    max_attempts = max(1, min(attempts, len(delays_seconds)))
    for idx in range(max_attempts):
        delay = delays_seconds[idx]
        if delay > 0:
            await asyncio.sleep(delay)

        account_id = await _resolve_jira_account_id(jira_client, user_email)
        if account_id:
            return account_id

    return None


async def _apply_jsm_partner_group_membership_sync(
    *,
    group_id: str,
    user_email: str,
    user_display_name: Optional[str] = None,
    action: Literal["add", "remove"],
) -> Dict[str, Any]:
    result: Dict[str, Any] = {
        "applied": False,
        "action": action,
        "orgName": None,
        "orgId": None,
        "accountId": None,
        "status": "skipped",
    }

    jira_client = get_jira_client()
    if not jira_client:
        result["status"] = "jira_not_configured"
        return result

    if await _is_jsm_customer_only_group(group_id):
        result["applied"] = True
        account_id = await _resolve_jira_account_id(jira_client, user_email)

        if action == "remove":
            result["status"] = "customer_only_remove_noop"
            result["accountId"] = account_id
            return result

        if not account_id:
            customer_create = await jira_client.create_service_desk_customer(user_email, user_email)
            if not customer_create.get("success"):
                result["status"] = "customer_create_failed"
                result["error"] = customer_create.get("error")
                return result
            account_id = await _resolve_jira_account_id(jira_client, user_email)

        result["accountId"] = account_id
        result["status"] = "customer_only_ready"
        return result

    org_name = await _get_partner_group_org_name(group_id)
    if not org_name:
        result["status"] = "not_partner_group"
        return result

    result["applied"] = True
    result["orgName"] = org_name

    service_desk_id = str(settings.JIRA_SERVICE_DESK_ID or "").strip()

    ensure_org = await _ensure_org_for_name(jira_client, org_name, service_desk_id)
    if not ensure_org.get("success"):
        result["status"] = ensure_org.get("status") or "org_resolution_failed"
        result["error"] = ensure_org.get("error")
        return result

    org_id = str(ensure_org.get("orgId") or "").strip()
    if not org_id:
        result["status"] = "org_missing_id"
        return result
    result["orgId"] = org_id
    result["orgStatus"] = ensure_org.get("status")

    account_id = await _resolve_jira_account_id_with_retry(jira_client, user_email)
    if not account_id and action == "add":
        display_name = user_email
        customer_create = await jira_client.create_service_desk_customer(user_email, display_name)
        if not customer_create.get("success"):
            result["status"] = "customer_create_failed"
            result["error"] = customer_create.get("error")
            return result

        # Jira customer creation returns the customer payload, including accountId.
        # Prefer that over an immediate search lookup, which can lag in some envs.
        created_customer = customer_create.get("customer") or {}
        account_id = str(created_customer.get("accountId") or "").strip() or None
        if not account_id:
            account_id = await _resolve_jira_account_id_with_retry(jira_client, user_email)

    if not account_id:
        result["status"] = "account_not_found"
        return result

    result["accountId"] = account_id

    if action == "add":
        add_attempt_errors: List[str] = []
        membership_confirmed = False
        for _ in range(3):
            add_result = await jira_client.add_users_to_organization(org_id, [account_id])
            if not add_result.get("success"):
                add_attempt_errors.append(str(add_result.get("error") or "unknown_error"))
                continue

            orgs_result = await jira_client.get_user_organizations(account_id)
            org_values = orgs_result.get("values") if isinstance(orgs_result, dict) else None
            if isinstance(org_values, list) and any(str(org.get("id") or "") == org_id for org in org_values):
                membership_confirmed = True
                break

            await asyncio.sleep(0.8)

        if not membership_confirmed:
            result["status"] = "org_add_not_confirmed"
            if add_attempt_errors:
                result["error"] = "; ".join(add_attempt_errors)
            return result

        result["status"] = "added_to_org"
        return result

    remove_result = await jira_client.remove_users_from_organization(org_id, [account_id])
    if not remove_result.get("success"):
        result["status"] = "org_remove_failed"
        result["error"] = remove_result.get("error")
        return result

    result["status"] = "removed_from_org"
    return result


async def _apply_site_group_user_sync(
    *,
    user_id: str,
    user_email: str,
    group_id: str,
    known_user: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    For site-id groups (partner-*-pyrenees-<siteId>):
      1) Add user to FNO-PortalUsersPROD group
      2) Set user companyName to <siteId>
    """
    result: Dict[str, Any] = {
        "applied": False,
        "siteId": None,
        "fnoPortalGroupAssigned": False,
        "companyNameUpdated": False,
        "jsmSync": {
            "applied": False,
            "status": "not_run",
        },
    }

    group_name = await _get_group_display_name(group_id)
    site_id = _extract_site_id_from_group_name(group_name or "")
    if not site_id:
        # Even when this is not a site-id partner group, we may still sync JSM membership
        # for groups represented in partner_groups table.
        try:
            jsm_sync = await _apply_jsm_partner_group_membership_sync(
                group_id=group_id,
                user_email=user_email,
                user_display_name=(known_user or {}).get("displayName") if isinstance(known_user, dict) else None,
                action="add",
            )
            result["jsmSync"] = jsm_sync
        except Exception as exc:
            logger.warning(f"JSM add sync failed for {user_email} / {group_id}: {exc}")
            result["jsmSync"] = {
                "applied": False,
                "status": "error",
                "error": str(exc),
            }
        return result

    result["applied"] = True
    result["siteId"] = site_id

    # Add to FNO-PortalUsersPROD group if configured/found.
    fno_group_id = await _resolve_fno_portal_users_prod_group_id()
    if fno_group_id:
        already_in_fno_group = await external_graph_client.check_user_in_group(user_id, fno_group_id)
        if not already_in_fno_group:
            added = await external_graph_client.add_user_to_group(user_id, fno_group_id)
            result["fnoPortalGroupAssigned"] = bool(added)
            if not added:
                logger.warning(
                    f"Failed to add {user_email} to {FNO_PORTAL_USERS_PROD_GROUP_NAME} ({fno_group_id})"
                )
        else:
            result["fnoPortalGroupAssigned"] = True
    else:
        logger.warning(
            f"Skipping {FNO_PORTAL_USERS_PROD_GROUP_NAME} assignment for {user_email}; group id not configured/resolved"
        )

    # Update companyName = site_id
    user_record = known_user or await external_graph_client.get_user(user_id)
    current_company = (user_record or {}).get("companyName") if isinstance(user_record, dict) else None
    if current_company != site_id:
        try:
            await external_graph_client.update_user(user_id, {"companyName": site_id})
            result["companyNameUpdated"] = True
        except Exception as exc:
            logger.warning(f"Failed to set companyName={site_id} for {user_email}: {exc}")
    else:
        result["companyNameUpdated"] = True

    try:
        jsm_sync = await _apply_jsm_partner_group_membership_sync(
            group_id=group_id,
            user_email=user_email,
            user_display_name=(known_user or {}).get("displayName") if isinstance(known_user, dict) else None,
            action="add",
        )
        result["jsmSync"] = jsm_sync
    except Exception as exc:
        logger.warning(f"JSM add sync failed for {user_email} / {group_id}: {exc}")
        result["jsmSync"] = {
            "applied": False,
            "status": "error",
            "error": str(exc),
        }

    return result


async def _run_site_group_user_sync_background(
    *,
    user_id: str,
    user_email: str,
    group_id: str,
    known_user: Optional[Dict[str, Any]] = None,
) -> None:
    """Run site-group post-add sync in the background to avoid blocking API responses."""
    try:
        await _apply_site_group_user_sync(
            user_id=user_id,
            user_email=user_email,
            group_id=group_id,
            known_user=known_user,
        )
    except Exception as exc:
        logger.warning(f"Background site-group sync failed for {user_email} / {group_id}: {exc}")


async def _resolve_app_role_id_for_group_assignment(token: str, service_principal_id: str) -> str:
    """Pick a valid app role for group assignment, falling back to default role id."""
    default_role_id = "00000000-0000-0000-0000-000000000000"

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/servicePrincipals/{service_principal_id}",
            params={"$select": "id,displayName,appRoles"},
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code != 200:
        logger.error(f"Failed to resolve service principal {service_principal_id}: {response.text}")
        if response.status_code == 403:
            raise HTTPException(
                status_code=500,
                detail=(
                    "Insufficient Graph permissions to read enterprise applications. "
                    "Grant Application.Read.All (Application permission) with admin consent."
                ),
            )
        raise HTTPException(status_code=500, detail="Failed to resolve enterprise application")

    sp = response.json()
    app_roles = sp.get("appRoles") or []
    assignable_roles = [
        role for role in app_roles
        if role.get("isEnabled") and "User" in (role.get("allowedMemberTypes") or []) and role.get("id")
    ]

    if assignable_roles:
        return assignable_roles[0]["id"]

    return default_role_id


async def _assign_group_to_enterprise_app(group_id: str, service_principal_id: str, label: str) -> Dict[str, Any]:
    token = await external_graph_client.get_app_token()

    async with httpx.AsyncClient(timeout=20.0) as client:
        existing_response = await client.get(
            f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments",
            params={"$select": "id,resourceId,appRoleId"},
            headers={"Authorization": f"Bearer {token}"},
        )

    if existing_response.status_code != 200:
        logger.error(f"Failed checking app role assignments for group {group_id}: {existing_response.text}")
        raise HTTPException(status_code=500, detail=f"Failed to check existing assignment for {label}")

    existing_assignments = existing_response.json().get("value", [])
    already_assigned = any((item.get("resourceId") or "").lower() == service_principal_id.lower() for item in existing_assignments)
    if already_assigned:
        return {
            "application": label,
            "servicePrincipalId": service_principal_id,
            "status": "already_assigned",
        }

    default_role_id = "00000000-0000-0000-0000-000000000000"
    payload = {
        "principalId": group_id,
        "resourceId": service_principal_id,
        "appRoleId": default_role_id,
    }
    async with httpx.AsyncClient(timeout=20.0) as client:
        create_response = await client.post(
            f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments",
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
        )

    # Some enterprise apps require a specific app role instead of the default all-zero role.
    # Only then attempt servicePrincipal read + role resolution.
    if create_response.status_code == 400:
        app_role_id = await _resolve_app_role_id_for_group_assignment(token, service_principal_id)
        if app_role_id != default_role_id:
            payload["appRoleId"] = app_role_id
            async with httpx.AsyncClient(timeout=20.0) as client:
                create_response = await client.post(
                    f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments",
                    json=payload,
                    headers={"Authorization": f"Bearer {token}"},
                )

    if create_response.status_code not in [200, 201]:
        logger.error(
            f"Failed assigning group {group_id} to app {label} ({service_principal_id}): {create_response.text}"
        )
        if create_response.status_code == 403:
            raise HTTPException(
                status_code=500,
                detail=(
                    "Insufficient Graph permissions to assign groups to enterprise applications. "
                    "Grant AppRoleAssignment.ReadWrite.All and Group.Read.All (Application permissions) "
                    "with admin consent."
                ),
            )
        raise HTTPException(status_code=500, detail=f"Failed to assign group to {label}")

    return {
        "application": label,
        "servicePrincipalId": service_principal_id,
        "status": "assigned",
    }


async def _remove_group_from_enterprise_app(group_id: str, service_principal_id: str, label: str) -> Dict[str, Any]:
    token = await external_graph_client.get_app_token()

    async with httpx.AsyncClient(timeout=20.0) as client:
        existing_response = await client.get(
            f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments",
            params={"$select": "id,resourceId"},
            headers={"Authorization": f"Bearer {token}"},
        )

    if existing_response.status_code != 200:
        logger.error(f"Failed checking app role assignments for group {group_id}: {existing_response.text}")
        raise HTTPException(status_code=500, detail=f"Failed to check existing assignment for {label}")

    existing_assignments = existing_response.json().get("value", [])
    matching_assignments = [
        item for item in existing_assignments
        if (item.get("resourceId") or "").lower() == service_principal_id.lower() and item.get("id")
    ]

    if not matching_assignments:
        return {
            "application": label,
            "servicePrincipalId": service_principal_id,
            "status": "not_assigned",
        }

    removed_count = 0
    for assignment in matching_assignments:
        assignment_id = assignment["id"]
        async with httpx.AsyncClient(timeout=20.0) as client:
            delete_response = await client.delete(
                f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments/{assignment_id}",
                headers={"Authorization": f"Bearer {token}"},
            )

        if delete_response.status_code not in [200, 204]:
            logger.error(
                f"Failed removing app assignment {assignment_id} for group {group_id} from app {label}: {delete_response.text}"
            )
            if delete_response.status_code == 403:
                raise HTTPException(
                    status_code=500,
                    detail=(
                        "Insufficient Graph permissions to remove group assignments from enterprise applications. "
                        "Grant AppRoleAssignment.ReadWrite.All and Group.Read.All (Application permissions) "
                        "with admin consent."
                    ),
                )
            raise HTTPException(status_code=500, detail=f"Failed to remove group from {label}")
        removed_count += 1

    return {
        "application": label,
        "servicePrincipalId": service_principal_id,
        "status": "removed",
        "removedCount": removed_count,
    }


async def _get_group_app_assignment_resource_ids(group_id: str) -> List[str]:
    token = await external_graph_client.get_app_token()

    async with httpx.AsyncClient(timeout=20.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/groups/{group_id}/appRoleAssignments",
            params={"$select": "resourceId"},
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code != 200:
        logger.error(f"Failed to get app role assignments for group {group_id}: {response.text}")
        raise HTTPException(status_code=500, detail="Failed to fetch group application assignments")

    values = response.json().get("value", [])
    return [str(item.get("resourceId") or "").lower() for item in values if item.get("resourceId")]


async def _execute_membership_request(
    request_item: Dict[str, Any],
    actor_email: str,
    actor_name: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> Dict[str, Any]:
    group_id = request_item["groupId"]
    action = request_item["action"]
    target_user_email = request_item["targetUserEmail"]
    target_user_id = request_item.get("targetUserId") or None
    target_user_display_name = request_item.get("targetUserDisplayName") or None

    if action == "add_user":
        target_user = await external_graph_client.search_user(target_user_email)
        if not target_user:
            raise HTTPException(status_code=404, detail=f"User not found: {target_user_email}")

        # Enforce group-level domain policy at execution time as well, so
        # pending requests cannot bypass newer policy changes.
        if not _is_domain_policy_exempt_group(group_id):
            group_allowed_domains = _get_group_allowed_domains(group_id)
            if not group_allowed_domains:
                raise HTTPException(
                    status_code=403,
                    detail="No allowed domains configured for this group. Configure group allowed domains before adding users.",
                )
            target_domain = _extract_email_domain(target_user_email)
            if target_domain not in set(group_allowed_domains):
                allowed_domains_display = ", ".join([f"@{domain}" for domain in group_allowed_domains])
                raise HTTPException(
                    status_code=403,
                    detail=f"Users can only be added from allowed domains for this group: {allowed_domains_display}",
                )

        user_id = target_user["id"]
        target_user_display_name = target_user.get("displayName") or target_user_display_name
        already_in_group = await external_graph_client.check_user_in_group(user_id, group_id)
        if already_in_group:
            raise HTTPException(status_code=400, detail="User is already a member of this group")

        success = await external_graph_client.add_user_to_group(user_id, group_id)
        if not success:
            raise HTTPException(status_code=500, detail="Failed to add user to group")

        try:
            sync_result = await _apply_site_group_user_sync(
                user_id=user_id,
                user_email=target_user_email,
                group_id=group_id,
                known_user=target_user,
            )
            if sync_result.get("applied"):
                logger.info(f"Applied site-group user sync for {target_user_email}: {sync_result}")
        except Exception as exc:
            logger.warning(f"Site-group sync failed for {target_user_email}: {exc}")

        request_item["targetUserId"] = user_id
        request_item["targetUserDisplayName"] = target_user_display_name or ""
    else:
        if not target_user_id:
            target_user = await external_graph_client.search_user(target_user_email)
            if not target_user:
                raise HTTPException(status_code=404, detail=f"User not found: {target_user_email}")
            target_user_id = target_user["id"]
            target_user_display_name = target_user.get("displayName") or target_user_display_name
        else:
            target_user = await _get_user_details_by_id(target_user_id)
            if target_user:
                target_user_display_name = target_user.get("displayName") or target_user_display_name
                resolved_email = _resolve_graph_user_email(target_user)
                if resolved_email:
                    target_user_email = resolved_email

        token = await external_graph_client.get_app_token()
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.delete(
                f"{external_graph_client.base_url}/groups/{group_id}/members/{target_user_id}/$ref",
                headers={"Authorization": f"Bearer {token}"}
            )
            if response.status_code not in [200, 204]:
                logger.error(f"Failed to remove user from group via request: {response.text}")
                raise HTTPException(status_code=500, detail="Failed to remove user from group")

        request_item["targetUserId"] = target_user_id
        request_item["targetUserEmail"] = target_user_email
        request_item["targetUserDisplayName"] = target_user_display_name or ""

        try:
            remove_sync = await _apply_jsm_partner_group_membership_sync(
                group_id=group_id,
                user_email=target_user_email,
                action="remove",
            )
            request_item["postRemoveSync"] = remove_sync
        except Exception as exc:
            logger.warning(f"JSM remove sync failed for {target_user_email}: {exc}")
            request_item["postRemoveSync"] = {
                "applied": False,
                "status": "error",
                "error": str(exc),
            }

    await _log_admin_membership_activity(
        action=action,
        actor_email=actor_email,
        actor_name=actor_name,
        target_email=target_user_email,
        target_name=target_user_display_name,
        group_id=group_id,
        ip_address=ip_address,
        metadata={
            "requestId": request_item.get("requestId"),
            "requestedBy": request_item.get("requestedBy"),
            "source": "membership_request",
        },
    )

    request_item["status"] = "executed"
    request_item["executedAt"] = request_item["updatedAt"]
    request_item["executedBy"] = actor_email
    return get_group_membership_requests_repo().put_request(request_item)

async def get_admin_context(request: Request, idToken: Optional[str] = None) -> Dict[str, Any]:
    """
    Resolve admin role context.
    Roles:
      - super_admin: in ADMIN_GROUP_ID
      - group_admin: in GROUP_ADMIN_GROUP_ID and assigned to one/more groups in JSON mapping
            - read_only_admin: in READ_ONLY_ADMIN_GROUP_ID with all-group read-only access
    """
    if not external_graph_client:
        raise HTTPException(
            status_code=500,
            detail="External Entra ID not configured"
        )

    def build_context(email: str, display_name: Optional[str], group_ids: List[str]) -> Dict[str, Any]:
        is_super_admin = ADMIN_GROUP_ID in group_ids
        is_read_only_admin = READ_ONLY_ADMIN_GROUP_ID in group_ids

        # Grant group_admin if:
        #  (a) GROUP_ADMIN_GROUP_ID is configured AND user is in that Entra group, OR
        #  (b) the user's email appears directly in assignments DynamoDB (no Entra group required)
        managed_group_ids = get_managed_groups_for_admin(email)
        is_group_admin_via_entra = bool(GROUP_ADMIN_GROUP_ID) and (GROUP_ADMIN_GROUP_ID in group_ids)
        is_group_admin = is_group_admin_via_entra or bool(managed_group_ids)

        if not is_super_admin and not is_group_admin and not is_read_only_admin:
            raise HTTPException(
                status_code=403,
                detail=f"Access Denied: You do not have admin permissions {group_ids} {email}"
            )

        if is_super_admin:
            role = "super_admin"
        elif is_group_admin:
            role = "group_admin"
        else:
            role = "read_only_admin"

        return {
            "mail": email,
            "displayName": display_name,
            "role": role,
            "isSuperAdmin": is_super_admin,
            "isReadOnlyAdmin": is_read_only_admin,
            "managedGroupIds": managed_group_ids,
        }

    # 1) Prefer existing server session (login once, then compare groups from session)
    session_cookie = request.cookies.get("user_session")
    if session_cookie:
        try:
            session_data = decode_session_token(session_cookie)
            session_groups = session_data.get("groups", [])
            session_email = session_data.get("email", "")

            # Refresh current Graph memberships so admin-role changes take effect
            # even when the browser still has an older session cookie.
            if session_email:
                try:
                    current_user_groups = await external_graph_client.get_user_groups(session_email)
                    refreshed_group_ids = [group.get("id") for group in current_user_groups if group.get("id")]
                    if refreshed_group_ids:
                        session_groups = refreshed_group_ids
                except Exception as exc:
                    logger.warning(f"Failed to refresh admin groups for {session_email}; using session groups: {exc}")

            return build_context(
                session_email,
                session_data.get("displayName"),
                session_groups,
            )
        except ValueError:
            # Session missing/expired/invalid; fallback to token path if provided
            logger.warning("Invalid admin session cookie, falling back to idToken verification")
            raise HTTPException(status_code=401, detail="Not authenticated")

    # 2) Fallback: verify with idToken if provided
    if not idToken:
        raise HTTPException(status_code=401, detail="Not authenticated")

    token_payload = verify_id_token(idToken)
    user_info = extract_user_info(token_payload)
    await require_token_owns_email(token_payload, user_info["mail"])

    # Get user's groups from external Entra ID
    user_groups = await external_graph_client.get_user_groups(user_info["mail"])
    group_ids = [group.get("id") for group in user_groups if group.get("id")]

    return build_context(
        user_info["mail"],
        user_info.get("displayName"),
        group_ids,
    )


def _normalize_assignment_payload(body: SetGroupAdminsRequest) -> List[Dict[str, Any]]:
    if body.admins is not None:
        assignments = [
            {
                "email": assignment.email.strip().lower(),
            }
            for assignment in body.admins
        ]
    elif body.adminEmails:
        assignments = [
            {
                "email": email.strip().lower(),
            }
            for email in body.adminEmails
        ]
    else:
        assignments = []

    for assignment in assignments:
        if not is_valid_email(assignment["email"]):
            raise HTTPException(status_code=400, detail=f"Invalid admin email: {assignment['email']}")

    return assignments


def _serialize_request(item: Dict[str, Any]) -> Dict[str, Any]:
    # Preserve historical approvers, but present one list rather than types.
    approvals = sorted(set(
        (item.get("approvals") or [])
        + (item.get("internalApprovals") or [])
        + (item.get("externalApprovals") or [])
    ))
    return {
        "requestId": item.get("requestId"),
        "groupId": item.get("groupId"),
        "action": item.get("action"),
        "targetUserEmail": item.get("targetUserEmail"),
        "targetUserId": item.get("targetUserId") or None,
        "targetUserDisplayName": item.get("targetUserDisplayName") or None,
        "requestedBy": item.get("requestedBy"),
        "requestedByRole": "super_admin" if (
            item.get("requestedByRole") or item.get("requestedByType")
        ) == "super_admin" else "group_admin",
        "status": item.get("status"),
        "approvals": approvals,
        "createdAt": item.get("createdAt"),
        "updatedAt": item.get("updatedAt"),
        "executedAt": item.get("executedAt") or None,
        "executedBy": item.get("executedBy") or None,
        "rejectedBy": item.get("rejectedBy") or None,
        "rejectionReason": item.get("rejectionReason") or None,
        "isReadyForExecution": item.get("status") in {"pending", "approved"},
    }


@router.post("/context")
async def admin_context(request: Request, body: AdminContextRequest):
    """Return resolved admin role context for current user."""
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    ctx = await get_admin_context(request, body.idToken)
    return {
        "mail": ctx.get("mail"),
        "displayName": ctx.get("displayName"),
        "role": ctx.get("role"),
        "isSuperAdmin": ctx.get("isSuperAdmin", False),
        "isReadOnlyAdmin": ctx.get("isReadOnlyAdmin", False),
        "managedGroupIds": ctx.get("managedGroupIds", []),
        "groupAdminGroupConfigured": bool(GROUP_ADMIN_GROUP_ID),
    }


@router.post("/group-admin-assignments")
async def get_group_admin_assignments(request: Request, body: GroupAdminAssignmentsRequest):
    """
    Super admin: returns all assignments.
    Group admin: returns only assignments for groups they manage.
    """
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)

    if admin_ctx["role"] == "super_admin":
        # Return all assignments
        assignments = get_admin_assignments_repo().get_all_assignments_dict()
        group_allowed_domains = get_partner_groups_repo().get_all_group_allowed_domains()
        logger.info(f"Super admin request: {len(assignments)} assignments, {len(group_allowed_domains)} groups with domains")
        return {
            "assignments": assignments,
            "groupAllowedDomains": group_allowed_domains,
        }

    # Group admin: return only their managed groups
    managed_ids = set(admin_ctx.get("managedGroupIds", []))
    all_assignments = get_admin_assignments_repo().get_all_assignments_dict()
    all_group_allowed_domains = get_partner_groups_repo().get_all_group_allowed_domains()
    logger.info(f"Group admin request: managed_ids={managed_ids}, total_domains_fetched={len(all_group_allowed_domains)}")
    filtered = {gid: admins for gid, admins in all_assignments.items() if gid in managed_ids}
    filtered_group_allowed_domains = {
        gid: domains
        for gid, domains in all_group_allowed_domains.items()
        if gid in managed_ids
    }
    logger.info(f"Group admin response: {len(filtered)} filtered assignments, {len(filtered_group_allowed_domains)} filtered groups with domains")
    return {
        "assignments": filtered,
        "groupAllowedDomains": filtered_group_allowed_domains,
    }


@router.post("/group-allowed-domains")
async def get_group_allowed_domains_endpoint(request: Request, body: GroupAdminAssignmentsRequest):
    """
    Get allowed domains for a specific group (on-demand).
    Super admin can get domains for any group.
    Group admin can get domains only for groups they manage.
    """
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    group_id = body.groupId.strip() if hasattr(body, 'groupId') else None
    
    if not group_id:
        raise HTTPException(status_code=400, detail="groupId is required")

    # Check permissions
    if admin_ctx["role"] != "super_admin":
        managed_ids = set(admin_ctx.get("managedGroupIds", []))
        if group_id not in managed_ids:
            raise HTTPException(status_code=403, detail="You do not have permission to view this group's domains")

    # Get domains for this specific group
    domains = get_partner_groups_repo().get_group_allowed_domains(group_id)
    logger.info(f"Fetched {len(domains)} allowed domains for group {group_id}")
    
    return {
        "groupId": group_id,
        "allowedDomains": domains,
    }


@router.post("/group-admin-assignments/set")
async def set_group_admin_assignments(request: Request, body: SetGroupAdminsRequest):
    """Set the complete admin email list for one group (super admin only)."""
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    if admin_ctx["role"] != "super_admin":
        raise HTTPException(status_code=403, detail="Only super admins can manage group-admin assignments")

    group_id = body.groupId.strip()
    if not group_id:
        raise HTTPException(status_code=400, detail="groupId is required")

    assignments = _normalize_assignment_payload(body)

    # Write to DynamoDB
    try:
        get_admin_assignments_repo().set_group_admins(
            group_id=group_id,
            admins=assignments,
            actor_email=admin_ctx["mail"]
        )

        if body.groupAllowedDomains is not None:
            get_partner_groups_repo().set_group_allowed_domains(
                group_id=group_id,
                allowed_domains=_normalize_available_domains(body.groupAllowedDomains),
                updated_by=admin_ctx["mail"],
                source="admin_panel",
            )
        
        # Return updated list
        updated_admins = get_admin_assignments_repo().get_all_assignments_dict().get(group_id, [])
        return {
            "message": "Group admin assignments updated",
            "groupId": group_id,
            "admins": updated_admins,
            "groupAllowedDomains": get_partner_groups_repo().get_group_allowed_domains(group_id),
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error setting group admin assignments: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to update assignments")


@router.post("/group-membership-requests")
async def list_group_membership_requests(request: Request, body: ListMembershipRequestsRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    repo = get_group_membership_requests_repo()

    if body.groupId:
        if not can_manage_group(admin_ctx, body.groupId):
            raise HTTPException(status_code=403, detail="Access denied for this group")
        items = repo.list_requests_for_group(body.groupId)
    elif admin_ctx["role"] == "super_admin":
        items = repo.list_all_requests()
    else:
        items = repo.list_requests_for_groups(admin_ctx.get("managedGroupIds", []))

    return {"requests": [_serialize_request(item) for item in items]}


@router.post("/group-membership-requests/create")
async def create_group_membership_request(request: Request, body: CreateMembershipRequestRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    if not can_manage_group(admin_ctx, body.groupId):
        raise HTTPException(status_code=403, detail="Access denied for this group")

    if not is_valid_email(body.targetUserEmail):
        raise HTTPException(status_code=400, detail="Invalid email address")

    if body.action == "add_user":
        _assert_domain_policy_allows_target_user(body.groupId, admin_ctx, body.targetUserEmail)

    requester_email = admin_ctx["mail"].strip().lower()
    if admin_ctx["role"] != "super_admin":
        _assert_group_admin_assigned(body.groupId, requester_email)

    # Keep this endpoint for older clients, but execute directly under the
    # same group-scoped authority as the add/remove endpoints.
    item = get_group_membership_requests_repo().create_request(
        group_id=body.groupId,
        action=body.action,
        target_user_email=body.targetUserEmail,
        requested_by=requester_email,
        requested_by_role=admin_ctx["role"],
        target_user_id=body.targetUserId,
        target_user_display_name=body.targetUserDisplayName,
    )

    # Direct actions do not create approval records.
    item["status"] = "approved"
    executed = await _execute_membership_request(
        item,
        requester_email,
        actor_name=admin_ctx.get("displayName"),
        ip_address=client_ip,
    )
    return {
        "message": "Membership change executed immediately",
        "request": _serialize_request(executed),
    }


@router.post("/group-membership-requests/approve")
async def approve_group_membership_request(request: Request, body: MembershipRequestActionRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    if not can_manage_group(admin_ctx, body.groupId):
        raise HTTPException(status_code=403, detail="Access denied for this group")

    repo = get_group_membership_requests_repo()
    item = repo.get_request(body.groupId, body.requestId)
    if not item:
        raise HTTPException(status_code=404, detail="Request not found")
    if item.get("status") in {"rejected", "executed"}:
        raise HTTPException(status_code=400, detail=f"Request already {item.get('status')}")

    approver_email = admin_ctx["mail"].strip().lower()
    if admin_ctx["role"] != "super_admin":
        _assert_group_admin_assigned(body.groupId, approver_email)

    # Legacy pending requests can be explicitly executed by any current
    # admin assigned to the group, including the original requester.
    # Preserve historical approvals without inventing new ones.
    item["status"] = "approved"
    executed = await _execute_membership_request(
        item,
        approver_email,
        actor_name=admin_ctx.get("displayName"),
        ip_address=client_ip,
    )
    return {
        "message": "Membership change executed",
        "request": _serialize_request(executed),
    }


@router.post("/group-membership-requests/reject")
async def reject_group_membership_request(request: Request, body: MembershipRequestActionRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)
    if not can_manage_group(admin_ctx, body.groupId):
        raise HTTPException(status_code=403, detail="Access denied for this group")

    repo = get_group_membership_requests_repo()
    item = repo.get_request(body.groupId, body.requestId)
    if not item:
        raise HTTPException(status_code=404, detail="Request not found")
    if item.get("status") in {"rejected", "executed"}:
        raise HTTPException(status_code=400, detail=f"Request already {item.get('status')}")

    approver_email = admin_ctx["mail"].strip().lower()
    if admin_ctx["role"] != "super_admin":
        _assert_group_admin_assigned(body.groupId, approver_email)

    item["status"] = "rejected"
    item["rejectedBy"] = approver_email
    item["rejectionReason"] = (body.reason or "").strip()
    updated = repo.put_request(item)
    return {
        "message": "Request rejected",
        "request": _serialize_request(updated),
    }


@router.post("/activity-logs")
async def list_admin_activity_logs(request: Request, body: ListAdminActivityLogsRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    admin_ctx = await get_admin_context(request, body.idToken)

    requested_group_id = (body.groupId or "").strip()
    scoped_group_id: Optional[str] = requested_group_id or None

    if requested_group_id and not can_manage_group(admin_ctx, requested_group_id):
        raise HTTPException(status_code=403, detail="Access denied for this group")

    if admin_ctx["role"] != "super_admin" and not requested_group_id:
        # Group-admins can only view logs for a selected manageable group.
        raise HTTPException(status_code=400, detail="groupId is required for group-admin log queries")

    next_key: Optional[Dict[str, Any]] = None
    if body.nextCursor:
        try:
            decoded = base64.urlsafe_b64decode(body.nextCursor.encode("utf-8")).decode("utf-8")
            parsed = json.loads(decoded)
            if isinstance(parsed, dict):
                next_key = parsed
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid nextCursor")

    limit = min(max(body.limit or 50, 1), 200)

    actor_emails: Optional[set] = None
    if admin_ctx["role"] != "super_admin":
        # Site admins only see activity performed by themselves or their
        # co-site-admins for this group - never actions taken by a super admin.
        actor_emails = set(get_admin_assignments_repo().get_admins_for_group(scoped_group_id))

    items, last_key = get_admin_activity_logs_repo().list_logs(
        limit=limit,
        next_key=next_key,
        group_id=scoped_group_id,
        action=body.action,
        query=body.query,
        actor_emails=actor_emails,
    )

    next_cursor = None
    if last_key:
        serialized = json.dumps(last_key).encode("utf-8")
        next_cursor = base64.urlsafe_b64encode(serialized).decode("utf-8")

    logs = [
        {
            "logId": item.get("logId"),
            "timestamp": item.get("timestamp"),
            "action": item.get("action"),
            "actorEmail": item.get("actorEmail"),
            "actorName": item.get("actorName"),
            "targetEmail": item.get("targetEmail"),
            "targetName": item.get("targetName"),
            "groupId": item.get("groupId"),
            "groupName": item.get("groupName"),
            "outcome": item.get("outcome"),
            "ipAddress": item.get("ipAddress"),
            "metadata": item.get("metadata") or {},
        }
        for item in items
    ]

    return {
        "logs": logs,
        "nextCursor": next_cursor,
    }


@router.get("/agreement-acceptances")
async def list_agreement_acceptances(
    request: Request,
    ticketId: Optional[str] = Query(None),
    userEmail: Optional[str] = Query(None),
    limit: Optional[int] = Query(50),
    nextCursor: Optional[str] = Query(None),
    agreementType: Optional[str] = Query("eval"),
):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    # Any admin role (super_admin/group_admin/read_only_admin) can view - matches
    # existing "Audit Logs" admin nav access, no separate compliance role.
    await get_admin_context(request)

    normalized_type = (agreementType or "eval").strip().lower()
    if normalized_type not in ("eval", "training"):
        raise HTTPException(status_code=400, detail="agreementType must be 'eval' or 'training'")

    next_key: Optional[Dict[str, Any]] = None
    if nextCursor:
        try:
            decoded = base64.urlsafe_b64decode(nextCursor.encode("utf-8")).decode("utf-8")
            parsed = json.loads(decoded)
            if isinstance(parsed, dict):
                next_key = parsed
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid nextCursor")

    limit = min(max(limit or 50, 1), 200)
    from services.agreement_acceptance_audit_service import (
        get_agreement_acceptance_audit_service,
        get_training_nda_audit_service,
    )
    try:
        audit_service = (
            get_training_nda_audit_service()
            if normalized_type == "training"
            else get_agreement_acceptance_audit_service()
        )
    except RuntimeError as exc:
        logger.warning(f"[admin] [list_agreement_acceptances] unavailable agreementType={normalized_type}: {exc}")
        raise HTTPException(status_code=503, detail=str(exc))

    items, last_key = audit_service.list_acceptances(
        limit=limit,
        next_key=next_key,
        ticket_id=ticketId,
        user_email=userEmail,
    )

    next_cursor = None
    if last_key:
        serialized = json.dumps(last_key).encode("utf-8")
        next_cursor = base64.urlsafe_b64encode(serialized).decode("utf-8")

    acceptances = [
        {
            "acceptanceId": item.get("acceptanceId"),
            "ticketId": item.get("ticketId"),
            "userEmail": item.get("userEmail"),
            "agreementVersion": item.get("agreementVersion"),
            "createdAt": item.get("createdAt"),
        }
        for item in items
    ]

    # Only computed on the first page of a search - the frontend carries it
    # forward across "Load More" clicks instead of re-counting every time.
    total = None
    if not nextCursor:
        total = audit_service.count_acceptances(
            ticket_id=ticketId,
            user_email=userEmail,
        )

    return {
        "acceptances": acceptances,
        "nextCursor": next_cursor,
        "total": total,
    }


@router.post("/users-search")
async def search_users(request: Request, body: UsersSearchRequest):
    """
    Get all users from external Entra ID (admin only).
    Optionally filter by a search query matching displayName or mail.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        logger.info(f"Admin {admin_ctx['mail']} fetching users list from external Entra ID")

        allowed_domains: Optional[List[str]] = None
        group_id = (body.groupId or "").strip()

        if admin_ctx["role"] != "super_admin" and not group_id:
            raise HTTPException(status_code=400, detail="groupId is required for group-admin user search")

        if group_id:
            if not can_manage_group(admin_ctx, group_id) and not can_view_group(admin_ctx, group_id):
                raise HTTPException(status_code=403, detail="Access denied for this group")

            if not _is_domain_policy_exempt_group(group_id):
                allowed_domains = _get_effective_allowed_domains_for_actor(group_id, admin_ctx)
                if not allowed_domains:
                    return {
                        "users": [],
                        "allowedDomains": [],
                        "domainPolicyConfigured": False,
                        "message": "No allowed domains configured for this group. Configure group allowed domains before adding users.",
                    }

        token = await external_graph_client.get_app_token()

        params = {
            "$select": "id,displayName,mail,userPrincipalName,otherMails,identities,userType",
            "$top": "100",
            "$orderby": "displayName",
        }
        if body.query and body.query.strip():
            q = body.query.strip().replace("'", "''")  # escape single quotes
            filter_clauses = [
                f"startswith(displayName,'{q}')",
                f"startswith(mail,'{q}')",
                f"startswith(userPrincipalName,'{q}')",
                f"otherMails/any(x:startswith(x,'{q}'))",
            ]
            # Guest users invited via email-OTP/social login often have no `mail`
            # attribute populated; their email only lives in identities[].issuerAssignedId.
            # Exact match only (Graph doesn't support startswith inside identities/any filters).
            if "@" in q:
                filter_clauses.append(f"identities/any(x:x/issuerAssignedId eq '{q}')")
            params["$filter"] = " or ".join(filter_clauses)

        all_users = []
        next_link = None
        page_count = 0
        # Safety limit to avoid infinite loops. When a search query is present, Graph
        # does the filtering server-side so this is rarely hit. Without a query, the
        # full directory is enumerated (ordered by displayName); keep this generous so
        # users alphabetically late (e.g. "uriyam...") aren't silently truncated out.
        max_pages = 200

        async with httpx.AsyncClient(timeout=20.0) as client:
            while page_count < max_pages:
                page_count += 1
                url = next_link if next_link else f"{external_graph_client.base_url}/users"

                response = await client.get(
                    url,
                    params=params if not next_link else {},
                    headers={
                        "Authorization": f"Bearer {token}",
                        "ConsistencyLevel": "eventual",
                    },
                )

                if response.status_code != 200:
                    logger.error(f"Failed to get users: {response.text}")
                    raise HTTPException(status_code=500, detail="Failed to fetch users")

                data = response.json()
                page_users = []
                for u in data.get("value", []):
                    resolved_email = _resolve_graph_user_email(u)
                    if not resolved_email:
                        continue
                    page_users.append(
                        {
                            "id": u.get("id"),
                            "displayName": u.get("displayName") or "",
                            "mail": resolved_email,
                            "userType": u.get("userType") or "Member",
                        }
                    )
                all_users.extend(page_users)

                next_link = data.get("@odata.nextLink")
                if not next_link:
                    break

            users = all_users

            if allowed_domains is not None:
                allowed_domain_set = set(allowed_domains)
                users = [
                    user
                    for user in users
                    if _extract_email_domain(user.get("mail", "")) in allowed_domain_set
                ]

            logger.info(f"Fetched {len(all_users)} total users ({page_count} pages), returned {len(users)} to admin {admin_ctx['mail']}")
            return {
                "users": users,
                "allowedDomains": allowed_domains,
                "domainPolicyConfigured": allowed_domains is not None,
            }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching users: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch users")


@router.post("/group-member-counts")
async def get_group_member_counts(request: Request, body: GroupMemberCountsRequest):
    """
    Return member counts for a list of group IDs (admin only).
    Returns { counts: { groupId: count } } so the UI can display counts
    without blocking on the full groups fetch.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        allowed_group_ids = body.groupIds
        if admin_ctx["role"] not in {"super_admin", "read_only_admin"}:
            managed = set(admin_ctx.get("managedGroupIds", []))
            disallowed = [gid for gid in body.groupIds if gid not in managed]
            if disallowed:
                raise HTTPException(status_code=403, detail="Access denied for one or more groups")
            allowed_group_ids = [gid for gid in body.groupIds if gid in managed]

        logger.info(f"Admin {admin_ctx['mail']} fetching member counts for {len(allowed_group_ids)} groups")

        token = await external_graph_client.get_app_token()
        counts: Dict[str, int] = {}

        async def fetch_count(group_id: str) -> tuple:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    response = await client.get(
                        f"{external_graph_client.base_url}/groups/{group_id}/members/$count",
                        headers={
                            "Authorization": f"Bearer {token}",
                            "ConsistencyLevel": "eventual",
                        },
                    )
                    if response.status_code == 200:
                        return group_id, int(response.text)
            except Exception:
                pass
            return group_id, 0

        results = await asyncio.gather(*[fetch_count(gid) for gid in allowed_group_ids])
        counts = {gid: count for gid, count in results}

        return {"counts": counts}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching group member counts: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch member counts")


@router.post("/groups")
async def get_groups(request: Request, body: AdminGroupsRequest):
    """
    Get partner groups from DynamoDB for Admin Panel list (admin only).

    Clicking a group still uses Graph API in /group-members to fetch live Entra members.
    """
    client_ip = get_client_ip(request)
    
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify admin access
        admin_ctx = await get_admin_context(request, body.idToken)
        logger.info(f"Admin {admin_ctx['mail']} fetching groups list from DynamoDB")

        repo = get_partner_groups_repo()
        managed_group_ids: Optional[set[str]] = None
        if admin_ctx["role"] not in {"super_admin", "read_only_admin"}:
            managed_group_ids = set(admin_ctx.get("managedGroupIds", []))

        # Keep one configured Entra group visible in the Admin panel by syncing it into Dynamo.
        try:
            await _ensure_special_group_in_admin_panel_list(admin_ctx)
        except Exception as exc:
            logger.warning(f"Unable to ensure special Admin panel group in Dynamo: {exc}")

        query = (body.query or "").strip().lower()
        if query:
            groups = repo.search_groups(query=query, allowed_group_ids=managed_group_ids)
            return {
                "groups": groups,
                "nextCursor": None,
            }

        next_key: Optional[Dict[str, Any]] = None
        if body.nextCursor:
            try:
                decoded = base64.urlsafe_b64decode(body.nextCursor.encode("utf-8")).decode("utf-8")
                parsed = json.loads(decoded)
                if isinstance(parsed, dict):
                    next_key = parsed
            except Exception:
                raise HTTPException(status_code=400, detail="Invalid nextCursor")

        groups, last_key = repo.list_groups_page(
            limit=body.limit or 100,
            next_key=next_key,
            allowed_group_ids=managed_group_ids,
        )

        next_cursor = None
        if last_key:
            serialized = json.dumps(last_key).encode("utf-8")
            next_cursor = base64.urlsafe_b64encode(serialized).decode("utf-8")

        return {
            "groups": groups,
            "nextCursor": next_cursor,
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching groups: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch groups")

@router.post("/group-members")
async def get_group_members(request: Request, body: AdminGroupMembersRequest):
    """
    Get members of a specific group from external Entra ID (admin only)
    """
    client_ip = get_client_ip(request)
    
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify admin access
        admin_ctx = await get_admin_context(request, body.idToken)
        if not can_view_group(admin_ctx, body.groupId):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        logger.info(f"Admin {admin_ctx['mail']} fetching members for group {body.groupId}")
        
        token = await external_graph_client.get_app_token()

        member_fields = "id,displayName,mail,userPrincipalName,otherMails,identities,userType"
        registration_status_attribute = external_extension_attribute("RegistrationStatus")
        if registration_status_attribute:
            member_fields += f",{registration_status_attribute}"

        all_members: List[Dict[str, Any]] = []
        next_link: Optional[str] = None
        page_count = 0
        max_pages = 200  # Safety guard against infinite paging loops

        async with httpx.AsyncClient(timeout=20.0) as client:
            while page_count < max_pages:
                page_count += 1
                url = next_link if next_link else f"{external_graph_client.base_url}/groups/{body.groupId}/members"
                response = await client.get(
                    url,
                    params=(
                        {
                            "$select": member_fields,
                            "$top": "999",
                        }
                        if not next_link
                        else {}
                    ),
                    headers={"Authorization": f"Bearer {token}"},
                )

                if response.status_code != 200:
                    logger.error(f"Failed to get group members: {response.text}")
                    raise HTTPException(status_code=500, detail="Failed to fetch members")

                data = response.json()
                all_members.extend(data.get("value", []))
                next_link = data.get("@odata.nextLink")
                if not next_link:
                    break

        # De-duplicate by id in case Graph returns overlapping pages.
        unique_members: Dict[str, Dict[str, Any]] = {}
        for member in all_members:
            member_id = member.get("id")
            if member_id:
                unique_members[member_id] = member

        members = [
            {
                "id": member.get("id"),
                "displayName": member.get("displayName") or "",
                "mail": _resolve_graph_user_email(member),
                "userType": member.get("userType") or "Member",
                # "pending" / "completed" for users invited via Create Customer; None otherwise
                "registrationStatus": (
                    member.get(registration_status_attribute) if registration_status_attribute else None
                ),
            }
            for member in unique_members.values()
        ]

        logger.info(
            f"Fetched {len(members)} members for group {body.groupId} across {page_count} page(s)"
        )
        return {
            "members": members
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching group members: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch members")

@router.post("/create-group")
async def create_group(request: Request, body: CreateGroupRequest):
    """
    Create a new group in external Entra ID (admin only)
    """
    client_ip = get_client_ip(request)

    if not rate_limit(
        _scoped_rate_limit_identifier(client_ip, "admin:create-group"),
        max_requests=10,
        window_minutes=15,
    ):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify admin access
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx["role"] != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can create groups")

        normalized_logo_id = _normalize_group_identifier(body.logoId)
        normalized_site_id = _normalize_group_identifier(body.siteId)
        logo_name = (body.logoName or "").strip()
        site_name = (body.siteName or "").strip()
        allowed_domains = _normalize_available_domains(body.allowedDomains)

        if not normalized_logo_id:
            raise HTTPException(status_code=400, detail="logoId is required")
        if not normalized_site_id:
            raise HTTPException(status_code=400, detail="siteId is required")
        if not logo_name:
            raise HTTPException(status_code=400, detail="logoName is required")
        if not site_name:
            raise HTTPException(status_code=400, detail="siteName is required")
        if not allowed_domains:
            raise HTTPException(status_code=400, detail="At least one allowed domain is required")

        existing_site_group = get_partner_groups_repo().get_group_by_site_id(normalized_site_id)
        if existing_site_group:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"siteId '{normalized_site_id}' is already assigned to "
                    f"group '{existing_site_group.get('displayName') or existing_site_group.get('id')}'"
                ),
            )

        display_name = _build_partner_group_display_name(normalized_logo_id, normalized_site_id, body.groupType)
        provided_display_name = (body.displayName or "").strip()
        if provided_display_name and provided_display_name != display_name:
            raise HTTPException(
                status_code=400,
                detail=f"displayName must match generated format: {display_name}",
            )

        logger.info(f"Admin {admin_ctx['mail']} creating group: {display_name}")

        description = _build_group_description(logo_name, site_name, body.description)
        group_payload = {
            "displayName": display_name,
            "mailNickname": re.sub(r"[^a-z0-9]", "", display_name.lower())[:64],
            "mailEnabled": False,
            "securityEnabled": True
        }

        if description:
            group_payload["description"] = description
        
        token = await external_graph_client.get_app_token()
        
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                f"{external_graph_client.base_url}/groups",
                json=group_payload,
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code not in [200, 201]:
                logger.error(f"Failed to create group: {response.text}")
                raise HTTPException(
                    status_code=response.status_code,
                    detail=f"Failed to create group: {response.status_code}"
                )
            
            group = response.json()
            logger.info(f"✅ Group created: {display_name} (ID: {group['id']})")

            warnings: List[str] = []
            try:
                get_partner_groups_repo().upsert_group(
                    group,
                    metadata={
                        "logoId": normalized_logo_id,
                        "siteId": normalized_site_id,
                        "logoName": logo_name,
                        "siteName": site_name,
                        "allowedDomains": allowed_domains,
                    },
                )
            except Exception as sync_err:
                ddb_sync_warning = f"Group created but failed to sync to partner groups table: {sync_err}"
                warnings.append(ddb_sync_warning)
                logger.error(ddb_sync_warning)

            return {
                "group": group,
                "message": f"Group '{display_name}' created successfully",
                "warnings": warnings,
                "metadata": {
                    "logoId": normalized_logo_id,
                    "siteId": normalized_site_id,
                    "logoName": logo_name,
                    "siteName": site_name,
                    "allowedDomains": allowed_domains,
                },
            }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating group: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to create group")


@router.post("/delete-group")
async def delete_group(request: Request, body: DeleteGroupRequest):
    """Delete a group in external Entra ID and remove related DynamoDB records."""
    client_ip = get_client_ip(request)

    if not rate_limit(
        _scoped_rate_limit_identifier(client_ip, "admin:delete-group"),
        max_requests=10,
        window_minutes=15,
    ):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx["role"] != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can delete groups")

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")

        logger.info(f"Admin {admin_ctx['mail']} deleting group {group_id}")

        token = await external_graph_client.get_app_token()
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.delete(
                f"{external_graph_client.base_url}/groups/{group_id}",
                headers={"Authorization": f"Bearer {token}"}
            )

        if response.status_code not in [200, 202, 204]:
            logger.error(f"Failed to delete group {group_id}: {response.text}")
            raise HTTPException(status_code=response.status_code, detail="Failed to delete group from Entra ID")

        deleted_assignments = get_admin_assignments_repo().delete_group_assignments(group_id)
        deleted_requests = get_group_membership_requests_repo().delete_requests_for_group(group_id)
        try:
            get_partner_groups_repo().delete_group(group_id)
        except Exception as sync_err:
            logger.error(f"Group {group_id} deleted in Entra but failed to delete from partner groups table: {sync_err}")

        logger.info(
            f"✅ Group {group_id} deleted. Removed {deleted_assignments} assignment(s) and {deleted_requests} request(s)"
        )

        return {
            "message": "Group deleted successfully",
            "groupId": group_id,
            "deletedAssignments": deleted_assignments,
            "deletedRequests": deleted_requests,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting group: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to delete group")

@router.post("/add-user-to-group")
async def add_user_to_group(request: Request, body: AddUserToGroupRequest):
    """
    Add a user to a group in external Entra ID (admin only)
    """
    client_ip = get_client_ip(request)
    
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify admin access
        admin_ctx = await get_admin_context(request, body.idToken)
        if not can_manage_group(admin_ctx, body.groupId):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        _assert_domain_policy_allows_target_user(body.groupId, admin_ctx, body.userEmail)

        logger.info(f"Admin {admin_ctx['mail']} adding {body.userEmail} to group {body.groupId}")
        
        # Validate email
        if not is_valid_email(body.userEmail):
            raise HTTPException(status_code=400, detail="Invalid email address")
        
        # Search for the user in external Entra ID
        target_user = await external_graph_client.search_user(body.userEmail)
        if not target_user:
            raise HTTPException(status_code=404, detail=f"User not found: {body.userEmail}")
        
        user_id = target_user["id"]
        
        # Check if user is already in group
        already_in_group = await external_graph_client.check_user_in_group(user_id, body.groupId)
        if already_in_group:
            raise HTTPException(status_code=400, detail="User is already a member of this group")
        
        # Add user to group
        success = await external_graph_client.add_user_to_group(user_id, body.groupId)
        
        if not success:
            raise HTTPException(status_code=500, detail="Failed to add user to group")

        try:
            sync_result = await _apply_site_group_user_sync(
                user_id=user_id,
                user_email=body.userEmail,
                group_id=body.groupId,
                known_user=target_user,
            )
        except Exception as sync_exc:
            # Membership already changed; still audit it if downstream sync fails.
            logger.warning(f"Site-group sync failed for {body.userEmail}: {sync_exc}")
            sync_result = {"applied": False, "status": "error", "error": str(sync_exc)}
        
        logger.info(f"✅ User {body.userEmail} added to group {body.groupId}")

        await _log_admin_membership_activity(
            action="add_user",
            actor_email=admin_ctx["mail"],
            actor_name=admin_ctx.get("displayName"),
            target_email=_resolve_graph_user_email(target_user),
            target_name=target_user.get("displayName"),
            group_id=body.groupId,
            ip_address=client_ip,
            metadata={
                "source": "direct_admin_action",
                "postAddSync": sync_result,
            },
        )
        
        return {
            "message": f"User {body.userEmail} added to group successfully",
            "postAddSync": sync_result,
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error adding user to group: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to add user to group")

@router.post("/remove-user-from-group")
async def remove_user_from_group(request: Request, body: RemoveUserFromGroupRequest):
    """
    Remove a user from a group in external Entra ID (admin only)
    """
    client_ip = get_client_ip(request)
    
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify admin access
        admin_ctx = await get_admin_context(request, body.idToken)
        if not can_manage_group(admin_ctx, body.groupId):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        logger.info(f"Admin {admin_ctx['mail']} removing {body.userId} from group {body.groupId}")

        target_user = await _get_user_details_by_id(body.userId)
        target_user_email = _resolve_graph_user_email(target_user or {}) if target_user else ""
        target_user_name = target_user.get("displayName") if target_user else None
        
        token = await external_graph_client.get_app_token()
        
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.delete(
                f"{external_graph_client.base_url}/groups/{body.groupId}/members/{body.userId}/$ref",
                headers={"Authorization": f"Bearer {token}"}
            )
            
            if response.status_code not in [200, 204]:
                logger.error(f"Failed to remove user from group: {response.text}")
                raise HTTPException(status_code=500, detail="Failed to remove user from group")
            
            logger.info(f"✅ User {body.userId} removed from group {body.groupId}")

            post_remove_sync: Dict[str, Any] = {
                "applied": False,
                "status": "not_run",
            }
            if target_user_email:
                try:
                    post_remove_sync = await _apply_jsm_partner_group_membership_sync(
                        group_id=body.groupId,
                        user_email=target_user_email,
                        action="remove",
                    )
                except Exception as sync_exc:
                    logger.warning(f"JSM remove sync failed for {target_user_email}: {sync_exc}")
                    post_remove_sync = {
                        "applied": False,
                        "status": "error",
                        "error": str(sync_exc),
                    }

            await _log_admin_membership_activity(
                action="remove_user",
                actor_email=admin_ctx["mail"],
                actor_name=admin_ctx.get("displayName"),
                target_email=target_user_email,
                target_name=target_user_name,
                group_id=body.groupId,
                ip_address=client_ip,
                metadata={
                    "source": "direct_admin_action",
                    "targetUserId": body.userId,
                    "postRemoveSync": post_remove_sync,
                },
            )
            
            return {
                "message": "User removed from group successfully",
                "postRemoveSync": post_remove_sync,
            }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error removing user from group: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to remove user from group")


@router.post("/invite-user")
async def invite_user(request: Request, body: InviteUserRequest):
    """
    Invite an external user to Entra ID (super admin only).
    Optionally add the newly created user to a group immediately.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can invite new users")

        if not is_valid_email(body.email):
            raise HTTPException(status_code=400, detail="Invalid email address")

        display_name = body.displayName.strip()
        if not display_name:
            raise HTTPException(status_code=400, detail="Display name is required")

        logger.info(f"Admin {admin_ctx['mail']} inviting user {body.email} ({display_name})")

        # Check if user already exists in external Entra ID
        existing_user = await external_graph_client.search_user(body.email)
        if existing_user:
            # User exists — optionally still add to group
            user_id = existing_user["id"]
            logger.info(f"User {body.email} already exists in Entra ID with id {user_id}")
            result = {"created": False, "message": f"User {body.email} already exists in Entra ID", "userId": user_id}
        else:
            # Invite new user
            invited = await external_graph_client.invite_user(body.email, display_name)
            user_id = invited.get("id")
            logger.info(f"✅ Invited user {body.email} to Entra ID, userId={user_id}")
            result = {"created": True, "message": f"Invitation sent to {body.email}", "userId": user_id}

        # Optionally add to group
        group_result = None
        if body.groupId and user_id:
            if not can_manage_group(admin_ctx, body.groupId):
                raise HTTPException(status_code=403, detail="Access denied for the specified group")

            _assert_domain_policy_allows_target_user(body.groupId, admin_ctx, body.email)

            already_in_group = await external_graph_client.check_user_in_group(user_id, body.groupId)
            if already_in_group:
                group_result = {"success": False, "reason": "User is already a member of this group"}
            else:
                success = await external_graph_client.add_user_to_group(user_id, body.groupId)
                group_result = {"success": success, "groupId": body.groupId}
                if success:
                    logger.info(f"✅ Added invited user {body.email} to group {body.groupId}")
                    try:
                        sync_result = await _apply_site_group_user_sync(
                            user_id=user_id,
                            user_email=body.email,
                            group_id=body.groupId,
                            known_user=existing_user if existing_user else None,
                        )
                        group_result["postAddSync"] = sync_result
                    except Exception as exc:
                        logger.warning(f"Site-group sync failed for invited user {body.email}: {exc}")
                        group_result["postAddSync"] = {
                            "applied": False,
                            "error": str(exc),
                        }

        return {**result, "groupResult": group_result}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error inviting user: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to invite user")


@router.post("/create-customer-local-account")
async def create_customer_local_account(request: Request, body: CreateCustomerLocalAccountRequest):
    """
    Create (or reuse) a local account in external Entra ID for customer onboarding.
    Optionally add the user to a site group and apply the same post-add sync as direct add-member flow.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:create-customer-local-account")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can create customer local accounts")

        first_name = (body.firstName or "").strip()
        last_name = (body.lastName or "").strip()
        email = _normalize_email(body.email or "")
        job_title = (body.jobTitle or "").strip() or None
        group_id = (body.groupId or "").strip() or None
        issuer = (settings.EXTERNAL_LOCAL_ACCOUNT_ISSUER or "starlingext.onmicrosoft.com").strip()

        if not is_valid_email(email):
            raise HTTPException(status_code=400, detail="Invalid email address")

        if group_id:
            if not can_manage_group(admin_ctx, group_id):
                raise HTTPException(status_code=403, detail="Access denied for the specified group")
            _assert_domain_policy_allows_target_user(group_id, admin_ctx, email)

        # Only set companyName when a siteId can be derived from the selected site group.
        # Do not default customer accounts to MYORG.
        create_company_name: Optional[str] = None
        selected_group_name: Optional[str] = None
        if group_id:
            selected_group_name = await _get_group_display_name(group_id)
            selected_site_id = _extract_site_id_from_group_name(selected_group_name or "")
            if selected_site_id:
                create_company_name = selected_site_id

        # GlobalFoundries users consistently get "MYORG" for Company Name, regardless
        # of site-derived naming above.
        if _extract_email_domain(email) == "globalfoundries.com":
            create_company_name = "MYORG"

        # Names are optional: the user completes them during first-login registration.
        display_name = f"{first_name} {last_name}".strip() or email.split("@")[0]
        logger.info(
            f"Admin {admin_ctx['mail']} creating local customer account for {email}; groupId={group_id or 'none'}"
        )

        target_user = await external_graph_client.search_user(email)
        if not target_user:
            target_user = await external_graph_client.search_user_by_identity_email(email, issuer=issuer)

        created = False
        if not target_user:
            target_user = await external_graph_client.create_local_account_user(
                email=email,
                display_name=display_name,
                given_name=first_name or None,
                surname=last_name or None,
                job_title=job_title,
                issuer=issuer,
                company_name=create_company_name,
                street_address=body.streetAddress,
                city=body.city,
                state=body.state,
                postal_code=body.postalCode,
                extra_attributes=invited_user_attributes(created_by=admin_ctx.get("mail") or ""),
            )
            created = True

        user_id = str((target_user or {}).get("id") or "")
        if not user_id:
            raise HTTPException(status_code=500, detail="Unable to resolve Entra user id for the customer account")

        # Only newly created accounts get an invitation; existing users already have credentials.
        invitation_result: Optional[Dict[str, Any]] = None

        async def _send_invitation_once() -> Optional[Dict[str, Any]]:
            nonlocal invitation_result
            if created and invitation_result is None:
                invitation_result = await send_customer_invitation(
                    user_id=user_id,
                    email=email,
                    display_name=display_name,
                    site_name=selected_group_name,
                )
            return invitation_result

        group_result: Optional[Dict[str, Any]] = None
        if group_id:
            already_in_group = await external_graph_client.check_user_in_group(user_id, group_id)
            if already_in_group:
                group_result = {
                    "success": False,
                    "groupId": group_id,
                    "reason": "User is already a member of this group",
                }
            else:
                added = await external_graph_client.add_user_to_group(user_id, group_id)
                if not added:
                    raise HTTPException(status_code=500, detail="Failed to add customer to selected group")

                asyncio.create_task(
                    _run_site_group_user_sync_background(
                        user_id=user_id,
                        user_email=email,
                        group_id=group_id,
                        known_user=target_user if isinstance(target_user, dict) else None,
                    )
                )

                queued_sync_result = {
                    "applied": False,
                    "status": "queued",
                }
                group_result = {
                    "success": True,
                    "groupId": group_id,
                    "postAddSync": queued_sync_result,
                }

                sent_invitation = await _send_invitation_once()

                await _log_admin_membership_activity(
                    action="add_user",
                    actor_email=admin_ctx["mail"],
                    actor_name=admin_ctx.get("displayName"),
                    target_email=_resolve_graph_user_email(target_user if isinstance(target_user, dict) else {}),
                    target_name=(target_user or {}).get("displayName") if isinstance(target_user, dict) else display_name,
                    group_id=group_id,
                    ip_address=client_ip,
                    metadata={
                        "source": "create_customer_local_account",
                        "postAddSync": queued_sync_result,
                        "invitationSent": bool(sent_invitation and sent_invitation.get("sent")),
                    },
                )

        invitation_result = await _send_invitation_once()

        message = (
            f"Customer local account created for {email}"
            if created
            else f"Customer local account already exists for {email}"
        )
        if group_result and group_result.get("success"):
            message += " and added to selected group"
        if invitation_result:
            message += (
                ". Invitation email sent"
                if invitation_result.get("sent")
                else ". Invitation email could not be sent"
            )

        return {
            "message": message,
            "created": created,
            "userId": user_id,
            "userEmail": email,
            "displayName": (target_user or {}).get("displayName") if isinstance(target_user, dict) else display_name,
            "groupResult": group_result,
            "invitation": invitation_result,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating customer local account: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to create customer local account")


@router.post("/resend-customer-invitation")
async def resend_customer_invitation_route(request: Request, body: ResendCustomerInvitationRequest):
    """
    Resend the invitation email to a customer whose registration is still pending (super admin only).
    Resets the user's random password, so earlier invitation links stop working.
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:resend-customer-invitation")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can resend customer invitations")

        user_id = body.userId.strip()
        group_id = body.groupId.strip()
        if not user_id or not group_id:
            raise HTTPException(status_code=400, detail="userId and groupId are required")

        # Protects the customer's inbox regardless of which admin or IP resends
        if not rate_limit(f"admin:resend-customer-invitation:user:{user_id}", max_requests=5, window_minutes=60):
            raise HTTPException(
                status_code=429,
                detail="Too many invitations sent to this user. Please try again later.",
            )

        site_name = await _get_group_display_name(group_id)
        try:
            result = await resend_customer_invitation(user_id=user_id, site_name=site_name)
        except UserNotFound:
            raise HTTPException(status_code=404, detail="User not found")
        except InvitationNotPending:
            raise HTTPException(status_code=409, detail="This user has no pending registration")
        except RuntimeError as e:
            logger.error(f"Resend invitation not configured: {e}")
            raise HTTPException(status_code=500, detail="Invitations are not configured")
        except GraphRequestError as e:
            logger.error(f"Graph rejected invitation resend for {user_id} (status {e.status_code})")
            raise HTTPException(status_code=502, detail="Unable to reset the invitation. Please try again later.")

        logger.info(f"Admin {admin_ctx['mail']} resent invitation to {result['email']} (sent={result.get('sent')})")
        await _log_admin_membership_activity(
            action="resend_invitation",
            actor_email=admin_ctx["mail"],
            actor_name=admin_ctx.get("displayName"),
            target_email=result["email"],
            target_name=None,
            group_id=group_id,
            ip_address=client_ip,
            metadata={"invitationSent": bool(result.get("sent"))},
        )

        if not result.get("sent"):
            # Earlier links are already invalid at this point; the admin can retry.
            raise HTTPException(status_code=502, detail="Invitation email could not be sent. Please try again.")

        return {
            "message": f"Invitation email resent to {result['email']}",
            "userId": user_id,
            "userEmail": result["email"],
            "invitation": {k: result[k] for k in ("sent", "invitationId", "expiresAt")},
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error resending customer invitation: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to resend invitation")


@router.post("/assign-group-to-applications")
async def assign_group_to_applications(request: Request, body: AssignGroupToApplicationsRequest):
    """
    Assign a group to one or more predefined enterprise applications (super admin only).
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:assign-group-to-applications")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can assign groups to enterprise applications")

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")

        target_map = _enterprise_app_targets()
        apps = target_map.get(body.target, [])
        if not apps:
            raise HTTPException(status_code=400, detail="Invalid application target")

        missing_config = [item["label"] for item in apps if not (item.get("servicePrincipalId") or "").strip()]
        if missing_config:
            raise HTTPException(
                status_code=500,
                detail=f"Missing service principal configuration for: {', '.join(missing_config)}",
            )

        # Validate group exists and is manageable by this admin context.
        if not can_manage_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        logger.info(f"Admin {admin_ctx['mail']} assigning group {group_id} to app target {body.target}")

        results = []
        for app in apps:
            assignment = await _assign_group_to_enterprise_app(
                group_id=group_id,
                service_principal_id=(app.get("servicePrincipalId") or "").strip(),
                label=app["label"],
            )
            results.append(assignment)

        assigned_count = len([item for item in results if item.get("status") == "assigned"])
        already_count = len([item for item in results if item.get("status") == "already_assigned"])

        return {
            "groupId": group_id,
            "target": body.target,
            "results": results,
            "message": f"Assignment complete: {assigned_count} new, {already_count} already assigned",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error assigning group to enterprise apps: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to assign group to enterprise applications")


@router.post("/remove-group-from-applications")
async def remove_group_from_applications(request: Request, body: AssignGroupToApplicationsRequest):
    """
    Remove a group from one or more predefined enterprise applications (super admin only).
    """
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:remove-group-from-applications")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can remove groups from enterprise applications")

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")

        target_map = _enterprise_app_targets()
        apps = target_map.get(body.target, [])
        if not apps:
            raise HTTPException(status_code=400, detail="Invalid application target")

        missing_config = [item["label"] for item in apps if not (item.get("servicePrincipalId") or "").strip()]
        if missing_config:
            raise HTTPException(
                status_code=500,
                detail=f"Missing service principal configuration for: {', '.join(missing_config)}",
            )

        if not can_manage_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        logger.info(f"Admin {admin_ctx['mail']} removing group {group_id} from app target {body.target}")

        results = []
        for app in apps:
            removal = await _remove_group_from_enterprise_app(
                group_id=group_id,
                service_principal_id=(app.get("servicePrincipalId") or "").strip(),
                label=app["label"],
            )
            results.append(removal)

        removed_count = len([item for item in results if item.get("status") == "removed"])
        not_assigned_count = len([item for item in results if item.get("status") == "not_assigned"])

        return {
            "groupId": group_id,
            "target": body.target,
            "results": results,
            "message": f"Removal complete: {removed_count} removed, {not_assigned_count} not assigned",
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error removing group from enterprise apps: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to remove group from enterprise applications")


@router.post("/group-application-status")
async def group_application_status(request: Request, body: GroupApplicationStatusRequest):
    """
    Return assignment status of predefined enterprise app bundles for a group (super admin and read-only admin only).
    """
    client_ip = get_client_ip(request)

    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") not in {"super_admin" , "read_only_admin"}:
            raise HTTPException(status_code=403, detail="Only super admins and read-only admins can view application assignment status")

        group_id = (body.groupId or "").strip()
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")
        if not can_view_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        assigned_resource_ids = set(await _get_group_app_assignment_resource_ids(group_id))
        targets = _enterprise_app_targets()

        status_by_target: Dict[str, Any] = {}
        for target_key, apps in targets.items():
            app_items = []
            assigned_count = 0
            configured_count = 0
            for app in apps:
                sp_id = str(app.get("servicePrincipalId") or "").strip()
                is_configured = bool(sp_id)
                is_assigned = is_configured and sp_id.lower() in assigned_resource_ids
                if is_configured:
                    configured_count += 1
                if is_assigned:
                    assigned_count += 1
                app_items.append(
                    {
                        "label": app.get("label"),
                        "servicePrincipalId": sp_id,
                        "configured": is_configured,
                        "assigned": is_assigned,
                    }
                )

            status_by_target[target_key] = {
                "applications": app_items,
                "total": len(app_items),
                "configured": configured_count,
                "assigned": assigned_count,
                "fullyAssigned": assigned_count == len(app_items) and configured_count == len(app_items),
            }

        return {
            "groupId": group_id,
            "statusByTarget": status_by_target,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching group application status: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch group application status")


@router.post("/fno-site-account-status")
async def fno_site_account_status(request: Request, body: FnoSiteAccountStatusRequest):
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:fno-site-account-status")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") not in {"super_admin", "read_only_admin"}:
            raise HTTPException(status_code=403, detail="Only super admins and read-only admins can check FNO account status")

        group_id = _normalize_nonempty(body.groupId)
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")
        if not can_view_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        payload = _resolve_fno_group_account_payload(group_id)
        logo_id = payload.get("logoId") or ""
        site_id = payload.get("siteId") or ""

        if not logo_id or not site_id:
            return {
                "groupId": group_id,
                "logoId": logo_id,
                "siteId": site_id,
                "logoName": payload.get("logoName") or "",
                "siteName": payload.get("siteName") or "",
                "logoAccountExists": False,
                "siteAccountExists": False,
                "canCreateSiteAccount": False,
                "message": "Group metadata is missing logoId/siteId",
            }

        logo_exists = await _fno_account_exists(logo_id)
        site_exists = await _fno_account_exists(site_id)

        return {
            "groupId": group_id,
            "logoId": logo_id,
            "siteId": site_id,
            "logoName": payload.get("logoName") or "",
            "siteName": payload.get("siteName") or "",
            "logoAccountExists": logo_exists,
            "siteAccountExists": site_exists,
            "canCreateSiteAccount": not site_exists,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error checking FNO site-account status: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to check FNO site-account status")


@router.post("/fno-site-account-create")
async def fno_create_site_account(request: Request, body: FnoCreateSiteAccountRequest):
    client_ip = get_client_ip(request)

    if not rate_limit(_scoped_rate_limit_identifier(client_ip, "admin:fno-site-account-create")):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can create FNO site accounts")

        group_id = _normalize_nonempty(body.groupId)
        if not group_id:
            raise HTTPException(status_code=400, detail="groupId is required")
        if not can_manage_group(admin_ctx, group_id):
            raise HTTPException(status_code=403, detail="Access denied for this group")

        payload = _resolve_fno_group_account_payload(group_id)
        logo_id = payload.get("logoId") or ""
        site_id = payload.get("siteId") or ""
        logo_name = payload.get("logoName") or logo_id
        site_name = payload.get("siteName") or site_id

        if not logo_id or not site_id:
            raise HTTPException(status_code=400, detail="Group metadata must include logoId and siteId")

        logo_exists = await _fno_account_exists(logo_id)
        logo_creation: Dict[str, Any] = {"created": False, "status": "already_exists"}
        if not logo_exists:
            logo_creation = await _fno_create_account(
                account_id=logo_id,
                name=logo_name,
                description=f"Auto-created parent logo account from Admin Panel group {payload.get('groupDisplayName') or group_id}",
            )
            logo_exists = True

        site_exists = await _fno_account_exists(site_id)
        account_creation: Dict[str, Any] = {"created": False, "status": "already_exists"}
        if not site_exists:
            account_creation = await _fno_create_account(
                account_id=site_id,
                name=site_name,
                description=f"Auto-created from Admin Panel group {payload.get('groupDisplayName') or group_id}",
            )
            site_exists = True

        link_result = await _fno_add_sub_account(parent_account_id=logo_id, sub_account_id=site_id)

        return {
            "groupId": group_id,
            "logoId": logo_id,
            "siteId": site_id,
            "logoName": logo_name,
            "siteName": site_name,
            "logoAccountExists": True,
            "logoAccountCreated": bool(logo_creation.get("created")),
            "logoAccountCreateStatus": logo_creation.get("status"),
            "siteAccountExists": site_exists,
            "siteAccountCreated": bool(account_creation.get("created")),
            "siteAccountCreateStatus": account_creation.get("status"),
            "parentLinkStatus": link_result.get("status"),
            "message": (
                f"FNO site account '{site_id}' is present and linked to parent '{logo_id}'."
                if site_exists
                else f"FNO site account '{site_id}' could not be confirmed."
            ),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating FNO site-account: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to create FNO site-account")


@router.post("/evaluation-agreement/upload")
async def save_evaluation_agreement_upload(
    req_raw: Request,
    file: UploadFile = File(...),
    version: Optional[str] = Form(None),
    idToken: Optional[str] = Form(None),
    _: dict = Depends(require_session),
):
    """
    Upload and parse Microsoft Word (.docx) Software Evaluation Agreement, converting it to HTML
    """
    try:
        # Resolve admin context
        admin_ctx = await get_admin_context(req_raw, idToken)
        if admin_ctx.get("role") != "super_admin":
            raise HTTPException(status_code=403, detail="Only super admins can upload the evaluation agreement")

        filename = file.filename or ""
        if not filename.lower().endswith(".docx"):
            raise HTTPException(
                status_code=400,
                detail="Only Microsoft Word (.docx) files are supported. Please convert your file to .docx before uploading."
            )

        # Read file bytes in memory
        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")

        import io
        import mammoth

        try:
            # mammoth accepts a file-like object containing bytes
            result = mammoth.convert_to_html(io.BytesIO(file_bytes))
            html_content = result.value
            
            # Log any formatting messages/warnings
            if result.messages:
                logger.info(f"Mammoth docx conversion warnings: {result.messages}")
        except Exception as e:
            logger.error(f"Failed to parse docx using mammoth: {e}")
            raise HTTPException(status_code=400, detail="Invalid docx file structure or file is corrupted.")

        # Generate version string: e.g., use passed form parameter, or default to current date
        if version and version.strip():
            version_str = version.strip()
        else:
            from datetime import datetime
            now = datetime.now()
            version_str = f"{now.strftime('%b')} {now.day}, {now.year}"

        from services.evaluation_agreement_repo import get_evaluation_agreement_repo
        repo = get_evaluation_agreement_repo()
        repo.save_agreement(html_content, version_str)

        return {"success": True, "version": version_str}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        logger.error(f"Error processing evaluation agreement upload: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to process and save evaluation agreement upload.")


@router.post("/training-nda/upload")
async def save_training_nda_upload(
    req_raw: Request,
    file: UploadFile = File(...),
    version: Optional[str] = Form(None),
    idToken: Optional[str] = Form(None),
    _: dict = Depends(require_session),
):
    """
    Upload and parse Microsoft Word (.docx) Online Training Non-Disclosure Agreement, converting it to HTML
    """
    try:
        client_ip = get_client_ip(req_raw)
        if not rate_limit(client_ip):
            raise HTTPException(status_code=429, detail="Too many requests")

        admin_ctx = await get_admin_context(req_raw, idToken)
        admin_email = admin_ctx.get("mail") or admin_ctx.get("email")
        if admin_ctx.get("role") != "super_admin":
            logger.warning(
                f"[admin] [save_training_nda_upload] rejected non-super-admin "
                f"email={admin_email} role={admin_ctx.get('role')}"
            )
            raise HTTPException(
                status_code=403,
                detail="Only super admins can upload the Online Training NDA",
            )

        filename = file.filename or ""
        if not filename.lower().endswith(".docx"):
            raise HTTPException(
                status_code=400,
                detail="Only Microsoft Word (.docx) files are supported. Please convert your file to .docx before uploading."
            )

        max_upload_bytes = 10 * 1024 * 1024  # 10 MB
        file_bytes = await file.read(max_upload_bytes + 1)
        if not file_bytes:
            raise HTTPException(status_code=400, detail="The uploaded file is empty.")
        if len(file_bytes) > max_upload_bytes:
            raise HTTPException(
                status_code=413,
                detail="Uploaded NDA document exceeds the 10 MB size limit.",
            )

        import io
        import mammoth

        try:
            result = mammoth.convert_to_html(io.BytesIO(file_bytes))
            html_content = result.value

            if result.messages:
                logger.info(f"Mammoth docx conversion warnings (training NDA): {result.messages}")
        except Exception as e:
            logger.error(f"Failed to parse training NDA docx using mammoth: {e}")
            raise HTTPException(status_code=400, detail="Invalid docx file structure or file is corrupted.")

        if version and version.strip():
            version_str = version.strip()
        else:
            from datetime import datetime
            now = datetime.now()
            version_str = f"{now.strftime('%b')} {now.day}, {now.year}"

        from services.training_nda_repo import NDAVersionExistsError, get_training_nda_repo
        repo = get_training_nda_repo()
        try:
            repo.save_agreement(html_content, version_str)
        except NDAVersionExistsError as conflict_err:
            raise HTTPException(status_code=409, detail=str(conflict_err))
        logger.info(
            f"[admin] [save_training_nda_upload] ✓ uploaded by={admin_email} "
            f"file='{filename}' version='{version_str}'"
        )

        return {"success": True, "version": version_str}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        logger.error(f"Error processing training NDA upload: {e}\n{traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Failed to process and save training NDA upload.")


@router.get("/groups/{group_id}/name")
async def get_group_name_endpoint(group_id: str, _: dict = Depends(require_session)):
    """
    Retrieve the displayName of a Microsoft Entra ID group by its unique Group ID.
    """
    display_name = await _get_group_display_name(group_id)
    if not display_name:
        raise HTTPException(
            status_code=404,
            detail="Group display name could not be resolved or client is not configured"
        )
        
    return {"groupId": group_id, "displayName": display_name}


class SiteNamesBatchRequest(BaseModel):
    siteIds: List[str]


@router.post("/partner-groups/site-names")
async def get_site_names_batch_endpoint(body: SiteNamesBatchRequest, _: dict = Depends(require_session)):
    """
    Retrieve siteName for multiple siteIds using a parallel segmented scan.
    """
    site_names = await get_partner_groups_repo().get_site_names_by_ids(body.siteIds)
    return {"siteNames": site_names}

