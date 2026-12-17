"""Tests for configurator configuration routes (mocked service)."""

from functools import partial
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from application import app
from configurator.deps import get_configurator_service, get_current_user
from configurator.schemas import ConfigurationRead


@pytest.fixture
def client():
    return TestClient(app)


def _user(logo_id: str | None = "acme") -> dict:
    logos = {}
    if logo_id:
        logos = {logo_id: frozenset({"ip2401"})}
    return {
        "userId": "user-1",
        "email": "test@example.com",
        "displayName": "Test User",
        "logos": logos,
        "allowedIpIds": frozenset({"ip2401"}),
    }


@pytest.fixture(autouse=True)
def clear_overrides():
    app.dependency_overrides[get_current_user] = partial(_user, "acme")
    yield
    app.dependency_overrides.clear()


def _sample_configuration() -> ConfigurationRead:
    return ConfigurationRead(
        configurationId="c1",
        logoId="acme",
        projectId="p1",
        projectNameSnapshot="P",
        name="Cfg",
        ipId="ip2401",
        ipDisplayName="M8500",
        releaseIpVersion=7,
        configSchemaVersion=None,
        configData={"a": 1},
        status="DRAFT",
        authorUserId="user-1",
        authorEmail="test@example.com",
        authorDisplayName="Test User",
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        updatedByUserId="user-1",
    )


def test_list_configurations(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_configurations.return_value = [_sample_configuration()]
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/configurations")
    assert r.status_code == 200
    assert len(r.json()["configurations"]) == 1
    mock_svc.list_configurations.assert_called_once()
    assert mock_svc.list_configurations.call_args[0][0] == "acme"


def test_list_configurations_rejects_logo_outside_membership(client: TestClient):
    mock_svc = MagicMock()
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/configurations", params={"logoIds": ["other"]})
    assert r.status_code == 403
    mock_svc.list_configurations.assert_not_called()


def test_get_configuration(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_configuration.return_value = _sample_configuration()
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/configurations/c1")
    assert r.status_code == 200
    assert r.json()["configurationId"] == "c1"


def test_create_configuration(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.create_configuration.return_value = _sample_configuration()
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.post(
        "/api/configurator/configurations",
        json={
            "projectId": "p1",
            "name": "Cfg",
            "ipId": "ip2401",
            "releaseIpVersion": 7,
            "configData": {"x": 1},
        },
    )
    assert r.status_code == 201
    mock_svc.create_configuration.assert_called_once()
    args = mock_svc.create_configuration.call_args[0]
    assert args[3] == "ip2401"
    assert args[4] == 7


def test_duplicate_configuration_no_body(client: TestClient):
    mock_svc = MagicMock()
    dup = _sample_configuration()
    mock_svc.duplicate_configuration.return_value = dup
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.post("/api/configurator/configurations/c1/duplicate", json={})
    assert r.status_code == 201
    mock_svc.duplicate_configuration.assert_called_once()
    assert mock_svc.duplicate_configuration.call_args[0][2] is None


def test_patch_configuration(client: TestClient):
    mock_svc = MagicMock()
    updated = _sample_configuration()
    mock_svc.update_configuration.return_value = updated
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.patch(
        "/api/configurator/configurations/c1",
        json={"name": "N", "configData": {}},
    )
    assert r.status_code == 200


def test_delete_configuration(client: TestClient):
    mock_svc = MagicMock()
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.delete("/api/configurator/configurations/c1")
    assert r.status_code == 204
    mock_svc.delete_configuration.assert_called_once()
