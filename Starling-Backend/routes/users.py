"""
User management endpoints - onboarding
"""

from fastapi import APIRouter, Request, HTTPException, status
from pydantic import BaseModel
from typing import Optional, Dict, Any
import asyncio
from utils.token_verification import verify_id_token, extract_user_info
from utils.security import rate_limit, get_client_ip, is_valid_email, sanitize_input
from utils.graph_client import external_graph_client
from utils.logger import logger
from config.settings import settings
from config.group_mapping import get_groups_for_email

router = APIRouter()

class UserObject(BaseModel):
    name: Optional[str] = None
    displayName: Optional[str] = None
    username: Optional[str] = None
    email: Optional[str] = None
    userPrincipalName: Optional[str] = None

class OnboardRequest(BaseModel):
    idToken: Optional[str] = None
    user: Optional[UserObject] = None

@router.post("/onboard")
async def onboard_user(request: Request, body: OnboardRequest):
    """
    Onboard a user - create guest account and add to groups
    """
    client_ip = get_client_ip(request)
    
    # Rate limiting - stricter for onboarding (10 requests per 15 minutes)
    if not rate_limit(client_ip, max_requests=10, window_minutes=15):
        logger.warning(f"Rate limit exceeded for onboard API: ip={client_ip}")
        raise HTTPException(status_code=429, detail="Too many requests. Please try again later.")
    
    try:
        # Validate input
        if not body.idToken and not body.user:
            raise HTTPException(status_code=400, detail="idToken or user required")
        
        # Check for required environment variables
        required_env_vars = [
            settings.EXTERNAL_AZURE_TENANT_ID,
            settings.EXTERNAL_AZURE_CLIENT_ID,
            settings.EXTERNAL_AZURE_CLIENT_SECRET,
        ]
        
        if not all(required_env_vars):
            logger.error("Missing required environment variables")
            raise HTTPException(
                status_code=500,
                detail="Server configuration error. Please contact administrator."
            )
        
        # Warn about missing MIPS group configuration (not fatal)
        if not settings.EXTERNAL_GROUP_MIPS_COM:
            logger.warning("No MIPS group configured - @mips.com users will not receive automatic group assignments")
        
        logger.info(f"Onboard request received: hasIdToken={bool(body.idToken)}, userProvided={bool(body.user)}")
        
        # Extract user information
        display_name: str
        mail: str
        
        if body.idToken:
            try:
                verified_payload = verify_id_token(body.idToken)
                user_info = extract_user_info(verified_payload)
                display_name = sanitize_input(user_info["displayName"])
                mail = user_info["mail"]
                
                if not is_valid_email(mail):
                    raise HTTPException(status_code=400, detail="Invalid email address format")
                
                logger.info(f"ID token verified successfully: mail={mail}")
                
            except Exception as verify_err:
                logger.error(f"ID token verification failed: {str(verify_err)}")
                error_detail = str(verify_err) if settings.ENVIRONMENT != "production" else "Invalid or expired ID token"
                raise HTTPException(status_code=401, detail=error_detail)
        
        elif body.user:
            display_name = sanitize_input(
                body.user.name or body.user.displayName or body.user.username or "Unknown"
            )
            mail = body.user.email or body.user.userPrincipalName or body.user.username
            
            if not mail or not is_valid_email(mail):
                raise HTTPException(status_code=400, detail="Invalid email address format")
            
            if settings.ENVIRONMENT != "production":
                logger.warning("Using unverified user object - ID token verification recommended")
        
        else:
            raise HTTPException(status_code=400, detail="idToken or user required")
        
        logger.info(f"Resolved user email/displayName: mail={mail}, displayName={display_name}")
        
        # Check if user already exists
        if not external_graph_client:
            logger.error("External Graph client is not configured")
            raise HTTPException(
                status_code=500,
                detail="External tenant configuration missing. Please contact administrator.",
            )

        existing_user = await external_graph_client.search_user(mail)
        
        if existing_user:
            user_id = existing_user["id"]
            logger.info(f"Existing user found: userId={user_id}, userType={existing_user.get('userType')}")
            
            # Get groups for this email and remove duplicates
            group_ids = list(set(get_groups_for_email(mail, is_external=True)))  # Remove duplicates
            logger.info(f"Resolved groups for existing user: mail={mail}, groupIds={group_ids}")
            
            if group_ids:
                added_groups = []
                already_in_groups = []
                failed_groups = []
                # Batch check: Get all user's current group memberships in one call
                current_memberships = await external_graph_client.get_user_group_memberships(user_id)
                membership_set = set(current_memberships)
                # Separate groups into already-member and need-to-add
                groups_to_add = [gid for gid in group_ids if gid not in membership_set]
                already_in_groups = [gid for gid in group_ids if gid in membership_set]
                for gid in already_in_groups:
                    logger.info(f"User already in group: {gid}")
                # Always define results, even if no groups to add
                results = []
                # Parallelize adding to multiple groups (concurrent API calls)
                if groups_to_add:
                    async def add_to_group(group_id: str):
                        try:
                            success = await external_graph_client.add_user_to_group(user_id, group_id)
                            if success:
                                logger.info(f"Added existing user to group: {group_id}")
                                return {"success": True, "groupId": group_id}
                            else:
                                return {"success": False, "groupId": group_id, "error": "Failed to add"}
                        except Exception as e:
                            logger.warning(f"Group operation failed for existing user: {group_id}, {str(e)}")
                            return {"success": False, "groupId": group_id, "error": str(e)}
                    # Run all group additions concurrently
                    results = await asyncio.gather(*[add_to_group(gid) for gid in groups_to_add])
                for result in results:
                    if result["success"]:
                        added_groups.append(result["groupId"])
                    else:
                        failed_groups.append({"groupId": result["groupId"], "error": result.get("error", "Unknown")})
                # Get all current groups for caching
                all_user_groups = await external_graph_client.get_user_group_memberships(user_id)
                return {
                    "created": False,
                    "message": "Welcome back!",
                    "user": existing_user,
                    "groups": {
                        "added": added_groups,
                        "alreadyMember": already_in_groups,
                        "failed": failed_groups,
                        "all": all_user_groups  # For frontend caching
                    }
                }
            # Get all current groups for caching even when no new groups to add
            all_user_groups = await external_graph_client.get_user_group_memberships(user_id)
            return {
                "created": False,
                "message": "Welcome back!",
                "user": existing_user,
                "groups": {
                    "all": all_user_groups  # For frontend caching
                }
            }
        
        # Create new guest user (invite)
        logger.info(f"Creating new guest user: {mail}")
        invited = await external_graph_client.invite_user(mail, display_name)
        
        invited_user_id = invited.get("invitedUser", {}).get("id")
        logger.info(f"User invited: invitedUserId={invited_user_id}, email={mail}")
        
        # Get groups for this email and remove duplicates
        group_ids = list(set(get_groups_for_email(mail, is_external=True)))  # Remove duplicates
        logger.info(f"Resolved groups for email: mail={mail}, groupIds={group_ids}")
        
        if group_ids:
            added_groups = []
            failed_groups = []
            
            # Get allowed groups from settings
            allowed_groups = settings.get_allowed_groups()
            
            # Security check - filter unauthorized groups upfront
            authorized_groups = []
            for group_id in group_ids:
                if group_id not in allowed_groups:
                    logger.warning(f"Security: Attempted to add user to unauthorized group: {group_id}")
                    failed_groups.append({"groupId": group_id, "error": "Group not in allowed list"})
                else:
                    authorized_groups.append(group_id)
            
            # Parallelize adding to multiple groups (concurrent API calls)
            if authorized_groups:
                async def add_to_group(group_id: str):
                    try:
                        success = await external_graph_client.add_user_to_group(invited_user_id, group_id)
                        if success:
                            logger.info(f"Added user to group: {group_id}")
                            return {"success": True, "groupId": group_id}
                        else:
                            return {"success": False, "groupId": group_id, "error": "Failed to add"}
                    except Exception as e:
                        logger.warning(f"Group add failed: {group_id}, {str(e)}")
                        return {"success": False, "groupId": group_id, "error": str(e)}
                
                # Run all group additions concurrently
                results = await asyncio.gather(*[add_to_group(gid) for gid in authorized_groups])
                
                for result in results:
                    if result["success"]:
                        added_groups.append(result["groupId"])
                    else:
                        failed_groups.append({"groupId": result["groupId"], "error": result.get("error", "Unknown")})
            
            # Get all groups for the new user
            all_user_groups = await external_graph_client.get_user_group_memberships(invited_user_id)
            
            return {
                "created": True,
                "invited": invited,
                "groups": {
                    "added": added_groups,
                    "failed": failed_groups,
                    "all": all_user_groups  # For frontend caching
                }
            }
        
        return {
            "created": True,
            "invited": invited
        }
        
    except HTTPException:
        raise
    except Exception as err:
        import traceback
        error_trace = traceback.format_exc()
        logger.error(f"User onboard failed: {str(err)}\n{error_trace}")
        
        error_payload = {"error": "onboard failed"}
        if settings.ENVIRONMENT != "production":
            error_payload["details"] = {
                "message": str(err),
                "type": type(err).__name__
            }
        
        raise HTTPException(status_code=500, detail=error_payload)
