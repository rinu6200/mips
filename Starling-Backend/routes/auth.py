"""
Authentication endpoints - access checks and user status
"""

from fastapi import APIRouter, Request, HTTPException, status
from pydantic import BaseModel
from typing import Optional
from utils.token_verification import verify_id_token, extract_user_info
from utils.security import rate_limit, get_client_ip
from utils.graph_client import graph_client
from utils.logger import logger
from config.settings import settings

router = APIRouter()

class CheckAccessRequest(BaseModel):
    idToken: str
    groupName: str

class CheckUserStatusRequest(BaseModel):
    idToken: str

@router.post("/check-access")
async def check_access(request: Request, body: CheckAccessRequest):
    """
    Check if user has access to a specific Azure AD group
    """
    client_ip = get_client_ip(request)
    
    # Rate limiting
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify token and extract user info
        token_payload = verify_id_token(body.idToken)
        user_info = extract_user_info(token_payload)
        
        logger.info(f"="*60)
        logger.info(f"ACCESS CHECK REQUEST")
        logger.info(f"User Email: {user_info['mail']}")
        logger.info(f"Required Group ID: {body.groupName}")
        logger.info(f"="*60)
        
        # Get user's groups
        user_groups = await graph_client.get_user_groups(user_info["mail"])
        
        # Log all user group IDs for debugging
        logger.info(f"User's Groups ({len(user_groups)} total):")
        for idx, group in enumerate(user_groups, 1):
            group_id = group.get("id", "NO_ID")
            group_name = group.get("displayName", "NO_NAME")
            logger.info(f"  {idx}. ID: {group_id}")
            logger.info(f"     Name: {group_name}")
        
        logger.info(f"-"*60)
        logger.info(f"Comparing Required Group ID: {body.groupName}")
        
        # Check if user has access - ONLY compare group IDs
        has_access = any(
            group.get("id") == body.groupName
            for group in user_groups
        )
        
        logger.info(f"ACCESS RESULT: {'✓ GRANTED' if has_access else '✗ DENIED'}")
        logger.info(f"="*60)
        
        return {
            "hasAccess": has_access,
            "user": {
                "mail": user_info["mail"],
                "displayName": user_info["displayName"]
            },
            "groups": [
                {
                    "id": group.get("id"),
                    "displayName": group.get("displayName")
                }
                for group in user_groups
            ]
        }
        
    except Exception as e:
        logger.error(f"Access check error: {str(e)}")
        error_detail = str(e) if settings.ENVIRONMENT != "production" else "Access check failed"
        raise HTTPException(status_code=500, detail=error_detail)

@router.post("/check-user-status")
async def check_user_status(request: Request, body: CheckUserStatusRequest):
    """
    Check if a user exists in Azure AD
    """
    client_ip = get_client_ip(request)
    
    # Rate limiting
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")
    
    try:
        # Verify token and extract user info
        token_payload = verify_id_token(body.idToken)
        user_info = extract_user_info(token_payload)
        
        # Check if user exists
        user_details = await graph_client.get_user(user_info["mail"])
        
        if user_details:
            return {
                "userExists": True,
                "userInfo": {
                    "id": user_details.get("id"),
                    "mail": user_details.get("mail") or user_details.get("userPrincipalName"),
                    "displayName": user_details.get("displayName"),
                    "userType": user_details.get("userType")
                }
            }
        else:
            return {
                "userExists": False,
                "userInfo": None
            }
            
    except Exception as e:
        logger.error(f"User status check error: {str(e)}")
        error_detail = str(e) if settings.ENVIRONMENT != "production" else "Failed to check user status"
        raise HTTPException(status_code=500, detail=error_detail)

from fastapi import Response
from pydantic import BaseModel
from typing import List, Dict, Any
import json
from utils.graph_client import external_graph_client, graph_client
from config.group_mapping import get_groups_for_email
from routes.admin_customer_lookup import _search_user_by_contact_or_identity_email


