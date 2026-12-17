"""
Configurator persistence: DynamoDB access and authorization rules.
"""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any, Optional

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError
from fastapi import HTTPException, status

from configurator.ddb import ConfiguratorTables
from configurator.ip_names import IpNamesRegistry
from configurator.types import CurrentUser
from configurator.keys import (
    make_config_by_id_gsi_pk,
    make_config_pk,
    make_config_sk,
    make_org_config_gsi_pk,
    make_org_config_gsi_sk,
    make_project_pk,
    make_project_sk,
    now_iso,
)
from configurator.partner_groups import ip_allowed
from configurator.schemas import (
    ConfigurationRead,
    ProjectRead,
    ProjectUpdateRequest,
)

STATUS_DRAFT = "DRAFT"

INDEX_ORG_CONFIGURATIONS = "OrganizationConfigurationsIndex"
INDEX_CONFIGURATION_BY_ID = "ConfigurationByIdIndex"
INDEX_PROJECT_BY_ID = "ProjectByIdIndex"


def _row_logo_id(item: dict[str, Any]) -> str:
    """Dynamo item may use ``logoId`` (new) or ``organizationId`` (legacy)."""
    v = item.get("logoId")
    if v is not None and str(v).strip() != "":
        return str(v).strip()
    legacy = item.get("organizationId")
    return str(legacy or "").strip()


def _stored_ip_id(item: dict[str, Any]) -> Optional[str]:
    raw = item.get("ipId")
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None
    return str(raw).strip()


def configuration_visible_to_user(
    item: dict[str, Any], user: CurrentUser, ip_names: IpNamesRegistry
) -> bool:
    """
    Whether the caller may *read* this configuration in listings and GET.

    The row's logo must be one of the user's logos. If ip is unset, only the
    author sees the row; otherwise ``ipId`` must be known and granted for that logo.
    """
    allowed_ip_ids = user.get("logos", {}).get(_row_logo_id(item))
    if allowed_ip_ids is None:
        return False
    ip_id = _stored_ip_id(item)
    if ip_id is None:
        return item.get("authorUserId") == user["userId"]
    if ip_names.snapshot().get_by_id(ip_id) is None:
        return False
    return ip_allowed(ip_id, allowed_ip_ids)


def _is_conditional_check_failed(exc: ClientError) -> bool:
    return exc.response["Error"]["Code"] == "ConditionalCheckFailedException"


def _reraise_conditional(
    exc: ClientError,
    *,
    http_status: int,
    detail: str,
) -> None:
    if _is_conditional_check_failed(exc):
        raise HTTPException(status_code=http_status, detail=detail) from exc
    raise exc


def _visible_configurations(
    items: list[dict[str, Any]], user: CurrentUser, ip_names: IpNamesRegistry
) -> list[ConfigurationRead]:
    configs = [
        _item_to_configuration(i, ip_names)
        for i in items
        if configuration_visible_to_user(i, user, ip_names)
    ]
    configs.sort(key=lambda c: c.updatedAt, reverse=True)
    return configs


def _author_audit_fields(user: CurrentUser, ts: str) -> dict[str, Any]:
    return {
        "authorUserId": user["userId"],
        "authorEmail": user["email"],
        "authorDisplayName": user["displayName"],
        "createdAt": ts,
        "updatedAt": ts,
        "updatedByUserId": user["userId"],
    }


def _configuration_gsi_keys(
    logo_id: str, project_id: str, configuration_id: str, ts: str
) -> dict[str, str]:
    return {
        "pk": make_config_pk(project_id),
        "sk": make_config_sk(configuration_id),
        "gsi1pk": make_org_config_gsi_pk(logo_id),
        "gsi1sk": make_org_config_gsi_sk(ts, configuration_id),
        "gsi2pk": make_config_by_id_gsi_pk(configuration_id),
    }


