"""
Unit tests for utils/invitation_token.py (customer invitation links).
"""

from datetime import datetime, timedelta, timezone

import jwt
import pytest

from config.settings import settings
from utils.invitation_token import (
    INVITATION_TOKEN_ALGORITHM,
    InvitationTokenExpired,
    InvitationTokenInvalid,
    build_invitation_link,
    create_invitation_token,
    decode_invitation_token,
)

SECRET = "test-invitation-secret"


@pytest.fixture(autouse=True)
def invitation_secret(monkeypatch):
    monkeypatch.setattr(settings, "INVITATION_TOKEN_SECRET", SECRET)
    monkeypatch.setattr(settings, "INVITATION_TOKEN_TTL_HOURS", 24)


def test_round_trip_returns_claims():
    token, invitation_id, expires_at = create_invitation_token("user-1", "New.User@Example.com")

    claims = decode_invitation_token(token)

    assert claims["sub"] == "user-1"
    assert claims["email"] == "new.user@example.com"
    assert claims["jti"] == invitation_id
    assert claims["purpose"] == "customer_invitation"
    assert int(expires_at.timestamp()) == claims["exp"]


def test_expires_after_24_hours():
    before = datetime.now(timezone.utc)
    _, _, expires_at = create_invitation_token("user-1", "a@example.com")

    assert timedelta(hours=23, minutes=59) < expires_at - before <= timedelta(hours=24, seconds=5)


def test_each_invitation_has_unique_id():
    _, first_id, _ = create_invitation_token("user-1", "a@example.com")
    _, second_id, _ = create_invitation_token("user-1", "a@example.com")

    assert first_id != second_id


def test_expired_token_raises_expired():
    past = datetime.now(timezone.utc) - timedelta(hours=1)
    token = jwt.encode(
        {"sub": "u", "email": "a@example.com", "jti": "j", "purpose": "customer_invitation", "exp": past},
        SECRET,
        algorithm=INVITATION_TOKEN_ALGORITHM,
    )

    with pytest.raises(InvitationTokenExpired):
        decode_invitation_token(token)


def test_wrong_signature_raises_invalid():
    token, _, _ = create_invitation_token("user-1", "a@example.com")
    forged = jwt.encode(jwt.decode(token, options={"verify_signature": False}), "other-secret", algorithm="HS256")

    with pytest.raises(InvitationTokenInvalid):
        decode_invitation_token(forged)


def test_session_token_cannot_be_used_as_invitation():
    future = datetime.now(timezone.utc) + timedelta(hours=1)
    token = jwt.encode(
        {"sub": "u", "email": "a@example.com", "jti": "j", "purpose": "session", "exp": future},
        SECRET,
        algorithm=INVITATION_TOKEN_ALGORITHM,
    )

    with pytest.raises(InvitationTokenInvalid, match="wrong purpose"):
        decode_invitation_token(token)


def test_missing_required_claim_raises_invalid():
    future = datetime.now(timezone.utc) + timedelta(hours=1)
    token = jwt.encode(
        {"email": "a@example.com", "purpose": "customer_invitation", "exp": future},
        SECRET,
        algorithm=INVITATION_TOKEN_ALGORITHM,
    )

    with pytest.raises(InvitationTokenInvalid):
        decode_invitation_token(token)


def test_garbage_token_raises_invalid():
    with pytest.raises(InvitationTokenInvalid):
        decode_invitation_token("not-a-jwt")


def test_missing_secret_raises_runtime_error(monkeypatch):
    monkeypatch.setattr(settings, "INVITATION_TOKEN_SECRET", None)

    with pytest.raises(RuntimeError, match="INVITATION_TOKEN_SECRET"):
        create_invitation_token("user-1", "a@example.com")


def test_build_invitation_link_uses_frontend_url(monkeypatch):
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://dev.starling.mips.com/")

    assert build_invitation_link("abc") == "https://dev.starling.mips.com/invite?token=abc"
