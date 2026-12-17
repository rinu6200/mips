"""Unit tests for ConfiguratorService with mocked DynamoDB tables."""

from unittest.mock import MagicMock

import pytest
from botocore.exceptions import ClientError
from fastapi import HTTPException

from configurator.ddb import ConfiguratorTables
from configurator.ip_names import IpNameRecord, IpNamesRegistry
from configurator.types import CurrentUser
from configurator.keys import make_project_pk, make_project_sk
from configurator.schemas import ProjectUpdateRequest
from configurator.service import ConfiguratorService, configuration_visible_to_user


@pytest.fixture
def tables() -> ConfiguratorTables:
    return ConfiguratorTables(
        projects=MagicMock(),
        configurations=MagicMock(),
        ip_names=MagicMock(),
    )


@pytest.fixture
def ip_names() -> IpNamesRegistry:
    registry = MagicMock(spec=IpNamesRegistry)
    snap = MagicMock()

    def get_by_id(ip_id: str) -> IpNameRecord | None:
        if ip_id == "ip2401":
            return IpNameRecord(ip_id="ip2401", display_name="M8500")
        return None

    snap.get_by_id.side_effect = get_by_id
    registry.snapshot.return_value = snap
    return registry


@pytest.fixture
def user() -> CurrentUser:
    return {
        "userId": "user-1",
        "email": "test@example.com",
        "displayName": "Test User",
        "logos": {
            "acme": frozenset({"ip2401", "ip8527"}),
        },
        "allowedIpIds": frozenset({"ip2401", "ip8527"}),
        "entraGroupDisplayNames": frozenset(),
    }


def test_list_projects_queries_pk(tables: ConfiguratorTables, ip_names: IpNamesRegistry):
    tables.projects.query.return_value = {
        "Items": [
            {
                "pk": "ORG#acme",
                "sk": "PROJECT#p1",
                "projectId": "p1",
                "logoId": "acme",
                "name": "A",
                "ownerUserId": "user-1",
                "ownerEmail": "test@example.com",
                "ownerDisplayName": "Test User",
                "configurationCount": 0,
                "createdAt": "2026-01-01T00:00:00.000Z",
                "updatedAt": "2026-01-02T00:00:00.000Z",
                "createdByUserId": "user-1",
                "updatedByUserId": "user-1",
            }
        ]
    }
    svc = ConfiguratorService(tables, ip_names)
    out = svc.list_projects("acme")
    assert len(out) == 1
    assert out[0].projectId == "p1"
    tables.projects.query.assert_called_once()


