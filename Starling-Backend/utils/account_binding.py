"""Bind a verified Entra token to the account it was issued for (INC1570589).

An email claim alone must never select a portal account. The token's immutable object
ID (oid) has to be a real account in our tenant, that account has to own the email, and
no other account may come up when the email is searched.
Call this only with claims returned by verify_id_token() or verify_access_token().
"""

import uuid
from typing import Any, Dict, Optional, Set

from fastapi import HTTPException

from utils.graph_client import external_graph_client
from utils.logger import logger


class AccountBindingError(ValueError):
    """The token's account does not own the email it claims."""


def account_emails(user: Dict[str, Any]) -> Set[str]:
    """Every address held by an Entra account, lower-cased."""
    values = [user.get("mail"), user.get("userPrincipalName")]
    values.extend(user.get("otherMails") or [])
    values.extend((identity or {}).get("issuerAssignedId") for identity in user.get("identities") or [])
    return {v.strip().lower() for v in values if isinstance(v, str) and "@" in v}


def _reject(reason: str) -> AccountBindingError:
    logger.warning(f"Rejected login, account binding failed: {reason}")
    return AccountBindingError("Account could not be verified")


async def require_token_owns_email(payload: Dict[str, Any], email: Optional[str]) -> Dict[str, Any]:
    """Return the Entra account for the token's oid, or raise if it does not own the email."""
    try:
        oid = str(uuid.UUID(str(payload.get("oid"))))
    except ValueError:
        raise _reject("token has no valid oid") from None

    if external_graph_client is None:
        logger.error("Account binding unavailable: external_graph_client is not configured")
        raise HTTPException(status_code=503, detail="Sign-in is temporarily unavailable")
    try:
        user = await external_graph_client.get_user(oid)
        # search_user() puts the email in a quoted Graph filter, so double any apostrophes
        found = await external_graph_client.search_user(email.replace("'", "''")) if user and email else None
    except Exception as exc:
        logger.error(f"Account binding lookup failed for oid={oid}: {exc}")
        raise HTTPException(status_code=503, detail="Sign-in is temporarily unavailable") from exc

    if not user or str(user.get("id", "")).lower() != oid:
        raise _reject(f"oid={oid} is not an account in this tenant")
    if (email or "").strip().lower() not in account_emails(user):
        raise _reject(f"oid={oid} does not own the email in the token")
    # Groups and roles are looked up by email, so the email must lead back to this same account
    if found and str(found.get("id", "")).lower() != oid:
        raise _reject(f"two accounts share this email: signed in as oid={oid}, email search found {found.get('id')}")
    return user
