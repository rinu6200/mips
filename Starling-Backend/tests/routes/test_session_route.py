"""
Unit tests for routes/session.py

Coverage:
  - POST /api/auth/session  → success, missing token 400, token error 401/500
  - DELETE /api/auth/session → always 200, cookies cleared
  - GET /api/auth/session   → valid session, no cookie 401, expired 401
  - GET /api/auth/profile   → profile returned, unauthenticated 401
  - PUT /api/auth/profile   → update success, graph failure 502

Mocks: verify_id_token, extract_user_info, decode_session_token,
       validate_user_session, external_graph_client, create_session_token
"""

import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from application import app
from utils.session import create_session_token, decode_session_token

client = TestClient(app, raise_server_exceptions=False)


# ---------------------------------------------------------------------------
# Shared fixture: valid decoded session
# ---------------------------------------------------------------------------

VALID_SESSION_DATA = {
    "email": "user@mips.com",
    "displayName": "Portal User",
    "groups": ["grp-1"],
    "companyName": "MIPS Inc",
    "jobTitle": "Engineer",
}


# ===========================================================================
# POST /api/auth/session
# ===========================================================================

class TestCreateSession:
    @pytest.fixture(autouse=True)
    def _deps(self):
        mock_graph = AsyncMock()
        mock_graph.search_user.return_value = {"id": "uid"}
        mock_graph.get_user.return_value = {"companyName": "MIPS Inc", "jobTitle": "Engineer"}
        mock_graph.get_user_group_memberships.return_value = ["grp-1"]

        with (
            patch("routes.session.verify_id_token", return_value={"sub": "uid", "aud": "ext-client"}) as mock_verify,
            patch("routes.session.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "uid"}),
            patch("routes.session.extract_user_info", return_value={
                "mail": "user@mips.com",
                "displayName": "Portal User",
                "oid": "uid",
                "tid": "tenant-id",
            }) as mock_extract,
            patch("routes.session.ensure_user_in_entra_id", new_callable=AsyncMock,
                  return_value={"user": {"id": "uid"}, "is_new_user": False, "groups": ["grp-1"]}) as mock_ensure,
            patch("routes.session.create_session_token", return_value="mock-jwt") as mock_token,
            patch("routes.session.settings") as mock_settings,
            patch("routes.session.get_app_users_repo") as mock_repo_factory,
            patch("routes.session.external_graph_client", mock_graph),
            patch("routes.session._determine_user_account_info", new_callable=AsyncMock, return_value=(None, None)),
            patch("routes.session.is_registration_pending", new_callable=AsyncMock, return_value=False) as mock_pending,
        ):
            mock_settings.EXTERNAL_AZURE_CLIENT_ID = "ext-client"
            mock_settings.EXTERNAL_AZURE_TENANT_ID = "tenant-id"
            mock_settings.EXTERNAL_AZURE_CLIENT_SECRET = "secret"
            mock_settings.ENVIRONMENT = "development"

            mock_repo = MagicMock()
            mock_repo.get_by_email = MagicMock(return_value=None)
            mock_repo.create_user = MagicMock(return_value={"id": "app-uid"})
            mock_repo.get_or_create_user = MagicMock(return_value={"userId": "app-uid"})
            mock_repo_factory.return_value = mock_repo

            self._jwt_decode_patch = patch(
                "jwt.decode",
                return_value={"aud": "ext-client", "iss": "https://login.microsoftonline.com/tenant-id/v2.0"},
            )
            self._jwt_decode_patch.start()

            self.mocks = {
                "verify_id_token": mock_verify,
                "extract_user_info": mock_extract,
                "ensure_user_in_entra_id": mock_ensure,
                "create_session_token": mock_token,
                "settings": mock_settings,
                "app_repo": mock_repo,
                "is_registration_pending": mock_pending,
            }
            yield
            self._jwt_decode_patch.stop()

    def test_missing_token_returns_400(self):
        """Empty idToken body must return 400."""
        resp = client.post("/api/auth/session", json={"idToken": ""})
        assert resp.status_code == 400

    def test_successful_session_returns_200(self):
        """Valid token flow must return 200 with success=True."""
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})
        assert resp.status_code == 200
        assert resp.json()["success"] is True

    def test_successful_session_sets_user_cookie(self):
        """Session cookie must be set on successful login."""
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})
        assert "user_session" in resp.headers.get("set-cookie", "")

    def test_session_response_includes_email(self):
        """Response user.mail should be the email from the token."""
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})
        data = resp.json()
        assert data["user"]["mail"] == "user@mips.com"

    def test_token_verification_failure_returns_401(self):
        """A ValueError from verify_id_token must surface as 401."""
        self.mocks["verify_id_token"].side_effect = ValueError("token expired")
        resp = client.post("/api/auth/session", json={"idToken": "bad-jwt"})
        assert resp.status_code == 401

    def test_pending_registration_restricts_session(self):
        """An invited user who skipped the registration form gets a flagged session."""
        self.mocks["is_registration_pending"].return_value = True
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})

        assert resp.status_code == 200
        assert resp.json()["registrationPending"] is True
        self.mocks["is_registration_pending"].assert_awaited_once_with("uid")
        assert self.mocks["create_session_token"].call_args.kwargs["registration_pending"] is True

    def test_completed_registration_session_not_restricted(self):
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})

        assert resp.json()["registrationPending"] is False
        assert self.mocks["create_session_token"].call_args.kwargs["registration_pending"] is False

    def test_registration_status_lookup_failure_does_not_block_sign_in(self):
        """Fails open: a Graph error during the status lookup must not block sign-in."""
        self.mocks["is_registration_pending"].side_effect = Exception("graph down")
        resp = client.post("/api/auth/session", json={"idToken": "valid-jwt"})

        assert resp.status_code == 200
        assert resp.json()["registrationPending"] is False


