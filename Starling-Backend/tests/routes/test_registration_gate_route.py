"""
Pending-registration restriction for invited users who skipped the invitation form
(e.g. set a password via CIAM "Forgot password"):

  middleware/registration_gate.py   blocks every request from a flagged session except the allowlist
  GET  /api/auth/session            reports registrationPending, keeps or lifts the flag on refresh
  GET  /api/auth/registration       registration form pre-fill for the signed-in user
  POST /api/auth/registration       saves details, re-issues the session without the flag
"""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from application import app
from services.customer_invitation_service import (
    InvitationNotPending,
    RegistrationValidationError,
    UserNotFound,
)
from utils.graph_client import GraphRequestError
from utils.session import create_session_token, decode_session_token

client = TestClient(app, raise_server_exceptions=False)

EMAIL = "new@acme.com"
FORM = {
    "displayName": "Ada Lovelace",
    "givenName": "Ada",
    "surname": "Lovelace",
    "jobTitle": "Engineer",
    "companyName": "1234",
    "streetAddress": "1 Main St",
    "city": "London",
    "state": "LDN",
    "postalCode": "N1",
    "country": "United Kingdom",
}


def _session(pending: bool) -> str:
    return create_session_token(
        EMAIL, ["grp-1"], "new", "1234", None, "customer", "jira-1", registration_pending=pending
    )


@pytest.fixture(autouse=True)
def _clear_cookies():
    client.cookies.clear()
    yield
    client.cookies.clear()


class TestRegistrationGate:
    def test_pending_cookie_is_blocked(self):
        resp = client.get("/api/admin/context", cookies={"user_session": _session(True)})

        assert resp.status_code == 403
        assert resp.json()["code"] == "REGISTRATION_INCOMPLETE"

    def test_pending_bearer_token_is_blocked(self):
        resp = client.post(
            "/api/tickets", json={}, headers={"Authorization": f"Bearer {_session(True)}"}
        )

        assert resp.status_code == 403
        assert resp.json()["code"] == "REGISTRATION_INCOMPLETE"

    def test_completed_session_passes_through(self):
        resp = client.get("/api/does-not-exist", cookies={"user_session": _session(False)})

        assert resp.status_code == 404

    @pytest.mark.parametrize("token", ["not-a-jwt", ""])
    def test_invalid_or_missing_session_left_to_routes(self, token):
        resp = client.get("/api/does-not-exist", cookies={"user_session": token} if token else None)

        assert resp.status_code == 404

    def test_sign_out_allowed(self):
        resp = client.delete("/api/auth/session", cookies={"user_session": _session(True)})

        assert resp.status_code == 200

    def test_health_allowed(self):
        resp = client.get("/api/health", cookies={"user_session": _session(True)})

        assert resp.status_code != 403

    def test_cors_preflight_allowed(self):
        resp = client.options(
            "/api/admin/context",
            cookies={"user_session": _session(True)},
            headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
        )

        assert resp.status_code != 403


class TestCheckSessionRegistrationFlag:
    def test_pending_session_reports_flag_and_keeps_it(self):
        with patch("routes.session.get_pending_registration_user", AsyncMock(return_value={"id": "u"})):
            resp = client.get("/api/auth/session", cookies={"user_session": _session(True)})

        assert resp.status_code == 200
        assert resp.json()["registrationPending"] is True
        assert "user_session" not in resp.headers.get("set-cookie", "")

    def test_flag_lifted_when_registration_completed_elsewhere(self):
        with patch(
            "routes.session.get_pending_registration_user", AsyncMock(side_effect=InvitationNotPending("done"))
        ):
            resp = client.get("/api/auth/session", cookies={"user_session": _session(True)})

        data = resp.json()
        assert data["registrationPending"] is False
        assert "registrationPending" not in decode_session_token(data["sessionToken"])
        assert "user_session" in resp.headers.get("set-cookie", "")

    def test_flag_kept_when_status_recheck_fails(self):
        with patch(
            "routes.session.get_pending_registration_user", AsyncMock(side_effect=GraphRequestError(503, "down"))
        ):
            resp = client.get("/api/auth/session", cookies={"user_session": _session(True)})

        assert resp.json()["registrationPending"] is True

    def test_flag_preserved_when_legacy_session_is_refreshed(self):
        token = create_session_token(EMAIL, ["grp-1"], "new", registration_pending=True)
        with (
            patch("routes.session.get_pending_registration_user", AsyncMock(return_value={"id": "u"})),
            patch(
                "routes.session._determine_user_account_info",
                new_callable=AsyncMock,
                return_value=("customer", "jira-1"),
            ),
        ):
            resp = client.get("/api/auth/session", cookies={"user_session": token})

        data = resp.json()
        assert data["accountType"] == "customer"
        assert decode_session_token(data["sessionToken"])["registrationPending"] is True

    def test_completed_session_skips_status_lookup(self):
        lookup = AsyncMock()
        with patch("routes.session.get_pending_registration_user", lookup):
            resp = client.get("/api/auth/session", cookies={"user_session": _session(False)})

        assert resp.json()["registrationPending"] is False
        lookup.assert_not_awaited()


