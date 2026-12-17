"""
Customer invitation and registration (Admin Panel -> Create Customer).

Flow: admin creates the user (random password nobody knows, RegistrationStatus=pending,
CreatedBy=<admin email>) -> invitation email with a 24h link -> user opens the link, sets a
password and fills the registration form -> one Graph update sets password, profile and
RegistrationStatus=completed.

A user who skips the link and sets a password via CIAM "Forgot password" signs in with
RegistrationStatus=pending; their session is flagged and the portal is blocked until they submit
the same form without password fields (complete_signed_in_registration).

A link is valid while it is unexpired, registration is not completed, and it was issued after
the user's last password change (so a resend, which resets the password, invalidates older links).

Company Name is the built-in companyName, which holds the site ID set by Create Customer and
drives site mapping; it is shown read-only and kept as-is. The user only types it when the
admin did not add them to a site.

Emails are sent directly through SES rather than notification_service so invitation links
are not persisted to the email logs table.
"""

import html
from datetime import datetime, timedelta
from typing import Any, Dict, Optional

from services.email_template_service import load_template, render_template
from services.ses_service import send_email_async
from utils.graph_client import (
    GraphRequestError,
    external_extension_attribute,
    external_graph_client,
    generate_temporary_password,
)
from utils.invitation_token import (
    InvitationTokenInvalid,
    build_invitation_link,
    create_invitation_token,
    decode_invitation_token,
)
from utils.logger import logger

INVITATION_SUBJECT = "Your Atlas Portal invitation"

# Tolerates JWT iat truncation to whole seconds and small clock skew with Entra.
SUPERSEDED_LINK_TOLERANCE = timedelta(seconds=30)

REGISTRATION_STATUS_PENDING = "pending"
REGISTRATION_STATUS_COMPLETED = "completed"

# Registration form fields, stored in built-in Graph user properties of the same name
PROFILE_FIELDS = [
    "displayName",
    "givenName",
    "surname",
    "jobTitle",
    "companyName",
    "streetAddress",
    "city",
    "state",
    "postalCode",
    "country",
]


class InvitationSuperseded(Exception):
    """The link was already used, or a newer invitation was sent."""


class RegistrationValidationError(ValueError):
    pass


class RegistrationPasswordRejected(ValueError):
    pass


class UserNotFound(Exception):
    pass


class InvitationNotPending(Exception):
    """Resend refused: the user completed registration or was not invited through Create Customer."""


def _attribute(name: str) -> str:
    attribute = external_extension_attribute(name)
    if not attribute:
        raise RuntimeError("EXTERNAL_EXTENSION_APP_ID is not set")
    return attribute


def invited_user_attributes(created_by: str) -> Dict[str, str]:
    """Custom attributes set when Create Customer creates the account; empty if not configured."""
    try:
        return {
            _attribute("RegistrationStatus"): REGISTRATION_STATUS_PENDING,
            _attribute("CreatedBy"): created_by,
        }
    except RuntimeError:
        logger.warning("EXTERNAL_EXTENSION_APP_ID is not set; creating invited user without RegistrationStatus/CreatedBy")
        return {}


def registration_profile(user: Dict[str, Any]) -> Dict[str, str]:
    """Registration form values for a user fetched by resolve_pending_invitation."""
    return {field: (user.get(field) or "").strip() for field in PROFILE_FIELDS}


def render_customer_invitation_email(
    *,
    email: str,
    display_name: str,
    invitation_link: str,
    expires_at: datetime,
    site_name: Optional[str] = None,
) -> str:
    site_sentence = f" and added to site <strong>{html.escape(site_name)}</strong>" if site_name else ""
    return render_template(
        load_template("customer_invitation.html"),
        {
            "displayName": html.escape(display_name or email),
            "email": html.escape(email),
            "invitationLink": html.escape(invitation_link, quote=True),
            "expiresAt": expires_at.strftime("%b %d, %Y %H:%M UTC"),
            "siteSentence": site_sentence,
        },
    )


