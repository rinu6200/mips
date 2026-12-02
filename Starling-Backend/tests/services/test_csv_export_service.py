"""
Unit tests for services/csv_export_repo.py and services/csv_export_service.py
"""

import pytest
import io
import csv
from unittest.mock import AsyncMock, MagicMock, patch

from services.csv_export_repo import CsvExportRepo, get_csv_export_repo
from services.csv_export_service import CsvExportService


class TestCsvExportRepo:
    @pytest.fixture
    def repo(self):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table
            repo_inst = CsvExportRepo()
            repo_inst.table = mock_table
            return repo_inst

    def test_calculate_ttl(self, repo):
        ttl = repo.calculate_ttl(3600)
        assert isinstance(ttl, int)

    def test_normalize_email(self, repo):
        assert repo._normalize_email(" User@Example.COM ") == "user@example.com"
        assert repo._normalize_email("") == ""

    def test_format_item(self, repo):
        assert repo._format_item({}) == {}

        item = {
            "job_id": "j-1",
            "user_email": "u@test.com",
            "download_csv_job": "1",
            "s3_url": "https://s3.amazonaws.com/b/key",
            "created_at": "2026-10-07T00:00:00Z",
            "completed_at": "2026-10-07T00:01:00Z",
            "error": None,
            "ttl": "1700000000",
        }
        fmt = repo._format_item(item)
        assert fmt["job_id"] == "j-1"
        assert fmt["download_csv_job"] == 1
        assert fmt["ttl"] == 1700000000

    def test_create_job(self, repo):
        repo.table.put_item.return_value = {}
        res = repo.create_job(job_id="j-100", user_email="user@test.com", ttl=1800000000)
        assert res["job_id"] == "j-100"
        assert res["download_csv_job"] == 0
        repo.table.put_item.assert_called_once()

    def test_get_job(self, repo):
        repo.table.scan.return_value = {
            "Items": [{"job_id": "j-100", "user_email": "user@test.com", "download_csv_job": 1}]
        }
        res = repo.get_job("j-100")
        assert res["job_id"] == "j-100"
        assert res["download_csv_job"] == 1

        repo.table.scan.return_value = {"Items": []}
        assert repo.get_job("j-missing") is None

    def test_update_job_completed(self, repo):
        repo.table.scan.return_value = {
            "Items": [{"job_id": "j-100", "user_email": "user@test.com", "download_csv_job": 0}]
        }
        repo.table.put_item.return_value = {}
        res = repo.update_job_completed("j-100", s3_url="https://s3.com/file.csv")
        assert res["download_csv_job"] == 1
        assert res["s3_url"] == "https://s3.com/file.csv"

    def test_update_job_failed(self, repo):
        repo.table.scan.return_value = {
            "Items": [{"job_id": "j-100", "user_email": "user@test.com", "download_csv_job": 0}]
        }
        repo.table.put_item.return_value = {}
        res = repo.update_job_failed("j-100", error_message="Export failed")
        assert res["download_csv_job"] == 0
        assert res["error"] == "Export failed"

    def test_get_jobs_by_user(self, repo):
        repo.table.query.return_value = {
            "Items": [{"job_id": "j-1", "user_email": "user@test.com", "download_csv_job": 0}]
        }
        res = repo.get_jobs_by_user("user@test.com")
        assert len(res) == 1
        assert res[0]["job_id"] == "j-1"


