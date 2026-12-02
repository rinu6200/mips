import pytest
import asyncio
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi.testclient import TestClient
from application import app
from services.csv_export_repo import CsvExportRepo
from services.csv_export_service import CsvExportService


@pytest.fixture
def client():
    return TestClient(app)


def test_initiate_csv_export_success(client):
    mock_job = {
        "job_id": "test-job-123",
        "user_email": "test@example.com",
        "download_csv_job": 0,
        "s3_url": None,
        "created_at": "2026-08-18T10:00:00Z",
        "completed_at": None,
        "error": None,
    }

    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo, \
         patch("routes.csv_export.get_csv_export_service") as mock_get_service:
        
        mock_repo = MagicMock()
        mock_repo.create_job.return_value = mock_job
        mock_get_repo.return_value = mock_repo

        mock_service = MagicMock()
        mock_service.process_csv_export_job = AsyncMock()
        mock_get_service.return_value = mock_service

        response = client.post(
            "/api/csv-export",
            json={
                "userEmail": "test@example.com",
                "activeTab": "all",
                "data": [{"id": "1", "name": "Item 1"}]
            }
        )

        assert response.status_code == 202
        data = response.json()
        assert "job_id" in data
        assert data["user_email"] == "test@example.com"
        assert data["download_csv_job"] == 0
        assert data["s3_url"] is None
        assert data["error"] is None


def test_initiate_csv_export_missing_email(client):
    response = client.post(
        "/api/csv-export",
        json={"activeTab": "all"}
    )
    assert response.status_code == 400
    assert "user_email" in response.json()["detail"]


def test_get_csv_export_status_processing(client):
    mock_job = {
        "job_id": "job-processing-1",
        "user_email": "user@example.com",
        "download_csv_job": 0,
        "s3_url": None,
        "created_at": "2026-08-18T10:00:00Z",
        "completed_at": None,
        "error": None,
    }

    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.get_job.return_value = mock_job
        mock_get_repo.return_value = mock_repo

        response = client.get("/api/csv-export/job-processing-1")
        assert response.status_code == 200
        data = response.json()
        assert data["job_id"] == "job-processing-1"
        assert data["download_csv_job"] == 0
        assert data["s3_url"] is None


def test_get_csv_export_status_completed(client):
    mock_job = {
        "job_id": "job-done-1",
        "user_email": "user@example.com",
        "download_csv_job": 1,
        "s3_url": "https://s3.amazonaws.com/mybucket/export.csv",
        "created_at": "2026-08-18T10:00:00Z",
        "completed_at": "2026-08-18T10:02:00Z",
        "error": None,
    }

    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.get_job.return_value = mock_job
        mock_get_repo.return_value = mock_repo

        response = client.get("/api/csv-export/status/job-done-1")
        assert response.status_code == 200
        data = response.json()
        assert data["job_id"] == "job-done-1"
        assert data["download_csv_job"] == 1
        assert data["s3_url"] == "https://s3.amazonaws.com/mybucket/export.csv"
        assert data["completed_at"] == "2026-08-18T10:02:00Z"


def test_get_csv_export_status_not_found(client):
    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.get_job.return_value = None
        mock_get_repo.return_value = mock_repo

        response = client.get("/api/csv-export/non-existent-id")
        assert response.status_code == 404


def test_csv_export_service_process_job_success():
    mock_repo = MagicMock()
    service = CsvExportService(repo=mock_repo)

    data_payload = {
        "user_email": "tester@domain.com",
        "data": [
            {"id": "T-1", "title": "First ticket", "meta": {"owner": "Alice"}},
            {"id": "T-2", "title": "Second ticket", "meta": {"owner": "Bob"}}
        ]
    }

    async def _run():
        with patch.object(service, "_blocking_upload_and_presign", return_value="https://s3.url/test.csv"):
            await service.process_csv_export_job("test-job-999", data_payload)

        mock_repo.update_job_completed.assert_called_once()
        args = mock_repo.update_job_completed.call_args[0]
        assert args[0] == "test-job-999"
        assert args[1] == "https://s3.url/test.csv"

    asyncio.run(_run())


