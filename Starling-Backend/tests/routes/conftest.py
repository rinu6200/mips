"""
Shared fixtures for tests/routes/ unit tests.

These fixtures are automatically discovered by pytest for all files in this
sub-package. The parent tests/conftest.py fixtures (mock_session_data,
mock_jira_client, test_client, mock_jira_response, event_loop) are also
inherited and available here.
"""

import asyncio
import pytest
from unittest.mock import MagicMock, AsyncMock
from fastapi.testclient import TestClient
from application import app
from utils.session import require_session


# ---------------------------------------------------------------------------
# Auth bypass for route tests
# Overrides require_session so all route tests run as an authenticated user
# without needing a real session cookie.
# ---------------------------------------------------------------------------

_MOCK_SESSION = {
    "email": "user@example.com",
    "name": "Test User",
    "groups": ["b49bcd1a-af37-4ffa-8e4e-2977e17b15a4"],
    "accountId": "ACC-123",
}


def _mock_require_session() -> dict:
    return _MOCK_SESSION


@pytest.fixture(autouse=True)
def override_require_session():
    app.dependency_overrides[require_session] = _mock_require_session
    yield
    app.dependency_overrides.pop(require_session, None)


# ---------------------------------------------------------------------------
# Common test client
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def route_client():
    """FastAPI TestClient configured for route tests (no redirect following)."""
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture(scope="module")
def route_client_no_redirect():
    """FastAPI TestClient that does not follow redirects (for OAuth tests)."""
    return TestClient(app, raise_server_exceptions=False)


# ---------------------------------------------------------------------------
# Generic session cookie helper
# ---------------------------------------------------------------------------

@pytest.fixture
def valid_session_cookie():
    """Return a dict of cookies representing an authenticated session."""
    return {"user_session": "test-session-token"}


# ---------------------------------------------------------------------------
# Generic mock user profile
# ---------------------------------------------------------------------------

@pytest.fixture
def mock_user_profile():
    """Canonical Graph API user object used across multiple route tests."""
    return {
        "id": "uid-route-test",
        "displayName": "Route Test User",
        "givenName": "Route",
        "surname": "Test",
        "mail": "routetest@mips.com",
        "userPrincipalName": "routetest@mips.com",
        "mobilePhone": None,
        "businessPhones": [],
        "jobTitle": "QA Engineer",
        "companyName": "MIPS Inc",
        "streetAddress": "1 Test Ave",
        "city": "San Jose",
        "state": "CA",
        "postalCode": "95002",
        "country": "US",
        "userType": "Member",
    }
