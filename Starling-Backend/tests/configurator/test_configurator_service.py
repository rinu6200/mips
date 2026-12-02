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
        "logoId": "acme",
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
    tables.projects.get_item.return_value = {
        "Item": {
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
    }
    err = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException", "Message": "x"}},
        "DeleteItem",
    )
    tables.projects.delete_item.side_effect = err
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.delete_project("acme", "p1")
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
        svc.get_configuration("acme", "c1", reader)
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
                "type": "t",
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
        svc.update_configuration("acme", user, "c1", "new", None)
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
    tables.projects.get_item.return_value = {"Item": item}
    svc = ConfiguratorService(tables, ip_names)
    out = svc.update_project(
        "acme", user, "p1", ProjectUpdateRequest(name=None, description=None, color=None)
    )
    assert out.projectId == "p1"
    tables.projects.update_item.assert_not_called()


# ============================================================================
# Additional Comprehensive Unit Tests for configurator/service.py branches
# ============================================================================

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
    from configurator.service import configuration_visible_to_user

    # 1. user without logoId
    no_logo_user = dict(user)
    no_logo_user["logoId"] = None
    assert not configuration_visible_to_user({"logoId": "acme"}, no_logo_user, ip_names)

    # 2. Mismatched logoId
    assert not configuration_visible_to_user({"logoId": "other"}, user, ip_names)

    # 3. ip_id is None -> author matching vs non-matching
    item_no_ip = {"logoId": "acme", "ipId": None, "authorUserId": "user-1"}
    assert configuration_visible_to_user(item_no_ip, user, ip_names)
    assert not configuration_visible_to_user(dict(item_no_ip, authorUserId="user-2"), user, ip_names)

    # 4. Unknown ipId in registry
    item_unknown_ip = {"logoId": "acme", "ipId": "unknown-ip-999"}
    assert not configuration_visible_to_user(item_unknown_ip, user, ip_names)

    # 5. Known ipId but not in user's allowedIpIds
    restricted_user = dict(user, allowedIpIds=frozenset({"ip8527"}))
    assert not configuration_visible_to_user({"logoId": "acme", "ipId": "ip2401"}, restricted_user, ip_names)


def test_reraise_conditional_branches():
    from configurator.service import _reraise_conditional

    # 1. ConditionalCheckFailedException -> raises HTTPException
    cond_exc = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
    with pytest.raises(HTTPException) as ei:
        _reraise_conditional(cond_exc, http_status=404, detail="Not found")
    assert ei.value.status_code == 404

    # 2. Other ClientError -> re-raises
    other_exc = ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}}, "UpdateItem")
    with pytest.raises(ClientError):
        _reraise_conditional(other_exc, http_status=404, detail="Not found")


def test_create_configuration_validation_errors(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    svc = ConfiguratorService(tables, ip_names)

    # Disallowed IP -> 403
    with pytest.raises(HTTPException) as ei_403:
        svc.create_configuration("acme", user, "p1", "config", "disallowed-ip", 1, {})
    assert ei_403.value.status_code == 403

    # Unknown IP -> 400
    with pytest.raises(HTTPException) as ei_400:
        svc.create_configuration("acme", dict(user, allowedIpIds=frozenset({"unknown-ip"})), "p1", "config", "unknown-ip", 1, {})
    assert ei_400.value.status_code == 400


def test_delete_project_conditional_failed(
    tables: ConfiguratorTables, ip_names: IpNamesRegistry
):
    # Mock require_logo_project
    tables.projects.get_item.return_value = {
        "Item": {"pk": "ORG#acme", "sk": "PROJECT#p1", "projectId": "p1", "logoId": "acme"}
    }
    tables.projects.delete_item.side_effect = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException"}}, "DeleteItem"
    )
    svc = ConfiguratorService(tables, ip_names)
    with pytest.raises(HTTPException) as ei:
        svc.delete_project("acme", "p1")
    assert ei.value.status_code == 400


def _project_item():
    return {
        "pk": "ORG#acme",
        "sk": "PROJECT#p1",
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
    tables.projects.get_item.return_value = {"Item": _project_item()}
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
        "acme", "p1", user
    )

    assert project.projectId == "p1"
    assert [cfg.configurationId for cfg in configurations] == ["c1"]


def test_create_configuration_writes_item_and_adjusts_count(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.get_item.return_value = {"Item": _project_item()}
    svc = ConfiguratorService(tables, ip_names)

    result = svc.create_configuration(
        "acme", user, "p1", "Config", "ip2401", 3, {"answer": 42}
    )

    assert result.name == "Config"
    assert result.projectId == "p1"
    tables.configurations.put_item.assert_called_once()
    tables.projects.update_item.assert_called_once()
    assert tables.projects.update_item.call_args.kwargs["ExpressionAttributeValues"][":one"] == 1


def test_create_configuration_rolls_back_when_project_count_update_fails(
    tables: ConfiguratorTables, user: CurrentUser, ip_names: IpNamesRegistry
):
    tables.projects.get_item.return_value = {"Item": _project_item()}
    tables.projects.update_item.side_effect = ClientError(
        {"Error": {"Code": "InternalServerError", "Message": "update failed"}},
        "UpdateItem",
    )
    svc = ConfiguratorService(tables, ip_names)

    with pytest.raises(ClientError, match="update failed"):
        svc.create_configuration("acme", user, "p1", "Config", "ip2401", 1, {})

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
    tables.projects.get_item.return_value = {"Item": _project_item()}
    tables.configurations.update_item.return_value = {
        "Attributes": {**source, "name": "Updated"}
    }
    svc = ConfiguratorService(tables, ip_names)

    duplicate = svc.duplicate_configuration("acme", user, "source", None)
    assert duplicate.name == "Original (copy)"
    assert duplicate.configurationId != "source"
    assert tables.configurations.put_item.call_count == 1

    updated = svc.update_configuration("acme", user, "source", "Updated", {"b": 2})
    assert updated.name == "Updated"
    assert "configData" in tables.configurations.update_item.call_args.kwargs["ExpressionAttributeNames"].values()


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
    svc = ConfiguratorService(tables, ip_names)

    assert svc.update_configuration("acme", user, "source", None, None).configurationId == "source"
    tables.configurations.update_item.assert_not_called()

    submitted = {**source, "status": "SUBMITTED"}
    tables.configurations.query.return_value = {"Items": [submitted]}
    with pytest.raises(HTTPException) as exc:
        svc.delete_configuration("acme", user, "source")
    assert exc.value.status_code == 400
    tables.configurations.delete_item.assert_not_called()

    tables.configurations.query.return_value = {"Items": [source]}
    svc.delete_configuration("acme", user, "source")
    tables.configurations.delete_item.assert_called_once()
    tables.projects.update_item.assert_called_once()
