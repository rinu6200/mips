"""
Session Management Routes
Handles session creation, verification, and destruction
"""

from fastapi import APIRouter, HTTPException, Response, Cookie, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional, List, Dict, Any, Tuple
import asyncio
import os
import traceback
import re

from utils.token_verification import verify_id_token, extract_user_info, get_account_ids_from_groups
from utils.account_binding import require_token_owns_email
from utils.logger import logger
from utils.session import create_session_token, decode_session_token, validate_user_session, get_user_session_data
from config.group_mapping import get_groups_for_email
from utils.graph_client import (
    graph_client,
    external_graph_client,
    resolve_graph_client_and_user_for_email,
)
from config.settings import settings
from services.app_users_repo import get_app_users_repo
from services.customer_invitation_service import (
    InvitationNotPending,
    get_pending_registration_user,
    is_registration_pending,
)
from services.saved_columnfilters_repo import get_saved_filters_repo
from utils.jira_client import get_jira_client
from config.jira_mapping import is_jira_enabled
from features.tropos.access import has_tropos_access
from routes.video_hub import has_training_video_access
import json
from pathlib import Path

router = APIRouter()

_FEDERATION_MIGRATION_MAP_PATH = Path(__file__).resolve().parent.parent / "data" / "federation_migration_map.json"


def get_migrated_groups_for_email(email: str) -> List[str]:
    """
    Look up previously-exported group memberships for an email whose local Entra
    account was deleted as part of the local-account -> federated-account migration
    flow (see scripts/export_federation_group_memberships.py). Returns an empty list
    if the email has no recorded migration entry.
    """
    try:
        if not _FEDERATION_MIGRATION_MAP_PATH.exists():
            return []
        with open(_FEDERATION_MIGRATION_MAP_PATH, "r") as f:
            migration_map = json.load(f)
        entry = migration_map.get((email or "").strip().lower())
        if not entry:
            return []
        return list(entry.get("groupIds", []))
    except Exception as e:
        logger.error(f"Failed to read federation migration map for {email}: {e}")
        return []


async def _ensure_globalfoundries_company_name(client, user: Dict[str, Any], email: str) -> None:
    """
    GlobalFoundries users always get Company Name = "MYORG" on their Job Information,
    regardless of what's already set.
    """
    if not (email or "").strip().lower().endswith("@globalfoundries.com"):
        return
    user_id = (user or {}).get("id")
    if not user_id:
        return
    if (user or {}).get("companyName") == "MYORG":
        return
    try:
        await client.update_user(user_id, {"companyName": "MYORG"})
        logger.info(f"Set companyName=MYORG for GlobalFoundries user {email}")
    except Exception as e:
        logger.error(f"Failed to set companyName=MYORG for {email}: {e}")


async def _determine_user_account_info(
    user_email: str,
    user_groups: List[str],
    client: Optional[Any] = None
) -> Tuple[Optional[str], Optional[str]]:
    """
    Determine user's account_type and jira_account_id by checking Azure AD groups
    and querying Jira concurrently.
    """
    async def _fetch_jira_info() -> Tuple[Optional[str], Optional[str]]:
        try:
            if is_jira_enabled():
                jira_client = get_jira_client()
                if jira_client:
                    jira_result = await jira_client.get_user_account_type(user_email)
                    if jira_result and "error" not in jira_result:
                        acc_type = jira_result.get("accountType")
                        jid = jira_result.get("accountId")
                        logger.info(f"✅ Fetched Jira user info: type={acc_type}, id={jid}")
                        return acc_type, jid
        except Exception as e:
            logger.error(f"⚠️ Failed to determine Jira user info for {user_email}: {e}")
        return None, None

    async def _check_readonly_agent() -> bool:
        try:
            g_client = client or external_graph_client or graph_client
            if user_groups and g_client:
                results = await asyncio.gather(
                    *(g_client.get_group_display_name(gid) for gid in user_groups),
                    return_exceptions=True,
                )
                for res in results:
                    if isinstance(res, Exception):
                        logger.error(f"Error checking group name for readonly agent: {res}")
                    elif res == "AtlasPortalTicketsReadOnly":
                        return True
        except Exception as e:
            logger.error(f"Error checking group name for readonly agent: {e}")
        return False

    (account_type, jira_account_id), is_readonly_agent = await asyncio.gather(
        _fetch_jira_info(),
        _check_readonly_agent(),
    )

    if is_readonly_agent:
        account_type = "readonlyagent"
        logger.info(f"👤 User {user_email} belongs to AtlasPortalTicketsReadOnly. Categorized as readonlyagent.")

    return account_type, jira_account_id


