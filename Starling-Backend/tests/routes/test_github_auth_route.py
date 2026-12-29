"""
Unit tests for routes/github_auth.py

Coverage:
  - GET /api/auth/github/login  → redirects to GitHub OAuth URL, 500 if unconfigured
  - GET /api/auth/github/callback → missing code 400, token exchange failure 401,
                                     user info failure 401, no email 401,
                                     successful flow → redirect with session cookie

Mocks: settings, requests.post, requests.get, external_graph_client, create_session_token
"""

import pytest
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi import FastAPI
from fastapi.testclient import TestClient
from application import app as production_app
from routes.github_auth import router

isolated_app = FastAPI()
isolated_app.include_router(router, prefix="/api")
client = TestClient(isolated_app, raise_server_exceptions=False)


@pytest.mark.parametrize("provider", ["google", "github"])
def test_social_login_is_not_registered_in_application(provider):
    with TestClient(production_app, raise_server_exceptions=False) as app_client:
        assert app_client.get(f"/api/auth/{provider}/login").status_code == 404


@pytest.fixture(autouse=True)
def mock_github_settings():
    with patch("routes.github_auth.settings") as mock_settings:
        mock_settings.GITHUB_CLIENT_ID = "gh-client-id"
        mock_settings.GITHUB_CLIENT_SECRET = "gh-secret"
        mock_settings.FRONTEND_URL = "http://localhost:3000"
        mock_settings.EXTERNAL_AZURE_TENANT_ID = "tenant-id"
        mock_settings.EXTERNAL_AZURE_CLIENT_ID = "ext-client-id"
        mock_settings.EXTERNAL_AZURE_CLIENT_SECRET = "ext-secret"
        mock_settings.ENVIRONMENT = "development"
        yield mock_settings


# ===========================================================================
# GET /api/auth/github/login
# ===========================================================================

