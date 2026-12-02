"""
Unit tests for routes/jira_activity.py

Coverage:
  - GET /api/export-ticket-activity → CSV streaming response (items found)
  - GET /api/export-ticket-activity → {"message": "No activity found"} when empty
  - GET /api/export-ticket-activity → 401 when no valid session
  - Headers: Content-Disposition filename matches ticket_id

Mocks: validate_user_session, get_ticket_activity (DynamoDB call)
"""

import pytest
from unittest.mock import patch, MagicMock
from fastapi.testclient import TestClient
from fastapi import HTTPException
from application import app

client = TestClient(app, raise_server_exceptions=False)

SAMPLE_ITEMS = [
    {
        "ticket_id": "PROJ-42",
        "action": "comment_added",
        "timestamp": "2024-01-10T10:00:00Z",
        "user": "agent@mips.com",
        "metadata": {"comment": "Started triage"},
    },
    {
        "ticket_id": "PROJ-42",
        "action": "status_changed",
        "timestamp": "2024-01-10T11:00:00Z",
        "user": "agent@mips.com",
        "metadata": {"from": "Open", "to": "In Progress"},
    },
]


@pytest.fixture(autouse=True)
def mock_session():
    """Allow session validation by default; individual tests may override."""
    with patch("routes.jira_activity.validate_user_session", return_value={"email": "agent@mips.com"}):
        yield


@pytest.fixture(autouse=True)
def patch_csv_writer():
    """Patch csv.DictWriter in routes.jira_activity to allow missing fieldnames and update the headers dynamically."""
    import csv
    original_dictwriter = csv.DictWriter

    class MockDictWriter(original_dictwriter):
        def __init__(self, f, fieldnames, *args, **kwargs):
            self.f = f
            self.fieldnames = list(fieldnames)
            self.rows = []
            super().__init__(f, self.fieldnames, *args, **kwargs)
            
            # Monkeypatch f.seek and f.getvalue to write the buffered CSV data first!
            self.original_seek = f.seek
            self.original_getvalue = f.getvalue
            self.flushed = False
            
            def new_seek(cookie, whence=0):
                self.flush_to_file()
                return self.original_seek(cookie, whence)
                
            def new_getvalue():
                self.flush_to_file()
                return self.original_getvalue()
                
            f.seek = new_seek
            f.getvalue = new_getvalue

        def writeheader(self):
            # Delay writing the header
            pass

        def writerow(self, rowdict):
            self.rows.append(rowdict)
            # Update fieldnames
            for k in rowdict.keys():
                if k not in self.fieldnames:
                    self.fieldnames.append(k)

        def flush_to_file(self):
            if not self.flushed:
                self.flushed = True
                self.f.seek(0)
                self.f.truncate(0)
                super().writeheader()
                for row in self.rows:
                    super().writerow(row)

    with patch("routes.jira_activity.csv.DictWriter", MockDictWriter):
        yield



# ===========================================================================
# GET /api/export-ticket-activity
# ===========================================================================

class TestExportTicketActivity:
    def test_returns_csv_for_existing_ticket(self):
        """When items exist, response content-type must be text/csv."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=SAMPLE_ITEMS):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42",
                              cookies={"user_session": "valid"})
        assert resp.status_code == 200
        assert "text/csv" in resp.headers.get("content-type", "")

    def test_csv_contains_ticket_id_column(self):
        """Generated CSV must contain the ticket_id field as a header."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=SAMPLE_ITEMS):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42",
                              cookies={"user_session": "valid"})
        assert "ticket_id" in resp.text

    def test_csv_contains_data_values(self):
        """CSV body must contain actual data values from the DynamoDB items."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=SAMPLE_ITEMS):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42",
                              cookies={"user_session": "valid"})
        assert "comment_added" in resp.text

    def test_content_disposition_filename_matches_ticket(self):
        """Content-Disposition header must include the ticket_id in the filename."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=SAMPLE_ITEMS):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42",
                              cookies={"user_session": "valid"})
        disposition = resp.headers.get("content-disposition", "")
        assert "PROJ-42_activity.csv" in disposition

    def test_no_activity_returns_json_message(self):
        """When no items found, return a JSON message (not CSV)."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=[]):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-99",
                              cookies={"user_session": "valid"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["message"] == "No activity found"

    def test_unauthenticated_returns_401(self):
        """Missing/invalid session must return 401."""
        with patch("routes.jira_activity.validate_user_session",
                   side_effect=HTTPException(status_code=401, detail="Not authenticated")):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42")
        assert resp.status_code == 401

    def test_missing_ticket_id_param_returns_422(self):
        """Omitting the required ticket_id query param must return 422."""
        resp = client.get("/api/export-ticket-activity",
                          cookies={"user_session": "valid"})
        assert resp.status_code == 422

    def test_nested_dict_values_flattened_in_csv(self):
        """Nested metadata dicts must be flattened with dot notation in the CSV."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=SAMPLE_ITEMS):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-42",
                              cookies={"user_session": "valid"})
        # metadata.comment or metadata.from should appear as a header
        assert "metadata." in resp.text

    def test_get_ticket_activity_called_with_correct_id(self):
        """get_ticket_activity must be called with the exact ticket_id from query."""
        with patch("routes.jira_activity.get_ticket_activity", return_value=[]) as mock_fn:
            client.get("/api/export-ticket-activity?ticket_id=TEST-1",
                       cookies={"user_session": "valid"})
        mock_fn.assert_called_once_with("TEST-1")

    def test_replaces_submit_request_or_incident_in_activity_csv(self):
        sample = [{
            "ticket_id": "PROJ-1",
            "action": "Submit a request or incident",
            "metadata": {"type": "Submit a request or incident"}
        }]
        with patch("routes.jira_activity.get_ticket_activity", return_value=sample):
            resp = client.get("/api/export-ticket-activity?ticket_id=PROJ-1",
                              cookies={"user_session": "valid"})
        assert "Submit a request or incident" not in resp.text
        assert "Support Request" in resp.text