def _set_cookie_on_response(response: Response, key: str, value: str) -> None:
    """Helper to set a cookie on the response with standard session settings."""
    is_production = settings.ENVIRONMENT == 'production'
    cookie_domain = None if is_production else "localhost"
    response.set_cookie(
        key=key,
        value=value,
        httponly=True,
        secure=is_production,
        samesite="lax",
        max_age=43200,  # 12 hours
        path="/",
        domain=cookie_domain
    )


class SessionCreateRequest(BaseModel):
    idToken: str

class SessionResponse(BaseModel):
    success: bool
    user: Optional[dict] = None
    groups: Optional[dict] = None


class AccountProfileUpdateRequest(BaseModel):
    displayName: Optional[str] = None
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    phoneNumber: Optional[str] = None
    jobRole: Optional[str] = None
    streetAddress: Optional[str] = None
    city: Optional[str] = None
    stateOrProvince: Optional[str] = None
    postalCode: Optional[str] = None
    countryOrRegion: Optional[str] = None


def _normalize_nullable_text(value: Optional[str]) -> Optional[str]:
    """Trim text and normalize blank strings to None."""
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed if trimmed else None


def _to_account_profile(graph_user: Dict[str, Any], email_fallback: str) -> Dict[str, Any]:
    """Map Graph user object to the account-settings response payload."""
    phone = graph_user.get("mobilePhone")
    if not phone:
        business_phones = graph_user.get("businessPhones") or []
        if isinstance(business_phones, list) and business_phones:
            phone = business_phones[0]

    return {
        "displayName": graph_user.get("displayName") or "",
        "firstName": graph_user.get("givenName") or "",
        "lastName": graph_user.get("surname") or "",
        "phoneNumber": phone or "",
        "email": _extract_email_from_graph_user(graph_user) or email_fallback,
        "jobRole": graph_user.get("jobTitle") or "",
        "companyName": graph_user.get("companyName") or "",
        "streetAddress": graph_user.get("streetAddress") or "",
        "city": graph_user.get("city") or "",
        "stateOrProvince": graph_user.get("state") or "",
        "postalCode": graph_user.get("postalCode") or "",
        "countryOrRegion": graph_user.get("country") or "",
    }


async def _resolve_current_graph_user(email: str):
    """Resolve current user against external/internal tenant and return (client, user, tenant_type)."""
    resolved = await resolve_graph_client_and_user_for_email(email)
    if not resolved:
        raise HTTPException(status_code=404, detail="User not found in Entra ID")
    return resolved

def get_tenant_id_from_token(id_token: str) -> Optional[str]:
    """
    Extract tenant ID from the token without full verification
    
    Args:
        id_token: The ID token
        
    Returns:
        Tenant ID or None if not found
    """
    try:
        import jwt
        unverified_payload = jwt.decode(id_token, options={"verify_signature": False})
        issuer = unverified_payload.get("iss")
        if issuer:
            tenant_match = re.search(r'/([0-9a-f-]{36})/', issuer, re.IGNORECASE)
            if tenant_match:
                return tenant_match.group(1)
    except Exception as e:
        logger.error(f"Failed to extract tenant ID from token: {str(e)}")
    return None


def _extract_email_from_graph_user(graph_user: Dict[str, Any]) -> Optional[str]:
    """Resolve best-available email from a Microsoft Graph user object."""
    mail = (graph_user.get("mail") or "").strip().lower()
    if mail and "@" in mail:
        return mail

    upn = (graph_user.get("userPrincipalName") or "").strip().lower()
    if upn and "@" in upn:
        return upn

    other_mails = graph_user.get("otherMails") or []
    if isinstance(other_mails, list):
        for candidate in other_mails:
            if isinstance(candidate, str):
                candidate = candidate.strip().lower()
                if candidate and "@" in candidate:
                    return candidate

    identities = graph_user.get("identities") or []
    if isinstance(identities, list):
        for identity in identities:
            if not isinstance(identity, dict):
                continue
            candidate = (identity.get("issuerAssignedId") or "").strip().lower()
            if candidate and "@" in candidate:
                return candidate

    return None