def _build_configuration_item(
    *,
    configuration_id: str,
    logo_id: str,
    project_id: str,
    project_name: str,
    name: str,
    user: CurrentUser,
    ts: str,
    ip_id: str,
    release_ip_version: Any,
    config_data: Optional[dict[str, Any]],
    config_schema_version: Any = None,
) -> dict[str, Any]:
    return {
        **_configuration_gsi_keys(logo_id, project_id, configuration_id, ts),
        "configurationId": configuration_id,
        "logoId": logo_id,
        "projectId": project_id,
        "projectNameSnapshot": project_name,
        "name": name,
        "ipId": ip_id,
        "releaseIpVersion": release_ip_version,
        "configSchemaVersion": config_schema_version,
        "configData": config_data,
        "status": STATUS_DRAFT,
        **_author_audit_fields(user, ts),
    }


def _require_configuration_visible(
    item: dict[str, Any], user: CurrentUser, ip_names: IpNamesRegistry
) -> None:
    if not configuration_visible_to_user(item, user, ip_names):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Configuration not found",
        )


def _require_configuration_author(
    item: dict[str, Any], user: CurrentUser, *, action: str
) -> None:
    if item.get("authorUserId") != user["userId"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Only the author can {action} this configuration",
        )


def _to_int(value: Any, default: int = 0) -> int:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return int(value)
    return int(value)


def _item_to_project(item: dict[str, Any]) -> ProjectRead:
    return ProjectRead(
        projectId=item["projectId"],
        logoId=_row_logo_id(item),
        name=item["name"],
        description=item.get("description"),
        color=item.get("color"),
        ownerUserId=item["ownerUserId"],
        ownerEmail=item["ownerEmail"],
        ownerDisplayName=item["ownerDisplayName"],
        configurationCount=_to_int(item.get("configurationCount"), 0),
        createdAt=item["createdAt"],
        updatedAt=item["updatedAt"],
        createdByUserId=item["createdByUserId"],
        updatedByUserId=item["updatedByUserId"],
    )


def _item_to_configuration(
    item: dict[str, Any], ip_names: IpNamesRegistry
) -> ConfigurationRead:
    ip_id = _stored_ip_id(item)
    record = ip_names.snapshot().get_by_id(ip_id) if ip_id else None
    return ConfigurationRead(
        configurationId=item["configurationId"],
        logoId=_row_logo_id(item),
        projectId=item["projectId"],
        projectNameSnapshot=item.get("projectNameSnapshot"),
        name=item["name"],
        ipId=ip_id,
        ipDisplayName=record.display_name if record else None,
        releaseIpVersion=item.get("releaseIpVersion"),
        configSchemaVersion=item.get("configSchemaVersion"),
        configData=item.get("configData"),
        status=item["status"],
        authorUserId=item["authorUserId"],
        authorEmail=item["authorEmail"],
        authorDisplayName=item["authorDisplayName"],
        createdAt=item["createdAt"],
        updatedAt=item["updatedAt"],
        updatedByUserId=item["updatedByUserId"],
    )


