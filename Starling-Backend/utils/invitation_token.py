"""
Signed, time-limited tokens for customer invitation links.
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Tuple

import jwt

from config.settings import settings
from utils.logger import logger

INVITATION_TOKEN_PURPOSE = "customer_invitation"
INVITATION_TOKEN_ALGORITHM = "HS256"


class InvitationTokenExpired(ValueError):
    pass


class InvitationTokenInvalid(ValueError):
    pass


def _get_secret() -> str:
    secret = settings.INVITATION_TOKEN_SECRET
    if not secret:
        logger.error("INVITATION_TOKEN_SECRET is not set — configure it as an environment variable")
        raise RuntimeError("INVITATION_TOKEN_SECRET is not set — configure it as an environment variable")
    return secret


def create_invitation_token(user_id: str, email: str) -> Tuple[str, str, datetime]:
    """Return (token, invitation_id, expires_at) for a customer invitation link."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=settings.INVITATION_TOKEN_TTL_HOURS)
    invitation_id = uuid.uuid4().hex
    payload = {
        "sub": user_id,
        "email": email.strip().lower(),
        "jti": invitation_id,
        "purpose": INVITATION_TOKEN_PURPOSE,
        "iat": now,
        "exp": expires_at,
    }
    token = jwt.encode(payload, _get_secret(), algorithm=INVITATION_TOKEN_ALGORITHM)
    return token, invitation_id, expires_at


def decode_invitation_token(token: str) -> Dict[str, Any]:
    """Validate signature, expiry and purpose. Raises InvitationTokenExpired / InvitationTokenInvalid."""
    try:
        claims = jwt.decode(
            token,
            _get_secret(),
            algorithms=[INVITATION_TOKEN_ALGORITHM],
            options={"require": ["exp", "sub", "email", "jti"]},
        )
    except jwt.ExpiredSignatureError:
        raise InvitationTokenExpired("Invitation link has expired")
    except jwt.InvalidTokenError as e:
        raise InvitationTokenInvalid(f"Invalid invitation link: {str(e)}")

    if claims.get("purpose") != INVITATION_TOKEN_PURPOSE:
        raise InvitationTokenInvalid("Invalid invitation link: wrong purpose")

    return claims


def build_invitation_link(token: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/invite?token={token}"