async def ensure_user_in_entra_id(email: str, display_name: str, tenant_id: str) -> Optional[dict]:
    """
    Ensure user exists in Entra ID - create if doesn't exist
    Automatically detects which tenant (internal or external) based on token
    Also adds user to appropriate groups based on email domain
    
    Args:
        email: User's email address
        display_name: User's display name
        tenant_id: Tenant ID from the token
        
    Returns:
        Dict with user object and is_new_user flag, or None if creation failed
    """
    try:
        is_external_tenant = True
        tenant_type = "External"

        if not external_graph_client:
            logger.error("❌ External tenant authentication detected but external_graph_client not configured!")
            logger.error("Please ensure EXTERNAL_AZURE_TENANT_ID, EXTERNAL_AZURE_CLIENT_ID, and EXTERNAL_AZURE_CLIENT_SECRET are set")
            return None
        client = external_graph_client
        
        logger.info(f"Ensuring user exists in {tenant_type} tenant: {email}")
        logger.info(f"Token Tenant ID: {tenant_id}")
        logger.info(f"External Tenant ID: {settings.EXTERNAL_AZURE_TENANT_ID}")
        logger.info("Using external_graph_client")
        
        # Get groups for this email (tenant-specific)
        group_ids = list(set(get_groups_for_email(email, is_external=is_external_tenant)))

        # Restore any groups recorded for this email before its old local account
        # was deleted as part of the local -> federated account migration flow.
        migrated_group_ids = get_migrated_groups_for_email(email)
        if migrated_group_ids:
            logger.info(f"Restoring {len(migrated_group_ids)} migrated group(s) for {email}: {migrated_group_ids}")
            group_ids = list(set(group_ids) | set(migrated_group_ids))

        logger.info(f"Resolved groups for {email} in {tenant_type} tenant: {group_ids}")
        
        # First check if user already exists
        existing_user = await client.search_user(email)
        
        if existing_user:
            logger.info(f"✅ Welcome back! User already exists in {tenant_type} Entra ID: {email}")
            user_id = existing_user["id"]
            
            # Add user to groups if not already a member
            if group_ids:
                await add_user_to_groups(client, user_id, group_ids, email, tenant_type)

            await _ensure_globalfoundries_company_name(client, existing_user, email)
            
            return {
                "user": existing_user,
                "is_new_user": False,
                "groups": group_ids
            }
        
        # User doesn't exist - create as external/guest user
        logger.info(f"🆕 Creating new user in {tenant_type} Entra ID: {email} ({display_name})")
        
        # For external tenant, always create as external user
        # For internal tenant, also create as external (guest) since they're authenticating via personal account
        new_user = await client.create_user(email, display_name, external=True)
        logger.info(f"✅ Successfully created new user in {tenant_type} Entra ID: {email}")
        
        # Add new user to groups
        if group_ids and new_user:
            user_id = new_user.get("id")
            if user_id:
                await add_user_to_groups(client, user_id, group_ids, email, tenant_type)

        await _ensure_globalfoundries_company_name(client, new_user, email)
        
        return {
            "user": new_user,
            "is_new_user": True,
            "groups": group_ids
        }
        
    except Exception as e:
        logger.error(f"❌ Failed to ensure user in Entra ID: {str(e)}")
        logger.error(f"Traceback: {traceback.format_exc()}")
        # Don't fail the session creation if Entra ID sync fails
        return None

async def add_user_to_groups(client, user_id: str, group_ids: List[str], email: str, tenant_type: str):
    """
    Add user to groups in the appropriate tenant
    
    Args:
        client: GraphAPIClient instance (internal or external)
        user_id: User's object ID
        group_ids: List of group IDs to add user to
        email: User's email for logging
        tenant_type: "Internal" or "External" for logging
    """
    try:
        import asyncio
        
        # Get current group memberships
        current_memberships = await client.get_user_group_memberships(user_id)
        membership_set = set(current_memberships)
        
        # Find groups to add
        groups_to_add = [gid for gid in group_ids if gid not in membership_set]
        already_in_groups = [gid for gid in group_ids if gid in membership_set]
        
        if already_in_groups:
            logger.info(f"User {email} already in {len(already_in_groups)} group(s) in {tenant_type} tenant: {already_in_groups}")
        
        if groups_to_add:
            logger.info(f"Adding {email} to {len(groups_to_add)} group(s) in {tenant_type} tenant: {groups_to_add}")
            
            # Add to groups concurrently
            async def add_to_group(group_id: str):
                try:
                    success = await client.add_user_to_group(user_id, group_id)
                    if success:
                        logger.info(f"✅ Added {email} to group {group_id} in {tenant_type} tenant")
                        return {"success": True, "groupId": group_id}
                    else:
                        logger.warning(f"❌ Failed to add {email} to group {group_id} in {tenant_type} tenant")
                        return {"success": False, "groupId": group_id}
                except Exception as e:
                    logger.error(f"❌ Error adding {email} to group {group_id} in {tenant_type} tenant: {str(e)}")
                    return {"success": False, "groupId": group_id, "error": str(e)}
            
            results = await asyncio.gather(*[add_to_group(gid) for gid in groups_to_add])
            
            success_count = sum(1 for r in results if r["success"])
            logger.info(f"Group assignment complete: {success_count}/{len(groups_to_add)} successful for {email} in {tenant_type} tenant")
        else:
            logger.info(f"No new groups to add for {email} in {tenant_type} tenant")
            
    except Exception as e:
        logger.error(f"❌ Failed to add user to groups in {tenant_type} tenant: {str(e)}")
        logger.error(f"Traceback: {traceback.format_exc()}")

