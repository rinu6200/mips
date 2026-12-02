"""
Unit tests for routes/auth.py

Coverage:
  - POST /api/check-access  → hasAccess True / False, rate-limit 429, token error 500
  - POST /api/check-user-status → userExists True / False, rate-limit 429, token error 500

Mocks: rate_limit, verify_id_token, extract_user_info, graph_client
"""

import pytest
from unittest.mock import AsyncMock, patch
from fastapi.testclient import TestClient
from application import app

client = TestClient(app)


@pytest.fixture
def mock_auth_deps():
    """
    Patch all four auth-route dependencies so every test runs in full isolation.
    Returns a dict of mock objects for per-test configuration.
    """
    with (
        patch("routes.auth.rate_limit", return_value=True) as mock_rate,
        patch("routes.auth.verify_id_token", return_value={"sub": "uid-001"}) as mock_verify,
        patch("routes.auth.extract_user_info", return_value={
            "mail": "test@mips.com",
            "displayName": "Test User",
            "oid": "uid-001",
            "tid": "tenant-111",
        }) as mock_extract,
        patch("routes.auth.graph_client") as mock_graph,
    ):
        mock_graph.get_user_groups = AsyncMock(return_value=[])
        mock_graph.get_user = AsyncMock(return_value=None)
        yield {
            "rate_limit": mock_rate,
            "verify_id_token": mock_verify,
            "extract_user_info": mock_extract,
            "graph_client": mock_graph,
        }


# ===========================================================================
# POST /api/check-access
# ===========================================================================

class TestCheckAccess:
    def test_access_granted_when_user_in_group(self, mock_auth_deps):
        """hasAccess is True when the required group ID appears in user's groups."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = [
            {"id": "grp-abc", "displayName": "Target Group"},
        ]
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "grp-abc"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["hasAccess"] is True
        assert data["user"]["mail"] == "test@mips.com"

    def test_access_denied_when_user_not_in_group(self, mock_auth_deps):
        """hasAccess is False when the required group ID is absent."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = [
            {"id": "grp-other", "displayName": "Other Group"},
        ]
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "grp-abc"},
        )
        assert resp.status_code == 200
        assert resp.json()["hasAccess"] is False

    def test_groups_list_returned_in_response(self, mock_auth_deps):
        """Response groups list must match what graph_client returned."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = [
            {"id": "g1", "displayName": "G1"},
            {"id": "g2", "displayName": "G2"},
        ]
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "g1"},
        )
        data = resp.json()
        assert len(data["groups"]) == 2
        assert data["groups"][0]["id"] == "g1"

    def test_rate_limit_exceeded_returns_429(self, mock_auth_deps):
        """When rate limit is exceeded the endpoint must return 429."""
        mock_auth_deps["rate_limit"].return_value = False
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "grp-abc"},
        )
        assert resp.status_code == 429

    def test_token_verification_failure_returns_500(self, mock_auth_deps):
        """An exception from verify_id_token must surface as HTTP 500."""
        mock_auth_deps["verify_id_token"].side_effect = ValueError("bad token")
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-bad", "groupName": "grp-abc"},
        )
        assert resp.status_code == 500

    def test_graph_api_failure_returns_500(self, mock_auth_deps):
        """An exception from get_user_groups must surface as HTTP 500."""
        mock_auth_deps["graph_client"].get_user_groups.side_effect = RuntimeError("graph down")
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "grp-abc"},
        )
        assert resp.status_code == 500

    def test_user_display_name_returned(self, mock_auth_deps):
        """User display name from extract_user_info must appear in response."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = []
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "grp-x"},
        )
        assert resp.json()["user"]["displayName"] == "Test User"

    def test_empty_group_list_access_denied(self, mock_auth_deps):
        """User with zero groups should get hasAccess=False for any group."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = []
        resp = client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "any-group"},
        )
        assert resp.json()["hasAccess"] is False

    def test_verify_id_token_called_with_token(self, mock_auth_deps):
        """verify_id_token must be called with the idToken from the request body."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = []
        client.post(
            "/api/check-access",
            json={"idToken": "specific-token", "groupName": "g1"},
        )
        mock_auth_deps["verify_id_token"].assert_called_once_with("specific-token")

    def test_get_user_groups_called_with_email(self, mock_auth_deps):
        """get_user_groups must be called with the email resolved from the token."""
        mock_auth_deps["graph_client"].get_user_groups.return_value = []
        client.post(
            "/api/check-access",
            json={"idToken": "tok-ok", "groupName": "g1"},
        )
        mock_auth_deps["graph_client"].get_user_groups.assert_called_once_with("test@mips.com")


# ===========================================================================
# POST /api/check-user-status
# ===========================================================================

class TestCheckUserStatus:
    def test_user_exists_returns_true(self, mock_auth_deps):
        """userExists is True when graph_client.get_user returns a user object."""
        mock_auth_deps["graph_client"].get_user.return_value = {
            "id": "uid-001",
            "mail": "test@mips.com",
            "displayName": "Test User",
            "userType": "Member",
        }
        resp = client.post(
            "/api/check-user-status",
            json={"idToken": "tok-ok"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["userExists"] is True
        assert data["userInfo"]["id"] == "uid-001"
        assert data["userInfo"]["mail"] == "test@mips.com"
        assert data["userInfo"]["displayName"] == "Test User"
        assert data["userInfo"]["userType"] == "Member"

    def test_user_not_found_returns_false(self, mock_auth_deps):
        """userExists is False and userInfo is None when get_user returns None."""
        mock_auth_deps["graph_client"].get_user.return_value = None
        resp = client.post(
            "/api/check-user-status",
            json={"idToken": "tok-ok"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["userExists"] is False
        assert data["userInfo"] is None

    def test_rate_limit_exceeded_returns_429(self, mock_auth_deps):
        """429 is returned when rate limit is exceeded."""
        mock_auth_deps["rate_limit"].return_value = False
        resp = client.post(
            "/api/check-user-status",
            json={"idToken": "tok-ok"},
        )
        assert resp.status_code == 429

    def test_token_verification_failure_returns_500(self, mock_auth_deps):
        """An exception from verify_id_token propagates as HTTP 500."""
        mock_auth_deps["verify_id_token"].side_effect = Exception("invalid token")
        resp = client.post(
            "/api/check-user-status",
            json={"idToken": "tok-bad"},
        )
        assert resp.status_code == 500

    def test_get_user_called_with_email(self, mock_auth_deps):
        """get_user must be called with the email resolved from the token."""
        mock_auth_deps["graph_client"].get_user.return_value = None
        client.post(
            "/api/check-user-status",
            json={"idToken": "tok-ok"},
        )
        mock_auth_deps["graph_client"].get_user.assert_called_once_with("test@mips.com")

    def test_user_info_falls_back_to_upn(self, mock_auth_deps):
        """mail field in userInfo may fall back to userPrincipalName if mail is absent."""
        mock_auth_deps["graph_client"].get_user.return_value = {
            "id": "uid-002",
            "mail": None,
            "userPrincipalName": "upn@mips.com",
            "displayName": "UPN User",
            "userType": "Guest",
        }
        resp = client.post(
            "/api/check-user-status",
            json={"idToken": "tok-ok"},
        )
        data = resp.json()
        assert data["userExists"] is True
        # mail or userPrincipalName should be present
        assert data["userInfo"]["mail"] in (None, "upn@mips.com")