async def resolve_customer_for_impersonation(email: str) -> Dict[str, Any]:
    """
    Look up a customer in Entra ID (external and internal tenants) to retrieve
    their actual group memberships, display name, company name, and job title.
    """
    clean_email = email.strip().lower()
    user_obj = None
    client_used = None

    # 1. Search in external tenant (customers & partners)
    if external_graph_client:
        try:
            issuer = settings.EXTERNAL_LOCAL_ACCOUNT_ISSUER
            user_obj = await external_graph_client.search_user_by_identity_email(clean_email, issuer=issuer)
            if user_obj and user_obj.get("id"):
                client_used = external_graph_client
        except Exception as e:
            logger.debug(f"search_user_by_identity_email error for {clean_email}: {e}")

        if not user_obj:
            try:
                user_obj = await _search_user_by_contact_or_identity_email(clean_email)
                if user_obj and user_obj.get("id"):
                    client_used = external_graph_client
            except Exception as e:
                logger.debug(f"_search_user_by_contact_or_identity_email error for {clean_email}: {e}")

        if not user_obj:
            try:
                user_obj = await external_graph_client.search_user(clean_email)
                if user_obj and user_obj.get("id"):
                    client_used = external_graph_client
            except Exception as e:
                logger.debug(f"external search_user error for {clean_email}: {e}")

    # 2. Search in internal tenant if not found externally
    if not user_obj and graph_client:
        try:
            user_obj = await graph_client.search_user(clean_email)
            if user_obj and user_obj.get("id"):
                client_used = graph_client
        except Exception as e:
            logger.debug(f"internal search_user error for {clean_email}: {e}")

    # 3. Retrieve group memberships and profile details
    groups: List[str] = []
    display_name = clean_email.split("@")[0]
    company_name = None
    job_title = None

    if user_obj and client_used:
        uid = str(user_obj.get("id"))
        display_name = user_obj.get("displayName") or display_name
        company_name = user_obj.get("companyName")
        job_title = user_obj.get("jobTitle")
        try:
            groups = await client_used.get_user_group_memberships(uid)
            logger.info(f"Impersonation: fetched {len(groups)} Entra groups for {clean_email} (userId={uid})")
        except Exception as e:
            logger.warning(f"Impersonation: could not fetch group memberships for {clean_email}: {e}")

    # 4. Domain-mapped groups
    try:
        domain_groups = get_groups_for_email(clean_email, is_external=(client_used == external_graph_client))
        if domain_groups:
            groups = list(set(groups) | set(domain_groups))
            logger.info(f"Impersonation: merged domain groups for {clean_email}, total={len(groups)}")
    except Exception as e:
        logger.warning(f"Impersonation: could not fetch domain groups for {clean_email}: {e}")

    return {
        "groups": groups,
        "displayName": display_name,
        "companyName": company_name,
        "jobTitle": job_title,
    }


class ImpersonationRequest(BaseModel):
    customer_id: str  # email of the customer to impersonate
    idToken: Optional[str] = None