@router.post("/auth/session", response_model=SessionResponse)
async def create_session(request: SessionCreateRequest, response: Response):
    """
    Create a secure session after backend verification
    Sets HTTP-only cookies that cannot be manipulated by client
    Automatically creates users in appropriate tenant (internal or external)
    """
    try:
        logger.info("=" * 60)
        logger.info("SESSION CREATION REQUEST RECEIVED")
        logger.info("=" * 60)
        
        if not request.idToken:
            logger.error("❌ No idToken provided in request")
            raise HTTPException(status_code=400, detail="ID token required")
        
        logger.info(f"✅ ID token received (length: {len(request.idToken)})")
        logger.info(f"Token preview: {request.idToken[:50]}...")
        
        # Log all critical environment variables
        logger.info("Environment variables status:")
        logger.info(f"  - EXTERNAL_AZURE_CLIENT_ID: {'✅ Set (' + settings.EXTERNAL_AZURE_CLIENT_ID[:20] + '...)' if settings.EXTERNAL_AZURE_CLIENT_ID else '❌ MISSING'}")
        logger.info(f"  - EXTERNAL_AZURE_TENANT_ID: {'✅ Set (' + settings.EXTERNAL_AZURE_TENANT_ID[:20] + '...)' if settings.EXTERNAL_AZURE_TENANT_ID else '❌ MISSING'}")
        logger.info(f"  - EXTERNAL_AZURE_CLIENT_SECRET: {'✅ Set (***hidden***)' if settings.EXTERNAL_AZURE_CLIENT_SECRET else '❌ MISSING'}")
        
        # External-only deployment: validate all incoming tokens against the external client ID.
        import jwt
        logger.info("🔍 Decoding token to check audience...")
        unverified_payload = jwt.decode(request.idToken, options={"verify_signature": False})
        token_audience = unverified_payload.get("aud")

        # Debug logging for troubleshooting group mapping
        logger.info(f"[DEBUG] Token audience (aud): {token_audience}")
        logger.info(f"[DEBUG] Expected EXTERNAL_AZURE_CLIENT_ID: {settings.EXTERNAL_AZURE_CLIENT_ID}")
        is_external = True
        logger.info(f"[DEBUG] is_external computed as: {is_external}")

        client_id = settings.EXTERNAL_AZURE_CLIENT_ID
        logger.info("🔐 External tenant authentication detected")

        if not client_id:
            logger.error("Azure client ID not configured!")
            raise HTTPException(status_code=500, detail="Azure client ID not configured")
        
        # Verify token with the correct client ID
        logger.info("Calling verify_id_token...")
        try:
            payload = verify_id_token(request.idToken, client_id)
            logger.info("✅ Token verification successful!")
        except Exception as verify_error:
            logger.error(f"❌ Token verification failed: {str(verify_error)}")
            logger.error(f"Error type: {type(verify_error).__name__}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise
        
        # Extract user info
        logger.info("Extracting user info from token...")
        try:
            user_info = extract_user_info(payload)
            user_info["companyName"] = payload.get("companyName")
            user_info["jobTitle"] = payload.get("jobTitle")
            user_email = user_info.get('mail')
            logger.info(f"✅ User email extracted: {user_email}")
            logger.info(f"Full user_info: {user_info}")
        except Exception as extract_error:
            logger.warning(f"⚠️ Primary claim extraction failed: {str(extract_error)}")
            logger.info("Attempting fallback user resolution via Graph using oid/sub...")

            token_object_id = payload.get("oid") or payload.get("sub")
            token_name = payload.get("name") or payload.get("given_name") or "Unknown"

            if not token_object_id:
                logger.error("❌ No oid/sub in token; cannot resolve user identity fallback")
                logger.error(f"Traceback: {traceback.format_exc()}")
                raise

            fallback_client = external_graph_client
            if not fallback_client:
                logger.error("❌ External Graph client unavailable during fallback resolution")
                logger.error(f"Traceback: {traceback.format_exc()}")
                raise

            try:
                graph_user = await fallback_client.get_user(token_object_id)
                if not graph_user:
                    raise ValueError("Graph lookup by oid/sub returned no user")

                fallback_email = _extract_email_from_graph_user(graph_user)
                if not fallback_email:
                    raise ValueError("Graph user record has no usable email")

                user_info = {
                    "mail": fallback_email,
                    "displayName": graph_user.get("displayName") or token_name,
                    "companyName": graph_user.get("companyName"),
                    "jobTitle": graph_user.get("jobTitle"),
                    "oid": payload.get("oid") or graph_user.get("id"),
                    "tid": payload.get("tid"),
                    "upn": graph_user.get("userPrincipalName") or payload.get("upn"),
                }
                user_email = user_info.get("mail")
                logger.info(f"✅ Fallback user email resolved from Graph: {user_email}")
            except Exception as fallback_error:
                logger.error(f"❌ Fallback user resolution failed: {str(fallback_error)}")
                logger.error(f"Traceback: {traceback.format_exc()}")
                raise
        
        # INC1570589: the token's oid must be the Entra account that owns this email
        await require_token_owns_email(payload, user_email)

        tenant_type = "External"
        client = external_graph_client
        
        logger.info(f"🔍 Searching for user in {tenant_type} tenant using external_graph_client...")
        logger.info(f"User email to search: {user_email}")
        
        # Find user in the correct tenant
        try:
            user_obj = await client.search_user(user_email)
            if user_obj and user_obj.get("id"):
                logger.info(f"✅ User found in {tenant_type} tenant: {user_obj.get('id')}")
                full_user = await client.get_user(user_obj["id"])
                if full_user:
                    user_info["companyName"] = full_user.get("companyName")
                    user_info["jobTitle"] = full_user.get("jobTitle")
                logger.info(f"Fetching group memberships for user...")
                user_groups = await client.get_user_group_memberships(user_obj["id"])
                logger.info(f"✅ {tenant_type} tenant - User groups for {user_email}: {user_groups}")
            else:
                user_groups = []
                logger.warning(f"⚠️ {tenant_type} tenant - User not found, no groups fetched for {user_email}")
        except Exception as graph_error:
            logger.error(f"❌ Error fetching user/groups from {tenant_type} tenant")
            logger.error(f"Error type: {type(graph_error).__name__}")
            logger.error(f"Error message: {str(graph_error)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            # Don't fail session creation if Graph API fails
            user_groups = []
            user_obj = None

        # Invited users who skipped the registration form (e.g. via Forgot password) get a
        # restricted session until they complete it. Fails open so a Graph outage doesn't block sign-in.
        registration_pending = False
        if user_obj and user_obj.get("id"):
            try:
                registration_pending = await is_registration_pending(user_obj["id"])
            except Exception as status_error:
                logger.error(f"❌ RegistrationStatus lookup failed for {user_email}; not restricting session: {status_error}")
        if registration_pending:
            logger.info(f"🔒 {user_email} has a pending registration; session restricted to the registration form")

        # Create session token with display name
        display_name = user_info.get('displayName')
        logger.info(f"DisplayName from user_info: '{display_name}' (type: {type(display_name)})")
        logger.info(f"Creating session token with displayName: {display_name}")
        
        # Ensure user exists in appropriate Entra ID tenant (internal or external)
        # Extract tenant ID from token for user creation in the correct tenant
        logger.info("🔍 Extracting tenant ID from token...")
        tenant_id = get_tenant_id_from_token(request.idToken)
        logger.info(f"Tenant ID from token: {tenant_id}")
        
        # For external logins, use the external tenant ID even if user authenticated via /common
        if is_external:
            logger.info(f"External login detected - overriding tenant_id to EXTERNAL_AZURE_TENANT_ID")
            tenant_id = settings.EXTERNAL_AZURE_TENANT_ID
            logger.info(f"Using tenant_id: {tenant_id}")
        
        # Wait for user to be created/verified before proceeding with session
        logger.info(f"🔄 Ensuring user exists in Entra ID...")
        logger.info(f"  Email: {user_email}")
        logger.info(f"  Display Name: {display_name or user_email.split('@')[0]}")
        logger.info(f"  Tenant ID: {tenant_id}")
        
        try:
            user_result = await ensure_user_in_entra_id(user_email, display_name or user_email.split('@')[0], tenant_id)
            if user_result:
                logger.info(f"✅ User verification/creation complete")
                # Merge domain-mapped groups with actual Entra ID groups so that
                # manually-assigned groups (e.g. admin group) are not dropped.
                # computed_groups covers first-time users who haven't been synced yet;
                # user_groups covers existing users with manually assigned groups.
                computed_groups = user_result.get("groups", [])
                if computed_groups:
                    merged_groups = list(set(user_groups) | set(computed_groups))
                    logger.info(f"📦 Merging domain mapping groups {computed_groups} with Entra ID groups {user_groups}")
                    logger.info(f"📦 Final merged groups: {merged_groups}")
                    user_groups = merged_groups
                else:
                    logger.info(f"📦 No groups from domain mapping, keeping initial user_groups: {user_groups}")
            else:
                logger.warning(f"⚠️ User verification/creation returned None (continuing anyway)")
        except Exception as ensure_error:
            logger.error(f"❌ Error in ensure_user_in_entra_id")
            logger.error(f"Error type: {type(ensure_error).__name__}")
            logger.error(f"Error message: {str(ensure_error)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            # Continue session creation even if user creation fails
            user_result = None
        
        # Determine if this is a new user or returning user
        is_new_user = user_result.get("is_new_user", False) if user_result else False
        welcome_message = "Welcome! Your account has been created." if is_new_user else "Welcome back!"
        logger.info(f"User status: {'New user' if is_new_user else 'Returning user'}")
        logger.info(f"Welcome message: {welcome_message}")

        # Ensure we have an app-generated stable user ID for this email
        app_user_id: Optional[str] = None
        try:
            app_user = await asyncio.to_thread(get_app_users_repo().get_or_create_user, user_email)
            app_user_id = app_user.get("userId")
            logger.info(f"App user ID resolved for {user_email}: {app_user_id}")
        except Exception as app_user_error:
            # Do not fail auth flow if app user table has an issue
            logger.error(f"Failed to resolve app user ID for {user_email}: {str(app_user_error)}")
        
        # Determine and store the user's account type and Jira accountId
        account_type, jira_account_id = await _determine_user_account_info(user_email, user_groups, client)

        logger.info("🔐 Creating session token...")
        logger.info(f"  Email: {user_email}")
        logger.info(f"  Groups: {user_groups}")
        logger.info(f"  Display Name: {display_name}")
        logger.info(f"  Account Type: {account_type}")
        logger.info(f"  Jira Account ID: {jira_account_id}")
        
        try:
            session_token = create_session_token(user_email, user_groups, display_name, user_info.get("companyName"), user_info.get("jobTitle"), account_type, jira_account_id, registration_pending=registration_pending)
            logger.info(f"✅ Session token created successfully")
        except Exception as token_error:
            logger.error(f"❌ Failed to create session token")
            logger.error(f"Error type: {type(token_error).__name__}")
            logger.error(f"Error message: {str(token_error)}")
            logger.error(f"Traceback: {traceback.format_exc()}")
            raise
        
        # Create JSON response
        response_data = {
            "success": True,
            "message": welcome_message,
            "isNewUser": is_new_user,
            "registrationPending": registration_pending,
            "sessionToken": session_token,
            "user": {
                "appUserId": app_user_id,
                "mail": user_email,
                "displayName": user_info.get('displayName'),
                "tenantType": "external" if is_external else "internal",
                "accountType": account_type,
                "accountId": jira_account_id
            },
            "groups": {
                "all": user_groups
            }
        }
        
        # Create response with cookies
        json_response = JSONResponse(content=response_data)
        
        _set_cookie_on_response(json_response, "user_session", session_token)
        _set_cookie_on_response(json_response, "session_token", "active")
        
        tenant_type = "External" if is_external else "Internal"
        logger.info(f"✅ Session created successfully for user: {user_email} ({tenant_type} tenant)")
        logger.info("=" * 50)
        
        return json_response
        
    except ValueError as e:
        logger.error(f"ValueError in session creation: {str(e)}")
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(status_code=401, detail=f"Authentication failed: {str(e)}")
    except HTTPException:
        # Re-raise HTTP exceptions as-is
        raise
    except Exception as e:
        logger.error(f"❌ Unexpected error in session creation: {str(e)}")
        logger.error(f"Error type: {type(e).__name__}")
        logger.error(f"Full traceback:")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(e)}")

@router.delete("/auth/session")
async def destroy_session(request: Request, response: Response):
    """
    Destroy session (logout)
    """
    from routes.auth import record_impersonation_end

    await record_impersonation_end(request, "LOGOUT")

    json_response = JSONResponse(content={"success": True})
    
    cookie_domain = None if settings.ENVIRONMENT == "production" else "localhost"
    for key in ("user_session", "session_token", "impersonation_session", "impersonate"):
        json_response.delete_cookie(key=key, path="/")
        if cookie_domain:
            json_response.delete_cookie(key=key, path="/", domain=cookie_domain)
    
    logger.info("✅ Session destroyed")
    
    return json_response

@router.get("/auth/session")
async def check_session(
    response: Response,
    request: Request,
    user_session: Optional[str] = Cookie(None),
):
    """
    Check session status
    """
    if not user_session:
        raise HTTPException(
            status_code=401,
            detail="Not authenticated"
        )
    
    try:
        token = getattr(request.state, "impersonation_token", None) or user_session
        session_data = decode_session_token(token)
        # Handle legacy sessions without displayName
        display_name = session_data.get("displayName")
        email = session_data.get("email")
        
        # If displayName is undefined/None, generate it from email
        if not display_name or display_name == "undefined":
            logger.warning(f"Legacy session without displayName for {email}")
            display_name = email.split('@')[0] if email else "Unknown"
        
        account_type = session_data.get("accountType")
        jira_account_id = session_data.get("accountId")
        registration_pending = bool(session_data.get("registrationPending"))
        refresh_token = False

        is_impersonating = session_data.get("isImpersonating", False)
        impersonation_token = getattr(request.state, "impersonation_token", None) or request.cookies.get("impersonation_session")
        session_token = impersonation_token if (is_impersonating and impersonation_token) else user_session
        
        if not account_type or not jira_account_id:
            user_groups = session_data.get("groups", [])
            account_type, jira_account_id = await _determine_user_account_info(email, user_groups)
            refresh_token = bool(account_type or jira_account_id)

        if registration_pending:
            # Lift the restriction if registration was completed elsewhere (e.g. the invitation link in another tab)
            try:
                await get_pending_registration_user(email)
            except InvitationNotPending:
                logger.info(f"Registration completed for {email}; lifting session restriction")
                registration_pending = False
                refresh_token = True
            except Exception as e:
                logger.warning(f"Could not re-check registration status for {email}; keeping restriction: {e}")

        if refresh_token:
            try:
                # Generate updated session token
                new_token = create_session_token(
                    email, session_data.get("groups", []), display_name,
                    session_data.get("companyName"), session_data.get("jobTitle"),
                    account_type, jira_account_id,
                    registration_pending=registration_pending,
                    is_impersonating=is_impersonating,
                    impersonation_session_id=session_data.get("impersonationSessionId"),
                )

                # Set the updated session cookie; while impersonating, never touch the admin's user_session
                cookie_name = "impersonation_session" if is_impersonating else "user_session"
                _set_cookie_on_response(response, cookie_name, new_token)
                session_token = new_token
            except Exception as e:
                logger.error(f"⚠️ Failed to update session cookie in fallback: {e}")

        return {
            "authenticated": True,
            "email": email,
            "groups": session_data.get("groups", []),
            "displayName": display_name,
            "companyName": session_data.get("companyName"),
            "jobTitle": session_data.get("jobTitle"),
            "accountType": account_type,
            "accountId": jira_account_id,
            "registrationPending": registration_pending,
            "sessionToken": session_token,
            "isImpersonating": session_data.get("isImpersonating", False),
            "impersonatedUserId": email if session_data.get("isImpersonating", False) else None,
            "canViewTrainingVideos": has_training_video_access(session_data),
            "canAccessTropos": has_tropos_access(session_data),
        }
        
    except ValueError as e:
        raise HTTPException(
            status_code=401,
            detail=str(e)
        )


@router.get("/auth/profile")
async def get_account_profile(user_session: Optional[str] = Cookie(None)):
    """Fetch current user's account profile from Entra ID in real time."""
    session_data = validate_user_session(user_session)
    email = (session_data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Invalid session: missing email")

    client, graph_user, tenant_type = await _resolve_current_graph_user(email)

    graph_user_id = graph_user.get("id")
    if graph_user_id:
        try:
            refreshed = await client.get_user(graph_user_id)
            if refreshed:
                graph_user = refreshed
        except Exception as exc:
            logger.warning(f"Profile refetch by id failed for {email}: {exc}")

    profile = _to_account_profile(graph_user, email)
    logger.info(f"✅ Account profile fetched for {email} from {tenant_type} tenant")

    return {
        "success": True,
        "tenantType": tenant_type,
        "profile": profile,
    }


@router.put("/auth/profile")
async def update_account_profile(
    payload: AccountProfileUpdateRequest,
    user_session: Optional[str] = Cookie(None),
):
    """Update current user's profile fields in Entra ID."""
    session_data = validate_user_session(user_session)
    email = (session_data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Invalid session: missing email")

    client, graph_user, tenant_type = await _resolve_current_graph_user(email)
    graph_user_id = graph_user.get("id")
    if not graph_user_id:
        raise HTTPException(status_code=500, detail="Resolved user is missing id")

    phone_number = _normalize_nullable_text(payload.phoneNumber)

    update_data: Dict[str, Any] = {
        "displayName": _normalize_nullable_text(payload.displayName),
        "givenName": _normalize_nullable_text(payload.firstName),
        "surname": _normalize_nullable_text(payload.lastName),
        "jobTitle": _normalize_nullable_text(payload.jobRole),
        "streetAddress": _normalize_nullable_text(payload.streetAddress),
        "city": _normalize_nullable_text(payload.city),
        "state": _normalize_nullable_text(payload.stateOrProvince),
        "postalCode": _normalize_nullable_text(payload.postalCode),
        "country": _normalize_nullable_text(payload.countryOrRegion),
        "mobilePhone": phone_number,
        "businessPhones": [phone_number] if phone_number else [],
    }

    try:
        await client.update_user(graph_user_id, update_data)
    except Exception as exc:
        logger.error(f"❌ Failed updating account profile for {email}: {exc}")
        raise HTTPException(status_code=502, detail="Failed to update profile in Entra ID")

    refreshed_user = graph_user
    try:
        maybe_user = await client.get_user(graph_user_id)
        if maybe_user:
            refreshed_user = maybe_user
    except Exception as exc:
        logger.warning(f"Profile refetch after update failed for {email}: {exc}")

    logger.info(f"✅ Account profile updated for {email} in {tenant_type} tenant")

    return {
        "success": True,
        "tenantType": tenant_type,
        "profile": _to_account_profile(refreshed_user, email),
    }


class UserPreferenceUpdateRequest(BaseModel):
    key: str
    value: Optional[Any] = None


@router.get("/user/preferences")
async def get_user_preferences_endpoint(
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """Fetch authenticated user's saved preferences from dedicated saved-filters DynamoDB table."""
    session_data = validate_user_session(user_session, authorization=authorization)
    email = (session_data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Invalid session: missing email")

    try:
        repo = get_saved_filters_repo()
        prefs = repo.get_saved_preferences(email)

        return {
            "success": True,
            "preferences": prefs,
        }
    except Exception as e:
        logger.error(f"Error fetching preferences for {email}: {e}")
        # Return success with empty preferences fallback rather than breaking ticket view UI
        return {
            "success": True,
            "preferences": {},
        }


@router.put("/user/preferences")
async def update_user_preference_endpoint(
    payload: UserPreferenceUpdateRequest,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """Save or remove a specific preference key for the authenticated user in dedicated saved-filters DynamoDB table."""
    session_data = validate_user_session(user_session, authorization=authorization)
    email = (session_data.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Invalid session: missing email")

    if not payload.key:
        raise HTTPException(status_code=400, detail="Preference key is required")

    # Validate value structure for ticketsTableColumns
    if payload.key == "ticketsTableColumns" and payload.value is not None:
        if not isinstance(payload.value, list):
            raise HTTPException(status_code=400, detail="ticketsTableColumns value must be a list of column keys")

    try:
        repo = get_saved_filters_repo()
        updated_prefs = repo.update_saved_preference(email, payload.key, payload.value)

        return {
            "success": True,
            "preferences": updated_prefs,
        }
    except Exception as e:
        logger.error(f"Error updating preference {payload.key} for {email}: {e}")
        raise HTTPException(status_code=500, detail="Failed to persist user preference")