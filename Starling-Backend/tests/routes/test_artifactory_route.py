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