@router.post("/set-impersonation")
async def set_impersonation(request: Request, body: ImpersonationRequest):
    """Set impersonation cookie for admin to act as customer.

    Generates a real customer session token (with real groups, accountType, accountId, displayName)
    so every route works normally with the customer's data and permissions.

    Also fires impersonation audit events:
      - SESSION_END + CONTEXT_SWITCH if the CAE was already impersonating someone
      - SESSION_START for the new impersonation session
    """
    import asyncio
    import uuid as _uuid
    from utils.session import create_session_token, decode_session_token
    from utils.jira_client import get_jira_client
    from config.jira_mapping import is_jira_enabled
    from utils.security import get_client_ip
    from services.impersonation_audit_service import (
        get_impersonation_audit_service,
        EVENT_SESSION_START,
        EVENT_SESSION_END,
        EVENT_CONTEXT_SWITCH,
    )
    from routes.admin import get_admin_context

    email = body.customer_id.strip().lower()
    logger.info(f"Admin setting impersonation for customer email: {email}")

    # ----------------------------------------------------------------
    # 0. STRICT AUTHORIZATION: Ensure caller is an authenticated Admin/CAE
    # Uses codebase-standard get_admin_context, which supports:
    #   - Super admins (ADMIN_GROUP_ID)
    #   - Group admins (GROUP_ADMIN_GROUP_ID)
    #   - Assigned CAEs / Group Managers (starling-admin-assignments DynamoDB)
    # ----------------------------------------------------------------
    try:
        admin_ctx = await get_admin_context(request, body.idToken)
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning(f"Unauthorized attempt to impersonate from IP {get_client_ip(request)}: {exc}")
        raise HTTPException(
            status_code=403,
            detail="Admin/CAE permissions required to impersonate a customer",
        )

    cae_email = admin_ctx.get("mail") or "unknown"
    cae_name = admin_ctx.get("displayName") or ""
    ip_address = get_client_ip(request)
    audit_service = get_impersonation_audit_service()

    # ----------------------------------------------------------------
    # Detect CONTEXT_SWITCH: CAE was already impersonating someone else
    # ----------------------------------------------------------------
    existing_impersonation_token = request.cookies.get("impersonation_session")
    existing_marker = request.cookies.get("impersonate")
    if existing_impersonation_token and existing_marker:
        try:
            old_token_data = decode_session_token(existing_impersonation_token)
            old_session_id = old_token_data.get("impersonationSessionId", "unknown")
            old_customer_email = json.loads(existing_marker).get("sub", "unknown")
            old_customer_name = old_token_data.get("displayName", "")

            await audit_service.log_event(
                event_type=EVENT_SESSION_END,
                session_id=old_session_id,
                cae_email=cae_email,
                cae_name=cae_name,
                customer_email=old_customer_email,
                customer_name=old_customer_name,
                ip_address=ip_address,
                url_path="/api/set-impersonation",
                metadata={"reason": "CONTEXT_SWITCH", "switchedTo": email},
            )
            await audit_service.log_event(
                event_type=EVENT_CONTEXT_SWITCH,
                session_id=old_session_id,
                cae_email=cae_email,
                cae_name=cae_name,
                customer_email=old_customer_email,
                customer_name=old_customer_name,
                ip_address=ip_address,
                url_path="/api/set-impersonation",
                metadata={"switchedFrom": old_customer_email, "switchedTo": email},
            )
        except Exception as exc:
            logger.warning(f"Impersonation: CONTEXT_SWITCH audit log failed: {exc}")

    # ----------------------------------------------------------------
    # 1. Resolve Entra user details and groups
    # ----------------------------------------------------------------
    user_details = await resolve_customer_for_impersonation(email)

    # ----------------------------------------------------------------
    # 2. Resolve Jira account info for this customer
    # ----------------------------------------------------------------
    account_type = "customer"
    jira_account_id = None

    try:
        if is_jira_enabled():
            jira_client = get_jira_client()
            if jira_client:
                jira_result = await jira_client.get_user_account_type(email)
                if jira_result and "error" not in jira_result:
                    account_type = jira_result.get("accountType") or "customer"
                    jira_account_id = jira_result.get("accountId")
                    logger.info(f"Impersonation: Jira user info for {email}: type={account_type}, id={jira_account_id}")
    except Exception as e:
        logger.warning(f"Impersonation: could not fetch Jira info for {email}: {e}")

    # ----------------------------------------------------------------
    # 3. Generate stable session ID and build the impersonation JWT
    # ----------------------------------------------------------------
    session_id = str(_uuid.uuid4())

    session_token = create_session_token(
        email=email,
        groups=user_details["groups"],
        display_name=user_details["displayName"],
        company_name=user_details["companyName"],
        job_title=user_details["jobTitle"],
        account_type=account_type,
        jira_account_id=jira_account_id,
        is_impersonating=True,
        impersonation_session_id=session_id,
    )

    is_production = settings.ENVIRONMENT == "production"
    cookie_domain = None if is_production else "localhost"

    response = Response(content="Impersonation set", status_code=200)
    # Marker cookie — used by the status endpoint and frontend banner
    response.set_cookie(
        key="impersonate",
        value=json.dumps({"sub": email}),
        httponly=True,
        secure=is_production,
        samesite="lax",
        path="/",
        domain=cookie_domain,
    )
    # Session token for the impersonated user — middleware will swap this in
    response.set_cookie(
        key="impersonation_session",
        value=session_token,
        httponly=True,
        secure=is_production,
        samesite="lax",
        max_age=43200,
        path="/",
        domain=cookie_domain,
    )
    logger.info(f"Impersonation cookies set for {email} (accountType={account_type}, jiraId={jira_account_id}, groups={len(user_details['groups'])})")

    # ----------------------------------------------------------------
    # 4. Fire SESSION_START audit event (fire-and-forget)
    # ----------------------------------------------------------------
    asyncio.create_task(audit_service.log_event(
        event_type=EVENT_SESSION_START,
        session_id=session_id,
        cae_email=cae_email,
        cae_name=cae_name,
        customer_email=email,
        customer_name=user_details.get("displayName", ""),
        ip_address=ip_address,
        url_path="/api/set-impersonation",
        metadata={
            "customerCompany": user_details.get("companyName") or "",
            "customerJobTitle": user_details.get("jobTitle") or "",
            "jiraAccountId": jira_account_id or "",
            "entraGroupCount": len(user_details["groups"]),
        },
    ))

    return response


