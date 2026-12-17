"""
Unit tests for services/customer_invitation_service.py
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from config.settings import settings
from services.customer_invitation_service import (
    INVITATION_SUBJECT,
    InvitationNotPending,
    InvitationSuperseded,
    RegistrationPasswordRejected,
    RegistrationValidationError,
    UserNotFound,
    complete_invited_registration,
    complete_signed_in_registration,
    get_pending_registration_user,
    invited_user_attributes,
    is_registration_pending,
    registration_profile,
    render_customer_invitation_email,
    resend_customer_invitation,
    resolve_pending_invitation,
    send_customer_invitation,
    validate_password,
)
from utils.graph_client import GraphRequestError
from utils.invitation_token import InvitationTokenInvalid, create_invitation_token, decode_invitation_token

STRONG_PASSWORD = "Str0ng!Pass"
EXTENSION_APP_ID = "2519001f-bbb4-4b15-9672-80ef7c8af27c"
STATUS_ATTR = "extension_2519001fbbb44b15967280ef7c8af27c_RegistrationStatus"
CREATED_BY_ATTR = "extension_2519001fbbb44b15967280ef7c8af27c_CreatedBy"

FORM = {
    "displayName": "Ada Lovelace",
    "givenName": "Ada",
    "surname": "Lovelace",
    "jobTitle": "Engineer",
    "companyName": "Typed Co",
    "streetAddress": "1 Main St",
    "city": "London",
    "state": "LDN",
    "postalCode": "N1",
    "country": "United Kingdom",
}


@pytest.fixture(autouse=True)
def invitation_settings(monkeypatch):
    monkeypatch.setattr(settings, "INVITATION_TOKEN_SECRET", "test-invitation-secret")
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://portal.example.com")
    monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", EXTENSION_APP_ID)


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _pending_user(**overrides):
    user = {
        "id": "user-1",
        "displayName": "new",
        "companyName": "1234",
        STATUS_ATTR: "pending",
        "lastPasswordChangeDateTime": _iso(datetime.now(timezone.utc) - timedelta(minutes=5)),
        "createdDateTime": _iso(datetime.now(timezone.utc) - timedelta(minutes=5)),
    }
    user.update(overrides)
    return user


@pytest.fixture
def graph():
    mock = MagicMock()
    mock.get_user_by_id_with_fields = AsyncMock(return_value=_pending_user())
    mock.update_user = AsyncMock(return_value=True)
    with patch("services.customer_invitation_service.external_graph_client", mock):
        yield mock


def _token(user_id="user-1", email="new@acme.com"):
    token, _, _ = create_invitation_token(user_id, email)
    return token


class TestRenderCustomerInvitationEmail:
    def _render(self, **overrides):
        kwargs = dict(
            email="new@example.com",
            display_name="New User",
            invitation_link="https://portal.example.com/invite?token=t",
            expires_at=datetime(2026, 11, 18, 9, 30, tzinfo=timezone.utc),
            site_name="MIPS-ACME-1234",
        )
        kwargs.update(overrides)
        return render_customer_invitation_email(**kwargs)

    def test_includes_email_link_site_and_expiry_but_no_password(self):
        html_body = self._render()

        assert "new@example.com" in html_body
        assert 'href="https://portal.example.com/invite?token=t"' in html_body
        assert "MIPS-ACME-1234" in html_body
        assert "Nov 18, 2026 09:30 UTC" in html_body
        assert "temporary" not in html_body.lower()
        assert "{{" not in html_body

    def test_omits_site_sentence_without_site(self):
        html_body = self._render(site_name=None)

        assert "added to site" not in html_body
        assert "{{" not in html_body

    def test_escapes_user_supplied_values(self):
        html_body = self._render(display_name="<script>x</script>", site_name="<b>site</b>")

        assert "<script>" not in html_body
        assert "&lt;b&gt;site&lt;/b&gt;" in html_body


class TestSendCustomerInvitation:
    @pytest.mark.asyncio
    async def test_sends_email_with_valid_24h_link(self):
        with patch(
            "services.customer_invitation_service.send_email_async",
            AsyncMock(return_value=[{"MessageId": "m-1"}]),
        ) as mock_send:
            result = await send_customer_invitation(
                user_id="user-1", email="new@example.com", display_name="New User", site_name="Site"
            )

        assert result["sent"] is True
        to_emails, subject, html_body = mock_send.call_args.args
        assert to_emails == ["new@example.com"]
        assert subject == INVITATION_SUBJECT

        token = html_body.split("/invite?token=")[1].split('"')[0]
        claims = decode_invitation_token(token)
        assert claims["sub"] == "user-1"
        assert claims["jti"] == result["invitationId"]

    @pytest.mark.asyncio
    async def test_reports_failure_when_ses_sends_nothing(self):
        with patch("services.customer_invitation_service.send_email_async", AsyncMock(return_value=[])):
            result = await send_customer_invitation(user_id="u", email="a@example.com", display_name="A")

        assert result == {"sent": False, "error": "Failed to send invitation email"}

    @pytest.mark.asyncio
    async def test_reports_failure_when_secret_missing(self, monkeypatch):
        monkeypatch.setattr(settings, "INVITATION_TOKEN_SECRET", None)

        with patch("services.customer_invitation_service.send_email_async", AsyncMock()) as mock_send:
            result = await send_customer_invitation(user_id="u", email="a@example.com", display_name="A")

        assert result["sent"] is False
        mock_send.assert_not_called()


class TestResolvePendingInvitation:
    @pytest.mark.asyncio
    async def test_unused_link_resolves(self, graph):
        resolved = await resolve_pending_invitation(_token())

        assert resolved["claims"]["email"] == "new@acme.com"
        assert resolved["user"]["id"] == "user-1"
        select = graph.get_user_by_id_with_fields.call_args.args[1]
        assert "lastPasswordChangeDateTime" in select
        assert STATUS_ATTR in select
        assert "companyName" in select

    @pytest.mark.asyncio
    async def test_user_created_before_status_attribute_resolves(self, graph):
        user = _pending_user()
        del user[STATUS_ATTR]
        graph.get_user_by_id_with_fields.return_value = user

        resolved = await resolve_pending_invitation(_token())

        assert resolved["user"]["id"] == "user-1"

    @pytest.mark.asyncio
    async def test_completed_registration_is_superseded(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(**{STATUS_ATTR: "completed"})

        with pytest.raises(InvitationSuperseded):
            await resolve_pending_invitation(_token())

    @pytest.mark.asyncio
    async def test_missing_extension_app_id_is_a_config_error(self, graph, monkeypatch):
        monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", None)

        with pytest.raises(RuntimeError):
            await resolve_pending_invitation(_token())
        graph.get_user_by_id_with_fields.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_deleted_user_is_rejected(self, graph):
        graph.get_user_by_id_with_fields.return_value = None

        with pytest.raises(InvitationTokenInvalid):
            await resolve_pending_invitation(_token())

    @pytest.mark.asyncio
    async def test_link_issued_before_password_reset_is_superseded(self, graph):
        token = _token()
        graph.get_user_by_id_with_fields.return_value = _pending_user(
            lastPasswordChangeDateTime=_iso(datetime.now(timezone.utc) + timedelta(minutes=5))
        )

        with pytest.raises(InvitationSuperseded):
            await resolve_pending_invitation(token)

    @pytest.mark.asyncio
    async def test_link_issued_within_tolerance_of_password_set_is_valid(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(
            lastPasswordChangeDateTime=_iso(datetime.now(timezone.utc) + timedelta(seconds=10))
        )

        resolved = await resolve_pending_invitation(_token())

        assert resolved["user"]["id"] == "user-1"

    @pytest.mark.asyncio
    async def test_falls_back_to_created_date_when_password_date_missing(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(
            lastPasswordChangeDateTime=None,
            createdDateTime=_iso(datetime.now(timezone.utc) + timedelta(minutes=5)),
        )

        with pytest.raises(InvitationSuperseded):
            await resolve_pending_invitation(_token())


class TestInvitedUserAttributes:
    def test_marks_pending_and_records_creating_admin(self):
        assert invited_user_attributes("admin@mips.com") == {
            STATUS_ATTR: "pending",
            CREATED_BY_ATTR: "admin@mips.com",
        }

    def test_empty_when_extension_app_not_configured(self, monkeypatch):
        monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", None)

        assert invited_user_attributes("admin@mips.com") == {}


class TestRegistrationProfile:
    def test_company_name_is_the_site_id(self):
        profile = registration_profile(_pending_user(givenName="Ada"))

        assert profile["companyName"] == "1234"
        assert profile["givenName"] == "Ada"
        assert profile["city"] == ""

    def test_company_name_empty_without_site(self):
        assert registration_profile(_pending_user(companyName=None))["companyName"] == ""


class TestValidatePassword:
    @pytest.mark.parametrize("password", ["Str0ng!Pass", "lowerUPPER123", "lower123!!!", "UPPER!!!123"])
    def test_accepts_three_of_four_categories(self, password):
        assert validate_password(password) is None

    @pytest.mark.parametrize("password", ["Sh0rt!", "alllowercase", "lowercase123", "x" * 257])
    def test_rejects_weak_passwords(self, password):
        assert validate_password(password)


class TestCompleteInvitedRegistration:
    @pytest.mark.asyncio
    async def test_sets_password_profile_and_status_in_one_update(self, graph):
        result = await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)

        assert result == {"email": "new@acme.com"}
        graph.update_user.assert_awaited_once()
        user_id, updates = graph.update_user.call_args.args
        assert user_id == "user-1"
        assert updates["passwordProfile"] == {"password": STRONG_PASSWORD, "forceChangePasswordNextSignIn": False}
        assert updates["givenName"] == "Ada"
        assert updates["postalCode"] == "N1"
        assert updates["country"] == "United Kingdom"
        assert updates[STATUS_ATTR] == "completed"

    @pytest.mark.asyncio
    async def test_keeps_site_company_name_set_by_admin(self, graph):
        await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)

        updates = graph.update_user.call_args.args[1]
        assert updates["companyName"] == "1234"

    @pytest.mark.asyncio
    async def test_uses_typed_company_name_when_admin_set_none(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(companyName=None)

        await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)

        assert graph.update_user.call_args.args[1]["companyName"] == "Typed Co"

    @pytest.mark.asyncio
    async def test_requires_company_name_when_admin_set_none(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(companyName="")

        with pytest.raises(RegistrationValidationError, match="companyName"):
            await complete_invited_registration(_token(), STRONG_PASSWORD, {**FORM, "companyName": " "})
        graph.update_user.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_completed_registration_cannot_be_submitted_again(self, graph):
        graph.get_user_by_id_with_fields.return_value = _pending_user(**{STATUS_ATTR: "completed"})

        with pytest.raises(InvitationSuperseded):
            await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)
        graph.update_user.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_all_fields_required(self, graph):
        with pytest.raises(RegistrationValidationError, match="city"):
            await complete_invited_registration(_token(), STRONG_PASSWORD, {**FORM, "city": "  "})
        graph.update_user.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_weak_password_rejected_before_graph_call(self, graph):
        with pytest.raises(RegistrationValidationError, match="Password"):
            await complete_invited_registration(_token(), "weak", FORM)
        graph.update_user.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_graph_password_rejection_is_reported(self, graph):
        graph.update_user.side_effect = GraphRequestError(
            "Failed to update user: 400", 400, '{"error":{"message":"The specified password does not comply"}}'
        )

        with pytest.raises(RegistrationPasswordRejected):
            await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)

    @pytest.mark.asyncio
    async def test_other_graph_errors_propagate(self, graph):
        graph.update_user.side_effect = GraphRequestError("Failed to update user: 403", 403, "Insufficient privileges")

        with pytest.raises(GraphRequestError):
            await complete_invited_registration(_token(), STRONG_PASSWORD, FORM)

    @pytest.mark.asyncio
    async def test_used_link_cannot_be_reused(self, graph):
        # Completing registration sets the password, so lastPasswordChangeDateTime moves past the link's iat
        token = _token()
        graph.get_user_by_id_with_fields.return_value = _pending_user(
            lastPasswordChangeDateTime=_iso(datetime.now(timezone.utc) + timedelta(minutes=1))
        )

        with pytest.raises(InvitationSuperseded):
            await complete_invited_registration(token, STRONG_PASSWORD, FORM)
        graph.update_user.assert_not_awaited()


class TestResendCustomerInvitation:
    SENT = {"sent": True, "invitationId": "inv-2", "expiresAt": "2026-11-26T00:00:00+00:00"}

    @pytest.fixture
    def send(self):
        with patch(
            "services.customer_invitation_service.send_customer_invitation", AsyncMock(return_value=self.SENT)
        ) as mock_send:
            yield mock_send

    def _invited(self, **overrides):
        user = {
            "id": "user-1",
            "displayName": "New User",
            "mail": None,
            "otherMails": ["other@acme.com"],
            "identities": [
                {"signInType": "userPrincipalName", "issuerAssignedId": "user-1@tenant.onmicrosoft.com"},
                {"signInType": "emailAddress", "issuerAssignedId": "New@Acme.com"},
            ],
            STATUS_ATTR: "pending",
        }
        user.update(overrides)
        return user

    @pytest.mark.asyncio
    async def test_resets_password_then_sends_new_link(self, graph, send):
        calls = []
        graph.get_user_by_id_with_fields.return_value = self._invited()
        graph.update_user.side_effect = lambda *a: calls.append("reset") or True
        send.side_effect = lambda **kw: calls.append("send") or self.SENT

        result = await resend_customer_invitation(user_id="user-1", site_name="MIPS-ACME-1234")

        assert calls == ["reset", "send"]
        user_id, updates = graph.update_user.call_args.args
        assert user_id == "user-1"
        assert set(updates) == {"passwordProfile"}
        assert updates["passwordProfile"]["password"]
        assert updates["passwordProfile"]["forceChangePasswordNextSignIn"] is False
        assert send.call_args.kwargs == {
            "user_id": "user-1",
            "email": "new@acme.com",
            "display_name": "New User",
            "site_name": "MIPS-ACME-1234",
        }
        assert result == {**self.SENT, "email": "new@acme.com"}

    @pytest.mark.asyncio
    async def test_falls_back_to_other_mails(self, graph, send):
        graph.get_user_by_id_with_fields.return_value = self._invited(identities=[])

        result = await resend_customer_invitation(user_id="user-1")

        assert result["email"] == "other@acme.com"

    @pytest.mark.asyncio
    @pytest.mark.parametrize("status", ["completed", None])
    async def test_refuses_users_without_pending_registration(self, graph, send, status):
        graph.get_user_by_id_with_fields.return_value = self._invited(**{STATUS_ATTR: status})

        with pytest.raises(InvitationNotPending):
            await resend_customer_invitation(user_id="user-1")
        graph.update_user.assert_not_awaited()
        send.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_missing_user(self, graph, send):
        graph.get_user_by_id_with_fields.return_value = None

        with pytest.raises(UserNotFound):
            await resend_customer_invitation(user_id="user-1")
        send.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_password_reset_failure_does_not_send(self, graph, send):
        graph.get_user_by_id_with_fields.return_value = self._invited()
        graph.update_user.side_effect = GraphRequestError("Failed to update user: 403", 403, "denied")

        with pytest.raises(GraphRequestError):
            await resend_customer_invitation(user_id="user-1")
        send.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_reports_email_failure(self, graph, send):
        graph.get_user_by_id_with_fields.return_value = self._invited()
        send.return_value = {"sent": False, "error": "Failed to send invitation email"}

        result = await resend_customer_invitation(user_id="user-1")

        assert result["sent"] is False
        assert result["email"] == "new@acme.com"

    @pytest.mark.asyncio
    async def test_old_link_is_superseded_after_resend(self, graph):
        # A link issued before the reset fails once Entra records the new password change time.
        old_token = _token()
        graph.get_user_by_id_with_fields.return_value = _pending_user(
            lastPasswordChangeDateTime=_iso(datetime.now(timezone.utc) + timedelta(minutes=1))
        )

        with pytest.raises(InvitationSuperseded):
            await resolve_pending_invitation(old_token)


class TestIsRegistrationPending:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("status, expected", [("pending", True), ("completed", False), (None, False)])
    async def test_reads_registration_status(self, graph, status, expected):
        graph.get_user_by_id_with_fields.return_value = {"id": "user-1", STATUS_ATTR: status}

        assert await is_registration_pending("user-1") is expected
        graph.get_user_by_id_with_fields.assert_awaited_once_with("user-1", ["id", STATUS_ATTR])

    @pytest.mark.asyncio
    async def test_not_pending_when_extension_app_not_configured(self, graph, monkeypatch):
        monkeypatch.setattr(settings, "EXTERNAL_EXTENSION_APP_ID", None)

        assert await is_registration_pending("user-1") is False
        graph.get_user_by_id_with_fields.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_graph_errors_propagate(self, graph):
        graph.get_user_by_id_with_fields.side_effect = GraphRequestError(503, "unavailable")

        with pytest.raises(GraphRequestError):
            await is_registration_pending("user-1")


class TestSignedInRegistration:
    @pytest.fixture
    def signed_in_graph(self, graph):
        graph.search_user = AsyncMock(return_value={"id": "user-1"})
        graph.search_user_by_identity_email = AsyncMock(return_value=None)
        return graph

    @pytest.mark.asyncio
    async def test_finds_pending_user_by_email(self, signed_in_graph):
        user = await get_pending_registration_user("new@acme.com")

        assert user["id"] == "user-1"
        signed_in_graph.search_user.assert_awaited_once_with("new@acme.com")

    @pytest.mark.asyncio
    async def test_falls_back_to_identity_email_search(self, signed_in_graph):
        signed_in_graph.search_user.return_value = None
        signed_in_graph.search_user_by_identity_email.return_value = {"id": "user-1"}

        user = await get_pending_registration_user("new@acme.com")

        assert user["id"] == "user-1"

    @pytest.mark.asyncio
    async def test_missing_user(self, signed_in_graph):
        signed_in_graph.search_user.return_value = None

        with pytest.raises(UserNotFound):
            await get_pending_registration_user("new@acme.com")

    @pytest.mark.asyncio
    @pytest.mark.parametrize("status", ["completed", None])
    async def test_refuses_users_without_pending_registration(self, signed_in_graph, status):
        signed_in_graph.get_user_by_id_with_fields.return_value = _pending_user(**{STATUS_ATTR: status})

        with pytest.raises(InvitationNotPending):
            await get_pending_registration_user("new@acme.com")

    @pytest.mark.asyncio
    async def test_saves_details_and_status_without_password(self, signed_in_graph):
        profile = await complete_signed_in_registration("new@acme.com", FORM)

        signed_in_graph.update_user.assert_awaited_once()
        user_id, updates = signed_in_graph.update_user.await_args.args
        assert user_id == "user-1"
        assert updates[STATUS_ATTR] == "completed"
        assert "passwordProfile" not in updates
        # Site ID set by the admin is kept
        assert updates["companyName"] == "1234"
        assert profile == {**FORM, "companyName": "1234"}

    @pytest.mark.asyncio
    async def test_uses_typed_company_name_when_admin_set_none(self, signed_in_graph):
        signed_in_graph.get_user_by_id_with_fields.return_value = _pending_user(companyName=None)

        profile = await complete_signed_in_registration("new@acme.com", FORM)

        assert profile["companyName"] == "Typed Co"

    @pytest.mark.asyncio
    async def test_all_fields_required(self, signed_in_graph):
        with pytest.raises(RegistrationValidationError, match="jobTitle"):
            await complete_signed_in_registration("new@acme.com", {**FORM, "jobTitle": "  "})

        signed_in_graph.update_user.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_completed_registration_cannot_be_submitted_again(self, signed_in_graph):
        signed_in_graph.get_user_by_id_with_fields.return_value = _pending_user(**{STATUS_ATTR: "completed"})

        with pytest.raises(InvitationNotPending):
            await complete_signed_in_registration("new@acme.com", FORM)

        signed_in_graph.update_user.assert_not_awaited()
