"""
Configurator API: projects and configurations backed by DynamoDB.

When ``logoId`` is unset (no ``partner-*`` Entra groups assigned):
- List endpoints return 200 with empty collections.
- Single-resource GET returns 404 (does not reveal existence).
- Mutations return 403.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, status
from starlette.responses import Response

from config.settings import settings
from configurator.deps import (
    get_configurator_service,
    get_current_user,
    get_ip_names_registry,
)
from configurator.types import CurrentUser
from configurator.ip_names import IpNamesRegistry
from configurator.schemas import (
    ConfigurationCreateRequest,
    ConfigurationDuplicateRequest,
    ConfigurationListResponse,
    ConfigurationRead,
    ConfigurationUpdateRequest,
    IpAccessResponse,
    IpTypeSummary,
    ProjectCreateRequest,
    ProjectDetailResponse,
    ProjectListResponse,
    ProjectRead,
    ProjectUpdateRequest,
)
from configurator.service import ConfiguratorService

router = APIRouter(
    prefix="/configurator",
    tags=["Configurator"],
)


def _logo_id_for_list(user: CurrentUser) -> str | None:
    """Logo scope for collection reads; None yields empty lists."""
    lid = user.get("logoId")
    return lid if lid else None


def _logo_id_for_write(user: CurrentUser) -> str:
    """Logo scope for mutations; missing scope is a 403."""
    lid = user.get("logoId")
    if not lid:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No partner Entra groups assigned for configurator access",
        )
    return lid


def _logo_id_for_read_one(user: CurrentUser, *, resource: str) -> str:
    """Logo scope for single-resource reads; missing scope is a 404."""
    lid = user.get("logoId")
    if not lid:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{resource} not found",
        )
    return lid


def _allowed_ip_types(
    user: CurrentUser, ip_names: IpNamesRegistry
) -> list[IpTypeSummary]:
    snap = ip_names.snapshot()
    allowed: list[IpTypeSummary] = []
    for ip_id in sorted(user.get("allowedIpIds", frozenset())):
        record = snap.get_by_id(ip_id)
        if record is not None:
            allowed.append(IpTypeSummary(ipId=record.ip_id, displayName=record.display_name))
    return allowed


@router.get(
    "/ip-access",
    response_model=IpAccessResponse,
    status_code=status.HTTP_200_OK,
    summary="List IP types the current user can access",
)
def list_ip_access(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    ip_names: Annotated[IpNamesRegistry, Depends(get_ip_names_registry)],
) -> IpAccessResponse:
    """
    IP access entitlements for the signed-in user.

    MIPS employees receive every published IP. Draft and archived IPs, and
    callers who are not MIPS employees, require an Entra partner group for
    that IP. ``entraGroupDisplayNames`` is populated in non-production only.
    """
    entra_group_display_names: list[str] = []
    if settings.ENVIRONMENT != "production":
        entra_group_display_names = sorted(
            current_user.get("entraGroupDisplayNames", frozenset())
        )

    return IpAccessResponse(
        logoId=current_user.get("logoId"),
        allowedIpTypes=_allowed_ip_types(current_user, ip_names),
        entraGroupDisplayNames=entra_group_display_names,
    )


@router.get(
    "/projects",
    response_model=ProjectListResponse,
    status_code=status.HTTP_200_OK,
    summary="List projects",
    response_description="All projects for the authenticated user's logo (Entra partner groups)",
)
def list_projects(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ProjectListResponse:
    """Return all projects for ``current_user.logoId`` (partition ``ORG#<logoId>``)."""
    lid = _logo_id_for_list(current_user)
    if not lid:
        return ProjectListResponse(projects=[])
    projects = svc.list_projects(lid)
    return ProjectListResponse(projects=projects)


@router.post(
    "/projects",
    response_model=ProjectRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create project",
)
def create_project(
    body: ProjectCreateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ProjectRead:
    """Create a project under the caller's logo; server sets id, owner, audit fields, and configuration count."""
    return svc.create_project(
        _logo_id_for_write(current_user),
        current_user,
        body.name,
        body.description,
        body.color,
    )


@router.get(
    "/projects/{project_id}",
    response_model=ProjectDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Get project and configurations",
)
def get_project(
    project_id: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ProjectDetailResponse:
    """Return one project and configurations the caller may view (same logo; IP-filtered)."""
    lid = _logo_id_for_read_one(current_user, resource="Project")
    project, configurations = svc.get_project_detail(lid, project_id, current_user)
    return ProjectDetailResponse(project=project, configurations=configurations)


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectRead,
    status_code=status.HTTP_200_OK,
    summary="Update project",
)
def patch_project(
    project_id: str,
    body: ProjectUpdateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ProjectRead:
    """Update name, description, and/or color for a project under your logo."""
    return svc.update_project(
        _logo_id_for_write(current_user), current_user, project_id, body
    )


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete project",
)
def delete_project(
    project_id: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> Response:
    """Delete a project only if it has no configurations (``configurationCount == 0``)."""
    svc.delete_project(_logo_id_for_write(current_user), project_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/configurations",
    response_model=ConfigurationListResponse,
    status_code=status.HTTP_200_OK,
    summary="List configurations",
)
def list_configurations(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ConfigurationListResponse:
    """List configurations for the caller's logo (filtered by IP visibility)."""
    lid = _logo_id_for_list(current_user)
    if not lid:
        return ConfigurationListResponse(configurations=[])
    configurations = svc.list_configurations(lid, current_user)
    return ConfigurationListResponse(configurations=configurations)


@router.get(
    "/configurations/{configuration_id}",
    response_model=ConfigurationRead,
    status_code=status.HTTP_200_OK,
    summary="Get configuration",
)
def get_configuration(
    configuration_id: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ConfigurationRead:
    """Get a configuration by id if it exists under your logo and IP rules allow read."""
    lid = _logo_id_for_read_one(current_user, resource="Configuration")
    return svc.get_configuration(lid, configuration_id, current_user)


@router.post(
    "/configurations",
    response_model=ConfigurationRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create configuration",
)
def create_configuration(
    body: ConfigurationCreateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ConfigurationRead:
    """Create a draft configuration under a project for an allowed IP; increments the project's configuration count."""
    return svc.create_configuration(
        _logo_id_for_write(current_user),
        current_user,
        body.projectId,
        body.name,
        body.ipId,
        body.releaseIpVersion,
        body.configData,
    )


@router.post(
    "/configurations/{configuration_id}/duplicate",
    response_model=ConfigurationRead,
    status_code=status.HTTP_201_CREATED,
    summary="Duplicate configuration",
)
def duplicate_configuration(
    configuration_id: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
    body: ConfigurationDuplicateRequest = Body(default_factory=ConfigurationDuplicateRequest),
) -> ConfigurationRead:
    """Duplicate a configuration; optional target project must be under the same logo."""
    return svc.duplicate_configuration(
        _logo_id_for_write(current_user),
        current_user,
        configuration_id,
        body.targetProjectId,
    )


@router.patch(
    "/configurations/{configuration_id}",
    response_model=ConfigurationRead,
    status_code=status.HTTP_200_OK,
    summary="Update configuration",
)
def patch_configuration(
    configuration_id: str,
    body: ConfigurationUpdateRequest,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> ConfigurationRead:
    """Update name and/or config data; only the author may update. Refreshes GSI1 sort key."""
    return svc.update_configuration(
        _logo_id_for_write(current_user),
        current_user,
        configuration_id,
        body.name,
        body.configData,
    )


@router.delete(
    "/configurations/{configuration_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
    summary="Delete configuration",
)
def delete_configuration(
    configuration_id: str,
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
) -> Response:
    """Delete a draft configuration; only the author may delete. Decrements project count."""
    svc.delete_configuration(_logo_id_for_write(current_user), current_user, configuration_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
