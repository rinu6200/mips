"""AE Containers API: catalog access and temporary ECR credentials for Atlas Explorer images."""

from __future__ import annotations

from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status

from ae_containers.deps import (
    can_view_all_container_statuses,
    get_ae_containers_service,
    get_current_user,
    require_ae_admin,
    require_container_editor,
)
from ae_containers.schemas import (
    AeContainerAccessRequest,
    AeContainerAccessResponse,
    AeContainerCreateRequest,
    AeContainerListResponse,
    AeContainerRead,
    AeContainerRegionsRequest,
    AeContainerStatus,
    AeContainerUpdateRequest,
)
from ae_containers.service import AeContainersService
from configurator.types import CurrentUser

router = APIRouter(
    prefix="/ae-containers",
    tags=["AE Containers"],
)

_PUBLISHED_STATUSES = frozenset({"PUBLISHED"})
_MAX_RESULTS_BY_IP_DOC = (
    "Optional ``maxResultsByIP`` caps how many containers are returned "
    "for each IP. Omit it to return all."
)
_MAX_RESULTS_BY_IP_QUERY = Query(
    ge=1,
    description="Max containers to return per IP. Omit to return all.",
)
_VERSION_QUERY = Query(
    min_length=1,
    description="Exact image version. Omit to return every matching container.",
)
_STATUS_QUERY = Query(
    alias="status",
    description=(
        "Container status. Repeat to combine. Defaults to PUBLISHED. "
        "DRAFT, DEPRECATED, and REVOKED require AE container admin or early-access."
    ),
)
_AUTH = (
    "Authenticate with a ``user_session`` cookie or ``Authorization: Bearer`` token. "
    "MIPS employees and app-only tokens (``idtyp=app``) with the ``App-API-Access`` role can access every "
    "published IP. Draft and archived IPs, and other callers, require an Entra partner "
    "group for that IP."
)
_ADMIN_AUTH = (
    "Requires AE container admin access. "
    "App-only tokens (``idtyp=app``) with the ``App-API-Access`` role are admins. "
    "Authenticate with a ``user_session`` cookie or ``Authorization: Bearer`` token."
)
_EDITOR_AUTH = (
    "Requires AE container admin or early-access. "
    "App-only tokens (``idtyp=app``) with the ``App-API-Access`` role are admins. "
    "Early-access callers can create only ``DRAFT`` containers and can update only "
    "containers that are already ``DRAFT``, without changing ``status``. "
    "Authenticate with a ``user_session`` cookie or ``Authorization: Bearer`` token."
)

_USER_RESPONSES = {
    401: {"description": "Not authenticated"},
    403: {"description": "Not allowed to view containers with this status"},
    404: {"description": "Container not found or not published"},
}


def _statuses_for_caller(
    requested: list[AeContainerStatus],
    can_view_all_statuses: bool,
) -> frozenset[str]:
    if not requested:
        return _PUBLISHED_STATUSES
    statuses = frozenset(requested)
    if not statuses <= _PUBLISHED_STATUSES and not can_view_all_statuses:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not allowed to view containers with this status",
        )
    return statuses

_ADMIN_RESPONSES = {
    401: {"description": "Not authenticated"},
    403: {"description": "AE container admin access required"},
    404: {"description": "Container not found"},
}
_EDITOR_RESPONSES = {
    401: {"description": "Not authenticated"},
    403: {"description": "AE container admin or early-access required"},
    404: {"description": "Container not found"},
}


