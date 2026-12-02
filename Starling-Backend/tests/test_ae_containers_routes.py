"""Route tests for GET /api/ae-containers."""

from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from ae_containers.deps import (
    can_view_all_container_statuses,
    get_ae_containers_service,
    get_current_user,
)
from ae_containers.schemas import (
    AeContainerAccessResponse,
    AeContainerRead,
    DevcontainerCustomizations,
    DevcontainerInfo,
    DevcontainerVscodeCustomizations,
)
from application import app


@pytest.fixture
def client():
    return TestClient(app)


def _user() -> dict:
    return {
        "userId": "user-1",
        "email": "test@example.com",
        "displayName": "Test User",
        "logoId": "acme",
        "allowedIpIds": frozenset({"ip2401"}),
        "entraGroupDisplayNames": frozenset(),
    }


def _container(version: str) -> AeContainerRead:
    return AeContainerRead(
        ipId="ip2401",
        version=version,
        status="PUBLISHED",
        imageName="img",
        updatedAt="2026-01-01T00:00:00.000Z",
    )


@pytest.fixture(autouse=True)
def clear_overrides():
    app.dependency_overrides[get_current_user] = _user
    app.dependency_overrides[can_view_all_container_statuses] = lambda: False
    yield
    app.dependency_overrides.clear()


def test_list_containers_passes_max_results_by_ip(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_published.return_value = [_container("2.0.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers", params={"maxResultsByIP": 1})
    assert r.status_code == 200
    body = r.json()
    assert len(body["containers"]) == 1
    assert body["containers"][0]["version"] == "2.0.0"
    mock_svc.list_published.assert_called_once_with(
        frozenset({"ip2401"}), 1, frozenset({"PUBLISHED"}), None
    )


def test_list_containers_omits_max_results_by_ip_when_unspecified(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_published.return_value = [_container("1.0.0"), _container("2.0.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers")
    assert r.status_code == 200
    assert len(r.json()["containers"]) == 2
    mock_svc.list_published.assert_called_once_with(
        frozenset({"ip2401"}), None, frozenset({"PUBLISHED"}), None
    )


def test_get_containers_for_ip_returns_list(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_published.return_value = [_container("2.0.0"), _container("1.0.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers/ip2401")
    assert r.status_code == 200
    assert [c["version"] for c in r.json()["containers"]] == ["2.0.0", "1.0.0"]
    mock_svc.get_published.assert_called_once_with(
        "ip2401", frozenset({"ip2401"}), None, frozenset({"PUBLISHED"}), None
    )


def test_get_containers_for_ip_passes_max_results_by_ip(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_published.return_value = [_container("2.0.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers/ip2401", params={"maxResultsByIP": 1})
    assert r.status_code == 200
    mock_svc.get_published.assert_called_once_with(
        "ip2401", frozenset({"ip2401"}), 1, frozenset({"PUBLISHED"}), None
    )


def test_list_containers_rejects_non_positive_max_results_by_ip(client: TestClient):
    mock_svc = MagicMock()
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers", params={"maxResultsByIP": 0})
    assert r.status_code == 422
    mock_svc.list_published.assert_not_called()


def test_list_containers_rejects_non_published_status_for_regular_user(client: TestClient):
    mock_svc = MagicMock()
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers", params={"status": "DRAFT"})
    assert r.status_code == 403
    mock_svc.list_published.assert_not_called()


def test_list_containers_allows_non_published_status_for_early_access(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_published.return_value = [_container("0.9.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc
    app.dependency_overrides[can_view_all_container_statuses] = lambda: True

    r = client.get("/api/ae-containers", params=[("status", "DRAFT"), ("status", "REVOKED")])
    assert r.status_code == 200
    mock_svc.list_published.assert_called_once_with(
        frozenset({"ip2401"}), None, frozenset({"DRAFT", "REVOKED"}), None
    )


def test_list_containers_filters_by_version(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_published.return_value = [_container("2.0.0")]
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.get("/api/ae-containers", params={"version": "2.0.0"})
    assert r.status_code == 200
    assert r.json()["containers"][0]["version"] == "2.0.0"
    mock_svc.list_published.assert_called_once_with(
        frozenset({"ip2401"}), None, frozenset({"PUBLISHED"}), "2.0.0"
    )


def _access_response() -> AeContainerAccessResponse:
    return AeContainerAccessResponse(
        ipId="ip2401",
        username="AWS",
        password="pw",
        devcontainerInfo=DevcontainerInfo(
            name="Atlas Explorer",
            image="registry/atlas:tag",
            remoteUser="ae",
            workspaceFolder="/home/ae",
            customizations=DevcontainerCustomizations(vscode=DevcontainerVscodeCustomizations()),
        ),
    )


def test_access_container_passes_version(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_access.return_value = _access_response()
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.post("/api/ae-containers/ip2401/access", params={"version": "1.0.0"}, json={"region": "us-west-2"})
    assert r.status_code == 200
    mock_svc.get_access.assert_called_once_with(
        "ip2401", "us-west-2", _user(), "1.0.0"
    )


def test_access_container_omits_version_when_unspecified(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_access.return_value = _access_response()
    app.dependency_overrides[get_ae_containers_service] = lambda: mock_svc

    r = client.post("/api/ae-containers/ip2401/access", json={"region": "us-west-2"})
    assert r.status_code == 200
    mock_svc.get_access.assert_called_once_with("ip2401", "us-west-2", _user(), None)
