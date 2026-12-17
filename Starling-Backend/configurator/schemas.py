"""
Pydantic schemas for configurator projects and configurations.

Request bodies must not carry trusted server fields (audit, status).
``logoId`` is accepted only on project create, and the server checks membership.
"""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field


class ProjectBase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, description="Display name for the project")
    description: Optional[str] = Field(None, description="Optional project description")
    color: Optional[str] = Field(None, description="Optional UI color token or hex")


class ProjectCreateRequest(ProjectBase):
    """Body for creating a project. ``logoId`` is the logo name the project belongs to."""

    logoId: str = Field(..., min_length=1)


class ProjectUpdateRequest(BaseModel):
    """Body for patching a project; all fields optional."""

    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(None, min_length=1)
    description: Optional[str] = None
    color: Optional[str] = None


class ProjectRead(BaseModel):
    """Project item as stored and returned from the API."""

    model_config = ConfigDict(extra="ignore")

    projectId: str
    logoId: str
    name: str
    description: Optional[str] = None
    color: Optional[str] = None
    ownerUserId: str
    ownerEmail: str
    ownerDisplayName: str
    configurationCount: int = 0
    createdAt: str
    updatedAt: str
    createdByUserId: str
    updatedByUserId: str


class ProjectListResponse(BaseModel):
    """Projects returned to the caller."""

    projects: list[ProjectRead]


class ProjectDetailResponse(BaseModel):
    """Single project with its configurations."""

    project: ProjectRead
    configurations: list["ConfigurationRead"]


class ConfigurationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projectId: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1)
    ipId: str = Field(
        ...,
        min_length=1,
        description="Opaque IP type id (visibility is governed by Entra partner groups).",
    )
    releaseIpVersion: int = Field(..., ge=0)
    configData: Optional[dict[str, Any]] = None


class ConfigurationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(None, min_length=1)
    configData: Optional[dict[str, Any]] = None


class ConfigurationDuplicateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    targetProjectId: Optional[str] = Field(
        None,
        description="If set, duplicate into this project; otherwise use the source project.",
    )


class ConfigurationRead(BaseModel):
    model_config = ConfigDict(extra="ignore")

    configurationId: str
    logoId: str
    projectId: str
    projectNameSnapshot: Optional[str] = None
    name: str
    ipId: Optional[str] = None
    ipDisplayName: Optional[str] = None
    releaseIpVersion: Optional[int] = None
    configSchemaVersion: Optional[str] = None
    configData: Optional[dict[str, Any]] = None
    status: str
    authorUserId: str
    authorEmail: str
    authorDisplayName: str
    createdAt: str
    updatedAt: str
    updatedByUserId: str


class ConfigurationListResponse(BaseModel):
    configurations: list[ConfigurationRead]


class IpTypeSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ipId: str
    displayName: str


class LogoIpAccess(BaseModel):
    """IP types granted through one logo."""

    model_config = ConfigDict(extra="forbid")

    logoId: str
    logoName: str
    allowedIpTypes: list[IpTypeSummary] = Field(default_factory=list)


class IpAccessResponse(BaseModel):
    """IP access entitlements derived from Entra partner groups."""

    model_config = ConfigDict(extra="forbid")

    allowedIpTypesByLogo: dict[str, LogoIpAccess] = Field(
        default_factory=dict,
        description="Membership keyed by logoName from partner-<logoName>-<ipId>-<siteId>. Each value lists the IP types granted for that logo.",
    )
    entraGroupDisplayNames: list[str] = Field(
        default_factory=list,
        description=(
            "Display names of all Entra directory groups the signed-in user belongs to. "
            "Populated in non-production environments only; always empty in production."
        ),
    )


ProjectDetailResponse.model_rebuild()