# ===========================================================================
# DELETE /api/auth/session
# ===========================================================================

class TestDestroySession:
    def test_destroy_returns_200(self):
        """Logout must always return 200."""
        resp = client.delete("/api/auth/session")
        assert resp.status_code == 200

    def test_destroy_response_success_true(self):
        """Logout response body must contain success=True."""
        data = client.delete("/api/auth/session").json()
        assert data["success"] is True

    def test_destroy_clears_user_session_cookie(self):
        """Logout response must instruct the browser to clear user_session."""
        resp = client.delete("/api/auth/session")
        # FastAPI delete_cookie sets Max-Age=0
        set_cookie_headers = resp.headers.get("set-cookie", "")
        assert "user_session" in set_cookie_headers

    @pytest.mark.parametrize(
        ("environment", "base_url", "domain"),
        [("production", "https://api.example.com", "api.example.com"),
         ("development", "http://portal.localhost", ".localhost"),
         ("development", "http://localhost", "localhost.local")],
    )
    def test_logout_ends_customer_browser_session(self, environment, base_url, domain):
        admin_token = create_session_token("cae@mips.com", ["admin"])
        customer_token = create_session_token(
            "customer@example.com", ["customer"], account_type="customer",
            jira_account_id="jira-123", is_impersonating=True,
        )
        with patch(
            "services.impersonation_audit_service.get_impersonation_audit_service",
            return_value=MagicMock(log_event=AsyncMock()),
        ), patch("routes.session.settings.ENVIRONMENT", environment), TestClient(
            app, base_url=base_url, raise_server_exceptions=False,
        ) as browser:
            browser.cookies.set("user_session", admin_token, domain=domain, path="/")
            browser.cookies.set("impersonation_session", customer_token, domain=domain, path="/")
            browser.cookies.set("impersonate", json.dumps({"sub": "customer@example.com"}), domain=domain, path="/")

            before = browser.get("/api/auth/session")
            assert before.status_code == 200
            assert before.json()["email"] == "customer@example.com"

            logout = browser.delete("/api/auth/session")
            assert logout.status_code == 200
            cookie_headers = logout.headers.get_list("set-cookie")
            for key in ("user_session", "session_token", "impersonation_session", "impersonate"):
                assert any(
                    h.startswith(f"{key}=") and "Max-Age=0" in h and "Domain=" not in h
                    for h in cookie_headers
                )
                if environment == "development":
                    assert any(
                        h.startswith(f"{key}=") and "Max-Age=0" in h and "Domain=localhost" in h
                        for h in cookie_headers
                    )

            assert browser.get("/api/auth/session").status_code == 401
            assert browser.get("/api/user/preferences").status_code == 401


# ===========================================================================
# GET /api/auth/session
# ===========================================================================