class TestGetRegistration:
    def test_returns_prefill_for_signed_in_user(self):
        user = {"id": "u", "displayName": "new", "givenName": None, "companyName": "1234"}
        with patch("routes.auth.get_pending_registration_user", AsyncMock(return_value=user)) as lookup:
            resp = client.get("/api/auth/registration", cookies={"user_session": _session(True)})

        assert resp.status_code == 200
        data = resp.json()
        assert data["email"] == EMAIL
        assert data["profile"]["displayName"] == "new"
        assert data["profile"]["givenName"] == ""
        assert data["companyNameEditable"] is False
        lookup.assert_awaited_once_with(EMAIL)

    def test_company_editable_when_admin_set_none(self):
        user = {"id": "u", "companyName": None}
        with patch("routes.auth.get_pending_registration_user", AsyncMock(return_value=user)):
            resp = client.get("/api/auth/registration", cookies={"user_session": _session(True)})

        assert resp.json()["companyNameEditable"] is True

    def test_requires_session(self):
        resp = client.get("/api/auth/registration")

        assert resp.status_code == 401

    @pytest.mark.parametrize(
        "error, status",
        [
            (UserNotFound("x"), 404),
            (InvitationNotPending("x"), 409),
            (RuntimeError("EXTERNAL_EXTENSION_APP_ID is not set"), 500),
            (GraphRequestError(500, "x"), 502),
        ],
    )
    def test_errors_map_to_http(self, error, status):
        with patch("routes.auth.get_pending_registration_user", AsyncMock(side_effect=error)):
            resp = client.get("/api/auth/registration", cookies={"user_session": _session(True)})

        assert resp.status_code == status


class TestCompleteRegistration:
    @pytest.fixture(autouse=True)
    def _no_rate_limit(self):
        with patch("routes.auth.rate_limit", return_value=True) as limiter:
            self.limiter = limiter
            yield

    def test_saves_details_and_lifts_restriction(self):
        saved = {**FORM, "companyName": "1234"}
        with patch("routes.auth.complete_signed_in_registration", AsyncMock(return_value=saved)) as complete:
            resp = client.post("/api/auth/registration", json=FORM, cookies={"user_session": _session(True)})

        assert resp.status_code == 200
        complete.assert_awaited_once_with(EMAIL, FORM)
        new_session = decode_session_token(resp.json()["sessionToken"])
        assert "registrationPending" not in new_session
        assert new_session["displayName"] == "Ada Lovelace"
        assert new_session["jobTitle"] == "Engineer"
        assert new_session["groups"] == ["grp-1"]
        assert new_session["accountType"] == "customer"
        assert "user_session" in resp.headers.get("set-cookie", "")

    def test_password_is_not_accepted(self):
        saved = {**FORM}
        with patch("routes.auth.complete_signed_in_registration", AsyncMock(return_value=saved)) as complete:
            client.post(
                "/api/auth/registration",
                json={**FORM, "password": "Str0ng!Pass"},
                cookies={"user_session": _session(True)},
            )

        assert "password" not in complete.await_args.args[1]

    def test_rate_limited_per_user(self):
        self.limiter.return_value = False

        resp = client.post("/api/auth/registration", json=FORM, cookies={"user_session": _session(True)})

        assert resp.status_code == 429
        assert self.limiter.call_args.args[0] == f"auth:registration-complete:{EMAIL}"

    def test_requires_session(self):
        resp = client.post("/api/auth/registration", json=FORM)

        assert resp.status_code == 401

    def test_missing_fields_rejected(self):
        resp = client.post(
            "/api/auth/registration", json={"displayName": "x"}, cookies={"user_session": _session(True)}
        )

        assert resp.status_code == 422

    @pytest.mark.parametrize(
        "error, status",
        [
            (RegistrationValidationError("Missing required fields: city"), 400),
            (UserNotFound("x"), 404),
            (InvitationNotPending("x"), 409),
            (GraphRequestError(500, "x"), 502),
        ],
    )
    def test_errors_map_to_http(self, error, status):
        with patch("routes.auth.complete_signed_in_registration", AsyncMock(side_effect=error)):
            resp = client.post("/api/auth/registration", json=FORM, cookies={"user_session": _session(True)})

        assert resp.status_code == status
        assert "user_session" not in resp.headers.get("set-cookie", "")
