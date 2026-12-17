import pytest
from unittest.mock import patch, AsyncMock
from fastapi.testclient import TestClient
from application import app
from routes.artifactory import router as artifactory_router
from utils.session import require_session
from tests.routes.conftest import _mock_require_session

app.include_router(artifactory_router, prefix="/api/artifactory")
client = TestClient(app)


class _no_session:
    def __enter__(self):
        app.dependency_overrides.pop(require_session, None)

    def __exit__(self, *_):
        app.dependency_overrides[require_session] = _mock_require_session


def test_artifactory_files_requires_auth():
    with _no_session():
        resp = client.get("/api/artifactory/files")
    assert resp.status_code == 401


def test_artifactory_download_requires_auth():
    with _no_session():
        resp = client.get("/api/artifactory/download?file_path=test.csv")
    assert resp.status_code == 401

@pytest.mark.asyncio
async def test_list_artifactory_files_success():
    mock_files = [{"path": "file1.txt", "size": "100"}]
    with patch("routes.artifactory.fetch_repo_files", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.return_value = mock_files
        response = client.get("/api/artifactory/files?repo_name=testrepo&folder=v1.0")
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["id"] == "1"
        assert data[0]["path"] == "file1.txt"

@pytest.mark.asyncio
async def test_list_artifactory_files_runtime_error():
    with patch("routes.artifactory.fetch_repo_files", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.side_effect = RuntimeError("Artifactory unreachable")
        response = client.get("/api/artifactory/files")
        assert response.status_code == 500
        assert "Artifactory unreachable" in response.json()["detail"]

@pytest.mark.asyncio
async def test_list_artifactory_files_unexpected_error():
    with patch("routes.artifactory.fetch_repo_files", new_callable=AsyncMock) as mock_fetch:
        mock_fetch.side_effect = Exception("Database error")
        response = client.get("/api/artifactory/files")
        assert response.status_code == 500
        assert "unexpected error" in response.json()["detail"].lower()

@pytest.mark.asyncio
async def test_download_artifactory_file_success():
    with patch("routes.artifactory.download_repo_file", new_callable=AsyncMock) as mock_dl:
        mock_dl.return_value = b"file content binary"
        response = client.get("/api/artifactory/download?file_path=v1.0/test.csv&repo_name=testrepo")
        assert response.status_code == 200
        assert response.content == b"file content binary"

@pytest.mark.asyncio
async def test_download_artifactory_file_runtime_error():
    with patch("routes.artifactory.download_repo_file", new_callable=AsyncMock) as mock_dl:
        mock_dl.side_effect = RuntimeError("File not found")
        response = client.get("/api/artifactory/download?file_path=missing.txt")
        assert response.status_code == 500
        assert "File not found" in response.json()["detail"]

@pytest.mark.asyncio
async def test_download_artifactory_file_unexpected_error():
    with patch("routes.artifactory.download_repo_file", new_callable=AsyncMock) as mock_dl:
        mock_dl.side_effect = Exception("IO failure")
        response = client.get("/api/artifactory/download?file_path=error.txt")
        assert response.status_code == 500
        assert "unexpected error" in response.json()["detail"].lower()


def test_partner_share_requires_auth():
    with _no_session():
        resp = client.get("/api/artifactory/partner-share?site_id=100000001")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_partner_share_folder_exists_success():
    mock_partner_data = {
        "exists": True,
        "siteId": "9876",
        "groupName": "partner-1234-pyrenees-9876",
        "totalCount": 3,
        "folders": [
            {
                "version": "General",
                "files": [
                    {
                        "name": "sk_test_file.txt",
                        "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sk_test_file.txt",
                    },
                    {
                        "name": "small.txt",
                        "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/small.txt",
                    },
                ],
            },
            {
                "version": "sal",
                "files": [
                    {
                        "name": "sal_file.txt",
                        "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sal/sal_file.txt",
                    }
                ],
            },
        ],
        "tree": {
            "name": "partner-1234-pyrenees-9876",
            "path": "",
            "type": "folder",
            "files": [
                {
                    "name": "sk_test_file.txt",
                    "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sk_test_file.txt",
                }
            ],
            "subfolders": [
                {
                    "name": "sal",
                    "path": "sal",
                    "type": "folder",
                    "files": [
                        {
                            "name": "sal_file.txt",
                            "url": "https://atlasportal.jfrog.io/artifactory/pr-partner-generic-prod-remote/partner-1234-pyrenees-9876/sal/sal_file.txt",
                        }
                    ],
                    "subfolders": [],
                }
            ],
        },
    }
    with (
        patch("routes.artifactory.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["9876"]),
        patch("routes.artifactory.get_partner_share_data", new_callable=AsyncMock) as mock_get_share,
    ):
        mock_get_share.return_value = mock_partner_data
        response = client.get("/api/artifactory/partner-share?site_id=9876")
        assert response.status_code == 200
        data = response.json()
        assert data["exists"] is True
        assert data["groupName"] == "partner-1234-pyrenees-9876"
        assert data["totalCount"] == 3
        assert len(data["folders"]) == 2
        assert "tree" in data


@pytest.mark.asyncio
async def test_partner_share_forbidden_for_unauthorized_site():
    with (
        patch("routes.fno._is_agent", return_value=False),
        patch("routes.artifactory.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["1111"]),
    ):
        response = client.get("/api/artifactory/partner-share?site_id=9876")
        assert response.status_code == 403


@pytest.mark.asyncio
async def test_partner_share_folder_not_found():
    mock_not_found = {
        "exists": False,
        "siteId": "nonexistent",
        "groupName": None,
        "totalCount": 0,
        "folders": [],
        "tree": None,
    }
    with (
        patch("routes.artifactory.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["nonexistent"]),
        patch("routes.artifactory.get_partner_share_data", new_callable=AsyncMock) as mock_get_share,
    ):
        mock_get_share.return_value = mock_not_found
        response = client.get("/api/artifactory/partner-share?site_id=nonexistent")
        assert response.status_code == 200
        data = response.json()
        assert data["exists"] is False
        assert data["totalCount"] == 0


@pytest.mark.asyncio
async def test_partner_share_runtime_error():
    with (
        patch("routes.artifactory.get_account_ids_from_groups", new_callable=AsyncMock, return_value=["error"]),
        patch("routes.artifactory.get_partner_share_data", new_callable=AsyncMock) as mock_get_share,
    ):
        mock_get_share.side_effect = RuntimeError("Artifactory communication failed")
        response = client.get("/api/artifactory/partner-share?site_id=error")
        assert response.status_code == 500
        assert "Artifactory communication failed" in response.json()["detail"]