class TestCheckSession:
    @pytest.fixture(autouse=True)
    def _deps(self):
        with patch("routes.session._determine_user_account_info", new_callable=AsyncMock, return_value=("customer", "jira-123")):
            yield

    def test_no_cookie_returns_401(self):
        """Missing session cookie must return 401."""
        resp = client.get("/api/auth/session")
        assert resp.status_code == 401

    def test_valid_cookie_returns_authenticated_true(self):
        """A valid decoded session must return authenticated=True."""
        with patch("routes.session.decode_session_token", return_value=VALID_SESSION_DATA):
            resp = client.get(
                "/api/auth/session",
                cookies={"user_session": "valid-cookie"},
            )
        assert resp.status_code == 200
        data = resp.json()
        assert data["authenticated"] is True
        assert data["email"] == "user@mips.com"

    def test_valid_cookie_includes_groups(self):
        """Groups from the session token must be forwarded in the response."""
        with patch("routes.session.decode_session_token", return_value=VALID_SESSION_DATA):
            resp = client.get(
                "/api/auth/session",
                cookies={"user_session": "valid-cookie"},
            )
        assert resp.json()["groups"] == ["grp-1"]

    def test_invalid_cookie_returns_401(self):
        """A ValueError from decode_session_token must return 401."""
        with patch("routes.session.decode_session_token", side_effect=ValueError("expired")):
            resp = client.get(
                "/api/auth/session",
                cookies={"user_session": "bad-cookie"},
            )
        assert resp.status_code == 401

    def test_display_name_fallback_from_email(self):
        """When displayName is missing, it must fall back to the email prefix."""
        session_no_name = {**VALID_SESSION_DATA, "displayName": None}
        with patch("routes.session.decode_session_token", return_value=session_no_name):
            resp = client.get(
                "/api/auth/session",
                cookies={"user_session": "valid-cookie"},
            )
        data = resp.json()
        assert data["displayName"] == "user"  # email prefix before @

    def test_display_name_undefined_falls_back(self):
        """When displayName is the literal string 'undefined' it should be replaced."""
        session_undefined = {**VALID_SESSION_DATA, "displayName": "undefined"}
        with patch("routes.session.decode_session_token", return_value=session_undefined):
            resp = client.get(
                "/api/auth/session",
                cookies={"user_session": "valid-cookie"},
            )
        assert resp.json()["displayName"] != "undefined"

    @pytest.mark.parametrize("missing_field", ["account_type", "jira_account_id"])
    def test_renewed_impersonation_token_preserves_audit_session(self, missing_field):
        account_info = {"account_type": "customer", "jira_account_id": "jira-123"}
        account_info[missing_field] = None
        admin_token = create_session_token("cae@mips.com", ["admin-group"])
        customer_token = create_session_token(
            "customer@example.com", ["customer-group"],
            is_impersonating=True, impersonation_session_id="original-audit-session",
            **account_info,
        )
        with patch("routes.session.settings.ENVIRONMENT", "production"):
            browser = TestClient(app, base_url="https://api.example.com")
            browser.cookies.set("user_session", admin_token, domain="api.example.com", path="/")
            browser.cookies.set("impersonation_session", customer_token, domain="api.example.com", path="/")
            browser.cookies.set(
                "impersonate", json.dumps({"sub": "customer@example.com"}),
                domain="api.example.com", path="/",
            )

            response = browser.get("/api/auth/session")

        assert response.status_code == 200
        renewed_token = response.cookies.get("impersonation_session")
        assert renewed_token == response.json()["sessionToken"]
        renewed_session = decode_session_token(renewed_token)
        assert renewed_session["impersonationSessionId"] == "original-audit-session"
        assert renewed_session["isImpersonating"] is True
        assert renewed_session["email"] == "customer@example.com"
        assert renewed_session["accountType"] == "customer"
        assert renewed_session["accountId"] == "jira-123"
        assert browser.cookies.get("user_session") == admin_token
        assert "user_session" not in response.cookies


# ===========================================================================
# GET /api/auth/profile
# ===========================================================================

class TestGetAccountProfile:
    @pytest.fixture(autouse=True)
    def _valid_session(self):
        with patch("routes.session.validate_user_session", return_value=VALID_SESSION_DATA):
            yield

    def test_unauthenticated_returns_401(self):
        """Missing/invalid session must return 401."""
        with patch("routes.session.validate_user_session",
                   side_effect=__import__("fastapi").HTTPException(status_code=401, detail="Not authenticated")):
            resp = client.get("/api/auth/profile", cookies={"user_session": "bad"})
        assert resp.status_code == 401

    def test_profile_returned_on_success(self):
        """GET /api/auth/profile returns success=True with a profile dict."""
        mock_graph_user = {
            "id": "uid-001",
            "displayName": "Portal User",
            "givenName": "Portal",
            "surname": "User",
            "mail": "user@mips.com",
            "mobilePhone": None,
            "businessPhones": [],
            "jobTitle": "Engineer",
            "companyName": "MIPS Inc",
            "streetAddress": "1 Main St",
            "city": "San Jose",
            "state": "CA",
            "postalCode": "95001",
            "country": "US",
        }
        with (
            patch("routes.session._resolve_current_graph_user",
                  new_callable=AsyncMock,
                  return_value=(MagicMock(get_user=AsyncMock(return_value=None)), mock_graph_user, "external")),
        ):
            resp = client.get("/api/auth/profile", cookies={"user_session": "valid"})
        assert resp.status_code == 200
        data = resp.json()
        assert data["success"] is True
        assert "profile" in data


# ===========================================================================
# PUT /api/auth/profile
# ===========================================================================

class TestUpdateAccountProfile:
    @pytest.fixture(autouse=True)
    def _valid_session(self):
        with patch("routes.session.validate_user_session", return_value=VALID_SESSION_DATA):
            yield

    def test_update_success_returns_200(self):
        """PUT /api/auth/profile with valid payload and graph update returns 200."""
        mock_client = MagicMock()
        mock_client.update_user = AsyncMock(return_value=None)
        mock_client.get_user = AsyncMock(return_value={
            "id": "uid-001",
            "displayName": "Updated User",
            "givenName": "Updated",
            "surname": "User",
            "mail": "user@mips.com",
            "mobilePhone": "555-0100",
            "businessPhones": [],
            "jobTitle": "Engineer",
            "companyName": "MIPS Inc",
            "streetAddress": "1 Main St",
            "city": "San Jose",
            "state": "CA",
            "postalCode": "95001",
            "country": "US",
        })
        mock_graph_user = {"id": "uid-001", "displayName": "Old Name", "mail": "user@mips.com"}
        with (
            patch("routes.session._resolve_current_graph_user",
                  new_callable=AsyncMock,
                  return_value=(mock_client, mock_graph_user, "external")),
        ):
            resp = client.put(
                "/api/auth/profile",
                json={"displayName": "Updated User", "firstName": "Updated", "phoneNumber": "555-0100"},
                cookies={"user_session": "valid"},
            )
        assert resp.status_code == 200
        assert resp.json()["success"] is True

    def test_graph_update_failure_returns_502(self):
        """When graph update_user raises an exception a 502 must be returned."""
        mock_client = MagicMock()
        mock_client.update_user = AsyncMock(side_effect=RuntimeError("graph error"))
        mock_graph_user = {"id": "uid-001", "displayName": "Old Name", "mail": "user@mips.com"}
        with (
            patch("routes.session._resolve_current_graph_user",
                  new_callable=AsyncMock,
                  return_value=(mock_client, mock_graph_user, "external")),
        ):
            resp = client.put(
                "/api/auth/profile",
                json={"displayName": "New Name"},
                cookies={"user_session": "valid"},
            )
        assert resp.status_code == 502

    def test_unauthenticated_returns_401(self):
        """Updating profile without a valid session must return 401."""
        with patch("routes.session.validate_user_session",
                   side_effect=__import__("fastapi").HTTPException(status_code=401, detail="Not authenticated")):
            resp = client.put(
                "/api/auth/profile",
                json={"displayName": "Test"},
                cookies={"user_session": "bad"},
            )
        assert resp.status_code == 401


