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
from configurator.partner_groups import logo_id_and_allowed_ip_ids_from_display_names
from configurator.service import ConfiguratorService
from configurator.types import CurrentUser
from utils.graph_client import resolve_graph_client_and_user_for_email
from utils.session import decode_session_token
from utils.token_verification import extract_user_info, verify_access_token


# In-process Entra entitlement cache (per worker). Bounded + TTL avoids unbounded
# growth from unique emails and limits stale group membership to TTL seconds.
_ENTRA_CFG_CACHE_TTL_SECONDS = 300
_ENTRA_CFG_CACHE_MAXSIZE = 1024
_entra_cfg_cache: TTLCache[str, tuple[Optional[str], FrozenSet[str], FrozenSet[str]]] = TTLCache(
    maxsize=_ENTRA_CFG_CACHE_MAXSIZE,
    ttl=_ENTRA_CFG_CACHE_TTL_SECONDS,
)
_entra_cfg_cache_lock = RLock()

_ip_names_registry: IpNamesRegistry | None = None
_MIPS_EMPLOYEES_GROUP = "MIPS-Employees"

# auto_error=False: cookie auth is primary; Bearer is optional for backend callers.
# HTTPBearer registers OpenAPI security so Swagger UI sends Authorization reliably.
_bearer_scheme = HTTPBearer(
    auto_error=False,
    description=("Entra ID JWT"),
)

def _cache_key_for_email(email: str) -> str:
    return email.strip().lower()

def _get_cached_entitlements(
    email: str,
) -> Optional[tuple[Optional[str], FrozenSet[str], FrozenSet[str]]]:
    key = _cache_key_for_email(email)
    with _entra_cfg_cache_lock:
        return _entra_cfg_cache.get(key)

def _set_cached_entitlements(
    email: str,
    logo_id: Optional[str],
    ip_ids: FrozenSet[str],
    entra_group_display_names: FrozenSet[str],
) -> None:
    key = _cache_key_for_email(email)
    with _entra_cfg_cache_lock:
        _entra_cfg_cache[key] = (logo_id, ip_ids, entra_group_display_names)

async def _resolve_logo_entitlements(
    email: str,
) -> tuple[Optional[str], FrozenSet[str], FrozenSet[str]]:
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

    try:
        logo_id, partner_ip_ids = logo_id_and_allowed_ip_ids_from_display_names(names)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        ) from e

    ip_ids = set(partner_ip_ids)
    if _MIPS_EMPLOYEES_GROUP in names:
        ip_ids.update(_published_product_ip_ids())
    resolved_ip_ids = frozenset(ip_ids)
    _set_cached_entitlements(email, logo_id, resolved_ip_ids, entra_group_display_names)
    return logo_id, resolved_ip_ids, entra_group_display_names

async def _current_user_from_identity(email: str, display_name: str) -> CurrentUser:
    logo_id, allowed_ip_ids, entra_group_display_names = await _resolve_logo_entitlements(email)
    return {
        "userId": email,
        "email": email,
        "displayName": display_name or email.split("@")[0],
        "logoId": logo_id,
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

    - ``logoId`` comes from groups named ``partner-{logoName}-{ipId}-{logoId}``.
    - MIPS employees receive every published IP, plus any IP named by a partner group.
    - Other callers receive only IPs named by a partner group.
    - No matching partner groups: ``logoId`` is None (configurator lists stay empty).
    - More than one distinct ``logoId``: 400 until multi-logo is supported.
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
        try:
            token_payload = verify_access_token(
                bearer.credentials,
                settings.EXTERNAL_AZURE_CLIENT_ID,
            )
            user_info = extract_user_info(token_payload)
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
