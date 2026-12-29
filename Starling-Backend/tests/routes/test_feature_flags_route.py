"""
Unit tests for routes/feature_flags.py

Coverage:
  - GET  /api/feature-flags         → all flags, 401 no session, 403 unknown user
  - GET  /api/feature-flags/{f}/{e} → single flag, 401, 403
  - POST /api/feature-flags         → create flag, 401, 403
  - PUT  /api/feature-flags         → update flag, 401, 403

Mocks: get_user_session_data, AppUsersRepo, FeatureFlagService
"""

import pytest
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient
from application import app
from routes.feature_flags import _ADMIN_GROUP_ID

client = TestClient(app, raise_server_exceptions=False)

ADMIN_SESSION = {"email": "admin@mips.com", "name": "Admin User", "groups": [_ADMIN_GROUP_ID]}
NON_ADMIN_SESSION = {"email": "user@mips.com", "name": "Standard User", "groups": ["non-admin-group"]}
IMPERSONATING_ADMIN_SESSION = {
    "email": "admin@mips.com",
    "name": "Admin User",
    "groups": [_ADMIN_GROUP_ID],
    "isImpersonating": True,
}
ALL_FLAGS_RESPONSE = [
    {"feature": "dark_mode", "env": "dev", "status": 1},
    {"feature": "new_ui", "env": "prod", "status": 0},
]
SINGLE_FLAG_RESPONSE = {"feature": "dark_mode", "env": "dev", "status": 1}


@pytest.fixture(autouse=True)
def mock_feature_flag_deps():
    """Patch session, user repo, and service for every test."""
    with (
        patch("routes.feature_flags.get_user_session_data", return_value=ADMIN_SESSION) as mock_session,
        patch("routes.feature_flags.app_user_repo") as mock_repo,
        patch("routes.feature_flags.service") as mock_svc,
    ):
        mock_repo.get_by_email.return_value = {"email": "admin@mips.com"}
        mock_svc.get_all_flags.return_value = ALL_FLAGS_RESPONSE
        mock_svc.get_flag.return_value = SINGLE_FLAG_RESPONSE
        mock_svc.create_flag.return_value = {"feature": "new_flag", "env": "dev", "status": 1}
        mock_svc.update_flag.return_value = {"feature": "dark_mode", "env": "dev", "status": 0}
        yield {
            "session": mock_session,
            "repo": mock_repo,
            "service": mock_svc,
        }


# ===========================================================================
# GET /api/feature-flags
# ===========================================================================

class TestGetAllFlags:
    def test_returns_all_flags_for_authenticated_user(self, mock_feature_flag_deps):
        """Authenticated authorized user receives the full flags list."""
        resp = client.get("/api/feature-flags", cookies={"user_session": "valid"})
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        assert len(data) == 2

    def test_no_session_cookie_returns_401(self, mock_feature_flag_deps):
        """Missing session cookie must return 401."""
        mock_feature_flag_deps["session"].return_value = None
        resp = client.get("/api/feature-flags")
        assert resp.status_code == 401

    def test_unauthorized_user_returns_403(self, mock_feature_flag_deps):
        """A user not found in AppUsersRepo must receive 403."""
        mock_feature_flag_deps["repo"].get_by_email.return_value = None
        resp = client.get("/api/feature-flags", cookies={"user_session": "valid"})
        assert resp.status_code == 403

    def test_service_called_once(self, mock_feature_flag_deps):
        """get_all_flags on the service must be called exactly once."""
        client.get("/api/feature-flags", cookies={"user_session": "valid"})
        mock_feature_flag_deps["service"].get_all_flags.assert_called_once()

    def test_service_exception_returns_500(self, mock_feature_flag_deps):
        """An unhandled exception from the service must return 500."""
        mock_feature_flag_deps["service"].get_all_flags.side_effect = RuntimeError("db error")
        resp = client.get("/api/feature-flags", cookies={"user_session": "valid"})
        assert resp.status_code == 500


# ===========================================================================
# GET /api/feature-flags/{feature}/{env}
# ===========================================================================

