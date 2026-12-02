"""AE container reads and admin writes: DynamoDB-backed catalog."""

from __future__ import annotations

from typing import Any, FrozenSet

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError
from fastapi import HTTPException, status

from ae_containers.schemas import (
    AeContainerAccessResponse,
    AeContainerCreateRequest,
    AeContainerRead,
    AeContainerRegionsRequest,
    AeContainerUpdateRequest,
)
from ae_containers import ecr as ecr_vend
from config.settings import settings
from configurator.ip_names import IpNamesRegistry
from configurator.keys import now_iso
from configurator.partner_groups import normalize_ip_id
from configurator.types import CurrentUser

STATUS_PUBLISHED = "PUBLISHED"
STATUS_DRAFT = "DRAFT"
_PK_PREFIX = "PRODUCT#"
_SK_PREFIX = "IMAGE_VERSION#"


def _pk(ip_id: str) -> str:
    return f"{_PK_PREFIX}{ip_id}"

def _sk(image_version: str) -> str:
    return f"{_SK_PREFIX}{image_version}"


class AeContainersService:
    def __init__(self, table: Any, ip_names: IpNamesRegistry) -> None:
        self._table = table
        self._ip_names = ip_names

    def _query_items(self, ip_id: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        kwargs: dict[str, Any] = {
            "KeyConditionExpression": Key("PK").eq(_pk(ip_id)),
        }
        resp = self._table.query(**kwargs)
        items.extend(resp.get("Items", []))
        while last := resp.get("LastEvaluatedKey"):
            kwargs["ExclusiveStartKey"] = last
            resp = self._table.query(**kwargs)
            items.extend(resp.get("Items", []))
        return items

    @staticmethod
    def _item_version(item: dict[str, Any]) -> str:
        version = str(item.get("imageVersion") or "")
        if not version and isinstance(item.get("SK"), str) and item["SK"].startswith(_SK_PREFIX):
            version = item["SK"][len(_SK_PREFIX) :]
        return version

    def _with_statuses(
        self, ip_id: str, statuses: FrozenSet[str], version: str | None = None
    ) -> list[dict[str, Any]]:
        matched = [i for i in self._query_items(ip_id) if i.get("status") in statuses]
        if version:
            matched = [i for i in matched if self._item_version(i) == version]
        return sorted(
            matched,
            key=lambda i: str(i.get("publishedAt") or i.get("updatedAt") or ""),
            reverse=True,
        )

    @staticmethod
    def _apply_max_results(items: list[Any], max_results: int | None) -> list[Any]:
        if max_results is None:
            return items
        return items[:max_results]

    def _to_read(self, item: dict[str, Any]) -> AeContainerRead:
        data = dict(item)
        ip_id = str(data.get("productId") or "")
        data["ipId"] = ip_id
        data["version"] = self._item_version(data)
        record = self._ip_names.snapshot().get_by_id(ip_id)
       
        return AeContainerRead.model_validate(data)

    def list_published(
        self,
        allowed_ip_ids: FrozenSet[str],
        max_results_by_ip: int | None = None,
        statuses: FrozenSet[str] | None = None,
        version: str | None = None,
    ) -> list[AeContainerRead]:
        selected = statuses or frozenset({STATUS_PUBLISHED})
        items: list[dict[str, Any]] = []
        for raw_id in sorted(allowed_ip_ids):
            published = self._apply_max_results(
                self._with_statuses(normalize_ip_id(raw_id), selected, version),
                max_results_by_ip,
            )
            items.extend(published)
        items.sort(
            key=lambda i: str(i.get("publishedAt") or i.get("updatedAt") or ""),
            reverse=True,
        )
        return [self._to_read(i) for i in items]

    def get_published(
        self,
        ip_id: str,
        allowed_ip_ids: FrozenSet[str],
        max_results_by_ip: int | None = None,
        statuses: FrozenSet[str] | None = None,
        version: str | None = None,
    ) -> list[AeContainerRead]:
        normalized = normalize_ip_id(ip_id)
        if normalized not in allowed_ip_ids:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Container not found")
        selected = statuses or frozenset({STATUS_PUBLISHED})
        published = self._with_statuses(normalized, selected, version)
        if not published:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Container not found")
        return [self._to_read(i) for i in self._apply_max_results(published, max_results_by_ip)]

    def get_access(
        self,
        ip_id: str,
        region: str,
        user: CurrentUser,
        version: str | None = None,
    ) -> AeContainerAccessResponse:
        container = self.get_published(
            ip_id,
            user.get("allowedIpIds", frozenset()),
            max_results_by_ip=1,
            version=version,
        )[0]
        
        if region not in container.availableRegions:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Region not available")

        if not container.aeVsix:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Container is missing aeVsix",
            )
        
        if not settings.AE_ECR_ROLE_ARN or not settings.AE_ECR_ACCOUNT_ID:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="ECR access is not configured",
            )

        cached_ip_data = self._ip_names.snapshot().get_by_id(container.ipId)
        ip_name = cached_ip_data.display_name if cached_ip_data else container.ipId

        creds = ecr_vend.vend_pull_credentials(
            role_arn=settings.AE_ECR_ROLE_ARN,
            account_id=settings.AE_ECR_ACCOUNT_ID,
            region=region,
            repository_name=container.imageName,
            session_name=f"ecr-{user.get('userId', 'user')}",
        )

        image = f"{container.repositoryUri}/{container.imageName}:{container.imageTag}"
        
        return AeContainerAccessResponse(
            ipId=container.ipId,
            username=creds["username"],
            password=creds["password"],
            expiresAt=creds.get("expiresAt"),
            registry=creds.get("registry"),
            devcontainerInfo={
                "name": f"Atlas Explorer Development Container for {ip_name}",
                "image": image,
                "remoteUser": "ae",
                "workspaceFolder": "/home/ae",
                "customizations": {
                    "vscode": {
                        "extensions": [f"/opt/vscode-extensions/{container.aeVsix}"],
                        "settings": {
                            "settingsSync.ignoredExtensions": ["mips.atlasexplorer"],
                        },
                    }
                },
            },
        )

    def _get_item(self, ip_id: str, image_version: str) -> dict[str, Any]:
        resp = self._table.get_item(Key={"PK": _pk(ip_id), "SK": _sk(image_version)})
        item = resp.get("Item")
        if not item:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Container not found")
        return item

    def create(self, body: AeContainerCreateRequest, *, early_access: bool = False) -> AeContainerRead:
        if early_access and body.status != STATUS_DRAFT:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Early-access users can only create DRAFT containers",
            )
        ip_id = normalize_ip_id(body.ipId)
        now = now_iso()
        item = {
            "PK": _pk(ip_id),
            "SK": _sk(body.imageVersion),
            "productId": ip_id,
            "imageVersion": body.imageVersion,
            "imageName": body.imageName,
            "displayName": body.displayName,
            "status": body.status,
            "repositoryUri": body.repositoryUri,
            "repoType": body.repoType,
            "publishedAt": body.publishedAt.isoformat() if body.publishedAt else None,
            "baseOs": body.baseOs,
            "supportedArchitectures": body.supportedArchitectures,
            "aeVsix": body.aeVsix,
            "imageTag": body.imageTag,
            "imageDigest": body.imageDigest,
            "releaseNotesUrl": body.releaseNotesUrl,
            "availableRegions": body.availableRegions,
            "createdAt": now,
            "updatedAt": now,
        }
        item = {k: v for k, v in item.items() if v is not None}
        try:
            self._table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(PK) AND attribute_not_exists(SK)",
            )
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Container version already exists",
                ) from exc
            raise
        return self._to_read(item)

    def update(
        self,
        ip_id: str,
        image_version: str,
        body: AeContainerUpdateRequest,
        *,
        early_access: bool = False,
    ) -> AeContainerRead:
        normalized = normalize_ip_id(ip_id)
        item = self._get_item(normalized, image_version)
        updates = body.model_dump(mode="json", exclude_unset=True)
        if early_access:
            if "status" in updates:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Early-access users cannot change container status",
                )
            if item.get("status") != STATUS_DRAFT:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Early-access users can only update DRAFT containers",
                )
        for key, value in updates.items():
            item[key] = value
        item["updatedAt"] = now_iso()
        self._table.put_item(Item=item)
        return self._to_read(item)

    def update_regions(
        self, ip_id: str, image_version: str, body: AeContainerRegionsRequest
    ) -> AeContainerRead:
        normalized = normalize_ip_id(ip_id)
        item = self._get_item(normalized, image_version)
        item["availableRegions"] = body.availableRegions
        item["updatedAt"] = now_iso()
        self._table.put_item(Item=item)
        return self._to_read(item)