# ---------------------------------------------------------------------------
# Additional Helper Function Tests for Uncovered Branches
# ---------------------------------------------------------------------------

def test_extract_email_from_graph_user_fallbacks():
    from routes.session import _extract_email_from_graph_user

    # 1. Direct mail
    assert _extract_email_from_graph_user({"mail": "direct@mips.com"}) == "direct@mips.com"

    # 2. UPN fallback
    assert _extract_email_from_graph_user({"userPrincipalName": "upn@mips.com"}) == "upn@mips.com"

    # 3. otherMails list fallback
    assert _extract_email_from_graph_user({"otherMails": ["other@mips.com"]}) == "other@mips.com"

    # 4. identities list fallback
    assert _extract_email_from_graph_user({"identities": [{"issuerAssignedId": "identity@mips.com"}]}) == "identity@mips.com"

    # 5. Empty / None fallback
    assert _extract_email_from_graph_user({}) is None


def test_get_tenant_id_from_token_failure():
    from routes.session import get_tenant_id_from_token

    # Malformed token returns None without crashing
    assert get_tenant_id_from_token("invalid.token.str") is None


@pytest.mark.asyncio
async def test_add_user_to_groups_partial_failure():
    from routes.session import add_user_to_groups

    mock_client = AsyncMock()
    mock_client.get_user_group_memberships.return_value = ["existing-grp"]

    # One succeeds, one fails with exception
    async def mock_add(user_id, group_id):
        if group_id == "good-grp":
            return True
        raise RuntimeError("Group Add Failed")

    mock_client.add_user_to_group.side_effect = mock_add

    # Should log errors gracefully without raising uncaught exception
    await add_user_to_groups(mock_client, "uid-1", ["existing-grp", "good-grp", "bad-grp"], "user@mips.com", "External")
    mock_client.get_user_group_memberships.assert_called_once_with("uid-1")


# ---------------------------------------------------------------------------
# User Preferences Endpoints (/api/user/preferences)
# ---------------------------------------------------------------------------

