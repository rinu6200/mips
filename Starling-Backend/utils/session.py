"""
Session utilities for token creation, decoding, and validation
"""

from typing import Optional, List, Dict
from datetime import datetime, timedelta, timezone
import jwt
from fastapi import Cookie, HTTPException, Request
from services.app_users_repo import get_app_users_repo
from utils.logger import logger
from config.settings import settings


def _get_secret() -> str:
    secret = settings.SESSION_SECRET_KEY
    if not secret:
        logger.error("SESSION_SECRET_KEY is not set — configure it as an environment variable")
        raise RuntimeError("SESSION_SECRET_KEY is not set — configure it as an environment variable")
    return secret


def create_session_token(
    email: str,
    groups: List[str],
    display_name: str = None,
    company_name: str = None,
    job_title: str = None,
    account_type: str = None,
    jira_account_id: str = None,
    registration_pending: bool = False,
    is_impersonating: bool = False,
    impersonation_session_id: str = None,
) -> str:
    """
    Create a session token (base64 encoded JSON)

    Args:
        email: User's email address
        groups: List of group IDs the user belongs to
        display_name: User's display name (optional)
        company_name: User's company name (optional)
        job_title: User's job title (optional)
        account_type: User's Jira account type (optional)
        jira_account_id: User's Jira account ID (optional)
        is_impersonating: Whether this token represents an impersonated customer
        impersonation_session_id: Stable UUID linking all events within one impersonation session

    Returns:
        Base64 encoded session token
    """
    now = datetime.now(timezone.utc)
    expires = now + timedelta(hours=12)
    payload = {
        "email": email,
        "groups": groups,
        "companyName": company_name,
        "jobTitle": job_title,
        "displayName": display_name or email.split("@")[0],
        "accountType": account_type,
        "accountId": jira_account_id,
        # Standard JWT claims — PyJWT validates exp automatically
        "iat": now,
        "exp": expires,
        # Keep millisecond fields for any code that reads them
        "created": int(now.timestamp() * 1000),
        "expiresAt": int(expires.timestamp() * 1000),
    }
    if registration_pending:
        # Invited user who has not completed registration; see middleware/registration_gate.py
        payload["registrationPending"] = True

    if is_impersonating:
        payload["isImpersonating"] = True
        payload["impersonatedUserId"] = email
        if impersonation_session_id:
            payload["impersonationSessionId"] = impersonation_session_id
        
    return jwt.encode(payload, _get_secret(), algorithm=settings.SESSION_ALGORITHM)


def decode_session_token(token: str) -> dict:
    try:
        return jwt.decode(token, _get_secret(), algorithms=[settings.SESSION_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise ValueError("Session expired")
    except jwt.InvalidTokenError as e:
        raise ValueError(f"Invalid session token: {str(e)}")


def validate_user_session(
    user_session: Optional[str] = None, allowed_groups: Optional[List[str]] = None, authorization: Optional[str] = None, request: Optional[Request] = None
) -> Dict:
    """
    Validate user session, support impersonation, and optionally check group membership.

    Args:
        user_session: Session cookie value
        allowed_groups: Optional list of group IDs. If provided, user must be a member
                       of at least one of these groups. If None, only session
                       validity is checked without group membership requirements.
        authorization: Optional Bearer token header
        request: Optional FastAPI Request. If provided and the impersonation middleware
                 has attached an impersonation_token, that token is decoded and used
                 instead of the normal user_session.

    Returns:
        Dictionary containing session data (email, groups, displayName, etc.) for the
        effective user (impersonated or original).

    Raises:
        HTTPException: 401 if no session, 403 if insufficient permissions.
    """
    token = None
    # 1. Impersonation token from request state (if request passed)
    if request is not None:
        token = getattr(request.state, "impersonation_token", None)

    # 2. Decode user_session (or bearer token)
    if not token:
        token = user_session
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]

    if not token:
        logger.warning("Request without user_session cookie or authorization header")
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        session_data = decode_session_token(token)
    except ValueError as e:
        logger.warning(f"Invalid user session: {str(e)}")
        raise HTTPException(status_code=401, detail="Invalid or expired session")

    # Check if this is an impersonated session
    is_impersonating = session_data.get("isImpersonating", False)
    if request is not None and getattr(request.state, "impersonation_token", None):
        is_impersonating = True

    session_data["isImpersonating"] = is_impersonating
    if is_impersonating:
        session_data.setdefault("impersonatedUserId", session_data.get("email"))
        session_data.setdefault("impersonatedUserEmail", session_data.get("email"))
        # Impersonated customers bypass route-level employee group restrictions
        return session_data

    # Check group membership if allowed_groups is specified
    if allowed_groups:
        user_groups = session_data.get("groups", [])
        if not any(group in user_groups for group in allowed_groups):
            logger.warning(
                f"User {session_data.get('email')} attempted access without required groups. "
                f"User groups: {user_groups}, Required (any of): {allowed_groups}"
            )
            raise HTTPException(
                status_code=403, detail="Access denied: insufficient permissions"
            )

    return session_data


def require_session(user_session: Optional[str] = Cookie(None)) -> dict:
    return validate_user_session(user_session)


def get_user_session_data(user_session: Optional[str] = None, authorization: Optional[str] = None) -> Optional[dict]:
    """
    Validate session token and verify user exists in DB
    """
    token = user_session
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ")[1]
        
    if not token:
        return None

    try:
        # Decode token
        session_data = decode_session_token(token)

        email = session_data.get("email")
        if not email:
            return None

        # Use existing function (IMPORTANT FIX)
        user_repo = get_app_users_repo()
        user = user_repo.get_by_email(email)

        if not user:
            return None

        # Attach DB user info (optional but useful)
        session_data["appUserId"] = user.get("userId")

        return session_data

    except Exception:
        return None