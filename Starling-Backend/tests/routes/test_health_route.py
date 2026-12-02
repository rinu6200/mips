"""
Unit tests for routes/health.py

Coverage:
  - GET /api/health → 200, correct keys
  - Mocks: settings, current_trace_ids, is_datadog_enabled, format_trace_id
"""

import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient
from application import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def mock_health_deps():
    """Patch all external dependencies consumed by the health route."""
    with (
        patch("routes.health.current_trace_ids", return_value=("abc123", "def456")),
        patch("routes.health.format_trace_id", side_effect=lambda t: t),
        patch("routes.health.is_datadog_enabled", return_value=False),
        patch("routes.health.settings") as mock_settings,
    ):
        mock_settings.ENVIRONMENT = "test"
        mock_settings.DD_SERVICE = "mips-backend"
        mock_settings.DD_ENV = "test"
        yield mock_settings


# ---------------------------------------------------------------------------
# GET /api/health
# ---------------------------------------------------------------------------

class TestHealthCheck:
    def test_returns_200(self):
        """Health endpoint should always return HTTP 200."""
        response = client.get("/api/health")
        assert response.status_code == 200

    def test_status_is_healthy(self):
        """Response body must contain status=healthy."""
        data = client.get("/api/health").json()
        assert data["status"] == "healthy"

    def test_response_contains_required_keys(self):
        """Response must include timestamp, environment, services, and datadog keys."""
        data = client.get("/api/health").json()
        assert "timestamp" in data
        assert "environment" in data
        assert "services" in data
        assert "datadog" in data

    def test_services_shows_healthy(self):
        """Both sub-service checks should report healthy."""
        data = client.get("/api/health").json()
        services = data["services"]
        assert services["database"] == "healthy"
        assert services["graphApi"] == "healthy"

    def test_datadog_section_structure(self):
        """Datadog block must include enabled, service, env, trace_id, span_id."""
        data = client.get("/api/health").json()
        dd = data["datadog"]
        assert "enabled" in dd
        assert "service" in dd
        assert "env" in dd
        assert "trace_id" in dd
        assert "span_id" in dd

    def test_datadog_trace_id_from_mock(self):
        """trace_id must reflect the mocked value returned by current_trace_ids."""
        data = client.get("/api/health").json()
        assert data["datadog"]["trace_id"] == "abc123"

    def test_datadog_span_id_is_string(self):
        """span_id should be a string when a span is active."""
        data = client.get("/api/health").json()
        assert data["datadog"]["span_id"] == "def456"

    def test_span_id_is_none_when_no_span(self):
        """span_id should be None when no active span exists."""
        with patch("routes.health.current_trace_ids", return_value=(None, None)):
            data = client.get("/api/health").json()
            assert data["datadog"]["span_id"] is None

    def test_datadog_disabled_reflects_false(self):
        """When Datadog is disabled the enabled flag should be False."""
        with patch("routes.health.is_datadog_enabled", return_value=False):
            data = client.get("/api/health").json()
            assert data["datadog"]["enabled"] is False

    def test_datadog_enabled_reflects_true(self):
        """When Datadog is enabled the enabled flag should be True."""
        with patch("routes.health.is_datadog_enabled", return_value=True):
            data = client.get("/api/health").json()
            assert data["datadog"]["enabled"] is True