class ConfiguratorService:
    def __init__(self, tables: ConfiguratorTables, ip_names: IpNamesRegistry) -> None:
        self._projects = tables.projects
        self._configurations = tables.configurations
        self._ip_names = ip_names

    def _get_project_items_by_id(self, project_id: str) -> list[dict[str, Any]]:
        resp = self._projects.query(
            IndexName=INDEX_PROJECT_BY_ID,
            KeyConditionExpression=Key("projectId").eq(project_id),
        )
        return [
            item
            for item in resp.get("Items", [])
            if str(item.get("sk", "")).startswith("PROJECT#")
        ]

    def _require_member_project(self, user: CurrentUser, project_id: str) -> dict[str, Any]:
        """Load a project by id. A row whose logo is outside the caller's memberships is not found."""
        items = self._get_project_items_by_id(project_id)
        if len(items) == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found",
            )
        if len(items) > 1:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Data inconsistency: multiple projects for the same id",
            )
        item = items[0]
        if _row_logo_id(item) not in (user.get("logos") or {}):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Project not found",
            )
        return item

    def _get_configuration_items_by_id(self, configuration_id: str) -> list[dict[str, Any]]:
        resp = self._configurations.query(
            IndexName=INDEX_CONFIGURATION_BY_ID,
            KeyConditionExpression=Key("gsi2pk").eq(make_config_by_id_gsi_pk(configuration_id)),
        )
        return list(resp.get("Items", []))

    def _get_configuration_item_strict(self, configuration_id: str) -> dict[str, Any]:
        items = self._get_configuration_items_by_id(configuration_id)
        if len(items) == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Configuration not found",
            )
        if len(items) > 1:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Data inconsistency: multiple configurations for the same id",
            )
        return items[0]

    def _put_configuration_item(self, item: dict[str, Any]) -> None:
        try:
            self._configurations.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_409_CONFLICT,
                detail="Configuration already exists",
            )

    def _adjust_configuration_count(
        self,
        logo_id: str,
        project_id: str,
        user: CurrentUser,
        ts: str,
        delta: int,
        *,
        rollback_config_key: Optional[dict[str, str]] = None,
    ) -> None:
        count_value_key = ":one" if delta > 0 else ":neg"
        expr_values: dict[str, Any] = {
            count_value_key: delta,
            ":ua": ts,
            ":ub": user["userId"],
        }
        condition = "attribute_exists(pk)"
        if delta < 0:
            expr_values[":one"] = 1
            condition = "attribute_exists(pk) AND configurationCount >= :one"
        try:
            self._projects.update_item(
                Key={
                    "pk": make_project_pk(logo_id),
                    "sk": make_project_sk(project_id),
                },
                UpdateExpression=(
                    f"ADD configurationCount {count_value_key} SET #ua = :ua, #ub = :ub"
                ),
                ExpressionAttributeNames={"#ua": "updatedAt", "#ub": "updatedByUserId"},
                ExpressionAttributeValues=expr_values,
                ConditionExpression=condition,
            )
        except ClientError as exc:
            if rollback_config_key is not None:
                self._configurations.delete_item(Key=rollback_config_key)
            if delta < 0 and _is_conditional_check_failed(exc):
                return
            raise

    def list_projects(self, logo_id: str) -> list[ProjectRead]:
        resp = self._projects.query(
            KeyConditionExpression=Key("pk").eq(make_project_pk(logo_id)),
        )
        items = [
            i
            for i in resp.get("Items", [])
            if str(i.get("sk", "")).startswith("PROJECT#")
        ]
        projects = [_item_to_project(i) for i in items]
        projects.sort(key=lambda p: p.updatedAt, reverse=True)
        return projects

    def get_project_detail(
        self, user: CurrentUser, project_id: str
    ) -> tuple[ProjectRead, list[ConfigurationRead]]:
        proj_item = self._require_member_project(user, project_id)
        project = _item_to_project(proj_item)

        cfg_resp = self._configurations.query(
            KeyConditionExpression=Key("pk").eq(make_config_pk(project_id)),
        )
        raw_items = [
            i
            for i in cfg_resp.get("Items", [])
            if str(i.get("sk", "")).startswith("CONFIG#")
        ]
        return project, _visible_configurations(raw_items, user, self._ip_names)

    def create_project(
        self,
        logo_id: str,
        user: CurrentUser,
        name: str,
        description: Optional[str],
        color: Optional[str],
    ) -> ProjectRead:
        project_id = str(uuid.uuid4())
        ts = now_iso()
        item = {
            "pk": make_project_pk(logo_id),
            "sk": make_project_sk(project_id),
            "projectId": project_id,
            "logoId": logo_id,
            "name": name,
            "description": description,
            "color": color,
            "ownerUserId": user["userId"],
            "ownerEmail": user["email"],
            "ownerDisplayName": user["displayName"],
            "configurationCount": 0,
            "createdAt": ts,
            "updatedAt": ts,
            "createdByUserId": user["userId"],
            "updatedByUserId": user["userId"],
        }
        try:
            self._projects.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_409_CONFLICT,
                detail="Project already exists",
            )
        return _item_to_project(item)

    def update_project(
        self,
        user: CurrentUser,
        project_id: str,
        body: ProjectUpdateRequest,
    ) -> ProjectRead:
        proj = self._require_member_project(user, project_id)
        logo_id = _row_logo_id(proj)
        if body.name is None and body.description is None and body.color is None:
            return _item_to_project(proj)

        expr_names: dict[str, str] = {}
        expr_values: dict[str, Any] = {}
        set_parts: list[str] = []
        idx = 0

        def add_set(field: str, value: Any) -> None:
            nonlocal idx
            nk = f"#f{idx}"
            vk = f":v{idx}"
            idx += 1
            expr_names[nk] = field
            expr_values[vk] = value
            set_parts.append(f"{nk} = {vk}")

        if body.name is not None:
            add_set("name", body.name)
        if body.description is not None:
            add_set("description", body.description)
        if body.color is not None:
            add_set("color", body.color)

        ts = now_iso()
        expr_names["#ua"] = "updatedAt"
        expr_names["#ub"] = "updatedByUserId"
        expr_values[":ua"] = ts
        expr_values[":ub"] = user["userId"]
        set_parts.append("#ua = :ua")
        set_parts.append("#ub = :ub")

        update_expression = "SET " + ", ".join(set_parts)
        try:
            resp = self._projects.update_item(
                Key={
                    "pk": make_project_pk(logo_id),
                    "sk": make_project_sk(project_id),
                },
                UpdateExpression=update_expression,
                ExpressionAttributeNames=expr_names,
                ExpressionAttributeValues=expr_values,
                ConditionExpression="attribute_exists(pk) AND attribute_exists(sk)",
                ReturnValues="ALL_NEW",
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_404_NOT_FOUND,
                detail="Project not found",
            )
        return _item_to_project(resp["Attributes"])

    def delete_project(self, user: CurrentUser, project_id: str) -> None:
        proj = self._require_member_project(user, project_id)
        logo_id = _row_logo_id(proj)
        try:
            self._projects.delete_item(
                Key={
                    "pk": make_project_pk(logo_id),
                    "sk": make_project_sk(project_id),
                },
                ConditionExpression="configurationCount = :z",
                ExpressionAttributeValues={":z": 0},
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete project: remove configurations first or count is non-zero",
            )

    def list_configurations(self, logo_id: str, user: CurrentUser) -> list[ConfigurationRead]:
        resp = self._configurations.query(
            IndexName=INDEX_ORG_CONFIGURATIONS,
            KeyConditionExpression=Key("gsi1pk").eq(make_org_config_gsi_pk(logo_id)),
        )
        return _visible_configurations(list(resp.get("Items", [])), user, self._ip_names)

    def get_configuration(
        self, configuration_id: str, user: CurrentUser
    ) -> ConfigurationRead:
        item = self._get_configuration_item_strict(configuration_id)
        _require_configuration_visible(item, user, self._ip_names)
        return _item_to_configuration(item, self._ip_names)

    def create_configuration(
        self,
        user: CurrentUser,
        project_id: str,
        name: str,
        ip_id: str,
        release_ip_version: int,
        config_data: Optional[dict[str, Any]],
    ) -> ConfigurationRead:
        if self._ip_names.snapshot().get_by_id(ip_id) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unknown ipId",
            )
        proj = self._require_member_project(user, project_id)
        logo_id = _row_logo_id(proj)
        if not ip_allowed(ip_id, user["logos"][logo_id]):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No permission to create configurations for this IP type",
            )
        configuration_id = str(uuid.uuid4())
        ts = now_iso()
        item = _build_configuration_item(
            configuration_id=configuration_id,
            logo_id=logo_id,
            project_id=project_id,
            project_name=proj.get("name", ""),
            name=name,
            user=user,
            ts=ts,
            ip_id=ip_id,
            release_ip_version=int(release_ip_version),
            config_data=config_data,
        )
        self._put_configuration_item(item)
        self._adjust_configuration_count(
            logo_id,
            project_id,
            user,
            ts,
            delta=1,
            rollback_config_key={"pk": item["pk"], "sk": item["sk"]},
        )
        return _item_to_configuration(item, self._ip_names)

    def duplicate_configuration(
        self,
        user: CurrentUser,
        source_configuration_id: str,
        target_project_id: Optional[str],
    ) -> ConfigurationRead:
        source = self._get_configuration_item_strict(source_configuration_id)
        _require_configuration_visible(source, user, self._ip_names)

        resolved_project_id = target_project_id or source["projectId"]
        proj = self._require_member_project(user, resolved_project_id)
        logo_id = _row_logo_id(proj)
        ip_id = _stored_ip_id(source)
        if ip_id is not None and not ip_allowed(ip_id, user["logos"][logo_id]):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No permission to create configurations for this IP type",
            )

        new_id = str(uuid.uuid4())
        ts = now_iso()
        base_name = source.get("name", "Configuration")
        new_item = _build_configuration_item(
            configuration_id=new_id,
            logo_id=logo_id,
            project_id=resolved_project_id,
            project_name=proj.get("name", ""),
            name=f"{base_name} (copy)",
            user=user,
            ts=ts,
            ip_id=source.get("ipId", ""),
            release_ip_version=source.get("releaseIpVersion"),
            config_data=source.get("configData"),
            config_schema_version=source.get("configSchemaVersion"),
        )
        self._put_configuration_item(new_item)
        self._adjust_configuration_count(
            logo_id,
            resolved_project_id,
            user,
            ts,
            delta=1,
            rollback_config_key={"pk": new_item["pk"], "sk": new_item["sk"]},
        )
        return _item_to_configuration(new_item, self._ip_names)

    def update_configuration(
        self,
        user: CurrentUser,
        configuration_id: str,
        name: Optional[str],
        config_data: Optional[dict[str, Any]],
    ) -> ConfigurationRead:
        item = self._get_configuration_item_strict(configuration_id)
        _require_configuration_visible(item, user, self._ip_names)
        _require_configuration_author(item, user, action="update")
        if name is None and config_data is None:
            return _item_to_configuration(item, self._ip_names)

        ts = now_iso()
        new_gsi1sk = make_org_config_gsi_sk(ts, configuration_id)

        expr_names: dict[str, str] = {
            "#ua": "updatedAt",
            "#ub": "updatedByUserId",
            "#g1s": "gsi1sk",
        }
        expr_values: dict[str, Any] = {
            ":ua": ts,
            ":ub": user["userId"],
            ":g1s": new_gsi1sk,
        }
        set_parts = ["#ua = :ua", "#ub = :ub", "#g1s = :g1s"]

        if name is not None:
            expr_names["#n"] = "name"
            expr_values[":n"] = name
            set_parts.append("#n = :n")
        if config_data is not None:
            expr_names["#cd"] = "configData"
            expr_values[":cd"] = config_data
            set_parts.append("#cd = :cd")

        update_expression = "SET " + ", ".join(set_parts)
        try:
            resp = self._configurations.update_item(
                Key={"pk": item["pk"], "sk": item["sk"]},
                UpdateExpression=update_expression,
                ExpressionAttributeNames=expr_names,
                ExpressionAttributeValues=expr_values,
                ConditionExpression="attribute_exists(pk) AND attribute_exists(sk)",
                ReturnValues="ALL_NEW",
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_404_NOT_FOUND,
                detail="Configuration not found",
            )
        return _item_to_configuration(resp["Attributes"], self._ip_names)

    def delete_configuration(self, user: CurrentUser, configuration_id: str) -> None:
        item = self._get_configuration_item_strict(configuration_id)
        _require_configuration_visible(item, user, self._ip_names)
        _require_configuration_author(item, user, action="delete")
        if item.get("status") != STATUS_DRAFT:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Only configurations in DRAFT status can be deleted",
            )

        project_id = item["projectId"]
        logo_id = _row_logo_id(item)
        ts = now_iso()

        try:
            self._configurations.delete_item(
                Key={"pk": item["pk"], "sk": item["sk"]},
                ConditionExpression="#st = :draft",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={":draft": STATUS_DRAFT},
            )
        except ClientError as exc:
            _reraise_conditional(
                exc,
                http_status=status.HTTP_400_BAD_REQUEST,
                detail="Configuration could not be deleted (status may have changed)",
            )

        self._adjust_configuration_count(logo_id, project_id, user, ts, delta=-1)
