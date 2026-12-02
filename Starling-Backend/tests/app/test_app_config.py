"""
Unit tests for app/config.py

Coverage targets:
  - Settings model field defaults
  - Settings.manifest_file()           -> MANIFEST_PATH set / unset / default file present / absent
  - Settings.catalog_source_normalized() -> valid inputs, unknown inputs
  - Settings.merged_html_cache_backend_normalized() -> valid inputs, unknown inputs
  - Settings.merged_html_cache_dir_path()  -> relative and absolute paths
  - get_settings() cache behaviour

Pattern: AAA (Arrange - Act - Assert)
"""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest

from app.config import Settings, get_settings


# ---------------------------------------------------------------------------
# Shared fixture
# ---------------------------------------------------------------------------

@pytest.fixture
def base_env(monkeypatch) -> dict:
    """Minimal environment variables required by Settings."""
    for key in (
        "ARTIFACTORY_PATH_PREFIX",
        "STARLING_API_BASE_URL",
        "PROXY_ROUTE_PREFIX",
        "INJECT_HTML_BASE",
        "ARTIFACTORY_VERIFY_SSL",
        "MANIFEST_PATH",
        "CATALOG_SOURCE",
        "CATALOG_CACHE_TTL_SECONDS",
        "CATALOG_FALLBACK_TO_MANIFEST",
        "MERGED_HTML_CACHE_ENABLED",
        "MERGED_HTML_CACHE_BACKEND",
        "MERGED_HTML_CACHE_DIR",
        "MERGED_HTML_CACHE_TTL_SECONDS",
    ):
        monkeypatch.delenv(key, raising=False)
    return {
        "ARTIFACTORY_URL": "https://art.example.com",
        "ARTIFACTORY_USERNAME": "user",
        "ARTIFACTORY_PASSWORD": "secret",
        "ARTIFACTORY_REPO": "my-repo",
        "STARLING_API_BASE_URL": "http://127.0.0.1:8000",
    }


@pytest.fixture
def settings(base_env) -> Settings:
    """Settings instance with only required fields (all optional fields use defaults)."""
    return Settings(**base_env)


# ===========================================================================
# 1. Settings - field defaults
# ===========================================================================

class TestSettingsDefaults:
    def test_required_fields_are_stored(self, settings):
        assert settings.ARTIFACTORY_URL == "https://art.example.com"
        assert settings.ARTIFACTORY_USERNAME == "user"
        assert settings.ARTIFACTORY_PASSWORD == "secret"
        assert settings.ARTIFACTORY_REPO == "my-repo"

    def test_extra_fields_are_ignored(self, base_env):
        # Pydantic model_config extra="ignore" - no ValidationError raised
        s = Settings(**base_env, UNKNOWN_FIELD="should-be-ignored")
        assert not hasattr(s, "UNKNOWN_FIELD")


# ===========================================================================
# 2. Settings.manifest_file()
# ===========================================================================

class TestManifestFile:
    def test_returns_custom_path_when_manifest_path_is_set(self, base_env):
        # Arrange
        s = Settings(**base_env, MANIFEST_PATH="/custom/path/manifest.json")
        # Act
        result = s.manifest_file()
        # Assert
        assert result == Path("/custom/path/manifest.json")

    def test_returns_none_when_manifest_path_unset_and_default_missing(self, settings):
        with patch.object(Path, "is_file", return_value=False):
            result = settings.manifest_file()
        assert result is None

    def test_returns_default_path_when_default_file_exists(self, settings):
        with patch.object(Path, "is_file", return_value=True):
            result = settings.manifest_file()
        assert result is not None
        assert result.name == "artifactory_manifest.json"

    def test_custom_manifest_path_overrides_default(self, base_env, tmp_path):
        # Use tmp_path for OS-agnostic absolute path
        custom = str(tmp_path / "my_manifest.json")
        s = Settings(**base_env, MANIFEST_PATH=custom)
        with patch.object(Path, "is_file", return_value=True):
            result = s.manifest_file()
        # Compare using Path objects to be OS-agnostic (forward vs back slashes)
        assert Path(str(result)) == Path(custom)


# ===========================================================================
# 3. Settings.catalog_source_normalized()
# ===========================================================================

class TestCatalogSourceNormalized:
    @pytest.mark.parametrize("src,expected", [
        ("artifactory", "artifactory"),
        ("ARTIFACTORY", "artifactory"),
        ("  Artifactory  ", "artifactory"),
        ("manifest", "manifest"),
        ("MANIFEST", "manifest"),
        ("auto", "auto"),
        ("AUTO", "auto"),
    ])
    def test_valid_sources_are_normalized(self, base_env, src, expected):
        s = Settings(**base_env, CATALOG_SOURCE=src)
        result = s.catalog_source_normalized()
        assert result == expected

    @pytest.mark.parametrize("invalid_src", [
        "unknown", "s3", "database", "",
    ])
    def test_unknown_sources_fall_back_to_artifactory(self, base_env, invalid_src):
        s = Settings(**base_env, CATALOG_SOURCE=invalid_src)
        result = s.catalog_source_normalized()
        assert result == "artifactory"


# ===========================================================================
# 4. Settings.merged_html_cache_backend_normalized()
# ===========================================================================

class TestMergedHtmlCacheBackendNormalized:
    def test_disk_is_valid_backend(self, base_env):
        s = Settings(**base_env, MERGED_HTML_CACHE_BACKEND="disk")
        assert s.merged_html_cache_backend_normalized() == "disk"

    def test_disk_uppercase_normalized(self, base_env):
        s = Settings(**base_env, MERGED_HTML_CACHE_BACKEND="DISK")
        assert s.merged_html_cache_backend_normalized() == "disk"

    @pytest.mark.parametrize("invalid", ["redis", "memcache", "s3", ""])
    def test_unknown_backend_falls_back_to_disk(self, base_env, invalid):
        s = Settings(**base_env, MERGED_HTML_CACHE_BACKEND=invalid)
        assert s.merged_html_cache_backend_normalized() == "disk"


# ===========================================================================
# 5. Settings.merged_html_cache_dir_path()
# ===========================================================================

class TestMergedHtmlCacheDirPath:
    def test_relative_path_is_resolved_to_absolute(self, settings):
        result = settings.merged_html_cache_dir_path()
        assert result.is_absolute()
        assert result.name == "merged-html"

    def test_absolute_path_is_used_as_is(self, base_env, tmp_path):
        # Use tmp_path for a real OS-agnostic absolute path
        abs_path = str(tmp_path / "custom-cache")
        s = Settings(**base_env, MERGED_HTML_CACHE_DIR=abs_path)
        result = s.merged_html_cache_dir_path()
        assert result.is_absolute()
        assert str(result) == abs_path

    def test_custom_relative_path(self, base_env):
        s = Settings(**base_env, MERGED_HTML_CACHE_DIR="my/custom/cache")
        result = s.merged_html_cache_dir_path()
        assert result.is_absolute()
        assert "custom" in str(result)

    def test_whitespace_stripped_from_path(self, base_env):
        s = Settings(**base_env, MERGED_HTML_CACHE_DIR="  .cache/merged-html  ")
        result = s.merged_html_cache_dir_path()
        assert " " not in str(result)


# ===========================================================================
# 6. get_settings() - lru_cache behaviour
# ===========================================================================

class TestGetSettings:
    def test_get_settings_returns_settings_instance(self):
        result = get_settings()
        assert isinstance(result, Settings)

    def test_get_settings_is_cached(self):
        first = get_settings()
        second = get_settings()
        assert first is second
