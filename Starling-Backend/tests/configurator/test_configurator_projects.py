"""Tests for configurator project routes (mocked service)."""

from functools import partial
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from application import app
from configurator.deps import get_configurator_service, get_current_user
from configurator.schemas import ConfigurationRead, ProjectRead


@pytest.fixture
def client():
    return TestClient(app)


def _user_with_logo(logo_id: str | None) -> dict:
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
    app.dependency_overrides[get_current_user] = partial(_user_with_logo, "acme")
    yield
    app.dependency_overrides.clear()


def test_list_projects_empty_when_no_logo_skips_service(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_projects.return_value = []
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc
    app.dependency_overrides[get_current_user] = partial(_user_with_logo, None)

    r = client.get("/api/configurator/projects")
    assert r.status_code == 200
    assert r.json() == {"projects": []}
    mock_svc.list_projects.assert_not_called()


def test_list_projects_empty(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_projects.return_value = []
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects")
    assert r.status_code == 200
    assert r.json() == {"projects": []}
    mock_svc.list_projects.assert_called_once_with("acme")


def test_list_projects_returns_payload(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.list_projects.return_value = [
        ProjectRead(
            projectId="p1",
            logoId="acme",
            name="Alpha",
            description=None,
            color="#fff",
            ownerUserId="user-1",
            ownerEmail="test@example.com",
            ownerDisplayName="Test User",
            configurationCount=0,
            createdAt="2026-01-01T00:00:00.000Z",
            updatedAt="2026-01-01T00:00:00.000Z",
            createdByUserId="user-1",
            updatedByUserId="user-1",
        )
    ]
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects")
    assert r.status_code == 200
    data = r.json()
    assert len(data["projects"]) == 1
    assert data["projects"][0]["projectId"] == "p1"


def test_create_project(client: TestClient):
    mock_svc = MagicMock()
    created = ProjectRead(
        projectId="new-id",
        logoId="acme",
        name="New",
        description="d",
        color="blue",
        ownerUserId="user-1",
        ownerEmail="test@example.com",
        ownerDisplayName="Test User",
        configurationCount=0,
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        createdByUserId="user-1",
        updatedByUserId="user-1",
    )
    mock_svc.create_project.return_value = created
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.post(
        "/api/configurator/projects",
        json={"logoId": "acme", "name": "New", "description": "d", "color": "blue"},
    )
    assert r.status_code == 201
    assert r.json()["projectId"] == "new-id"
    mock_svc.create_project.assert_called_once()
    args = mock_svc.create_project.call_args[0]
    assert args[0] == "acme"
    assert args[2] == "New"
    assert args[3] == "d"
    assert args[4] == "blue"


def test_get_project_detail(client: TestClient):
    mock_svc = MagicMock()
    proj = ProjectRead(
        projectId="p1",
        logoId="acme",
        name="Alpha",
        description=None,
        color=None,
        ownerUserId="user-1",
        ownerEmail="test@example.com",
        ownerDisplayName="Test User",
        configurationCount=1,
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        createdByUserId="user-1",
        updatedByUserId="user-1",
    )
    cfg = ConfigurationRead(
        configurationId="c1",
        logoId="acme",
        projectId="p1",
        projectNameSnapshot="Alpha",
        name="Cfg",
        ipId="ip2401",
        ipDisplayName="M8500",
        releaseIpVersion=None,
        configSchemaVersion=None,
        configData={},
        status="DRAFT",
        authorUserId="user-1",
        authorEmail="test@example.com",
        authorDisplayName="Test User",
        createdAt="2026-01-01T00:00:00.000Z",
        updatedAt="2026-01-01T00:00:00.000Z",
        updatedByUserId="user-1",
    )
    mock_svc.get_project_detail.return_value = (proj, [cfg])
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects/p1")
    assert r.status_code == 200
    body = r.json()
    assert body["project"]["projectId"] == "p1"
    assert len(body["configurations"]) == 1


def test_delete_project_no_content(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.delete_project.return_value = None
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.delete("/api/configurator/projects/p1")
    assert r.status_code == 204
    assert r.content == b""


def _project(project_id: str, logo_id: str, updated_at: str) -> ProjectRead:
    return ProjectRead(
        projectId=project_id,
        logoId=logo_id,
        name=project_id,
        description=None,
        color=None,
        ownerUserId="user-1",
        ownerEmail="test@example.com",
        ownerDisplayName="Test User",
        configurationCount=0,
        createdAt=updated_at,
        updatedAt=updated_at,
        createdByUserId="user-1",
        updatedByUserId="user-1",
    )


def test_list_projects_merges_memberships_by_updated_at(client: TestClient):
    app.dependency_overrides[get_current_user] = lambda: {
        **_user_with_logo(None),
        "logos": {
            "older": frozenset(),
            "newer": frozenset(),
        },
    }
    mock_svc = MagicMock()
    mock_svc.list_projects.side_effect = lambda logo_id: [
        _project(
            "old" if logo_id == "older" else "new",
            logo_id,
            "2026-01-01T00:00:00.000Z" if logo_id == "older" else "2026-02-01T00:00:00.000Z",
        )
    ]
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects")
    assert r.status_code == 200
    assert [project["projectId"] for project in r.json()["projects"]] == ["new", "old"]


def test_list_projects_rejects_logo_outside_membership(client: TestClient):
    mock_svc = MagicMock()
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects", params={"logoIds": ["other"]})
    assert r.status_code == 403
    mock_svc.list_projects.assert_not_called()


def test_get_project_loads_by_id(client: TestClient):
    mock_svc = MagicMock()
    mock_svc.get_project_detail.return_value = (_project("p1", "acme", "2026-01-01T00:00:00.000Z"), [])
    app.dependency_overrides[get_configurator_service] = lambda: mock_svc

    r = client.get("/api/configurator/projects/p1")
    assert r.status_code == 200
    assert mock_svc.get_project_detail.call_args[0][1] == "p1"