def test_get_user_preferences_success():
    mock_repo = MagicMock()
    mock_repo.get_saved_preferences.return_value = {"theme": "dark", "ticketsTableColumns": ["key", "summary"]}

    with patch("routes.session.validate_user_session", return_value={"email": "user@mips.com"}), \
         patch("routes.session.get_saved_filters_repo", return_value=mock_repo):
        res = client.get("/api/user/preferences", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json()["success"] is True
        assert res.json()["preferences"]["theme"] == "dark"


def test_get_user_preferences_unauthenticated():
    with patch("routes.session.validate_user_session", side_effect=__import__("fastapi").HTTPException(status_code=401, detail="Unauthorized")):
        res = client.get("/api/user/preferences")
        assert res.status_code == 401


def test_get_user_preferences_fallback_on_repo_error():
    mock_repo = MagicMock()
    mock_repo.get_saved_preferences.side_effect = RuntimeError("DynamoDB error")

    with patch("routes.session.validate_user_session", return_value={"email": "user@mips.com"}), \
         patch("routes.session.get_saved_filters_repo", return_value=mock_repo):
        res = client.get("/api/user/preferences", cookies={"user_session": "valid"})
        assert res.status_code == 200
        assert res.json()["success"] is True
        assert res.json()["preferences"] == {}


def test_update_user_preference_success():
    mock_repo = MagicMock()
    mock_repo.update_saved_preference.return_value = {"ticketsTableColumns": ["key", "status"]}

    with patch("routes.session.validate_user_session", return_value={"email": "user@mips.com"}), \
         patch("routes.session.get_saved_filters_repo", return_value=mock_repo):
        res = client.put(
            "/api/user/preferences",
            json={"key": "ticketsTableColumns", "value": ["key", "status"]},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 200
        assert res.json()["success"] is True
        assert res.json()["preferences"]["ticketsTableColumns"] == ["key", "status"]


def test_update_user_preference_validation_errors():
    with patch("routes.session.validate_user_session", return_value={"email": "user@mips.com"}):
        # Missing key
        res = client.put(
            "/api/user/preferences",
            json={"key": ""},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400

        # Invalid ticketsTableColumns value type
        res = client.put(
            "/api/user/preferences",
            json={"key": "ticketsTableColumns", "value": "not-a-list"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 400


def test_update_user_preference_repo_error_returns_500():
    mock_repo = MagicMock()
    mock_repo.update_saved_preference.side_effect = RuntimeError("DB write failed")

    with patch("routes.session.validate_user_session", return_value={"email": "user@mips.com"}), \
         patch("routes.session.get_saved_filters_repo", return_value=mock_repo):
        res = client.put(
            "/api/user/preferences",
            json={"key": "theme", "value": "light"},
            cookies={"user_session": "valid"}
        )
        assert res.status_code == 500


# ---------------------------------------------------------------------------
# Entra ID User Creation & Legacy Session Fallback Tests
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_ensure_user_in_entra_id_new_user():
    from routes.session import ensure_user_in_entra_id

    mock_client = AsyncMock()
    mock_client.search_user.return_value = None
    mock_client.create_user.return_value = {"id": "new-uid-123"}
    mock_client.get_user_group_memberships.return_value = []
    mock_client.add_user_to_group.return_value = True

    with patch("routes.session.external_graph_client", mock_client), \
         patch("routes.session.get_groups_for_email", return_value=["domain-grp"]), \
         patch("routes.session.get_migrated_groups_for_email", return_value=[]), \
         patch("routes.session._ensure_globalfoundries_company_name", new_callable=AsyncMock):

        result = await ensure_user_in_entra_id("newuser@partner.com", "New User", "tenant-1")
        assert result is not None
        assert result["is_new_user"] is True
        assert result["user"]["id"] == "new-uid-123"


def test_check_session_legacy_user_triggers_fallback_determination():
    with patch("routes.session.decode_session_token", return_value={
            "email": "legacy@mips.com",
            "groups": ["grp-1"],
            "displayName": None,
            "accountType": None,
            "accountId": None,
            "companyName": "MIPS",
            "jobTitle": "Dev"
        }), \
        patch("routes.session._determine_user_account_info", new_callable=AsyncMock, return_value=("Internal", "jira-acc-123")), \
        patch("routes.session.create_session_token", return_value="updated-jwt"):

        res = client.get("/api/auth/session", cookies={"user_session": "legacy-token"})
        assert res.status_code == 200
        data = res.json()
        assert data["authenticated"] is True
        assert data["displayName"] == "legacy"
        assert data["accountType"] == "Internal"
        assert data["accountId"] == "jira-acc-123"


# ============================================================================
# Additional Comprehensive Tests for 100% Coverage of routes/session.py
# ============================================================================

def test_get_federation_migrated_group_ids():
    from routes.session import get_migrated_groups_for_email
    import json
    from unittest.mock import mock_open

    # 1. Path doesn't exist
    mock_p_none = MagicMock()
    mock_p_none.exists.return_value = False
    with patch("routes.session._FEDERATION_MIGRATION_MAP_PATH", mock_p_none):
        assert get_migrated_groups_for_email("user@example.com") == []

    # 2. Path exists, match found
    mapping = {"user@example.com": {"groupIds": ["grp-1", "grp-2"]}}
    mock_p_found = MagicMock()
    mock_p_found.exists.return_value = True
    with patch("routes.session._FEDERATION_MIGRATION_MAP_PATH", mock_p_found), \
         patch("builtins.open", mock_open(read_data=json.dumps(mapping))):
        assert get_migrated_groups_for_email("USER@EXAMPLE.COM") == ["grp-1", "grp-2"]

    # 3. Path exists, email not in map
    with patch("routes.session._FEDERATION_MIGRATION_MAP_PATH", mock_p_found), \
         patch("builtins.open", mock_open(read_data=json.dumps(mapping))):
        assert get_migrated_groups_for_email("other@example.com") == []

    # 4. Exception reading file
    with patch("routes.session._FEDERATION_MIGRATION_MAP_PATH", mock_p_found), \
         patch("builtins.open", side_effect=IOError("Disk read error")):
        assert get_migrated_groups_for_email("user@example.com") == []


@pytest.mark.asyncio
async def test_ensure_globalfoundries_company_name():
    from routes.session import _ensure_globalfoundries_company_name

    mock_client = AsyncMock()

    # 1. Not globalfoundries domain
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1"}, "user@other.com")
    mock_client.update_user.assert_not_called()

    # 2. No user id
    await _ensure_globalfoundries_company_name(mock_client, {}, "user@globalfoundries.com")
    mock_client.update_user.assert_not_called()

    # 3. Already MYORG
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1", "companyName": "MYORG"}, "user@globalfoundries.com")
    mock_client.update_user.assert_not_called()

    # 4. Success update
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1", "companyName": "Old"}, "user@globalfoundries.com")
    mock_client.update_user.assert_called_once_with("u1", {"companyName": "MYORG"})

    # 5. Exception handling
    mock_client.update_user.side_effect = RuntimeError("API err")
    # Should not raise
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1"}, "user@globalfoundries.com")


@pytest.mark.asyncio
async def test_determine_user_account_info_branches():
    from routes.session import _determine_user_account_info

    # 1. Jira enabled and returns error
    mock_jira = MagicMock()
    mock_jira.get_user_account_type = AsyncMock(return_value={"error": "Not found"})
    with patch("routes.session.is_jira_enabled", return_value=True), \
         patch("routes.session.get_jira_client", return_value=mock_jira):
        acc_type, jid = await _determine_user_account_info("u@m.com", [])
        assert acc_type is None
        assert jid is None

    # 2. Jira call raises exception
    with patch("routes.session.is_jira_enabled", return_value=True), \
         patch("routes.session.get_jira_client", side_effect=RuntimeError("Fail")):
        acc_type, jid = await _determine_user_account_info("u@m.com", [])
        assert acc_type is None
        assert jid is None

    # 3. Readonly agent group match
    mock_client = AsyncMock()
    mock_client.get_group_display_name.return_value = "AtlasPortalTicketsReadOnly"
    acc_type, _ = await _determine_user_account_info("u@m.com", ["grp-ro"], client=mock_client)
    assert acc_type == "readonlyagent"

    # 4. Readonly check throws exception
    mock_client.get_group_display_name.side_effect = RuntimeError("Graph fail")
    acc_type, _ = await _determine_user_account_info("u@m.com", ["grp-ro"], client=mock_client)
    assert acc_type is None


@pytest.mark.asyncio
async def test_resolve_current_graph_user_not_found():
    from routes.session import _resolve_current_graph_user
    from fastapi import HTTPException

    with patch("routes.session.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(HTTPException) as exc:
            await _resolve_current_graph_user("missing@example.com")
        assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_ensure_user_in_entra_id_existing_and_errors():
    from routes.session import ensure_user_in_entra_id

    # 1. external_graph_client is None
    with patch("routes.session.external_graph_client", None):
        assert await ensure_user_in_entra_id("u@m.com", "User", "t1") is None

    # 2. Existing user with migrated groups
    mock_client = AsyncMock()
    mock_client.search_user.return_value = {"id": "uid-exist", "companyName": "MIPS"}
    mock_client.get_user_group_memberships.return_value = ["domain-grp"]

    with patch("routes.session.external_graph_client", mock_client), \
         patch("routes.session.get_groups_for_email", return_value=["domain-grp"]), \
         patch("routes.session.get_migrated_groups_for_email", return_value=["migrated-grp"]), \
         patch("routes.session._ensure_globalfoundries_company_name", new_callable=AsyncMock):

        res = await ensure_user_in_entra_id("u@m.com", "User", "t1")
        assert res is not None
        assert res["is_new_user"] is False
        assert "migrated-grp" in res["groups"]

    # 3. Exception caught
    mock_client.search_user.side_effect = RuntimeError("Graph fail")
    with patch("routes.session.external_graph_client", mock_client):
        assert await ensure_user_in_entra_id("u@m.com", "User", "t1") is None


@pytest.mark.asyncio
async def test_add_user_to_groups_branches():
    from routes.session import add_user_to_groups

    mock_client = AsyncMock()
    # User is already in grp-1, but not grp-2
    mock_client.get_user_group_memberships.return_value = ["grp-1"]
    mock_client.add_user_to_group.return_value = True

    await add_user_to_groups(mock_client, "uid-1", ["grp-1", "grp-2"], "u@m.com", "External")
    mock_client.add_user_to_group.assert_called_once_with("uid-1", "grp-2")

    # Exception in get_user_group_memberships
    mock_client.get_user_group_memberships.side_effect = RuntimeError("Err")
    # Should not raise
    await add_user_to_groups(mock_client, "uid-1", ["grp-1"], "u@m.com", "External")


@pytest.mark.asyncio
async def test_session_creation_primary_extraction_failure_and_fallback():
    # 1. Primary claim fails, token missing oid/sub -> 401 (ValueError/HTTPException)
    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"name": "Alice"}), \
         patch("routes.session.extract_user_info", side_effect=ValueError("No email in claims")), \
         patch("routes.session.external_graph_client", AsyncMock()):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 401

    # 2. Primary claim fails, external_graph_client is None -> 401
    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1", "name": "Alice"}), \
         patch("routes.session.extract_user_info", side_effect=ValueError("No email in claims")), \
         patch("routes.session.external_graph_client", None):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 401

    # 3. Fallback client lookup returns no user -> 401
    mock_ext = AsyncMock()
    mock_ext.get_user.return_value = None
    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1", "name": "Alice"}), \
         patch("routes.session.extract_user_info", side_effect=ValueError("No email in claims")), \
         patch("routes.session.external_graph_client", mock_ext):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 401

    # 4. Fallback client lookup user has no email -> 401
    mock_ext.get_user.return_value = {"id": "oid-1", "displayName": "Alice"}
    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1", "name": "Alice"}), \
         patch("routes.session.extract_user_info", side_effect=ValueError("No email in claims")), \
         patch("routes.session.external_graph_client", mock_ext), \
         patch("routes.session._extract_email_from_graph_user", return_value=None):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 401

    # 5. Fallback client lookup succeeds completely!
    mock_ext.get_user.return_value = {
        "id": "oid-1",
        "displayName": "Alice Smith",
        "mail": "alice@partner.com",
        "companyName": "Partner Co",
        "jobTitle": "Engineer"
    }
    mock_ext.search_user.return_value = {"id": "oid-1"}
    mock_ext.get_user_group_memberships.return_value = ["grp-ext"]

    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1", "name": "Alice"}), \
         patch("routes.session.extract_user_info", side_effect=ValueError("No email in claims")), \
         patch("routes.session.external_graph_client", mock_ext), \
         patch("routes.session._extract_email_from_graph_user", return_value="alice@partner.com"), \
         patch("routes.session.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "oid-1"}), \
         patch("routes.session.ensure_user_in_entra_id", new_callable=AsyncMock, return_value={"is_new_user": False, "groups": ["grp-ext"]}), \
         patch("routes.session.get_app_users_repo") as mock_repo, \
         patch("routes.session._determine_user_account_info", new_callable=AsyncMock, return_value=("customer", "jira-1")):
        mock_repo.return_value.get_or_create_user.return_value = {"userId": "app-u-1"}
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 200
        assert res.json()["user"]["mail"] == "alice@partner.com"


def test_session_creation_resilience_and_errors():
    # 1. Graph search_user throws -> proceeds with empty user_groups
    # 2. ensure_user_in_entra_id throws -> proceeds
    # 3. get_app_users_repo throws -> proceeds
    mock_ext = AsyncMock()
    mock_ext.search_user.side_effect = RuntimeError("Graph search failed")

    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1"}), \
         patch("routes.session.extract_user_info", return_value={"mail": "resilient@partner.com", "displayName": "Resilient"}), \
         patch("routes.session.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "oid-1"}), \
         patch("routes.session.external_graph_client", mock_ext), \
         patch("routes.session.ensure_user_in_entra_id", side_effect=RuntimeError("Ensure failed")), \
         patch("routes.session.get_app_users_repo", side_effect=RuntimeError("Dynamo failed")), \
         patch("routes.session._determine_user_account_info", new_callable=AsyncMock, return_value=("customer", "jira-1")):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 200
        assert res.json()["user"]["mail"] == "resilient@partner.com"

    # 4. Token creation throws -> 500
    with patch("jwt.decode", return_value={"aud": "client-id"}), \
         patch("routes.session.verify_id_token", return_value={"oid": "oid-1"}), \
         patch("routes.session.extract_user_info", return_value={"mail": "err@partner.com", "displayName": "Err"}), \
         patch("routes.session.require_token_owns_email", new_callable=AsyncMock, return_value={"id": "oid-1"}), \
         patch("routes.session.external_graph_client", AsyncMock()), \
         patch("routes.session.create_session_token", side_effect=RuntimeError("JWT sign failed")):
        res = client.post("/api/auth/session", json={"idToken": "token-1"})
        assert res.status_code == 500


