"""
Unit tests for utils/logger.py

Coverage targets (lines 65-75 reported as uncovered):
  - log_with_context()  -> INFO, WARNING, ERROR, DEBUG branches
                        -> with context kwargs (appended to message)
                        -> without context kwargs (message only)

Pattern: AAA (Arrange - Act - Assert)
"""
from __future__ import annotations

from unittest.mock import patch

import pytest

from utils.logger import log_with_context, logger


class TestLogWithContext:
    """Verify that log_with_context delegates to the correct logger method."""

    def test_info_level_calls_logger_info(self):
        with patch.object(logger, "info") as mock_info:
            log_with_context("INFO", "test message")
            mock_info.assert_called_once_with("test message")

    def test_warning_level_calls_logger_warning(self):
        with patch.object(logger, "warning") as mock_warning:
            log_with_context("WARNING", "warn msg")
            mock_warning.assert_called_once_with("warn msg")

    def test_error_level_calls_logger_error(self):
        with patch.object(logger, "error") as mock_error:
            log_with_context("ERROR", "error msg")
            mock_error.assert_called_once_with("error msg")

    def test_debug_level_calls_logger_debug(self):
        with patch.object(logger, "debug") as mock_debug:
            log_with_context("DEBUG", "debug msg")
            mock_debug.assert_called_once_with("debug msg")

    def test_with_context_kwargs_appends_key_value_pairs(self):
        """When context kwargs are provided, they should be appended as key=value."""
        with patch.object(logger, "info") as mock_info:
            log_with_context("INFO", "action completed", user="alice", status="ok")
            call_args = mock_info.call_args[0][0]
            assert "action completed" in call_args
            assert "user=alice" in call_args
            assert "status=ok" in call_args

    def test_without_context_kwargs_sends_message_only(self):
        """When no context kwargs given, message is logged as-is without trailing |."""
        with patch.object(logger, "info") as mock_info:
            log_with_context("INFO", "bare message")
            call_args = mock_info.call_args[0][0]
            assert call_args == "bare message"
            assert " | " not in call_args

    def test_unknown_level_does_not_raise(self):
        """An unrecognised level must not raise an exception."""
        # None of the if/elif branches match – function returns silently.
        log_with_context("TRACE", "silent")  # should not raise
