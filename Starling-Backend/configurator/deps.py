"""
FastAPI dependencies: current user and configurator service wiring.
"""

from __future__ import annotations

from threading import RLock
from typing import Annotated, FrozenSet, Optional

from cachetools import TTLCache
from fastapi import Cookie, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from config.settings import settings
from configurator.ddb import ConfiguratorTables, get_configurator_tables
from configurator.ip_names import IpNamesRegistry
from configurator.partner_groups import logo_memberships_from_display_names
from configurator.service import ConfiguratorService
from configurator.types import CurrentUser
from utils.account_binding import require_token_owns_email
from utils.graph_client import resolve_graph_client_and_user_for_email
from utils.session import decode_session_token
from utils.token_verification import extract_user_info, verify_access_token


# In-process Entra entitlement cache (per worker). Bounded + TTL avoids unbounded
# growth from unique emails and limits stale group membership to TTL seconds.
_ENTRA_CFG_CACHE_TTL_SECONDS = 300
_ENTRA_CFG_CACHE_MAXSIZE = 1024
_Entitlements = tuple[dict[str, FrozenSet[str]], FrozenSet[str], FrozenSet[str]]
_entra_cfg_cache: TTLCache[str, _Entitlements] = TTLCache(
    maxsize=_ENTRA_CFG_CACHE_MAXSIZE,
    ttl=_ENTRA_CFG_CACHE_TTL_SECONDS,
)
_entra_cfg_cache_lock = RLock()

_ip_names_registry: IpNamesRegistry | None = None
_MIPS_EMPLOYEES_GROUP = "MIPS-Employees"
APP_API_ACCESS_ROLE = "App-API-Access"

# auto_error=False: cookie auth is primary; Bearer is optional for backend callers.
# HTTPBearer registers OpenAPI security so Swagger UI sends Authorization reliably.
_bearer_scheme = HTTPBearer(
    auto_error=False,
    description=("Entra ID JWT"),
)

def _cache_key_for_email(email: str) -> str:
    return email.strip().lower()

def _get_cached_entitlements(email: str) -> Optional[_Entitlements]:
    key = _cache_key_for_email(email)
    with _entra_cfg_cache_lock:
        return _entra_cfg_cache.get(key)

def _set_cached_entitlements(
    email: str,
    logos: dict[str, FrozenSet[str]],
    ip_ids: FrozenSet[str],
    entra_group_display_names: FrozenSet[str],
) -> None:
    key = _cache_key_for_email(email)
    with _entra_cfg_cache_lock:
        _entra_cfg_cache[key] = (logos, ip_ids, entra_group_display_names)

def _resolve_ip_entitlements(
    logos: dict[str, FrozenSet[str]],
    *,
    is_mips_employee: bool,
    published_ip_ids: FrozenSet[str],
) -> tuple[dict[str, FrozenSet[str]], FrozenSet[str]]:
    """Add published IPs for a MIPS employee, then return the memberships and the flat IP union."""
    if is_mips_employee and logos:
        logos = {
            logo_id: ip_ids | published_ip_ids for logo_id, ip_ids in logos.items()
        }
    allowed: set[str] = set()
    for ip_ids in logos.values():
        allowed.update(ip_ids)
    if is_mips_employee:
        allowed.update(published_ip_ids)
    return logos, frozenset(allowed)

async def _resolve_logo_entitlements(email: str) -> _Entitlements:
    cached = _get_cached_entitlements(email)
    if cached is not None:
        return cached

    resolved = await resolve_graph_client_and_user_for_email(email)
    if not resolved:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found in Entra ID",
        )
    client, graph_user, _tenant = resolved
    uid = graph_user.get("id")
    if not uid:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Entra user record missing id",
        )

    names = await client.get_user_group_display_names(uid)

    entra_group_display_names = (
        frozenset(names) if settings.ENVIRONMENT != "production" else frozenset()
    )

    is_mips_employee = _MIPS_EMPLOYEES_GROUP in names
    logos, resolved_ip_ids = _resolve_ip_entitlements(
        logo_memberships_from_display_names(names),
        is_mips_employee=is_mips_employee,
        published_ip_ids=_published_product_ip_ids() if is_mips_employee else frozenset(),
    )
    _set_cached_entitlements(email, logos, resolved_ip_ids, entra_group_display_names)
    return logos, resolved_ip_ids, entra_group_display_names