async def send_customer_invitation(
    *,
    user_id: str,
    email: str,
    display_name: str,
    site_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Generate a 24h invitation link and email it.
    Never raises: the account is already created, so failures are reported to the caller.
    """
    try:
        token, invitation_id, expires_at = create_invitation_token(user_id, email)
        html_body = render_customer_invitation_email(
            email=email,
            display_name=display_name,
            invitation_link=build_invitation_link(token),
            expires_at=expires_at,
            site_name=site_name,
        )
        # send_email_async logs and swallows SES errors; an empty result means nothing was sent.
        responses = await send_email_async([email], INVITATION_SUBJECT, html_body)
        if not responses:
            raise RuntimeError("SES returned no response")
        logger.info(f"✅ Invitation email sent to {email} (invitationId={invitation_id})")
        return {
            "sent": True,
            "invitationId": invitation_id,
            "expiresAt": expires_at.isoformat(),
        }
    except Exception as exc:
        logger.error(f"Failed to send invitation email to {email}: {exc}")
        return {"sent": False, "error": "Failed to send invitation email"}


def _parse_graph_datetime(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


async def resolve_pending_invitation(token: str) -> Dict[str, Any]:
    """
    Validate an invitation link against the user's current state in Entra.

    Raises InvitationTokenExpired / InvitationTokenInvalid (from decoding) or InvitationSuperseded.
    Returns {"claims": ..., "user": ...}.
    """
    claims = decode_invitation_token(token)
    status_attribute = _attribute("RegistrationStatus")

    user = await external_graph_client.get_user_by_id_with_fields(
        claims["sub"],
        [
            "id",
            *PROFILE_FIELDS,
            status_attribute,
            "lastPasswordChangeDateTime",
            "createdDateTime",
        ],
    )
    if not user:
        raise InvitationTokenInvalid("Invited user no longer exists")

    if user.get(status_attribute) == REGISTRATION_STATUS_COMPLETED:
        raise InvitationSuperseded("Registration already completed")

    password_changed_at = _parse_graph_datetime(
        user.get("lastPasswordChangeDateTime") or user.get("createdDateTime")
    )
    if password_changed_at:
        issued_at = datetime.fromtimestamp(claims["iat"], tz=password_changed_at.tzinfo)
        if issued_at + SUPERSEDED_LINK_TOLERANCE < password_changed_at:
            raise InvitationSuperseded("Password changed after the link was issued")

    return {"claims": claims, "user": user}


def validate_password(password: str) -> Optional[str]:
    """Entra password rules: 8-256 characters and at least 3 of lowercase, uppercase, digit, symbol."""
    if len(password) < 8 or len(password) > 256:
        return "Password must be between 8 and 256 characters"
    categories = [
        any(c.islower() for c in password),
        any(c.isupper() for c in password),
        any(c.isdigit() for c in password),
        any(not c.isalnum() for c in password),
    ]
    if sum(categories) < 3:
        return "Password must contain at least 3 of: lowercase letter, uppercase letter, number, symbol"
    return None


def _completed_registration_updates(user: Dict[str, Any], profile: Dict[str, str]) -> Dict[str, Any]:
    """Validated profile fields plus RegistrationStatus=completed, shared by the invitation link and sign-in flows."""
    cleaned = {field: (profile.get(field) or "").strip() for field in PROFILE_FIELDS}

    # Company Name is the site ID set by Create Customer and drives site mapping;
    # the user may only provide it when the admin did not add them to a site.
    existing_company = (user.get("companyName") or "").strip()
    if existing_company:
        cleaned["companyName"] = existing_company

    missing = [field for field, value in cleaned.items() if not value]
    if missing:
        raise RegistrationValidationError(f"Missing required fields: {', '.join(missing)}")

    return {**cleaned, _attribute("RegistrationStatus"): REGISTRATION_STATUS_COMPLETED}


async def complete_invited_registration(token: str, password: str, profile: Dict[str, str]) -> Dict[str, Any]:
    """
    Set the user's password, registration details and RegistrationStatus=completed in one Graph update.
    `profile` uses Graph field names (see PROFILE_FIELDS).
    """
    resolved = await resolve_pending_invitation(token)
    user = resolved["user"]
    email = resolved["claims"]["email"]

    password_error = validate_password(password)
    if password_error:
        raise RegistrationValidationError(password_error)

    updates: Dict[str, Any] = {
        **_completed_registration_updates(user, profile),
        "passwordProfile": {"password": password, "forceChangePasswordNextSignIn": False},
    }

    try:
        await external_graph_client.update_user(user["id"], updates)
    except GraphRequestError as exc:
        if exc.status_code == 400 and "password" in (exc.body or "").lower():
            raise RegistrationPasswordRejected("Password does not meet the password requirements")
        raise

    logger.info(f"✅ Invited user {email} completed registration")
    return {"email": email}


async def is_registration_pending(user_id: str) -> bool:
    """
    True when an invited user has not completed registration (e.g. set a password via Forgot password).
    False when RegistrationStatus is not configured. Graph errors propagate; callers decide how to fail.
    """
    status_attribute = external_extension_attribute("RegistrationStatus")
    if not status_attribute:
        return False
    user = await external_graph_client.get_user_by_id_with_fields(user_id, ["id", status_attribute])
    return bool(user) and user.get(status_attribute) == REGISTRATION_STATUS_PENDING


async def get_pending_registration_user(email: str) -> Dict[str, Any]:
    """
    The signed-in user's Entra record with registration fields, for the post sign-in registration form.
    Raises UserNotFound or InvitationNotPending.
    """
    status_attribute = _attribute("RegistrationStatus")
    found = await external_graph_client.search_user(email) or await external_graph_client.search_user_by_identity_email(email)
    if not found or not found.get("id"):
        raise UserNotFound("User not found")

    user = await external_graph_client.get_user_by_id_with_fields(
        found["id"], ["id", *PROFILE_FIELDS, status_attribute]
    )
    if not user:
        raise UserNotFound("User not found")
    if user.get(status_attribute) != REGISTRATION_STATUS_PENDING:
        raise InvitationNotPending("User has no pending registration")
    return user


async def complete_signed_in_registration(email: str, profile: Dict[str, str]) -> Dict[str, str]:
    """
    Save registration details for a signed-in pending user (password already set, e.g. via Forgot password)
    and mark registration completed. Returns the saved profile.
    """
    user = await get_pending_registration_user(email)
    updates = _completed_registration_updates(user, profile)
    await external_graph_client.update_user(user["id"], updates)
    logger.info(f"✅ Signed-in user {email} completed registration")
    return {field: updates[field] for field in PROFILE_FIELDS}


def _sign_in_email(user: Dict[str, Any]) -> str:
    for identity in user.get("identities") or []:
        if identity.get("signInType") == "emailAddress" and identity.get("issuerAssignedId"):
            return identity["issuerAssignedId"].strip().lower()
    other_mails = user.get("otherMails") or []
    return (user.get("mail") or (other_mails[0] if other_mails else "") or "").strip().lower()


async def resend_customer_invitation(*, user_id: str, site_name: Optional[str] = None) -> Dict[str, Any]:
    """
    Reset the pending user's random password (invalidating earlier links) and email a new 24h link.

    Raises UserNotFound or InvitationNotPending. Email failures are reported, not raised,
    in the same shape as send_customer_invitation, plus "email".
    """
    status_attribute = _attribute("RegistrationStatus")
    user = await external_graph_client.get_user_by_id_with_fields(
        user_id, ["id", "displayName", "mail", "otherMails", "identities", status_attribute]
    )
    if not user:
        raise UserNotFound("User not found")
    if user.get(status_attribute) != REGISTRATION_STATUS_PENDING:
        raise InvitationNotPending("User has no pending registration")

    email = _sign_in_email(user)
    if not email:
        raise UserNotFound("User has no sign-in email")

    # Must happen before the new token is issued: links issued before the password change are superseded.
    await external_graph_client.update_user(
        user_id,
        {"passwordProfile": {"password": generate_temporary_password(), "forceChangePasswordNextSignIn": False}},
    )

    result = await send_customer_invitation(
        user_id=user_id,
        email=email,
        display_name=user.get("displayName") or email,
        site_name=site_name,
    )
    return {**result, "email": email}
