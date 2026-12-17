from __future__ import annotations

from typing import Annotated, Any, List, Literal, Optional

from fastapi import Cookie, Depends, HTTPException, status

from ae_containers.ddb import get_ae_containers_table
from ae_containers.service import AeContainersService
from configurator.deps import get_current_user, get_ip_names_registry
from configurator.ip_names import IpNamesRegistry
from configurator.types import CurrentUser
from utils.graph_client import resolve_graph_client_and_user_for_email
from utils.logger import logger
from utils.session import decode_session_token

__all__ = [
    "CurrentUser",
    "get_current_user",
    "get_ae_containers_service",
    "require_ae_admin",
    "require_container_editor",
    "can_view_all_container_statuses",
]

ContainerEditorRole = Literal["admin", "early_access"]

# Entra group: ae-container-admins
AE_CONTAINERS_ADMIN_GROUP_ID = "bc685a76-6046-4d8e-882f-df0ce222d25c"
# Entra group: ae-container-early-access
AE_CONTAINERS_EARLY_ACCESS_GROUP_ID = "dd5d9ab6-a311-4bc5-807c-77f0a4935d96"


def get_ae_containers_service(
    table: Annotated[Any, Depends(get_ae_containers_table)],
    ip_names: Annotated[IpNamesRegistry, Depends(get_ip_names_registry)],
) -> AeContainersService:
    return AeContainersService(table, ip_names)


def _group_ids_from_session(user_session: str) -> List[str]:
    try:
        session_data = decode_session_token(user_session)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        ) from e
    groups = session_data.get("groups") or []
    return [g for g in groups if isinstance(g, str)]


async def _group_ids_from_graph(email: str) -> List[str]:
    """Resolve Entra group IDs via Graph. Access tokens typically omit the groups claim."""
    resolved = await resolve_graph_client_and_user_for_email(email)
    if not resolved:
        logger.warning("AE admin Graph lookup failed: user not found for %s", email)
        return []

    client, graph_user, _tenant = resolved
    uid = graph_user.get("id")
    if not uid:
        logger.warning("AE admin Graph lookup failed: missing user id for %s", email)
        return []

    return list(await client.get_user_group_memberships(uid) or [])


async def _caller_group_ids(user: CurrentUser, user_session: Optional[str]) -> List[str]:
    if user_session:
        return _group_ids_from_session(user_session)
    # App tokens have no Entra user. Callers treat them as admins before this lookup.
    if user.get("servicePrincipal"):
        return []
    return await _group_ids_from_graph(user["email"])


async def _container_editor_role(
    user: CurrentUser,
    user_session: Optional[str],
) -> Optional[ContainerEditorRole]:
    """App tokens are admins. Users are admins or early-access by Entra group."""
    if user.get("servicePrincipal"):
        return "admin"

    group_ids = await _caller_group_ids(user, user_session)
    if AE_CONTAINERS_ADMIN_GROUP_ID in group_ids:
        return "admin"
    early_access_group_id = AE_CONTAINERS_EARLY_ACCESS_GROUP_ID
    if early_access_group_id and early_access_group_id in group_ids:
        return "early_access"
    return None


async def can_view_all_container_statuses(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    user_session: Optional[str] = Cookie(None),
) -> bool:
    """True for app tokens, ae-container-admins, and ae-containers-earlyAccess."""
    return await _container_editor_role(user, user_session) is not None


async def require_container_editor(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    user_session: Optional[str] = Cookie(None),
) -> ContainerEditorRole:
    """Allow app tokens, ae-container-admins, or ae-container-early-access. Admins win if both match."""
    role = await _container_editor_role(user, user_session)
    if role is None:
        logger.warning("AE container edit denied for %s", user.get("email"))
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AE container admin or early-access required",
        )
    return role


async def require_ae_admin(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    user_session: Optional[str] = Cookie(None),
) -> CurrentUser:
    """Require an app token or membership in ae-container-admins."""
    if await _container_editor_role(user, user_session) != "admin":
        logger.warning("AE admin access denied for %s", user.get("email"))
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="AE admin access required",
        )
    return user
