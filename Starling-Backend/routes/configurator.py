"""
Configurator API: projects and configurations backed by DynamoDB.

When the caller has no partner-group logos:
- List endpoints return 200 with empty collections.
- A single project whose logo is not a membership is 404.
- Creating a project under a logo they do not belong to is 403.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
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
    LogoIpAccess,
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


def _logo_ids_for_list(user: CurrentUser, logo_ids: list[str] | None) -> list[str]:
    """Logos to query. An omitted list is every membership. Any other logo is 403."""
    memberships = user.get("logos") or {}
    requested = [logo_id.strip() for logo_id in (logo_ids or []) if logo_id and logo_id.strip()]
    if not requested:
        return list(memberships)
    unknown = [logo_id for logo_id in requested if logo_id not in memberships]
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Logo is not in your memberships",
        )
    return list(dict.fromkeys(requested))


def _require_member_logo(user: CurrentUser, logo_id: str) -> str:
    """Logo for project create. Membership is checked before DynamoDB."""
    if logo_id not in (user.get("logos") or {}):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Logo is not in your memberships",
        )
    return logo_id


def _logo_access(user: CurrentUser, ip_names: IpNamesRegistry) -> dict[str, LogoIpAccess]:
    """One entry per logo. IP types come from that logo's grants, not the flat union."""
    snap = ip_names.snapshot()
    logos: dict[str, LogoIpAccess] = {}
    for logo_id, allowed_ip_ids in user.get("logos", {}).items():
        allowed: list[IpTypeSummary] = []
        for ip_id in sorted(allowed_ip_ids):
            record = snap.get_by_id(ip_id)
            if record is not None:
                allowed.append(IpTypeSummary(ipId=record.ip_id, displayName=record.display_name))
        logos[logo_id] = LogoIpAccess(
            logoId=logo_id,
            logoName=logo_id,
            allowedIpTypes=allowed,
        )
    return logos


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

    ``allowedIpTypesByLogo`` is keyed by logo name. Each entry lists the IP types
    granted for that logo, including published IPs for a MIPS employee.
    ``entraGroupDisplayNames`` is populated in non-production only.
    """
    entra_group_display_names: list[str] = []
    if settings.ENVIRONMENT != "production":
        entra_group_display_names = sorted(
            current_user.get("entraGroupDisplayNames", frozenset())
        )

    return IpAccessResponse(
        allowedIpTypesByLogo=_logo_access(current_user, ip_names),
        entraGroupDisplayNames=entra_group_display_names,
    )


@router.get(
    "/projects",
    response_model=ProjectListResponse,
    status_code=status.HTTP_200_OK,
    summary="List projects",
    response_description="Projects for the caller's logos, or for the requested logo names",
)
def list_projects(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    svc: Annotated[ConfiguratorService, Depends(get_configurator_service)],
    logoIds: Annotated[list[str] | None, Query()] = None,
) -> ProjectListResponse:
    """Return projects for every membership, or for the requested logo names."""
    projects = [
        project
        for logo_id in _logo_ids_for_list(current_user, logoIds)
        for project in svc.list_projects(logo_id)
    ]
    projects.sort(key=lambda project: project.updatedAt, reverse=True)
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
    """Create a project under ``body.logoId``. The caller must belong to that logo."""
    return svc.create_project(
        _require_member_logo(current_user, body.logoId),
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
    """Return one project and the configurations visible under its logo's IP grants."""
    project, configurations = svc.get_project_detail(current_user, project_id)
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
    """Update name, description, and/or color. The project's logo must be a membership."""
    return svc.update_project(current_user, project_id, body)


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
    svc.delete_project(current_user, project_id)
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
    logoIds: Annotated[list[str] | None, Query()] = None,
) -> ConfigurationListResponse:
    """List configurations for every membership, or for the requested logo names."""
    configurations = [
        configuration
        for logo_id in _logo_ids_for_list(current_user, logoIds)
        for configuration in svc.list_configurations(logo_id, current_user)
    ]
    configurations.sort(key=lambda configuration: configuration.updatedAt, reverse=True)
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
    """Get a configuration by id when its logo is a membership and its IP is granted there."""
    return svc.get_configuration(configuration_id, current_user)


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
    """Create a draft configuration under a project. The project's logo supplies the scope."""
    return svc.create_configuration(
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
    """Duplicate a configuration into a project the caller can access. The copy takes that project's logo."""
    return svc.duplicate_configuration(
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
    svc.delete_configuration(current_user, configuration_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
