"""
Unit tests for utils/security.py

Coverage targets:
  - _get_redis_client (lazy initialization, production vs non-production, failure handling)
  - _rate_limit_redis (key resolution, window increment, max request limits, fail open on Redis error)
  - _rate_limit_memory (cleanup expired entries, limit exceeded, new key initialization)
  - rate_limit (environment check: skip in dev, execute redis in prod)
  - get_client_ip (x-forwarded-for, x-real-ip, cf-connecting-ip, fallback to client.host and unknown)
  - is_valid_email (regex validation, string length limits)
  - sanitize_input (trimming, html entity stripping, length capping)
"""

import pytest
from datetime import datetime, timedelta
from unittest.mock import patch, MagicMock
from fastapi import Request

import utils.security as sec_module
from utils.security import (
    _get_redis_client,
    _rate_limit_redis,
    _rate_limit_memory,
    rate_limit,
    get_client_ip,
    is_valid_email,
    sanitize_input,
)


class TestSecurityUtils:
    def setup_method(self):
        # Reset module state before each test
        sec_module._redis_client = None
        sec_module._in_memory_store.clear()

    @patch("utils.security.settings")
    def test_get_redis_client_non_prod(self, mock_settings):
        """In non-production, _get_redis_client returns None."""
        mock_settings.ENVIRONMENT = "development"
        client = _get_redis_client()
        assert client is None

    @patch("utils.security.settings")
    def test_get_redis_client_prod_success(self, mock_settings):
        """In production, lazy initializes Redis client successfully."""
        mock_settings.ENVIRONMENT = "production"
        mock_settings.REDIS_HOST = "localhost"
        mock_settings.REDIS_PORT = 6379
        mock_settings.REDIS_PASSWORD = "pass"
        mock_settings.REDIS_DB = 0

        mock_redis = MagicMock()
        with patch.dict("sys.modules", {"redis": MagicMock(Redis=MagicMock(return_value=mock_redis))}):
            client = _get_redis_client()
            assert client == mock_redis
            mock_redis.ping.assert_called_once()

    @patch("utils.security.settings")
    def test_get_redis_client_prod_failure_falls_back(self, mock_settings):
        """In production, if Redis fails ping, _get_redis_client returns None."""
        mock_settings.ENVIRONMENT = "production"
        mock_settings.REDIS_HOST = "localhost"
        mock_settings.REDIS_PORT = 6379
        mock_settings.REDIS_PASSWORD = ""
        mock_settings.REDIS_DB = 0

        mock_redis = MagicMock()
        mock_redis.ping.side_effect = Exception("Connection error")
        with patch.dict("sys.modules", {"redis": MagicMock(Redis=MagicMock(return_value=mock_redis))}):
            client = _get_redis_client()
            assert client is None

    def test_rate_limit_redis_fallback_when_none(self):
        """When Redis client is None, _rate_limit_redis falls back to memory."""
        with patch("utils.security._get_redis_client", return_value=None):
            res = _rate_limit_redis("127.0.0.1", max_requests=2, window_minutes=15)
            assert res is True

    def test_rate_limit_redis_first_request(self):
        """Redis rate limiter sets key on first request."""
        mock_redis = MagicMock()
        mock_redis.get.return_value = None

        with patch("utils.security._get_redis_client", return_value=mock_redis):
            res = _rate_limit_redis("127.0.0.1", max_requests=5, window_minutes=1)
            assert res is True
            mock_redis.setex.assert_called_once_with("rate_limit:127.0.0.1", 60, 1)

    def test_rate_limit_redis_exceeded(self):
        """Redis rate limiter returns False when count >= max_requests."""
        mock_redis = MagicMock()
        mock_redis.get.return_value = "5"

        with patch("utils.security._get_redis_client", return_value=mock_redis):
            res = _rate_limit_redis("127.0.0.1", max_requests=5, window_minutes=1)
            assert res is False

    def test_rate_limit_redis_increment(self):
        """Redis rate limiter increments counter when limit is not reached."""
        mock_redis = MagicMock()
        mock_redis.get.return_value = "2"

        with patch("utils.security._get_redis_client", return_value=mock_redis):
            res = _rate_limit_redis("127.0.0.1", max_requests=5, window_minutes=1)
            assert res is True
            mock_redis.incr.assert_called_once_with("rate_limit:127.0.0.1")

    def test_rate_limit_redis_exception_fails_open(self):
        """If Redis throws an exception during check, rate limiter fails open (returns True)."""
        mock_redis = MagicMock()
        mock_redis.get.side_effect = Exception("Redis error")

        with patch("utils.security._get_redis_client", return_value=mock_redis):
            res = _rate_limit_redis("127.0.0.1", max_requests=5, window_minutes=1)
            assert res is True

    def test_rate_limit_memory_flow_and_expiration(self):
        """In-memory rate limiter tracks counts, enforces limit, and expires old records."""
        # 1. Initial request
        assert _rate_limit_memory("user1", max_requests=2, window_minutes=15) is True
        # 2. Second request
        assert _rate_limit_memory("user1", max_requests=2, window_minutes=15) is True
        # 3. Third request -> Exceeded
        assert _rate_limit_memory("user1", max_requests=2, window_minutes=15) is False

        # 4. Simulate expired entry
        past_time = datetime.now() - timedelta(minutes=20)
        sec_module._in_memory_store["user1"] = (2, past_time)

        # 5. Next call cleans up expired entry and initializes new count
        assert _rate_limit_memory("user1", max_requests=2, window_minutes=15) is True

    @patch("utils.security.settings")
    def test_rate_limit_public_api(self, mock_settings):
        """Public rate_limit skips in dev and calls _rate_limit_redis in prod."""
        mock_settings.ENVIRONMENT = "development"
        assert rate_limit("1.2.3.4") is True

        mock_settings.ENVIRONMENT = "production"
        with patch("utils.security._rate_limit_redis", return_value=False) as mock_rl:
            assert rate_limit("1.2.3.4", 10, 5) is False
            mock_rl.assert_called_once_with("1.2.3.4", 10, 5)

    @pytest.mark.parametrize(
        "headers, client_obj, expected_ip",
        [
            ({"x-forwarded-for": "203.0.113.195, 70.41.3.18"}, None, "203.0.113.195"),
            ({"x-real-ip": "198.51.100.1"}, None, "198.51.100.1"),
            ({"cf-connecting-ip": "192.0.2.1"}, None, "192.0.2.1"),
            ({}, MagicMock(host="10.0.0.5"), "10.0.0.5"),
            ({}, None, "unknown"),
        ],
    )
    def test_get_client_ip(self, headers, client_obj, expected_ip):
        """Verify client IP extraction from headers and client fallback."""
        mock_req = MagicMock(spec=Request)
        mock_req.headers = headers
        mock_req.client = client_obj
        assert get_client_ip(mock_req) == expected_ip

    @pytest.mark.parametrize(
        "email, expected",
        [
            ("test@mips.com", True),
            ("user.name+tag@domain.co.uk", True),
            ("invalid-email", False),
            ("@domain.com", False),
            ("user@", False),
            ("", False),
            ("a" * 321 + "@mips.com", False),
        ],
    )
    def test_is_valid_email(self, email, expected):
        """Verify email format validation."""
        assert is_valid_email(email) is expected

    @pytest.mark.parametrize(
        "input_str, expected",
        [
            ("  hello world  ", "hello world"),
            ("script<alert>test</alert>", "scriptalerttest/alert"),
            ("a" * 1500, "a" * 1000),
        ],
    )
    def test_sanitize_input(self, input_str, expected):
        """Verify input sanitization: stripping < >, trimming, and length limit."""
        assert sanitize_input(input_str) == expected