def test_auth_profile_endpoints():
    # 1. get_account_profile: missing email -> 401
    with patch("routes.session.validate_user_session", return_value={"email": ""}):
        res = client.get("/api/auth/profile", cookies={"user_session": "val"})
        assert res.status_code == 401

    # 2. get_account_profile: refetch by id fails -> handled gracefully
    mock_client = AsyncMock()
    mock_client.get_user.side_effect = RuntimeError("Refetch failed")
    with patch("routes.session.validate_user_session", return_value={"email": "prof@partner.com"}), \
         patch("routes.session._resolve_current_graph_user", new_callable=AsyncMock, return_value=(mock_client, {"id": "uid-1", "displayName": "Prof"}, "External")):
        res = client.get("/api/auth/profile", cookies={"user_session": "val"})
        assert res.status_code == 200
        assert res.json()["profile"]["email"] == "prof@partner.com"

    # 3. update_account_profile: missing email -> 401
    with patch("routes.session.validate_user_session", return_value={"email": ""}):
        res = client.put("/api/auth/profile", json={"displayName": "New"}, cookies={"user_session": "val"})
        assert res.status_code == 401

    # 4. update_account_profile: resolved user missing id -> 500
    with patch("routes.session.validate_user_session", return_value={"email": "prof@partner.com"}), \
         patch("routes.session._resolve_current_graph_user", new_callable=AsyncMock, return_value=(AsyncMock(), {}, "External")):
        res = client.put("/api/auth/profile", json={"displayName": "New"}, cookies={"user_session": "val"})
        assert res.status_code == 500

    # 5. update_account_profile: update_user throws -> 502
    mock_client_err = AsyncMock()
    mock_client_err.update_user.side_effect = RuntimeError("Update failed")
    with patch("routes.session.validate_user_session", return_value={"email": "prof@partner.com"}), \
         patch("routes.session._resolve_current_graph_user", new_callable=AsyncMock, return_value=(mock_client_err, {"id": "uid-1"}, "External")):
        res = client.put("/api/auth/profile", json={"displayName": "New"}, cookies={"user_session": "val"})
        assert res.status_code == 502

    # 6. update_account_profile: refetch after update fails -> handled gracefully
    mock_client_ok = AsyncMock()
    mock_client_ok.update_user.return_value = True
    mock_client_ok.get_user.side_effect = RuntimeError("Post-update refetch failed")
    with patch("routes.session.validate_user_session", return_value={"email": "prof@partner.com"}), \
         patch("routes.session._resolve_current_graph_user", new_callable=AsyncMock, return_value=(mock_client_ok, {"id": "uid-1", "displayName": "Old"}, "External")):
        res = client.put("/api/auth/profile", json={"displayName": "New"}, cookies={"user_session": "val"})
        assert res.status_code == 200