def _is_app_api_access(token_payload: dict) -> bool:
    """App-only access token granted App-API-Access.

    Entra copies app roles onto delegated access tokens and ID tokens, and
    ``verify_access_token`` only checks signature, expiry, and audience. ``idtyp``
    is the access-token claim that marks a client-credentials token; it must be
    enabled as an optional claim on this API. A delegated token also carries
    ``scp`` and stays on the user authorization path.
    """
    if token_payload.get("idtyp") != "app":
        return False
    if token_payload.get("scp"):
        return False
    roles = token_payload.get("roles") or []
    return isinstance(roles, list) and APP_API_ACCESS_ROLE in roles


def _verified_bearer_payload(token: str) -> dict:
    try:
        return verify_access_token(token, settings.EXTERNAL_AZURE_CLIENT_ID)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        ) from e


def _current_user_from_app_token(token_payload: dict) -> CurrentUser:
    """Service principal with App-API-Access: published IPs, no user groups."""
    app_id = str(token_payload.get("oid") or token_payload.get("azp") or APP_API_ACCESS_ROLE)
    return {
        "userId": app_id,
        "email": app_id,
        "displayName": APP_API_ACCESS_ROLE,
        "logos": {},
        "allowedIpIds": _published_product_ip_ids(),
        "entraGroupDisplayNames": frozenset(),
        "servicePrincipal": True,
    }


async def _current_user_from_identity(email: str, display_name: str) -> CurrentUser:
    logos, allowed_ip_ids, entra_group_display_names = await _resolve_logo_entitlements(email)
    return {
        "userId": email,
        "email": email,
        "displayName": display_name or email.split("@")[0],
        "logos": logos,
        "allowedIpIds": allowed_ip_ids,
        "entraGroupDisplayNames": entra_group_display_names,
    }


async def get_current_user(
    user_session: Optional[str] = Cookie(None),
    bearer: Annotated[
        Optional[HTTPAuthorizationCredentials],
        Depends(_bearer_scheme),
    ] = None,
) -> CurrentUser:
    """
    Configurator auth: session cookie or Entra ID Bearer JWT, plus Entra partner groups.

    - ``logos`` comes from groups named ``partner-<logoName>-<ipId>-<siteId>``, keyed by logoName.
    - ``allowedIpIds`` is the union of every logo grant. AE container routes use that set.
    - MIPS employees also receive every published IP, copied onto each logo they belong to.
    - No matching partner groups: ``logos`` is empty.
    - An app-only access token (``idtyp=app``, no delegated ``scp``) with the
      ``App-API-Access`` role receives every published IP and AE container admin access.
      It has no configurator logo. A user token that merely contains that role
      keeps the user path below.
    - Other callers receive only IPs named by a partner group.
    """
    email: Optional[str] = None
    display_name = ""

    if user_session:
        try:
            session_data = decode_session_token(user_session)
        except ValueError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session",
            ) from e

        email = session_data.get("email")
        display_name = session_data.get("displayName") or ""
        authenticated = session_data.get("authenticated", True)
        if not authenticated or not email:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    elif bearer:
        token_payload = _verified_bearer_payload(bearer.credentials)
        
        if _is_app_api_access(token_payload):
            return _current_user_from_app_token(token_payload)

        try:
            user_info = extract_user_info(token_payload)
            await require_token_owns_email(token_payload, user_info["mail"])
        except ValueError as e:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session",
            ) from e

        email = user_info["mail"]
        display_name = user_info.get("displayName") or ""
    else:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    return await _current_user_from_identity(email, display_name)


def _published_product_ip_ids() -> FrozenSet[str]:
    return get_ip_names_registry(get_configurator_tables()).snapshot().published_ids()


def get_ip_names_registry(
    tables: Annotated[ConfiguratorTables, Depends(get_configurator_tables)],
) -> IpNamesRegistry:
    global _ip_names_registry
    if _ip_names_registry is None:
        _ip_names_registry = IpNamesRegistry(tables.ip_names)
    return _ip_names_registry


def get_configurator_service(
    tables: Annotated[ConfiguratorTables, Depends(get_configurator_tables)],
    ip_names: Annotated[IpNamesRegistry, Depends(get_ip_names_registry)],
) -> ConfiguratorService:
    return ConfiguratorService(tables, ip_names)
