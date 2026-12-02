from __future__ import annotations

from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

AeContainerStatus = Literal["DRAFT", "PUBLISHED", "DEPRECATED", "REVOKED"]


class AeContainerRead(BaseModel):
    """A single AE container catalog entry."""

    model_config = ConfigDict(extra="ignore")

    ipId: str
    version: str
    status: AeContainerStatus
    imageName: str
    displayName: Optional[str] = None
    imageVersion: Optional[str] = None
    repositoryUri: Optional[str] = None
    repoType: Optional[str] = None
    publishedAt: Optional[datetime] = None
    baseOs: Optional[str] = None
    supportedArchitectures: list[str] = Field(default_factory=list)
    aeVsix: Optional[str] = None
    imageTag: Optional[str] = None
    imageDigest: Optional[str] = None
    createdAt: Optional[datetime] = None
    updatedAt: datetime
    releaseNotesUrl: Optional[str] = None
    availableRegions: list[str] = Field(default_factory=list)


class AeContainerListResponse(BaseModel):
    """Containers the caller is entitled to, newest first.

    Defaults to published. Optional query ``status`` selects other statuses
    for admin and early-access callers. Optional query ``version`` returns
    one image version. ``maxResultsByIP`` caps how many are returned per IP.
    """

    containers: list[AeContainerRead]


class AeContainerAccessRequest(BaseModel):
    """Request temporary ECR pull credentials for a published container.

    Optional query ``version`` selects that image version. Omit it to use the
    latest published image.
    """

    model_config = ConfigDict(extra="forbid")

    region: str = Field(..., min_length=1)


class DevcontainerVscodeCustomizations(BaseModel):
    extensions: list[str] = Field(default_factory=list)
    settings: dict[str, Any] = Field(default_factory=dict)


class DevcontainerCustomizations(BaseModel):
    vscode: DevcontainerVscodeCustomizations


class DevcontainerInfo(BaseModel):
    """Dev Container configuration used to open the image in VS Code / Atlas Explorer."""

    name: str
    image: str
    remoteUser: str
    workspaceFolder: str
    customizations: DevcontainerCustomizations


class AeContainerAccessResponse(BaseModel):
    """Temporary registry credentials and devcontainer info for pulling an image."""

    model_config = ConfigDict(extra="forbid")

    ipId: str
    username: str
    password: str
    expiresAt: Optional[datetime] = None
    registry: Optional[str] = None
    devcontainerInfo: DevcontainerInfo


class AeContainerCreateRequest(BaseModel):
    """Create a new container catalog entry. Defaults to DRAFT status."""

    model_config = ConfigDict(extra="forbid")

    ipId: str = Field(..., min_length=1)
    imageVersion: str = Field(..., min_length=1)
    imageName: str = Field(..., min_length=1)
    displayName: Optional[str] = None
    status: AeContainerStatus = "DRAFT"
    repositoryUri: Optional[str] = None
    repoType: Optional[str] = None
    publishedAt: Optional[datetime] = None
    baseOs: Optional[str] = None
    supportedArchitectures: list[str] = Field(default_factory=list)
    aeVsix: Optional[str] = None
    imageTag: Optional[str] = None
    imageDigest: Optional[str] = None
    releaseNotesUrl: Optional[str] = None
    availableRegions: list[str] = Field(default_factory=list)


class AeContainerUpdateRequest(BaseModel):
    """Partial update for an existing container. Only set fields are changed."""

    model_config = ConfigDict(extra="forbid")

    imageName: Optional[str] = None
    displayName: Optional[str] = None
    status: Optional[AeContainerStatus] = None
    repositoryUri: Optional[str] = None
    repoType: Optional[str] = None
    publishedAt: Optional[datetime] = None
    baseOs: Optional[str] = None
    supportedArchitectures: Optional[list[str]] = None
    aeVsix: Optional[str] = None
    imageTag: Optional[str] = None
    imageDigest: Optional[str] = None
    releaseNotesUrl: Optional[str] = None
    availableRegions: Optional[list[str]] = None


class AeContainerRegionsRequest(BaseModel):
    """Replace the AWS regions where this container can be accessed."""

    model_config = ConfigDict(extra="forbid")

    availableRegions: list[str]