def test_user_preferences_endpoints():
    # 1. get_user_preferences: missing email -> 401
    with patch("routes.session.validate_user_session", return_value={"email": ""}):
        res = client.get("/api/user/preferences", cookies={"user_session": "val"})
        assert res.status_code == 401

    # 2. get_user_preferences: repo error -> returns empty preferences
    with patch("routes.session.validate_user_session", return_value={"email": "p@m.com"}), \
         patch("routes.session.get_saved_filters_repo") as mock_repo:
        mock_repo.return_value.get_saved_preferences.side_effect = RuntimeError("DB fail")
        res = client.get("/api/user/preferences", cookies={"user_session": "val"})
        assert res.status_code == 200
        assert res.json()["preferences"] == {}

    # 3. update_user_preference: missing email -> 401
    with patch("routes.session.validate_user_session", return_value={"email": ""}):
        res = client.put("/api/user/preferences", json={"key": "theme", "value": "dark"}, cookies={"user_session": "val"})
        assert res.status_code == 401

    # 4. update_user_preference: missing key -> 400
    with patch("routes.session.validate_user_session", return_value={"email": "p@m.com"}):
        res = client.put("/api/user/preferences", json={"key": "", "value": "dark"}, cookies={"user_session": "val"})
        assert res.status_code == 400

    # 5. update_user_preference: ticketsTableColumns not a list -> 400
    with patch("routes.session.validate_user_session", return_value={"email": "p@m.com"}):
        res = client.put("/api/user/preferences", json={"key": "ticketsTableColumns", "value": "not-a-list"}, cookies={"user_session": "val"})
        assert res.status_code == 400

    # 6. update_user_preference: repo error -> 500
    with patch("routes.session.validate_user_session", return_value={"email": "p@m.com"}), \
         patch("routes.session.get_saved_filters_repo") as mock_repo:
        mock_repo.return_value.update_saved_preference.side_effect = RuntimeError("DB fail")
        res = client.put("/api/user/preferences", json={"key": "theme", "value": "dark"}, cookies={"user_session": "val"})
        assert res.status_code == 500




