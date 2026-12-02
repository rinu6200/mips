"""
Admin customer lookup endpoints for Entra search and partner-group lookup.
"""

from typing import Optional, List, Dict, Any

import httpx
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel

from utils.graph_client import external_graph_client
from utils.security import rate_limit, get_client_ip
from utils.logger import logger
from config.settings import settings
from routes.admin import get_admin_context

router = APIRouter()


def _resolve_customer_email_no_upn(user: Dict[str, Any]) -> str:
    """Resolve best email from Graph user without falling back to UPN."""
    if not isinstance(user, dict):
        return ""

    mail = str(user.get("mail") or "").strip().lower()
    if "@" in mail:
        return mail

    for other in user.get("otherMails") or []:
        candidate = str(other or "").strip().lower()
        if "@" in candidate:
            return candidate

    for identity in user.get("identities") or []:
        if not isinstance(identity, dict):
            continue
        sign_in_type = str(identity.get("signInType") or "").strip().lower()
        candidate = str(identity.get("issuerAssignedId") or "").strip().lower()
        if sign_in_type in {"emailaddress", "email"} and "@" in candidate:
            return candidate

    return ""


async def _search_user_by_contact_or_identity_email(email: str) -> Optional[Dict[str, Any]]:
    """Find a user by contact email fields and identities only (no UPN)."""
    safe_email = (email or "").strip().lower()
    if not safe_email or "@" not in safe_email:
        return None

    token = await external_graph_client.get_app_token()
    escaped_email = safe_email.replace("'", "''")
    filter_query = (
        f"mail eq '{escaped_email}' or "
        f"otherMails/any(x:x eq '{escaped_email}') or "
        f"identities/any(x:x/issuerAssignedId eq '{escaped_email}')"
    )

    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{external_graph_client.base_url}/users",
            params={
                "$filter": filter_query,
                "$select": "id,displayName,mail,userPrincipalName,otherMails,identities,companyName",
                "$top": "1",
            },
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code != 200:
        logger.warning("Contact/identity email lookup failed (%s): %s", response.status_code, response.text)
        return None

    users = response.json().get("value", [])
    return users[0] if users else None


class EntraCustomerSearchRequest(BaseModel):
    idToken: Optional[str] = None
    query: str


class EntraCustomerPartnerGroupsRequest(BaseModel):
    idToken: Optional[str] = None
    userId: Optional[str] = None
    email: Optional[str] = None


@router.post("/entra-customer-search")
async def search_entra_customers(request: Request, body: EntraCustomerSearchRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    query = (body.query or "").strip().lower()
    if len(query) < 2:
        return {"users": []}

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        logger.info(f"Admin {admin_ctx['mail']} searching Entra customers with query: {query}")

        users: List[Dict[str, str]] = []
        seen: set[str] = set()

        token = await external_graph_client.get_app_token()
        escaped_query = query.replace("'", "''")
        params = {
            "$select": "id,displayName,mail,userPrincipalName,otherMails,identities",
            "$top": "100",
            "$filter": (
                f"startswith(mail,'{escaped_query}') or "
                f"otherMails/any(x:startswith(x,'{escaped_query}')) or "
                f"identities/any(x:startswith(x/issuerAssignedId,'{escaped_query}'))"
            ),
        }

        primary_users: List[Dict[str, Any]] = []
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                response = await client.get(
                    f"{external_graph_client.base_url}/users",
                    params=params,
                    headers={
                        "Authorization": f"Bearer {token}",
                        "ConsistencyLevel": "eventual",
                    },
                )
            if response.status_code == 200:
                primary_users = response.json().get("value", [])
            else:
                logger.warning(
                    "Primary Entra customer search failed (%s): %s",
                    response.status_code,
                    response.text,
                )
        except Exception as exc:
            logger.warning(f"Primary Entra customer search errored: {exc}")

        for user in primary_users:
            resolved_email = _resolve_customer_email_no_upn(user)
            if not resolved_email or "@" not in resolved_email:
                continue
            if query not in resolved_email.lower():
                continue

            user_id = str(user.get("id") or "").strip()
            if not user_id:
                continue

            dedupe_key = user_id + ":" + resolved_email
            if dedupe_key in seen:
                continue
            seen.add(dedupe_key)

            users.append(
                {
                    "id": user_id,
                    "displayName": user.get("displayName") or resolved_email,
                    "email": resolved_email,
                }
            )

        if not users and "@" in query:
            try:
                identity_user = await external_graph_client.search_user_by_identity_email(
                    query,
                    issuer=settings.EXTERNAL_LOCAL_ACCOUNT_ISSUER,
                )
            except Exception as exc:
                logger.warning(f"Identity email lookup failed for '{query}': {exc}")
                identity_user = None

            if not identity_user:
                try:
                    identity_user = await _search_user_by_contact_or_identity_email(query)
                except Exception as exc:
                    logger.warning(f"Fallback contact/identity lookup failed for '{query}': {exc}")
                    identity_user = None

            if identity_user and identity_user.get("id"):
                users.append(
                    {
                        "id": str(identity_user.get("id")),
                        "displayName": identity_user.get("displayName") or query,
                        "email": _resolve_customer_email_no_upn(identity_user) or query,
                    }
                )

        users.sort(key=lambda item: item.get("email", ""))
        return {"users": users[:15]}
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error searching Entra customers: {exc}")
        raise HTTPException(status_code=500, detail="Failed to search Entra users")


@router.post("/entra-customer-partner-groups")
async def get_entra_customer_partner_groups(request: Request, body: EntraCustomerPartnerGroupsRequest):
    client_ip = get_client_ip(request)
    if not rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Too many requests")

    try:
        admin_ctx = await get_admin_context(request, body.idToken)
        logger.info(f"Admin {admin_ctx['mail']} fetching partner groups for Entra customer")

        target_user: Optional[Dict[str, Any]] = None
        if body.userId and body.userId.strip():
            target_user = {
                "id": body.userId.strip(),
                "mail": body.email or "",
                "displayName": body.email or "",
            }
        else:
            lookup_email = (body.email or "").strip().lower()
            if not lookup_email:
                raise HTTPException(status_code=400, detail="userId or email is required")

            target_user = await external_graph_client.search_user_by_identity_email(
                lookup_email,
                issuer=settings.EXTERNAL_LOCAL_ACCOUNT_ISSUER,
            )
            if not target_user:
                target_user = await _search_user_by_contact_or_identity_email(lookup_email)

        if not target_user or not target_user.get("id"):
            return {
                "user": {
                    "id": "",
                    "displayName": "",
                    "email": (body.email or "").strip().lower(),
                },
                "partnerGroups": [],
            }

        user_id = str(target_user.get("id"))
        partner_groups = await external_graph_client.get_user_group_names(user_id)
        partner_groups = sorted(
            list(
                {
                    name.strip()
                    for name in partner_groups
                    if isinstance(name, str) and name.strip().lower().startswith("partner-")
                }
            )
        )

        return {
            "user": {
                "id": user_id,
                "displayName": target_user.get("displayName") or "",
                "email": _resolve_customer_email_no_upn(target_user),
            },
            "partnerGroups": partner_groups,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(f"Error fetching Entra customer partner groups: {exc}")
        raise HTTPException(status_code=500, detail="Failed to fetch customer groups")