def test_create_project_put_item(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.put_item.return_value = {}
    svc = ConfiguratorService(tables, ip_names)
    proj = svc.create_project("acme", user, "Name", "Desc", "#000")
    assert proj.name == "Name"
    assert proj.configurationCount == 0
    tables.projects.put_item.assert_called_once()
    call_kw = tables.projects.put_item.call_args.kwargs
    assert "Item" in call_kw
    assert call_kw["Item"]["logoId"] == "acme"
    assert call_kw["Item"]["ownerUserId"] == "user-1"


def test_delete_project_conditional_failure(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.query.return_value = {
        "Items": [
            {
                "pk": make_project_pk("acme"),
                "sk": make_project_sk("p1"),
                "projectId": "p1",
                "logoId": "acme",
                "name": "A",
                "ownerUserId": "user-1",
                "ownerEmail": "e",
                "ownerDisplayName": "U",
                "configurationCount": 1,
                "createdAt": "t",
                "updatedAt": "t",
                "createdByUserId": "user-1",
                "updatedByUserId": "user-1",
            }
        ]
    }
    err = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException", "Message": "x"}},
        "DeleteItem",
    )
    tables.projects.delete_item.side_effect = err
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.delete_project(user, "p1")
    assert ei.value.status_code == 400


def _legacy_configuration_item(*, author_user_id: str = "user-1") -> dict:
    """Dynamo row without ``type`` (pre-type migration)."""
    return {
        "pk": "PROJECT#p1",
        "sk": "CONFIG#c-legacy",
        "configurationId": "c-legacy",
        "logoId": "acme",
        "projectId": "p1",
        "name": "Legacy",
        "status": "DRAFT",
        "authorUserId": author_user_id,
        "authorEmail": "test@example.com",
        "authorDisplayName": "Test User",
        "createdAt": "2026-01-01T00:00:00.000Z",
        "updatedAt": "2026-01-02T00:00:00.000Z",
        "updatedByUserId": author_user_id,
        "gsi1pk": "ORG#acme",
        "gsi1sk": "CONFIG##c-legacy",
        "gsi2pk": "CONFIG#c-legacy",
    }


def test_list_configurations_legacy_row_without_type_visible_to_author(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.configurations.query.return_value = {"Items": [_legacy_configuration_item()]}
    svc = ConfiguratorService(tables, ip_names)
    out = svc.list_configurations("acme", user)
    assert len(out) == 1
    assert out[0].configurationId == "c-legacy"
    assert out[0].ipId is None
    assert out[0].ipDisplayName is None


def test_list_configurations_legacy_row_without_type_hidden_from_other_users(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.configurations.query.return_value = {
        "Items": [_legacy_configuration_item(author_user_id="other-author")]
    }
    svc = ConfiguratorService(tables, ip_names)
    out = svc.list_configurations("acme", user)
    assert out == []


def test_configuration_visible_to_user_blank_type_treated_like_missing(
    user: CurrentUser, ip_names: IpNamesRegistry
):
    item = _legacy_configuration_item()
    item["type"] = "   "
    assert configuration_visible_to_user(item, user, ip_names) is True
    other: CurrentUser = {**user, "userId": "other"}
    assert configuration_visible_to_user(item, other, ip_names) is False


def test_get_configuration_by_id_wrong_logo_returns_not_found(
    tables: ConfiguratorTables, ip_names: IpNamesRegistry
):
    tables.configurations.query.return_value = {
        "Items": [
            {
                "pk": "PROJECT#p1",
                "sk": "CONFIG#c1",
                "configurationId": "c1",
                "logoId": "other",
                "projectId": "p1",
                "name": "n",
                "type": "t",
                "status": "DRAFT",
                "authorUserId": "user-1",
                "authorEmail": "e",
                "authorDisplayName": "d",
                "createdAt": "t",
                "updatedAt": "t",
                "updatedByUserId": "user-1",
                "releaseIpVersion": 7,
                "gsi1pk": "ORG#other",
                "gsi1sk": "CONFIG#t#c1",
                "gsi2pk": "CONFIG#c1",
            }
        ]
    }
    svc = ConfiguratorService(tables, ip_names)
    reader: CurrentUser = {
        "userId": "user-1",
        "email": "test@example.com",
        "displayName": "Test User",
        "logoId": "acme",
        "allowedIpIds": frozenset({"ip2401"}),
    }
    with pytest.raises(HTTPException) as ei:
        svc.get_configuration("c1", reader)
    assert ei.value.status_code == 404


def test_update_configuration_author_only(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.configurations.query.return_value = {
        "Items": [
            {
                "pk": "PROJECT#p1",
                "sk": "CONFIG#c1",
                "configurationId": "c1",
                "logoId": "acme",
                "projectId": "p1",
                "name": "n",
                "ipId": "ip2401",
                "status": "DRAFT",
                "authorUserId": "someone-else",
                "authorEmail": "e",
                "authorDisplayName": "d",
                "createdAt": "t",
                "updatedAt": "t",
                "updatedByUserId": "user-1",
                "gsi1pk": "ORG#acme",
                "gsi1sk": "CONFIG#t#c1",
                "gsi2pk": "CONFIG#c1",
            }
        ]
    }
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.update_configuration(user, "c1", "new", None)
    assert ei.value.status_code == 403


def test_patch_project_no_fields_returns_existing(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    item = {
        "pk": make_project_pk("acme"),
        "sk": make_project_sk("p1"),
        "projectId": "p1",
        "logoId": "acme",
        "name": "A",
        "ownerUserId": "user-1",
        "ownerEmail": "e",
        "ownerDisplayName": "U",
        "configurationCount": 0,
        "createdAt": "t",
        "updatedAt": "t",
        "createdByUserId": "user-1",
        "updatedByUserId": "user-1",
    }
    tables.projects.query.return_value = {"Items": [item]}
    svc = ConfiguratorService(tables, ip_names)
    out = svc.update_project(
        user, "p1", ProjectUpdateRequest(name=None, description=None, color=None)
    )
    assert out.projectId == "p1"
    tables.projects.update_item.assert_not_called()


def test_row_logo_id_and_stored_ip_id_branches():
    from configurator.service import _row_logo_id, _stored_ip_id

    assert _row_logo_id({"logoId": "logo123"}) == "logo123"
    assert _row_logo_id({"logoId": "   "}) == ""
    assert _row_logo_id({"logoId": None, "organizationId": "legacyOrg"}) == "legacyOrg"
    assert _row_logo_id({}) == ""

    assert _stored_ip_id({"ipId": "ip2401"}) == "ip2401"
    assert _stored_ip_id({"ipId": "   "}) is None
    assert _stored_ip_id({}) is None


def test_configuration_visible_to_user_branches(user: CurrentUser, ip_names: IpNamesRegistry):
    no_logo_user = {**user, "logos": {}}
    assert not configuration_visible_to_user({"logoId": "acme"}, no_logo_user, ip_names)

    assert not configuration_visible_to_user({"logoId": "other"}, user, ip_names)

    item_no_ip = {"logoId": "acme", "ipId": None, "authorUserId": "user-1"}
    assert configuration_visible_to_user(item_no_ip, user, ip_names)
    assert not configuration_visible_to_user(
        dict(item_no_ip, authorUserId="user-2"), user, ip_names
    )

    item_unknown_ip = {"logoId": "acme", "ipId": "unknown-ip-999"}
    assert not configuration_visible_to_user(item_unknown_ip, user, ip_names)

    restricted_user = {**user, "logos": {"acme": frozenset({"ip8527"})}}
    assert not configuration_visible_to_user(
        {"logoId": "acme", "ipId": "ip2401"}, restricted_user, ip_names
    )


def test_reraise_conditional_branches():
    from configurator.service import _reraise_conditional

    cond_exc = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem"
    )
    with pytest.raises(HTTPException) as ei:
        _reraise_conditional(cond_exc, http_status=404, detail="Not found")
    assert ei.value.status_code == 404

    other_exc = ClientError(
        {"Error": {"Code": "ProvisionedThroughputExceededException"}}, "UpdateItem"
    )
    with pytest.raises(ClientError):
        _reraise_conditional(other_exc, http_status=404, detail="Not found")


def test_create_configuration_unknown_ip_returns_400(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei_400:
        svc.create_configuration(user, "p1", "config", "unknown-ip", 1, {})
    assert ei_400.value.status_code == 400
    tables.projects.query.assert_not_called()


def _member_project_item() -> dict:
    return {
        "pk": make_project_pk("acme"),
        "sk": make_project_sk("p1"),
        "projectId": "p1",
        "logoId": "acme",
        "name": "Project",
        "ownerUserId": "user-1",
        "ownerEmail": "test@example.com",
        "ownerDisplayName": "Test User",
        "configurationCount": 0,
        "createdAt": "created",
        "updatedAt": "updated",
        "createdByUserId": "user-1",
        "updatedByUserId": "user-1",
    }


def test_get_project_detail_filters_rows_and_configuration_visibility(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.query.return_value = {"Items": [_member_project_item()]}
    tables.configurations.query.return_value = {
        "Items": [
            {
                **_legacy_configuration_item(),
                "pk": "PROJECT#p1",
                "sk": "CONFIG#c1",
                "configurationId": "c1",
                "projectId": "p1",
                "ipId": "ip2401",
                "status": "DRAFT",
            },
            {"sk": "PROJECT#not-a-configuration", "configurationId": "ignored"},
        ]
    }

    project, configurations = ConfiguratorService(tables, ip_names).get_project_detail(
        user, "p1"
    )

    assert project.projectId == "p1"
    assert [cfg.configurationId for cfg in configurations] == ["c1"]
    assert tables.projects.query.call_args.kwargs["IndexName"] == "ProjectByIdIndex"


def test_create_configuration_writes_item_and_adjusts_count(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.query.return_value = {"Items": [_member_project_item()]}
    svc = ConfiguratorService(tables, ip_names)

    result = svc.create_configuration(user, "p1", "Config", "ip2401", 3, {"answer": 42})

    assert result.name == "Config"
    assert result.projectId == "p1"
    assert result.logoId == "acme"
    tables.configurations.put_item.assert_called_once()
    tables.projects.update_item.assert_called_once()
    assert tables.projects.update_item.call_args.kwargs["ExpressionAttributeValues"][":one"] == 1


def test_create_configuration_rolls_back_when_project_count_update_fails(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.query.return_value = {"Items": [_member_project_item()]}
    tables.projects.update_item.side_effect = ClientError(
        {"Error": {"Code": "InternalServerError", "Message": "update failed"}},
        "UpdateItem",
    )
    svc = ConfiguratorService(tables, ip_names)

    with pytest.raises(ClientError, match="update failed"):
        svc.create_configuration(user, "p1", "Config", "ip2401", 1, {})

    tables.configurations.delete_item.assert_called_once()


def test_duplicate_configuration_and_update_success(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    source = {
        **_legacy_configuration_item(),
        "pk": "PROJECT#p1",
        "sk": "CONFIG#source",
        "configurationId": "source",
        "logoId": "acme",
        "projectId": "p1",
        "name": "Original",
        "ipId": "ip2401",
        "releaseIpVersion": 7,
        "configData": {"a": 1},
        "configSchemaVersion": "2",
    }
    tables.configurations.query.return_value = {"Items": [source]}
    tables.projects.query.return_value = {"Items": [_member_project_item()]}
    tables.configurations.update_item.return_value = {
        "Attributes": {**source, "name": "Updated"}
    }
    svc = ConfiguratorService(tables, ip_names)

    duplicate = svc.duplicate_configuration(user, "source", None)
    assert duplicate.name == "Original (copy)"
    assert duplicate.configurationId != "source"
    assert tables.configurations.put_item.call_count == 1

    updated = svc.update_configuration(user, "source", "Updated", {"b": 2})
    assert updated.name == "Updated"
    assert (
        "configData"
        in tables.configurations.update_item.call_args.kwargs[
            "ExpressionAttributeNames"
        ].values()
    )


def test_update_configuration_no_changes_and_delete_rules(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    source = {
        **_legacy_configuration_item(),
        "pk": "PROJECT#p1",
        "sk": "CONFIG#source",
        "configurationId": "source",
        "logoId": "acme",
        "projectId": "p1",
        "status": "DRAFT",
    }
    tables.configurations.query.return_value = {"Items": [source]}
    tables.projects.query.return_value = {"Items": [_member_project_item()]}
    svc = ConfiguratorService(tables, ip_names)

    assert svc.update_configuration(user, "source", None, None).configurationId == "source"
    tables.configurations.update_item.assert_not_called()

    submitted = {**source, "status": "SUBMITTED"}
    tables.configurations.query.return_value = {"Items": [submitted]}
    with pytest.raises(HTTPException) as exc:
        svc.delete_configuration(user, "source")
    assert exc.value.status_code == 400
    tables.configurations.delete_item.assert_not_called()

    tables.configurations.query.return_value = {"Items": [source]}
    svc.delete_configuration(user, "source")
    tables.configurations.delete_item.assert_called_once()
    tables.projects.update_item.assert_called_once()


def _project_item(logo_id: str, project_id: str) -> dict:
    return {
        "pk": make_project_pk(logo_id),
        "sk": make_project_sk(project_id),
        "projectId": project_id,
        "logoId": logo_id,
        "name": "P",
        "configurationCount": 0,
    }


def test_create_configuration_uses_the_project_logo_grant(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    user["logos"] = {
        "acme": frozenset({"ip2401"}),
        "other": frozenset(),
    }

    project = {"Items": [_project_item("other", "p1")]}
    tables.projects.query.side_effect = [{"Items": []}, project, project]
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as missing:
        svc.create_configuration(user, "missing", "n", "ip2401", 1, None)
    assert missing.value.status_code == 404

    with pytest.raises(HTTPException) as denied:
        svc.create_configuration(user, "p1", "n", "ip2401", 1, None)
    assert denied.value.status_code == 403

    user["logos"]["other"] = frozenset({"ip2401"})
    created = svc.create_configuration(user, "p1", "n", "ip2401", 1, None)
    assert created.logoId == "other"
    assert tables.configurations.put_item.call_args.kwargs["Item"]["logoId"] == "other"


def _source_configuration() -> dict:
    return {
        "pk": "PROJECT#p1",
        "sk": "CONFIG#c1",
        "configurationId": "c1",
        "logoId": "acme",
        "projectId": "p1",
        "name": "n",
        "ipId": "ip2401",
        "status": "DRAFT",
        "authorUserId": "user-1",
        "authorEmail": "e",
        "authorDisplayName": "d",
        "createdAt": "t",
        "updatedAt": "t",
        "updatedByUserId": "user-1",
        "gsi2pk": "CONFIG#c1",
    }


def test_duplicate_configuration_into_a_project_in_another_logo(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    user["logos"]["other"] = frozenset({"ip2401"})
    tables.configurations.query.return_value = {"Items": [_source_configuration()]}
    tables.projects.query.return_value = {"Items": [_project_item("other", "other-project")]}
    svc = ConfiguratorService(tables, ip_names)
    created = svc.duplicate_configuration(user, "c1", "other-project")
    assert created.logoId == "other"
    assert created.projectId == "other-project"
    copied = tables.configurations.put_item.call_args.kwargs["Item"]
    assert copied["logoId"] == "other"


def test_duplicate_configuration_rejects_an_ip_the_target_logo_does_not_grant(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    user["logos"]["other"] = frozenset()
    tables.configurations.query.return_value = {"Items": [_source_configuration()]}
    tables.projects.query.return_value = {"Items": [_project_item("other", "other-project")]}
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.duplicate_configuration(user, "c1", "other-project")
    assert ei.value.status_code == 403


def test_duplicate_configuration_hides_a_project_outside_membership(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.configurations.query.return_value = {"Items": [_source_configuration()]}
    tables.projects.query.return_value = {"Items": [_project_item("secret", "other-project")]}
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.duplicate_configuration(user, "c1", "other-project")
    assert ei.value.status_code == 404


def test_project_by_id_hides_a_logo_outside_membership(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.query.return_value = {"Items": [_project_item("other", "p1")]}
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.get_project_detail(user, "p1")
    assert ei.value.status_code == 404
    assert tables.projects.query.call_args.kwargs["IndexName"] == "ProjectByIdIndex"