@router.post(
    "/admin",
    response_model=AeContainerRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a container",
    description=(
        "Create a catalog entry for an IP image version. "
        "Status defaults to ``DRAFT`` (allowed: ``DRAFT``, ``PUBLISHED``, "
        "``DEPRECATED``, ``REVOKED``). Early-access callers may only send ``DRAFT``.\n\n"
        + _EDITOR_AUTH
    ),
    response_description="Created container",
    responses={
        **_EDITOR_RESPONSES,
        201: {"description": "Container created"},
        409: {"description": "This IP + image version already exists"},
    },
)
def create_container(
    body: AeContainerCreateRequest,
    role: Annotated[str, Depends(require_container_editor)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
) -> AeContainerRead:
    return svc.create(body, early_access=role == "early_access")


@router.put(
    "/admin/{ip_id}/{image_version}",
    response_model=AeContainerRead,
    summary="Update a container",
    description=(
        "Update an existing container. Only fields included in the body are changed. "
        "Early-access callers can update a ``DRAFT`` container and cannot change ``status``.\n\n"
        + _EDITOR_AUTH
    ),
    response_description="Updated container",
    responses=_EDITOR_RESPONSES,
)
def update_container(
    ip_id: Annotated[str, Path(description="IP product ID")],
    image_version: Annotated[str, Path(description="Image version")],
    body: AeContainerUpdateRequest,
    role: Annotated[str, Depends(require_container_editor)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
) -> AeContainerRead:
    return svc.update(ip_id, image_version, body, early_access=role == "early_access")


@router.put(
    "/admin/{ip_id}/{image_version}/regions",
    response_model=AeContainerRead,
    summary="Set available regions",
    description=(
        "Replace the AWS regions where this container may be accessed. "
        "Access requests must use one of these regions.\n\n"
        + _ADMIN_AUTH
    ),
    response_description="Updated container",
    responses=_ADMIN_RESPONSES,
)
def update_container_regions(
    ip_id: Annotated[str, Path(description="IP product ID")],
    image_version: Annotated[str, Path(description="Image version")],
    body: AeContainerRegionsRequest,
    _: Annotated[CurrentUser, Depends(require_ae_admin)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
) -> AeContainerRead:
    return svc.update_regions(ip_id, image_version, body)


@router.get(
    "",
    response_model=AeContainerListResponse,
    summary="List containers",
    description=(
        "Return containers for IPs the caller can access, newest first. "
        "Defaults to **PUBLISHED**. Admin and early-access callers may pass "
        "``status`` to include other statuses.\n\n"
        + _MAX_RESULTS_BY_IP_DOC
        + "\n\n"
        + _AUTH
    ),
    response_description="Entitled containers",
    responses={
        401: {"description": "Not authenticated"},
        403: {"description": "Not allowed to view containers with this status"},
    },
)
def list_containers(
    user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
    can_view_all_statuses: Annotated[bool, Depends(can_view_all_container_statuses)],
    maxResultsByIP: Annotated[
        Optional[int],
        _MAX_RESULTS_BY_IP_QUERY,
    ] = None,
    container_status: Annotated[
        list[AeContainerStatus],
        _STATUS_QUERY,
    ] = [],
    version: Annotated[Optional[str], _VERSION_QUERY] = None,
) -> AeContainerListResponse:
    statuses = _statuses_for_caller(container_status, can_view_all_statuses)
    return AeContainerListResponse(
        containers=svc.list_published(
            user.get("allowedIpIds", frozenset()),
            maxResultsByIP,
            statuses,
            version,
        )
    )


@router.get(
    "/{ip_id}",
    response_model=AeContainerListResponse,
    summary="Get containers for an IP",
    description=(
        "Return containers for an IP, newest first. Defaults to **PUBLISHED**. "
        "Admin and early-access callers may pass ``status`` to include other statuses. "
        "Returns 404 if none match, or the caller cannot access this IP.\n\n"
        + _MAX_RESULTS_BY_IP_DOC
        + "\n\n"
        + _AUTH
    ),
    response_description="Containers for this IP",
    responses=_USER_RESPONSES,
)
def get_container(
    ip_id: Annotated[str, Path(description="IP product ID")],
    user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
    can_view_all_statuses: Annotated[bool, Depends(can_view_all_container_statuses)],
    maxResultsByIP: Annotated[
        Optional[int],
        _MAX_RESULTS_BY_IP_QUERY,
    ] = None,
    container_status: Annotated[
        list[AeContainerStatus],
        _STATUS_QUERY,
    ] = [],
    version: Annotated[Optional[str], _VERSION_QUERY] = None,
) -> AeContainerListResponse:
    statuses = _statuses_for_caller(container_status, can_view_all_statuses)
    return AeContainerListResponse(
        containers=svc.get_published(
            ip_id,
            user.get("allowedIpIds", frozenset()),
            maxResultsByIP,
            statuses,
            version,
        )
    )


@router.post(
    "/{ip_id}/access",
    response_model=AeContainerAccessResponse,
    summary="Get temporary pull credentials",
    description=(
        "Return short-lived ECR credentials and ``devcontainerInfo`` for a "
        "published image. Pass ``version`` to select that image version. "
        "Omit it to use the latest published image.\n\n"
        "- ``region`` must be listed in the container's ``availableRegions``\n"
        "- ``aeVsix`` must be set on the container\n"
        "- Re-request after ``expiresAt``\n\n"
        + _AUTH
    ),
    response_description="Temporary credentials and devcontainer info",
    responses={
        **_USER_RESPONSES,
        400: {"description": "Invalid region or missing ``aeVsix``"},
        503: {"description": "ECR access is not configured"},
    },
)
def access_container(
    ip_id: Annotated[str, Path(description="IP product ID")],
    body: AeContainerAccessRequest,
    user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[AeContainersService, Depends(get_ae_containers_service)],
    version: Annotated[Optional[str], _VERSION_QUERY] = None,
) -> AeContainerAccessResponse:
    return svc.get_access(ip_id, body.region, user, version)
