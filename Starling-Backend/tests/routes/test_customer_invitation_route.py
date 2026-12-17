"""
HTTP tests for the customer invitation flow:

  POST /api/admin/create-customer-local-account  (pending user + invitation email)
  POST /api/auth/invitation/verify               (24h link check + form pre-fill)
  POST /api/auth/invitation/complete             (password + registration form)
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from application import app
from config.settings import settings
from services.customer_invitation_service import (
    InvitationNotPending,
    InvitationSuperseded,
    RegistrationPasswordRejected,
    RegistrationValidationError,
    UserNotFound,
)
from utils.graph_client import GraphRequestError
from utils.invitation_token import InvitationTokenExpired, InvitationTokenInvalid

client = TestClient(app, raise_server_exceptions=False)

SUPER_ADMIN_CTX = {"role": "super_admin", "mail": "admin@mips.com", "displayName": "Admin"}
GROUP_ID = "group-1"
SENT_INVITATION = {"sent": True, "invitationId": "inv-1", "expiresAt": "2026-11-18T00:00:00+00:00"}
EXT_PREFIX = "extension_2519001fbbb44b15967280ef7c8af27c_"

FORM = {
    "token": "signed-token",
    "password": "Str0ng!Pass",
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


@pytest.fixture(autouse=True)
def invitation_settings(monkeypatch):
    monkeypatch.setattr(settings, "INVITATION_TOKEN_SECRET", "test-invitation-secret")
    monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", "2519001f-bbb4-4b15-9672-80ef7c8af27c")


@pytest.fixture
def admin_mocks():
    graph = MagicMock()
    graph.search_user = AsyncMock(return_value=None)
    graph.search_user_by_identity_email = AsyncMock(return_value=None)
    graph.create_local_account_user = AsyncMock(
        return_value={"id": "new-user-1", "displayName": "new", "mail": "new@acme.com"}
    )
    graph.check_user_in_group = AsyncMock(return_value=False)
    graph.add_user_to_group = AsyncMock(return_value=True)

    with patch("routes.admin.rate_limit", return_value=True), \
         patch("routes.admin.get_admin_context", AsyncMock(return_value=SUPER_ADMIN_CTX)), \
         patch("routes.admin._assert_domain_policy_allows_target_user", return_value=[]), \
         patch("routes.admin._get_group_display_name", AsyncMock(return_value="MIPS-ACME-1234")), \
         patch("routes.admin._run_site_group_user_sync_background", AsyncMock()), \
         patch("routes.admin._log_admin_membership_activity", AsyncMock()) as mock_log, \
         patch("routes.admin.external_graph_client", graph), \
         patch("routes.admin.send_customer_invitation", AsyncMock(return_value=SENT_INVITATION)) as mock_invite:
        yield {"graph": graph, "invite": mock_invite, "log": mock_log}


class TestCreateCustomerSendsInvitation:

    def test_email_and_site_only_creates_user_and_sends_invitation(self, admin_mocks):
        resp = client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "New@Acme.com", "groupId": GROUP_ID},
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["created"] is True
        assert data["invitation"] == SENT_INVITATION
        assert "Invitation email sent" in data["message"]

        create_kwargs = admin_mocks["graph"].create_local_account_user.call_args.kwargs
        assert create_kwargs["email"] == "new@acme.com"
        assert create_kwargs["display_name"] == "new"
        assert create_kwargs["given_name"] is None
        assert create_kwargs["extra_attributes"] == {
            f"{EXT_PREFIX}RegistrationStatus": "pending",
            f"{EXT_PREFIX}CreatedBy": "admin@mips.com",
        }

        invite_kwargs = admin_mocks["invite"].call_args.kwargs
        assert invite_kwargs == {
            "user_id": "new-user-1",
            "email": "new@acme.com",
            "display_name": "new",
            "site_name": "MIPS-ACME-1234",
        }

    def test_invitation_sent_once_and_recorded_in_activity_log(self, admin_mocks):
        client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "new@acme.com", "groupId": GROUP_ID},
        )

        admin_mocks["invite"].assert_awaited_once()
        assert admin_mocks["log"].call_args.kwargs["metadata"]["invitationSent"] is True

    def test_uses_names_when_provided(self, admin_mocks):
        client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "new@acme.com", "firstName": "Ada", "lastName": "Lovelace", "groupId": GROUP_ID},
        )

        assert admin_mocks["graph"].create_local_account_user.call_args.kwargs["display_name"] == "Ada Lovelace"
        assert admin_mocks["invite"].call_args.kwargs["display_name"] == "Ada Lovelace"

    def test_sends_invitation_without_site_group(self, admin_mocks):
        resp = client.post("/api/admin/create-customer-local-account", json={"email": "new@acme.com"})

        assert resp.status_code == 200
        admin_mocks["invite"].assert_awaited_once()
        assert admin_mocks["invite"].call_args.kwargs["site_name"] is None

    def test_existing_user_is_added_to_site_without_invitation(self, admin_mocks):
        admin_mocks["graph"].search_user = AsyncMock(return_value={"id": "existing-1", "mail": "old@acme.com"})

        resp = client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "old@acme.com", "groupId": GROUP_ID},
        )

        assert resp.status_code == 200
        data = resp.json()
        assert data["created"] is False
        assert data["invitation"] is None
        admin_mocks["invite"].assert_not_awaited()

    def test_email_failure_still_creates_account(self, admin_mocks):
        admin_mocks["invite"].return_value = {"sent": False, "error": "Failed to send invitation email"}

        resp = client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "new@acme.com", "groupId": GROUP_ID},
        )

        assert resp.status_code == 200
        assert resp.json()["invitation"]["sent"] is False
        assert "could not be sent" in resp.json()["message"]

    def test_group_add_failure_does_not_send_invitation(self, admin_mocks):
        admin_mocks["graph"].add_user_to_group = AsyncMock(return_value=False)

        resp = client.post(
            "/api/admin/create-customer-local-account",
            json={"email": "new@acme.com", "groupId": GROUP_ID},
        )

        assert resp.status_code == 500
        admin_mocks["invite"].assert_not_awaited()

    def test_non_super_admin_is_rejected(self, admin_mocks):
        with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "group_admin", "mail": "g@mips.com"})):
            resp = client.post(
                "/api/admin/create-customer-local-account",
                json={"email": "new@acme.com", "groupId": GROUP_ID},
            )

        assert resp.status_code == 403
        admin_mocks["invite"].assert_not_awaited()

    def test_invalid_email_is_rejected(self, admin_mocks):
        resp = client.post("/api/admin/create-customer-local-account", json={"email": "not-an-email"})

        assert resp.status_code == 400
        admin_mocks["invite"].assert_not_awaited()


class TestVerifyInvitation:

    def test_valid_link_returns_email_and_prefill(self):
        resolved = {
            "claims": {"email": "new@acme.com", "exp": 1795000000},
            "user": {"id": "u", "displayName": "new", "givenName": None, "companyName": "1234"},
        }
        with patch("routes.auth.resolve_pending_invitation", AsyncMock(return_value=resolved)):
            resp = client.post("/api/auth/invitation/verify", json={"token": "t"})

        assert resp.status_code == 200
        data = resp.json()
        assert data["email"] == "new@acme.com"
        assert data["expiresAt"] == 1795000000
        assert data["profile"]["displayName"] == "new"
        assert data["profile"]["givenName"] == ""
        assert data["profile"]["companyName"] == "1234"
        assert data["companyNameEditable"] is False

    def test_company_editable_when_admin_set_none(self):
        resolved = {"claims": {"email": "a@acme.com", "exp": 1}, "user": {"id": "u", "companyName": None}}
        with patch("routes.auth.resolve_pending_invitation", AsyncMock(return_value=resolved)):
            resp = client.post("/api/auth/invitation/verify", json={"token": "t"})

        assert resp.json()["companyNameEditable"] is True

    @pytest.mark.parametrize(
        "error, status, text",
        [
            (InvitationTokenExpired("x"), 410, "expired"),
            (InvitationSuperseded("x"), 410, "already been used"),
            (InvitationTokenInvalid("x"), 400, "invalid"),
            (RuntimeError("INVITATION_TOKEN_SECRET is not set"), 500, "not configured"),
        ],
    )
    def test_link_errors_map_to_http(self, error, status, text):
        with patch("routes.auth.resolve_pending_invitation", AsyncMock(side_effect=error)):
            resp = client.post("/api/auth/invitation/verify", json={"token": "t"})

        assert resp.status_code == status
        assert text in resp.json()["detail"]

    def test_rate_limited(self):
        with patch("routes.auth.rate_limit", return_value=False):
            resp = client.post("/api/auth/invitation/verify", json={"token": "x"})

        assert resp.status_code == 429


class TestCompleteInvitation:

    def test_success_passes_form_to_service(self):
        with patch(
            "routes.auth.complete_invited_registration", AsyncMock(return_value={"email": "new@acme.com"})
        ) as mock_complete:
            resp = client.post("/api/auth/invitation/complete", json=FORM)

        assert resp.status_code == 200
        assert resp.json() == {"success": True, "email": "new@acme.com"}
        token, password, profile = mock_complete.call_args.args
        assert token == "signed-token"
        assert password == "Str0ng!Pass"
        assert "password" not in profile and "token" not in profile
        assert profile["givenName"] == "Ada"

    def test_missing_field_is_422(self):
        body = {k: v for k, v in FORM.items() if k != "city"}

        resp = client.post("/api/auth/invitation/complete", json=body)

        assert resp.status_code == 422

    def test_too_long_field_is_422(self):
        resp = client.post("/api/auth/invitation/complete", json={**FORM, "givenName": "x" * 65})

        assert resp.status_code == 422

    @pytest.mark.parametrize(
        "error, status",
        [
            (RegistrationValidationError("Missing required fields: city"), 400),
            (RegistrationPasswordRejected("Password does not meet the password requirements"), 400),
            (InvitationTokenExpired("x"), 410),
            (InvitationSuperseded("x"), 410),
            (GraphRequestError("Failed to update user: 403", 403, "Insufficient privileges"), 502),
        ],
    )
    def test_errors_map_to_http(self, error, status):
        with patch("routes.auth.complete_invited_registration", AsyncMock(side_effect=error)):
            resp = client.post("/api/auth/invitation/complete", json=FORM)

        assert resp.status_code == status

    def test_password_never_echoed_in_errors(self):
        error = GraphRequestError("Failed to update user: 400", 400, "bad")
        with patch("routes.auth.complete_invited_registration", AsyncMock(side_effect=error)):
            resp = client.post("/api/auth/invitation/complete", json=FORM)

        assert FORM["password"] not in resp.text

    def test_rate_limited(self):
        with patch("routes.auth.rate_limit", return_value=False):
            resp = client.post("/api/auth/invitation/complete", json=FORM)

        assert resp.status_code == 429


RESEND_BODY = {"userId": "user-1", "groupId": GROUP_ID}
RESENT = {**SENT_INVITATION, "email": "new@acme.com"}


@pytest.fixture
def resend_mocks():
    with patch("routes.admin.rate_limit", return_value=True) as mock_rate_limit, \
         patch("routes.admin.get_admin_context", AsyncMock(return_value=SUPER_ADMIN_CTX)), \
         patch("routes.admin._get_group_display_name", AsyncMock(return_value="MIPS-ACME-1234")), \
         patch("routes.admin._log_admin_membership_activity", AsyncMock()) as mock_log, \
         patch("routes.admin.resend_customer_invitation", AsyncMock(return_value=RESENT)) as mock_resend:
        yield {"resend": mock_resend, "log": mock_log, "rate_limit": mock_rate_limit}


class TestResendCustomerInvitation:

    def test_resends_with_site_name_and_logs_activity(self, resend_mocks):
        resp = client.post("/api/admin/resend-customer-invitation", json=RESEND_BODY)

        assert resp.status_code == 200
        data = resp.json()
        assert data["userEmail"] == "new@acme.com"
        assert data["invitation"] == SENT_INVITATION
        assert "resent" in data["message"]
        assert resend_mocks["resend"].call_args.kwargs == {"user_id": "user-1", "site_name": "MIPS-ACME-1234"}

        log_kwargs = resend_mocks["log"].call_args.kwargs
        assert log_kwargs["action"] == "resend_invitation"
        assert log_kwargs["target_email"] == "new@acme.com"
        assert log_kwargs["group_id"] == GROUP_ID
        assert log_kwargs["metadata"] == {"invitationSent": True}

    def test_limits_resends_per_user(self, resend_mocks):
        resend_mocks["rate_limit"].side_effect = lambda key, **kw: "user:" not in key

        resp = client.post("/api/admin/resend-customer-invitation", json=RESEND_BODY)

        assert resp.status_code == 429
        assert "this user" in resp.json()["detail"]
        per_user_call = [c for c in resend_mocks["rate_limit"].call_args_list if "user:user-1" in c.args[0]][0]
        assert per_user_call.kwargs == {"max_requests": 5, "window_minutes": 60}
        resend_mocks["resend"].assert_not_awaited()

    def test_non_super_admin_is_rejected(self, resend_mocks):
        with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "group_admin", "mail": "g@mips.com"})):
            resp = client.post("/api/admin/resend-customer-invitation", json=RESEND_BODY)

        assert resp.status_code == 403
        resend_mocks["resend"].assert_not_awaited()

    @pytest.mark.parametrize("missing", ["userId", "groupId"])
    def test_missing_field_is_422(self, resend_mocks, missing):
        body = {k: v for k, v in RESEND_BODY.items() if k != missing}

        resp = client.post("/api/admin/resend-customer-invitation", json=body)

        assert resp.status_code == 422

    @pytest.mark.parametrize(
        "error, status",
        [
            (UserNotFound("x"), 404),
            (InvitationNotPending("x"), 409),
            (RuntimeError("EXTERNAL_EXTENSION_APP_ID is not set"), 500),
            (GraphRequestError("Failed to update user: 403", 403, "denied"), 502),
        ],
    )
    def test_errors_map_to_http(self, resend_mocks, error, status):
        resend_mocks["resend"].side_effect = error

        resp = client.post("/api/admin/resend-customer-invitation", json=RESEND_BODY)

        assert resp.status_code == status
        resend_mocks["log"].assert_not_awaited()

    def test_email_failure_is_logged_and_reported(self, resend_mocks):
        resend_mocks["resend"].return_value = {"sent": False, "error": "Failed", "email": "new@acme.com"}

        resp = client.post("/api/admin/resend-customer-invitation", json=RESEND_BODY)

        assert resp.status_code == 502
        assert "could not be sent" in resp.json()["detail"]
        assert resend_mocks["log"].call_args.kwargs["metadata"] == {"invitationSent": False}
