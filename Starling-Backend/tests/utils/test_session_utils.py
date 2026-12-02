"""
Unit tests for utils/session.py

Coverage targets:
  - create_session_token (with & without optional parameters)
  - decode_session_token (valid token, expired token exception, malformed token exception)
  - validate_user_session (session cookie, Bearer authorization, 401 unauthenticated, 403 forbidden group)
  - get_user_session_data (DB user resolution, missing email, unknown DB user)
"""

import pytest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch, MagicMock
from fastapi import HTTPException
import jwt

from utils.session import (
    create_session_token,
    decode_session_token,
    validate_user_session,
    get_user_session_data,
    _get_secret,
)
from config.settings import settings


class TestSessionUtils:
    def test_create_session_token_and_decode_success(self):
        """Verify session token creation and decoding."""
        token = create_session_token(
            email="user@mips.com",
            groups=["g1", "g2"],
            display_name="Test User",
            company_name="MIPS",
            job_title="Engineer",
            account_type="customer",
            jira_account_id="jira-1",
        )
        assert isinstance(token, str)

        decoded = decode_session_token(token)
        assert decoded["email"] == "user@mips.com"
        assert decoded["groups"] == ["g1", "g2"]
        assert decoded["displayName"] == "Test User"
        assert decoded["companyName"] == "MIPS"
        assert decoded["jobTitle"] == "Engineer"
        assert decoded["accountType"] == "customer"
        assert decoded["accountId"] == "jira-1"

    def test_create_session_token_default_display_name(self):
        """When display_name is omitted, prefix before @ is used."""
        token = create_session_token(email="dev@mips.com", groups=[])
        decoded = decode_session_token(token)
        assert decoded["displayName"] == "dev"

    def test_decode_session_token_expired(self):
        """Expired session token throws ValueError."""
        now = datetime.now(timezone.utc)
        expired_token = jwt.encode(
            {"email": "user@mips.com", "exp": now - timedelta(hours=1)},
            _get_secret(),
            algorithm=settings.SESSION_ALGORITHM,
        )
        with pytest.raises(ValueError, match="Session expired"):
            decode_session_token(expired_token)

    def test_decode_session_token_malformed(self):
        """Invalid base64/json token throws ValueError."""
        with pytest.raises(ValueError, match="Invalid session token"):
            decode_session_token("invalid-base64-token!!!")

    def test_validate_user_session_cookie(self):
        """Valid session cookie passes validation."""
        token = create_session_token(email="user@mips.com", groups=["admin"])
        session = validate_user_session(user_session=token)
        assert session["email"] == "user@mips.com"

    def test_validate_user_session_bearer_header(self):
        """Valid Bearer authorization header passes validation."""
        token = create_session_token(email="user@mips.com", groups=["admin"])
        session = validate_user_session(authorization=f"Bearer {token}")
        assert session["email"] == "user@mips.com"

    def test_validate_user_session_missing_throws_401(self):
        """Missing session throws 401 HTTP exception."""
        with pytest.raises(HTTPException) as exc_info:
            validate_user_session(user_session=None, authorization=None)
        assert exc_info.value.status_code == 401

    def test_validate_user_session_invalid_token_throws_401(self):
        """Invalid token throws 401 HTTP exception."""
        with pytest.raises(HTTPException) as exc_info:
            validate_user_session(user_session="bad-token")
        assert exc_info.value.status_code == 401

    def test_validate_user_session_forbidden_groups_throws_403(self):
        """User missing allowed_groups throws 403 HTTP exception."""
        token = create_session_token(email="user@mips.com", groups=["user_group"])
        with pytest.raises(HTTPException) as exc_info:
            validate_user_session(user_session=token, allowed_groups=["admin_group"])
        assert exc_info.value.status_code == 403

    def test_get_user_session_data_success(self):
        """get_user_session_data resolves appUserId from DB repo."""
        token = create_session_token(email="user@mips.com", groups=[])
        mock_repo = MagicMock()
        mock_repo.get_by_email.return_value = {"userId": "app-user-123"}

        with patch("utils.session.get_app_users_repo", return_value=mock_repo):
            data = get_user_session_data(user_session=token)
            assert data is not None
            assert data["appUserId"] == "app-user-123"

    def test_get_user_session_data_missing_email_or_token(self):
        """Returns None if token is missing or token lacks email."""
        assert get_user_session_data(user_session=None) is None

        no_email_token = jwt.encode(
            {"exp": datetime.now(timezone.utc) + timedelta(hours=1)},
            _get_secret(),
            algorithm=settings.SESSION_ALGORITHM,
        )
        assert get_user_session_data(user_session=no_email_token) is None

    def test_get_user_session_data_user_not_found(self):
        """Returns None if email is not found in DB repo."""
        token = create_session_token(email="unknown@mips.com", groups=[])
        mock_repo = MagicMock()
        mock_repo.get_by_email.return_value = None

        with patch("utils.session.get_app_users_repo", return_value=mock_repo):
            assert get_user_session_data(user_session=token) is None

    def test_get_user_session_data_exception_returns_none(self):
        """Returns None if DB repo raises an exception."""
        token = create_session_token(email="error@mips.com", groups=[])
        with patch("utils.session.get_app_users_repo", side_effect=RuntimeError("DB error")):
            assert get_user_session_data(user_session=token) is None