class TestGithubLogin:
    def test_redirects_to_github(self, mock_github_settings):
        """Login endpoint must redirect to GitHub OAuth authorization URL."""
        resp = client.get("/api/auth/github/login", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert "github.com/login/oauth/authorize" in resp.headers.get("location", "")

    def test_redirect_includes_client_id(self, mock_github_settings):
        """Redirect URL must include the configured GITHUB_CLIENT_ID."""
        resp = client.get("/api/auth/github/login", follow_redirects=False)
        location = resp.headers.get("location", "")
        assert "gh-client-id" in location

    def test_redirect_includes_scope(self, mock_github_settings):
        """Redirect URL must request the user:email scope."""
        resp = client.get("/api/auth/github/login", follow_redirects=False)
        location = resp.headers.get("location", "")
        assert "user:email" in location

    def test_missing_client_id_returns_500(self, mock_github_settings):
        """When GITHUB_CLIENT_ID is not configured a 500 must be returned."""
        mock_github_settings.GITHUB_CLIENT_ID = None
        resp = client.get("/api/auth/github/login", follow_redirects=False)
        assert resp.status_code == 500


# ===========================================================================
# GET /api/auth/github/callback
# ===========================================================================

class TestGithubCallback:
    def _make_token_resp(self, access_token="gh-token-ok"):
        mock = MagicMock()
        mock.status_code = 200
        mock.json.return_value = {"access_token": access_token}
        return mock

    def _make_user_resp(self, email="user@github.com", name="GH User"):
        mock = MagicMock()
        mock.status_code = 200
        mock.json.return_value = {"email": email, "name": name, "login": "ghuser"}
        return mock

    def test_missing_code_returns_400(self):
        """Callback without ?code must return 400."""
        resp = client.get("/api/auth/github/callback")
        assert resp.status_code == 400

    def test_token_exchange_failure_returns_401(self, mock_github_settings):
        """A non-200 from GitHub token endpoint must return 401."""
        bad_resp = MagicMock(status_code=401)
        with patch("routes.github_auth.py_requests.post", return_value=bad_resp):
            resp = client.get("/api/auth/github/callback?code=abc")
        assert resp.status_code == 401

    def test_missing_access_token_in_response_returns_401(self, mock_github_settings):
        """If GitHub returns 200 but no access_token the endpoint must return 401."""
        no_token_resp = MagicMock(status_code=200)
        no_token_resp.json.return_value = {}
        with patch("routes.github_auth.py_requests.post", return_value=no_token_resp):
            resp = client.get("/api/auth/github/callback?code=abc")
        assert resp.status_code == 401

    def test_user_info_fetch_failure_returns_401(self, mock_github_settings):
        """If /user endpoint returns non-200, the callback must return 401."""
        bad_user_resp = MagicMock(status_code=500)
        with (
            patch("routes.github_auth.py_requests.post", return_value=self._make_token_resp()),
            patch("routes.github_auth.py_requests.get", return_value=bad_user_resp),
        ):
            resp = client.get("/api/auth/github/callback?code=abc")
        assert resp.status_code == 401

    def test_no_email_returns_401(self, mock_github_settings):
        """When the GitHub user has no email and /user/emails is also empty, return 401."""
        no_email_user = MagicMock(status_code=200)
        no_email_user.json.return_value = {"name": "NoEmail", "login": "ne", "email": None}
        empty_emails = MagicMock(status_code=200)
        empty_emails.json.return_value = []
        with (
            patch("routes.github_auth.py_requests.post", return_value=self._make_token_resp()),
            patch("routes.github_auth.py_requests.get", side_effect=[no_email_user, empty_emails]),
        ):
            resp = client.get("/api/auth/github/callback?code=abc")
        assert resp.status_code == 401

    def test_successful_callback_redirects_with_cookie(self, mock_github_settings):
        """Successful OAuth flow must redirect and set the user_session cookie."""
        mock_ext_client = MagicMock()
        mock_ext_client.search_user = AsyncMock(return_value={"id": "uid-gh"})
        with (
            patch("routes.github_auth.py_requests.post", return_value=self._make_token_resp()),
            patch("routes.github_auth.py_requests.get", return_value=self._make_user_resp()),
            patch("routes.github_auth.GraphAPIClient", return_value=mock_ext_client),
            patch("routes.github_auth.create_session_token", return_value="gh-session-jwt"),
        ):
            resp = client.get("/api/auth/github/callback?code=valid-code", follow_redirects=False)
        assert resp.status_code in (302, 307)
        assert "user_session" in resp.headers.get("set-cookie", "")

    def test_successful_callback_redirects_to_customerportal(self, mock_github_settings):
        """Successful callback must redirect to /customerportal on the frontend."""
        mock_ext_client = MagicMock()
        mock_ext_client.search_user = AsyncMock(return_value={"id": "uid-gh"})
        with (
            patch("routes.github_auth.py_requests.post", return_value=self._make_token_resp()),
            patch("routes.github_auth.py_requests.get", return_value=self._make_user_resp()),
            patch("routes.github_auth.GraphAPIClient", return_value=mock_ext_client),
            patch("routes.github_auth.create_session_token", return_value="gh-session-jwt"),
        ):
            resp = client.get("/api/auth/github/callback?code=valid-code", follow_redirects=False)
        location = resp.headers.get("location", "")
        assert "customerportal" in location

    def test_primary_email_fetched_from_emails_endpoint(self, mock_github_settings):
        """If user.email is None, primary email must be fetched from /user/emails."""
        no_email_user = MagicMock(status_code=200)
        no_email_user.json.return_value = {"name": "NoEmail", "login": "ne", "email": None}
        emails_resp = MagicMock(status_code=200)
        emails_resp.json.return_value = [
            {"email": "primary@gh.com", "primary": True},
            {"email": "secondary@gh.com", "primary": False},
        ]
        mock_ext_client = MagicMock()
        mock_ext_client.search_user = AsyncMock(return_value=None)
        mock_ext_client.create_user = AsyncMock(return_value={"id": "uid-new"})
        with (
            patch("routes.github_auth.py_requests.post", return_value=self._make_token_resp()),
            patch("routes.github_auth.py_requests.get", side_effect=[no_email_user, emails_resp]),
            patch("routes.github_auth.GraphAPIClient", return_value=mock_ext_client),
            patch("routes.github_auth.create_session_token", return_value="jwt-ok"),
        ):
            resp = client.get("/api/auth/github/callback?code=valid-code", follow_redirects=False)
        assert resp.status_code in (302, 307)
