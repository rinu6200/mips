"""
Unit tests for utils/date_time.py

Coverage targets:
  - unix_to_human()           -> converts unix timestamp to human-readable UTC string
  - artifactory_format_date() -> parses Artifactory ISO date string and formats it

Note: unix_to_human() uses the Linux-specific strftime flag %-d which raises
ValueError on Windows.  Tests mock datetime.fromtimestamp so they cover the
code path on all platforms without triggering a platform-specific error.

Pattern: AAA (Arrange - Act - Assert)
"""
from __future__ import annotations

from datetime import timezone
from unittest.mock import MagicMock, patch

import pytest

from utils.date_time import unix_to_human, artifactory_format_date


# ===========================================================================
# 1. unix_to_human()
# ===========================================================================

class TestUnixToHuman:
    """unix_to_human() delegates to datetime.fromtimestamp(...).strftime(...)."""

    def _mock_dt(self, formatted: str):
        dt = MagicMock()
        dt.strftime.return_value = formatted
        return dt

    def test_returns_formatted_string(self):
        # Arrange
        mock_dt = self._mock_dt("Jan 15, 2024 12:30 PM")
        with patch("utils.date_time.datetime") as mock_datetime:
            mock_datetime.fromtimestamp.return_value = mock_dt
            # Act
            result = unix_to_human(1705320600)
        # Assert
        assert result == "Jan 15, 2024 12:30 PM"
        mock_datetime.fromtimestamp.assert_called_once()

    def test_returns_string_type(self):
        # Arrange
        mock_dt = self._mock_dt("Jan 1, 1970 12:00 AM")
        with patch("utils.date_time.datetime") as mock_datetime:
            mock_datetime.fromtimestamp.return_value = mock_dt
            # Act
            result = unix_to_human(0)
        # Assert
        assert isinstance(result, str)

    def test_passes_utc_timezone_to_fromtimestamp(self):
        # Arrange
        mock_dt = self._mock_dt("Jan 1, 2000 12:00 AM")
        with patch("utils.date_time.datetime") as mock_datetime:
            mock_datetime.fromtimestamp.return_value = mock_dt
            mock_datetime.timezone = timezone  # keep real timezone.utc accessible
            # Act
            unix_to_human(946684800)
        # Assert: tz keyword must be timezone.utc
        _args, kwargs = mock_datetime.fromtimestamp.call_args
        assert kwargs.get("tz") == timezone.utc

    def test_strftime_format_is_called_on_result(self):
        # Arrange
        mock_dt = self._mock_dt("Dec 25, 2024 06:00 AM")
        with patch("utils.date_time.datetime") as mock_datetime:
            mock_datetime.fromtimestamp.return_value = mock_dt
            # Act
            result = unix_to_human(1735106400)
        # Assert: strftime was called (with whatever format string)
        mock_dt.strftime.assert_called_once()
        assert result == "Dec 25, 2024 06:00 AM"


# ===========================================================================
# 2. artifactory_format_date()
# ===========================================================================

class TestArtifactoryFormatDate:
    def test_iso_z_suffix_parses_correctly(self):
        # Arrange: standard Artifactory ISO 8601 date with Z
        date_string = "2024-06-15T10:30:00.000Z"
        # Act
        result = artifactory_format_date(date_string)
        # Assert
        assert "2024" in result
        assert "Jun" in result

    def test_iso_offset_suffix_parses_correctly(self):
        # Arrange: ISO 8601 with explicit +00:00
        date_string = "2024-03-01T08:00:00+00:00"
        # Act
        result = artifactory_format_date(date_string)
        # Assert
        assert "2024" in result
        assert "Mar" in result

    def test_returns_string_type(self):
        result = artifactory_format_date("2023-01-01T00:00:00Z")
        assert isinstance(result, str)

    def test_leading_zero_stripped_from_day(self):
        # The function does .replace(" 0", " ") to strip "Jan 01, 2024" -> "Jan 1, 2024"
        date_string = "2024-01-05T00:00:00Z"
        result = artifactory_format_date(date_string)
        # Should not have " 0" in it (the zero-stripping must have worked)
        assert " 0" not in result

    def test_different_months_produce_correct_abbreviation(self):
        result = artifactory_format_date("2024-12-25T00:00:00Z")
        assert "Dec" in result
        assert "2024" in result

    def test_time_component_present_in_output(self):
        # The format includes HH:MM, and AM/PM
        result = artifactory_format_date("2024-06-15T14:30:00Z")
        assert ":" in result
        assert "AM" in result or "PM" in result