def test_csv_export_service_process_job_failure():
    mock_repo = MagicMock()
    service = CsvExportService(repo=mock_repo)

    data_payload = {
        "user_email": "tester@domain.com",
        "data": [{"id": "1"}]
    }

    async def _run():
        with patch.object(service, "_blocking_upload_and_presign", side_effect=Exception("S3 Upload Failed")):
            await service.process_csv_export_job("test-job-fail", data_payload)

        mock_repo.update_job_failed.assert_called_once()
        args = mock_repo.update_job_failed.call_args[0]
        assert args[0] == "test-job-fail"
        assert "S3 Upload Failed" in args[1]

    asyncio.run(_run())


def test_csv_export_service_flatten_and_csv_generation():
    service = CsvExportService()
    records = [
        {"ticket": "T-1", "author": {"name": "Alice", "team": "Core"}, "tags": ["prod", "bug"]},
        {"ticket": "T-2", "author": {"name": "Bob", "team": "UI"}, "tags": ["feature"]}
    ]
    csv_bytes = service.generate_csv_bytes(records)
    csv_text = csv_bytes.decode("utf-8")

    assert "ticket" in csv_text
    assert "author.name" in csv_text
    assert "author.team" in csv_text
    assert "Alice" in csv_text
    assert "Bob" in csv_text
    assert "prod, bug" in csv_text


def test_csv_export_service_replaces_submit_request_or_incident_with_support_request():
    service = CsvExportService()
    # 1. Tickets export
    ticket_records = [
        {
            "issueKey": "STAR-101",
            "summary": "Cannot access server",
            "requestType": "Submit a request or incident",
            "status": "In Progress",
            "priority": "High"
        },
        {
            "issueKey": "STAR-102",
            "summary": "Need help with VPN",
            "requestType": {"name": "Submit a request or incident"},
            "status": "Open",
            "priority": "Critical"
        }
    ]
    csv_bytes = service.generate_csv_bytes(ticket_records, request_params={"export_type": "tickets"})
    csv_text = csv_bytes.decode("utf-8")

    assert "Submit a request or incident" not in csv_text
    assert "Support Request" in csv_text

    # 2. Generic export fallback
    generic_records = [
        {"id": "G-1", "type": "Submit a request or incident", "tags": ["Submit a request or incident"]}
    ]
    gen_bytes = service.generate_csv_bytes(generic_records)
    gen_text = gen_bytes.decode("utf-8")
    assert "Submit a request or incident" not in gen_text
    assert "Support Request" in gen_text


def test_initiate_csv_export_db_failure_returns_500(client):
    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.create_job.side_effect = Exception("DB Connection Timeout")
        mock_get_repo.return_value = mock_repo

        response = client.post(
            "/api/csv-export",
            json={"userEmail": "test@example.com", "activeTab": "all"}
        )
        assert response.status_code == 500
        assert "Failed to initialize CSV export job" in response.json()["detail"]


def test_get_user_csv_export_jobs_success_and_failure(client):
    mock_jobs = [
        {
            "job_id": "job-user-1",
            "user_email": "user@example.com",
            "download_csv_job": 1,
            "s3_url": "https://s3.url/job1.csv",
            "created_at": "2026-08-18T10:00:00Z",
            "completed_at": "2026-08-18T10:01:00Z",
            "error": None,
            "ttl": 12345
        }
    ]

    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.get_jobs_by_user.return_value = mock_jobs
        mock_get_repo.return_value = mock_repo

        # Success path
        resp = client.get("/api/csv-export/user/user@example.com")
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) == 1
        assert data[0]["job_id"] == "job-user-1"

        # Failure path
        mock_repo.get_jobs_by_user.side_effect = Exception("GSI Query Failed")
        resp_err = client.get("/api/csv-export/user/user@example.com")
        assert resp_err.status_code == 500
        assert "Error retrieving user export jobs" in resp_err.json()["detail"]


def test_get_csv_export_status_db_failure_returns_500(client):
    with patch("routes.csv_export.get_csv_export_repo") as mock_get_repo:
        mock_repo = MagicMock()
        mock_repo.get_job.side_effect = Exception("DynamoDB Read Error")
        mock_get_repo.return_value = mock_repo

        response = client.get("/api/csv-export/status/job-error-123")
        assert response.status_code == 500
        assert "Error retrieving export job status" in response.json()["detail"]