@router.post("/clear-impersonation")
async def clear_impersonation(request: Request):
    """Clear impersonation cookies, restoring admin session.

    Fires a SESSION_END audit event before deleting the cookies so the
    session duration and exit time are always captured.
    """
    import asyncio
    from utils.session import decode_session_token
    from utils.security import get_client_ip
    from services.impersonation_audit_service import (
        get_impersonation_audit_service,
        EVENT_SESSION_END,
    )

    is_production = settings.ENVIRONMENT == "production"
    cookie_domain = None if is_production else "localhost"

    # ----------------------------------------------------------------
    # Fire SESSION_END audit BEFORE deleting the cookies
    # ----------------------------------------------------------------
    impersonation_token = request.cookies.get("impersonation_session")
    impersonate_marker = request.cookies.get("impersonate")

    if impersonation_token and impersonate_marker:
        try:
            token_data = decode_session_token(impersonation_token)
            session_id = token_data.get("impersonationSessionId", "unknown")
            customer_email = json.loads(impersonate_marker).get("sub", "unknown")
            customer_name = token_data.get("displayName", "")

            # Identify the CAE from the real (non-swapped) user_session
            cae_email = "unknown"
            cae_name = ""
            real_user_session = request.cookies.get("user_session")
            if real_user_session:
                try:
                    real_data = decode_session_token(real_user_session)
                    cae_email = real_data.get("email", "unknown")
                    cae_name = real_data.get("displayName", "")
                except Exception:
                    pass

            audit_service = get_impersonation_audit_service()
            asyncio.create_task(audit_service.log_event(
                event_type=EVENT_SESSION_END,
                session_id=session_id,
                cae_email=cae_email,
                cae_name=cae_name,
                customer_email=customer_email,
                customer_name=customer_name,
                ip_address=get_client_ip(request),
                url_path="/api/clear-impersonation",
                metadata={"reason": "MANUAL_EXIT"},
            ))
        except Exception as exc:
            logger.warning(f"Impersonation: SESSION_END audit log failed: {exc}")

    response = Response(content="Impersonation cleared", status_code=200)
    response.delete_cookie(key="impersonate", path="/", domain=cookie_domain)
    response.delete_cookie(key="impersonation_session", path="/", domain=cookie_domain)
    if cookie_domain:
        response.delete_cookie(key="impersonate", path="/")
        response.delete_cookie(key="impersonation_session", path="/")
    logger.info("Impersonation cookies cleared")
    return response


@router.get("/impersonation/status")
async def impersonation_status(request: Request):
    """Return impersonation status; impersonated user email if active"""
    cookie = request.cookies.get("impersonate")
    if cookie:
        try:
            payload = json.loads(cookie)
        except Exception:
            payload = {}
        email = payload.get("sub")
        if email:
            return {"impersonated_user_id": email, "isImpersonating": True}
    return {"impersonated_user_id": None, "isImpersonating": False}