# ============================================================================
# Additional Comprehensive Unit Tests for routes/session.py branches
# ============================================================================

def test_extract_canonical_email_from_graph_user_branches():
    from routes.session import _extract_email_from_graph_user

    # 1. Direct UPN
    assert _extract_email_from_graph_user({"userPrincipalName": "upn@domain.com"}) == "upn@domain.com"

    # 2. otherMails candidates
    assert _extract_email_from_graph_user({
        "userPrincipalName": "no-at-sign",
        "otherMails": [12345, "invalid-email", "  VALID@DOMAIN.COM  "]
    }) == "valid@domain.com"

    # 3. identities candidates
    assert _extract_email_from_graph_user({
        "userPrincipalName": "no-at-sign",
        "otherMails": [],
        "identities": ["not-a-dict", {"issuerAssignedId": "no-at"}, {"issuerAssignedId": "  ID@DOMAIN.COM "}]
    }) == "id@domain.com"

    # 4. None fallback
    assert _extract_email_from_graph_user({}) is None


@pytest.mark.asyncio
async def test_determine_account_type_branches():
    from routes.session import _determine_user_account_info

    mock_jira = MagicMock()
    mock_jira.get_user_account_type = AsyncMock(return_value={"error": "User not in Jira"})

    mock_graph = MagicMock()
    mock_graph.get_group_display_name = AsyncMock(return_value="AtlasPortalTicketsReadOnly")

    with patch("routes.session.is_jira_enabled", return_value=True), \
         patch("routes.session.get_jira_client", return_value=mock_jira):

        # Should detect AtlasPortalTicketsReadOnly and return readonlyagent
        acc_type, jira_id = await _determine_user_account_info(
            user_email="agent@partner.com",
            user_groups=["grp-ro-id"],
            client=mock_graph
        )
        assert acc_type == "readonlyagent"
        assert jira_id is None


@pytest.mark.asyncio
async def test_ensure_globalfoundries_company_name_branches():
    from routes.session import _ensure_globalfoundries_company_name

    mock_client = MagicMock()
    mock_client.update_user = AsyncMock()

    # 1. Non-GF email -> no update
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1"}, "user@mips.com")
    mock_client.update_user.assert_not_called()

    # 2. Existing MYORG companyName -> no update
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1", "companyName": "MYORG"}, "user@globalfoundries.com")
    mock_client.update_user.assert_not_called()

    # 3. Missing or different companyName on GF email -> update called with MYORG
    await _ensure_globalfoundries_company_name(mock_client, {"id": "u1"}, "user@globalfoundries.com")
    mock_client.update_user.assert_called_once_with("u1", {"companyName": "MYORG"})