class TestCsvExportService:
    @pytest.fixture
    def service(self):
        mock_repo = MagicMock()
        return CsvExportService(repo=mock_repo)

    def test_normalize_support_request_name(self, service):
        assert service._normalize_support_request_name("Submit a request or incident") == "Support Request"
        assert service._normalize_support_request_name("Bug") == "Bug"

    def test_flatten_item(self, service):
        item = {
            "key": "PROJ-1",
            "details": {"author": "Alice", "tags": ["tag1", "tag2"]},
            "list_objs": [{"a": 1}],
        }
        flat = service._flatten_item(item)
        assert flat["key"] == "PROJ-1"
        assert flat["details.author"] == "Alice"
        assert flat["details.tags"] == "tag1, tag2"
        assert '{"a": 1}' in flat["list_objs"]

    def test_generate_csv_bytes_empty(self, service):
        data = service.generate_csv_bytes([])
        assert b"No records found for export" in data

    def test_generate_csv_bytes_tickets_customer(self, service):
        records = [
            {
                "issueType": "Support Request",
                "issueKey": "PROJ-1",
                "summary": "Need help",
                "caseNumber": "1001",
                "priority": "High",
                "status": "Open",
                "productL1": "Hardware",
                "productL2": "CPU",
                "updated": "2026-10-07",
                "reporter": "Alice",
            }
        ]
        params = {"isCustomer": True, "export_type": "tickets"}
        data = service.generate_csv_bytes(records, request_params=params)
        assert b"PROJ-1" in data
        assert b"Need help" in data

    def test_generate_csv_bytes_generic_dict(self, service):
        records = [{"col1": "val1", "col2": "val2"}]
        data = service.generate_csv_bytes(records)
        assert b"col1" in data
        assert b"val1" in data

    def test_generate_csv_bytes_ticket_variants_and_visible_columns(self, service):
        records = [
            {
                "issueKey": "PROJ-2",
                "type": {"label": "Submit a request or incident"},
                "subject": "Subject",
                "priority": {"label": "2-High"},
                "status": {"label": "Open"},
                "organization": '[{"name":"Org A"},{"label":"Org B"}]',
                "updatedDate": "not-a-date",
                "reporter": {"emailAddress": "reporter@example.com"},
                "assignee": {"name": "Agent"},
            },
            {
                "issueKey": "PROJ-3",
                "requestType": " Bug ",
                "summary": "Fallback",
                "organization": "—",
                "organizations": [{"name": "Org C"}, "Org D"],
                "priority": "3-",
                "status": " In Progress ",
                "updatedDate": "2026-01-02T03:04:05Z",
                "reporter": "user@example.com",
                "assignee": "Agent 2",
            },
        ]

        data = service.generate_csv_bytes(
            records,
            request_params={
                "activeTab": "All Unassigned Requests",
                "visible_columns": ["priority", "Updated"],
            },
        ).decode("utf-8")

        rows = list(csv.reader(io.StringIO(data)))
        assert rows[0] == ["ID", "Subject", "Priority", "Updated"]
        assert rows[1] == ["PROJ-2", "Subject", "High", "not-a-date"]
        assert rows[2] == ["PROJ-3", "Fallback", "Medium", "Jan 02, 2026, 03:04 AM"]

    @pytest.mark.asyncio
    async def test_fetch_batch_data_direct_dataset_and_fallback_shapes(self, service):
        records = [{"id": number} for number in range(5)]
        assert await service.fetch_batch_data({"data": records}, batch_size=2) == records
        assert await service.fetch_batch_data({"params": records}) == records
        assert await service.fetch_batch_data({"params": {"records": records}}) == records
        assert await service.fetch_batch_data({}) == []

    @pytest.mark.asyncio
    async def test_fetch_batch_data_pages_jira_results_and_handles_failures(self, service):
        from fastapi.responses import JSONResponse

        jira_response = AsyncMock(
            side_effect=[
                JSONResponse(
                    {
                        "success": True,
                        "tickets": [{"key": "PROJ-1"}],
                        "nextPageToken": "next",
                    }
                ),
                {
                    "success": True,
                    "tickets": [{"key": "PROJ-2"}],
                    "nextPageToken": None,
                    "isLast": True,
                },
            ]
        )
        with patch("routes.jira.get_tickets", jira_response):
            records = await service.fetch_batch_data(
                {
                    "activeTab": "All Open Requests",
                    "params": {"search": "term", "orderBy": "created"},
                    "filters": {"status": ["Open"]},
                },
                batch_size=1,
                user_session_str="session",
            )
        assert [item["key"] for item in records] == ["PROJ-1", "PROJ-2"]
        assert jira_response.await_args_list[1].kwargs["body"].nextPageToken == "next"
        assert jira_response.await_args_list[0].kwargs["user_session"] == "session"

        empty_result = AsyncMock(return_value={"success": True, "tickets": []})
        with patch("routes.jira.get_tickets", empty_result):
            assert await service.fetch_batch_data(
                {"export_type": "tickets", "params": {"records": [{"id": "fallback"}]}}
            ) == [{"id": "fallback"}]

        failed_result = AsyncMock(return_value={"success": False, "tickets": []})
        with patch("routes.jira.get_tickets", failed_result):
            assert await service.fetch_batch_data(
                {"activeTab": "Open", "params": {"records": [{"id": "fallback"}]}}
            ) == [{"id": "fallback"}]

    @pytest.mark.asyncio
    async def test_process_csv_export_job_success_and_upload_failure(self, service):
        service.fetch_batch_data = AsyncMock(return_value=[{"col": "value"}])
        service._blocking_upload_and_presign = MagicMock(return_value="https://download.test/file.csv")
        service.repo.calculate_ttl.return_value = 123

        await service.process_csv_export_job(
            "job-12345678",
            {"user_email": "user@example.com", "filename": "report"},
            user_session_str="session",
        )

        service._blocking_upload_and_presign.assert_called_once()
        service.repo.update_job_completed.assert_called_once()
        assert service.repo.update_job_completed.call_args.args[0:2] == (
            "job-12345678",
            "https://download.test/file.csv",
        )
        assert service._blocking_upload_and_presign.call_args.args[1] == (
            "exports/user_at_example_com/job-12345678/report.csv"
        )

        service._blocking_upload_and_presign.return_value = None
        service.repo.update_job_failed.reset_mock()
        await service.process_csv_export_job("job-failed", {}, session_data=None)
        service.repo.update_job_failed.assert_called_once()
        assert "generate_download_url returned None" in service.repo.update_job_failed.call_args.args[1]