class TestGetSingleFlag:
    def test_returns_single_flag(self, mock_feature_flag_deps):
        """Authenticated user can fetch a specific feature+env combination."""
        resp = client.get(
            "/api/feature-flags/dark_mode/dev",
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["feature"] == "dark_mode"
        assert data["env"] == "dev"

    def test_no_session_returns_401(self, mock_feature_flag_deps):
        """Missing session cookie must return 401."""
        mock_feature_flag_deps["session"].return_value = None
        resp = client.get("/api/feature-flags/dark_mode/dev")
        assert resp.status_code == 401

    def test_unauthorized_user_returns_403(self, mock_feature_flag_deps):
        """User absent from AppUsersRepo must receive 403 (HTTPException must not become 500)."""
        mock_feature_flag_deps["repo"].get_by_email.return_value = None
        resp = client.get(
            "/api/feature-flags/dark_mode/dev",
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403

    def test_non_admin_user_can_read_single_flag(self, mock_feature_flag_deps):
        """Authenticated non-admin user can still check a feature flag value."""
        mock_feature_flag_deps["session"].return_value = NON_ADMIN_SESSION
        resp = client.get(
            "/api/feature-flags/dark_mode/dev",
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 200

    def test_service_called_with_correct_params(self, mock_feature_flag_deps):
        """get_flag must be invoked with the feature name and env from the URL."""
        client.get(
            "/api/feature-flags/dark_mode/dev",
            cookies={"user_session": "valid"},
        )
        mock_feature_flag_deps["service"].get_flag.assert_called_once_with("dark_mode", "dev")


# ===========================================================================
# POST /api/feature-flags
# ===========================================================================

class TestCreateFlag:
    FLAG_PAYLOAD = {"feature": "new_flag", "env": "dev", "status": 1}

    def test_creates_flag_for_authorized_user(self, mock_feature_flag_deps):
        """Authorized user can create a new flag."""
        resp = client.post(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 200

    def test_no_session_returns_401(self, mock_feature_flag_deps):
        """Missing session cookie must return 401."""
        mock_feature_flag_deps["session"].return_value = None
        resp = client.post("/api/feature-flags", json=self.FLAG_PAYLOAD)
        assert resp.status_code == 401

    def test_unauthorized_user_returns_403(self, mock_feature_flag_deps):
        """User absent from AppUsersRepo must receive 403 (HTTPException must not become 500)."""
        mock_feature_flag_deps["repo"].get_by_email.return_value = None
        resp = client.post(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403

    def test_non_admin_user_returns_403(self, mock_feature_flag_deps):
        """Non-admin users must not create feature flags."""
        mock_feature_flag_deps["session"].return_value = NON_ADMIN_SESSION
        resp = client.post(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403
        mock_feature_flag_deps["service"].create_flag.assert_not_called()

    def test_impersonating_admin_returns_403(self, mock_feature_flag_deps):
        """Impersonated sessions must not create feature flags."""
        mock_feature_flag_deps["session"].return_value = IMPERSONATING_ADMIN_SESSION
        resp = client.post(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403
        mock_feature_flag_deps["service"].create_flag.assert_not_called()

    def test_service_create_flag_called_with_correct_args(self, mock_feature_flag_deps):
        """create_flag must be called with feature, env, and status from payload."""
        client.post(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        mock_feature_flag_deps["service"].create_flag.assert_called_once_with(
            "new_flag", "dev", 1
        )

    def test_missing_status_field_returns_422(self, mock_feature_flag_deps):
        """Payload missing the required 'status' field must return 422."""
        resp = client.post(
            "/api/feature-flags",
            json={"feature": "x", "env": "dev"},
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 422


# ===========================================================================
# PUT /api/feature-flags
# ===========================================================================

class TestUpdateFlag:
    FLAG_PAYLOAD = {"feature": "dark_mode", "env": "dev", "status": 0}

    def test_updates_flag_for_authorized_user(self, mock_feature_flag_deps):
        """Authorized user can update an existing flag."""
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 200

    def test_no_session_returns_401(self, mock_feature_flag_deps):
        """Missing session cookie must return 401."""
        mock_feature_flag_deps["session"].return_value = None
        resp = client.put("/api/feature-flags", json=self.FLAG_PAYLOAD)
        assert resp.status_code == 401

    def test_unauthorized_user_returns_403(self, mock_feature_flag_deps):
        """User absent from AppUsersRepo must receive 403 (HTTPException must not become 500)."""
        mock_feature_flag_deps["repo"].get_by_email.return_value = None
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403

    def test_non_admin_user_returns_403(self, mock_feature_flag_deps):
        """Non-admin users must not update feature flags."""
        mock_feature_flag_deps["session"].return_value = NON_ADMIN_SESSION
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403
        mock_feature_flag_deps["service"].update_flag.assert_not_called()

    def test_impersonating_admin_returns_403(self, mock_feature_flag_deps):
        """Impersonated sessions must not update feature flags."""
        mock_feature_flag_deps["session"].return_value = IMPERSONATING_ADMIN_SESSION
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 403
        mock_feature_flag_deps["service"].update_flag.assert_not_called()

    def test_missing_flag_value_error_returns_404(self, mock_feature_flag_deps):
        """Missing flag ValueError from update_flag maps cleanly to 404."""
        mock_feature_flag_deps["service"].update_flag.side_effect = ValueError("Feature flag not found")
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 404

    def test_service_update_flag_called_with_correct_args(self, mock_feature_flag_deps):
        """update_flag must be called with feature, env, and status from payload."""
        client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        mock_feature_flag_deps["service"].update_flag.assert_called_once_with(
            "dark_mode", "dev", 0
        )

    def test_service_exception_returns_500(self, mock_feature_flag_deps):
        """An exception from update_flag must return 500."""
        mock_feature_flag_deps["service"].update_flag.side_effect = RuntimeError("write failed")
        resp = client.put(
            "/api/feature-flags",
            json=self.FLAG_PAYLOAD,
            cookies={"user_session": "valid"},
        )
        assert resp.status_code == 500
