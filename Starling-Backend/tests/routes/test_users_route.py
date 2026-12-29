"""
Unit tests for routes/users.py

Coverage:
  - POST /api/onboard → existing user (welcome back), new user (invited)
  - POST /api/onboard → 400 missing body, 400 invalid email, 401 bad token,
                         429 rate limit exceeded, 500 graph client missing

Mocks: rate_limit, verify_id_token, extract_user_info, external_graph_client,
       get_groups_for_email, settings
"""

import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient
from application import app

client = TestClient(app, raise_server_exceptions=False)

EXISTING_USER = {
    "id": "uid-existing",
    "displayName": "Existing User",
    "userType": "Member",
}
INVITED_USER = {
    "invitedUser": {"id": "uid-new"},
    "inviteRedeemUrl": "https://login.microsoftonline.com/redeem",
}


@pytest.fixture(autouse=True)
def mock_onboard_deps():
    """Patch all external dependencies for the onboard route."""
    with (
        patch("routes.users.rate_limit", return_value=True) as mock_rate,
        patch("routes.users.verify_id_token", return_value={"sub": "uid-1"}) as mock_verify,
        patch("routes.users.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "uid-1"}),
        patch("routes.users.extract_user_info", return_value={
            "displayName": "New User",
            "mail": "new@example.com",
        }) as mock_extract,
        patch("routes.users.external_graph_client") as mock_graph,
        patch("routes.users.get_groups_for_email", return_value=[]) as mock_groups,
        patch("routes.users.is_valid_email", return_value=True),
        patch("routes.users.sanitize_input", side_effect=lambda x: x),
        patch("routes.users.settings") as mock_settings,
    ):
        mock_settings.EXTERNAL_AZURE_TENANT_ID = "tenant-id"
        mock_settings.EXTERNAL_AZURE_CLIENT_ID = "client-id"
        mock_settings.EXTERNAL_AZURE_CLIENT_SECRET = "secret"
        mock_settings.EXTERNAL_GROUP_MIPS_COM = "grp-mips"
        mock_settings.ENVIRONMENT = "development"
        mock_settings.get_allowed_groups.return_value = ["grp-1", "grp-2"]

        mock_graph.search_user = AsyncMock(return_value=None)
        mock_graph.invite_user = AsyncMock(return_value=INVITED_USER)
        mock_graph.get_user_group_memberships = AsyncMock(return_value=[])
        mock_graph.add_user_to_group = AsyncMock(return_value=True)

        yield {
            "rate_limit": mock_rate,
            "verify_id_token": mock_verify,
            "extract_user_info": mock_extract,
            "graph": mock_graph,
            "get_groups": mock_groups,
            "settings": mock_settings,
        }


# ===========================================================================
# POST /api/onboard
# ===========================================================================

class TestOnboardUser:
    def test_new_user_via_id_token_returns_created_true(self, mock_onboard_deps):
        """New user invited via idToken path must return created=True."""
        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["created"] is True

    def test_existing_user_returns_created_false(self, mock_onboard_deps):
        """Existing user must return created=False with welcome back message."""
        mock_onboard_deps["graph"].search_user.return_value = EXISTING_USER
        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["created"] is False
        assert "Welcome back" in data.get("message", "")

    def test_missing_body_returns_401(self, mock_onboard_deps):
        """Request with neither idToken nor user must return 401."""
        resp = client.post("/api/onboard", json={})
        assert resp.status_code == 401

    def test_rate_limit_exceeded_returns_429(self, mock_onboard_deps):
        """When rate limit is exceeded the endpoint must return 429."""
        mock_onboard_deps["rate_limit"].return_value = False
        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 429

    def test_bad_id_token_returns_401(self, mock_onboard_deps):
        """A ValueError from verify_id_token must return 401."""
        mock_onboard_deps["verify_id_token"].side_effect = ValueError("expired token")
        resp = client.post("/api/onboard", json={"idToken": "bad-jwt"})
        assert resp.status_code == 401

    def test_graph_client_none_returns_500(self, mock_onboard_deps):
        """When external_graph_client is None a 500 must be returned."""
        with patch("routes.users.external_graph_client", None):
            resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 500

    def test_user_object_without_token_rejected(self, mock_onboard_deps):
        """Onboarding via user object without an idToken must be rejected."""
        resp = client.post("/api/onboard", json={
            "user": {
                "email": "external@company.com",
                "name": "External User",
            }
        })
        assert resp.status_code == 401

    def test_existing_user_added_to_missing_groups(self, mock_onboard_deps):
        """Existing user missing from some groups should have them added."""
        mock_onboard_deps["graph"].search_user.return_value = EXISTING_USER
        mock_onboard_deps["get_groups"].return_value = ["grp-1"]
        mock_onboard_deps["graph"].get_user_group_memberships.return_value = []
        mock_onboard_deps["graph"].add_user_to_group.return_value = True

        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        data = resp.json()
        assert "groups" in data

    def test_new_user_invited_and_returned(self, mock_onboard_deps):
        """For a new user, the invited response object should appear in the body."""
        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        data = resp.json()
        assert "invited" in data

    def test_group_addition_results_in_response(self, mock_onboard_deps):
        """When groups are assigned, the groups dict must be in the response."""
        mock_onboard_deps["get_groups"].return_value = ["grp-1"]
        mock_onboard_deps["settings"].get_allowed_groups.return_value = ["grp-1"]
        mock_onboard_deps["graph"].get_user_group_memberships.return_value = []
        mock_onboard_deps["graph"].add_user_to_group.return_value = True

        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        data = resp.json()
        assert "groups" in data
        assert "grp-1" in data["groups"].get("added", [])

    def test_missing_environment_variables_returns_500(self, mock_onboard_deps):
        """Missing required Azure env vars must return 500."""
        mock_onboard_deps["settings"].EXTERNAL_AZURE_CLIENT_ID = None
        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 500

    def test_invalid_email_format_returns_401(self, mock_onboard_deps):
        """An invalid email extracted from a token must be rejected."""
        with patch("routes.users.is_valid_email", return_value=False):
            resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
            assert resp.status_code == 401


    def test_unauthorized_group_security_check(self, mock_onboard_deps):
        """Attempt to add unauthorized group must result in group failure."""
        mock_onboard_deps["get_groups"].return_value = ["unauthorized-grp"]
        mock_onboard_deps["settings"].get_allowed_groups.return_value = ["allowed-grp"]

        resp = client.post("/api/onboard", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        data = resp.json()
        assert "groups" in data
        assert len(data["groups"].get("failed", [])) == 1
        assert data["groups"]["failed"][0]["groupId"] == "unauthorized-grp"

    def test_onboard_group_failure_branches(self, mock_onboard_deps):
        deps = mock_onboard_deps
        deps["settings"].EXTERNAL_GROUP_MIPS_COM = None

        # 1. Existing user with failed group addition
        deps["graph"].search_user = AsyncMock(return_value=EXISTING_USER)
        deps["graph"].get_user_group_memberships = AsyncMock(return_value=[])
        deps["graph"].add_user_to_group = AsyncMock(side_effect=[False, Exception("Graph error")])
        deps["get_groups"].return_value = ["grp-fail1", "grp-fail2"]
        res_exist = client.post("/api/onboard", json={"idToken": "token"})
        assert res_exist.status_code == 200
        data_exist = res_exist.json()
        assert len(data_exist["groups"]["failed"]) == 2

        # 2. New invited user with failed group addition
        deps["graph"].search_user = AsyncMock(return_value=None)
        deps["graph"].invite_user = AsyncMock(return_value=INVITED_USER)
        deps["get_groups"].return_value = ["grp-fail1"]
        deps["settings"].get_allowed_groups.return_value = ["grp-fail1"]
        deps["graph"].add_user_to_group = AsyncMock(return_value=False)

        res_new = client.post("/api/onboard", json={"idToken": "token"})
        assert res_new.status_code == 200
        data_new = res_new.json()
        assert len(data_new["groups"]["failed"]) == 1

        # 3. Generic unhandled exception raises 500 with details
        deps["graph"].search_user = AsyncMock(side_effect=RuntimeError("Fatal DB down"))
        res_err = client.post("/api/onboard", json={"idToken": "token"})
        assert res_err.status_code == 500
        assert "Fatal DB down" in str(res_err.json())

