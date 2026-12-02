"""
Unit tests for app/catalog.py

Coverage targets:
  - _manifest_lists()        -> valid JSON, missing keys, non-string entries
  - _cache_key()             -> composed string from settings
  - invalidate_catalog_cache() -> clears in-memory cache
  - _from_manifest()         -> no manifest file, valid file, OSError, JSONDecodeError
  - _from_artifactory()      -> cache miss (fresh fetch), cache hit, TTL=0 (no caching), empty result
  - get_catalog_html_and_all() -> mode: manifest / artifactory / auto
                                   artifactory raise + fallback_allowed / not_allowed

Pattern: AAA (Arrange - Act - Assert)
"""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

import app.catalog as catalog_module
from app.catalog import (
    _cache_key,
    _manifest_lists,
    invalidate_catalog_cache,
    get_catalog_html_and_all,
)
from app.config import Settings


# ---------------------------------------------------------------------------
# Shared fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def clear_storage_cache():
    """Ensure the global in-memory cache is empty before/after every test."""
    catalog_module._storage_cache.clear()
    yield
    catalog_module._storage_cache.clear()


@pytest.fixture
def base_settings() -> Settings:
    return Settings(
        ARTIFACTORY_URL="https://art.example.com",
        ARTIFACTORY_USERNAME="user",
        ARTIFACTORY_PASSWORD="secret",
        ARTIFACTORY_REPO="my-repo",
        ARTIFACTORY_PATH_PREFIX="KB/articles",
        CATALOG_CACHE_TTL_SECONDS=300,
        CATALOG_FALLBACK_TO_MANIFEST=True,
    )


@pytest.fixture
def manifest_file(tmp_path: Path) -> Path:
    """A valid temporary manifest JSON file."""
    data = {
        "files": [
            "KB/articles/guide.html",
            "KB/articles/readme.htm",
            "KB/articles/image.png",
        ]
    }
    mf = tmp_path / "artifactory_manifest.json"
    mf.write_text(json.dumps(data), encoding="utf-8")
    return mf


# ===========================================================================
# 1. _manifest_lists()
# ===========================================================================

class TestManifestLists:
    def test_returns_html_only_and_all_files(self, manifest_file):
        html_only, all_files = _manifest_lists(manifest_file)
        assert sorted(html_only) == sorted([
            "KB/articles/guide.html",
            "KB/articles/readme.htm",
        ])
        assert "KB/articles/image.png" in all_files
        assert len(all_files) == 3

    def test_html_only_is_sorted(self, tmp_path):
        data = {"files": ["b.html", "a.html", "c.htm"]}
        mf = tmp_path / "manifest.json"
        mf.write_text(json.dumps(data), encoding="utf-8")
        html_only, _ = _manifest_lists(mf)
        assert html_only == sorted(html_only)

    def test_non_string_entries_are_filtered_out(self, tmp_path):
        data = {"files": ["valid.html", 42, None, True, "also.html"]}
        mf = tmp_path / "manifest.json"
        mf.write_text(json.dumps(data), encoding="utf-8")
        _, all_files = _manifest_lists(mf)
        assert all(isinstance(f, str) for f in all_files)

    def test_missing_files_key_returns_empty_lists(self, tmp_path):
        mf = tmp_path / "manifest.json"
        mf.write_text(json.dumps({}), encoding="utf-8")
        html_only, all_files = _manifest_lists(mf)
        assert html_only == []
        assert all_files == []

    def test_null_files_value_returns_empty_lists(self, tmp_path):
        mf = tmp_path / "manifest.json"
        mf.write_text(json.dumps({"files": None}), encoding="utf-8")
        html_only, all_files = _manifest_lists(mf)
        assert html_only == []
        assert all_files == []


# ===========================================================================
# 2. _cache_key()
# ===========================================================================

class TestCacheKey:
    def test_contains_all_settings_components(self, base_settings):
        key = _cache_key(base_settings)
        assert "https://art.example.com" in key
        assert "my-repo" in key
        assert "KB/articles" in key

    def test_different_url_produces_different_key(self, base_settings):
        s2 = Settings(
            ARTIFACTORY_URL="https://other.example.com",
            ARTIFACTORY_USERNAME="user",
            ARTIFACTORY_PASSWORD="secret",
            ARTIFACTORY_REPO="my-repo",
        )
        assert _cache_key(base_settings) != _cache_key(s2)


# ===========================================================================
# 3. invalidate_catalog_cache()
# ===========================================================================

class TestInvalidateCatalogCache:
    def test_clears_all_entries(self, base_settings):
        # Arrange – manually populate the cache
        key = _cache_key(base_settings)
        catalog_module._storage_cache[key] = (time.time(), ["a.html"], ["a.html"])
        # Act
        invalidate_catalog_cache()
        # Assert
        assert catalog_module._storage_cache == {}


# ===========================================================================
# 4. _from_manifest() (via get_catalog_html_and_all with mode=manifest)
# ===========================================================================

class TestFromManifest:
    @pytest.mark.asyncio
    def test_returns_empty_when_no_manifest_file(self, base_settings):
        async def run()-> None:
            # Arrange – settings.manifest_file() returns None
            with patch.object(base_settings.__class__, "manifest_file", return_value=None):
                # Act
                h, a, src = await get_catalog_html_and_all(
                    Settings(
                        ARTIFACTORY_URL="https://art.example.com",
                        ARTIFACTORY_USERNAME="u",
                        ARTIFACTORY_PASSWORD="p",
                        ARTIFACTORY_REPO="r",
                        CATALOG_SOURCE="manifest",
                    )
                )
            # Assert
            assert h == []
            assert a == []
            assert src is None
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_returns_html_and_all_from_valid_manifest(self, manifest_file):
        async def run()-> None:
            # Arrange
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="u",
                ARTIFACTORY_PASSWORD="p",
                ARTIFACTORY_REPO="r",
                MANIFEST_PATH=str(manifest_file),
                CATALOG_SOURCE="manifest",
            )
            # Act
            h, a, src = await get_catalog_html_and_all(s)
            # Assert
            assert "KB/articles/guide.html" in h
            assert "KB/articles/image.png" in a
            assert src == str(manifest_file)
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_returns_empty_on_oserror(self, tmp_path):
        async def run()-> None:
            bad_path = tmp_path / "does_not_exist.json"
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="u",
                ARTIFACTORY_PASSWORD="p",
                ARTIFACTORY_REPO="r",
                MANIFEST_PATH=str(bad_path),
                CATALOG_SOURCE="manifest",
            )
            h, a, src = await get_catalog_html_and_all(s)
            assert h == []
            assert a == []
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_returns_empty_on_json_decode_error(self, tmp_path):
        async def run()-> None:
            bad_json = tmp_path / "bad.json"
            bad_json.write_text("NOT JSON", encoding="utf-8")
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="u",
                ARTIFACTORY_PASSWORD="p",
                ARTIFACTORY_REPO="r",
                MANIFEST_PATH=str(bad_json),
                CATALOG_SOURCE="manifest",
            )
            h, a, src = await get_catalog_html_and_all(s)
            assert h == []
            assert a == []
        asyncio.run(run())


# ===========================================================================
# 5. _from_artifactory() via get_catalog_html_and_all
# ===========================================================================

class TestFromArtifactory:
    @pytest.mark.asyncio
    def test_cache_miss_fetches_from_artifactory(self, base_settings):
        async def run()-> None:
            # Arrange
            mock_files = ["KB/articles/a.html", "KB/articles/b.html", "KB/articles/img.png"]
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(return_value=mock_files),
            ):
                # Act
                h, a, src = await get_catalog_html_and_all(base_settings)
            # Assert
            assert "KB/articles/a.html" in h
            assert "KB/articles/img.png" in a
            assert src == "artifactory:storage-api"
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_cache_hit_returns_without_network_call(self, base_settings):
        async def run()-> None:
            # Arrange – pre-populate cache with a fresh entry
            key = _cache_key(base_settings)
            cached_html = ["KB/articles/cached.html"]
            cached_all = ["KB/articles/cached.html", "KB/articles/img.png"]
            catalog_module._storage_cache[key] = (time.time(), cached_html, cached_all)

            mock_fetch = AsyncMock()
            with patch("app.catalog.list_all_files_recursive_storage_api", new=mock_fetch):
                # Act
                h, a, src = await get_catalog_html_and_all(base_settings)

            # Assert – network was NOT called because cache was fresh
            mock_fetch.assert_not_called()
            assert h == cached_html
            assert a == cached_all
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_ttl_zero_does_not_cache_results(self, base_settings):
        async def run()-> None:
            # Arrange
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="user",
                ARTIFACTORY_PASSWORD="secret",
                ARTIFACTORY_REPO="my-repo",
                ARTIFACTORY_PATH_PREFIX="KB/articles",
                CATALOG_CACHE_TTL_SECONDS=0,
            )
            mock_files = ["KB/articles/page.html"]
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(return_value=mock_files),
            ):
                await get_catalog_html_and_all(s)

            # Assert – cache should remain empty because TTL=0
            assert catalog_module._storage_cache == {}
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_empty_tree_returns_artifactory_source_for_explicit_mode(self, base_settings):
        async def run()-> None:
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(return_value=[]),
            ):
                h, a, src = await get_catalog_html_and_all(base_settings)
            assert h == []
            assert a == []
            assert src == "artifactory:storage-api"
        asyncio.run(run())


# ===========================================================================
# 6. get_catalog_html_and_all() – mode routing and fallback logic
# ===========================================================================

class TestGetCatalogHtmlAndAll:
    @pytest.mark.asyncio
    def test_auto_mode_returns_artifactory_when_non_empty(self, base_settings):
        async def run()-> None:
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="user",
                ARTIFACTORY_PASSWORD="secret",
                ARTIFACTORY_REPO="my-repo",
                CATALOG_SOURCE="auto",
            )
            mock_files = ["KB/articles/a.html"]
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(return_value=mock_files),
            ):
                h, a, src = await get_catalog_html_and_all(s)
            assert src == "artifactory:storage-api"
            assert "KB/articles/a.html" in h
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_auto_mode_falls_back_to_manifest_on_exception(self, manifest_file):
        async def run()-> None:
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="user",
                ARTIFACTORY_PASSWORD="secret",
                ARTIFACTORY_REPO="my-repo",
                MANIFEST_PATH=str(manifest_file),
                CATALOG_SOURCE="auto",
                CATALOG_FALLBACK_TO_MANIFEST=True,
            )
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(side_effect=RuntimeError("network failure")),
            ):
                h, a, src = await get_catalog_html_and_all(s)
            assert src == str(manifest_file)
            assert len(h) > 0
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_artifactory_mode_raises_when_fallback_not_allowed(self):
        async def run()-> None:
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="user",
                ARTIFACTORY_PASSWORD="secret",
                ARTIFACTORY_REPO="my-repo",
                CATALOG_SOURCE="artifactory",
                CATALOG_FALLBACK_TO_MANIFEST=False,
            )
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(side_effect=RuntimeError("network failure")),
            ):
                with pytest.raises(RuntimeError, match="network failure"):
                    await get_catalog_html_and_all(s)
        asyncio.run(run())

    @pytest.mark.asyncio
    def test_auto_mode_falls_back_to_none_when_no_manifest(self):
        async def run()-> None:
            s = Settings(
                ARTIFACTORY_URL="https://art.example.com",
                ARTIFACTORY_USERNAME="user",
                ARTIFACTORY_PASSWORD="secret",
                ARTIFACTORY_REPO="my-repo",
                CATALOG_SOURCE="auto",
            )
            with patch(
                "app.catalog.list_all_files_recursive_storage_api",
                new=AsyncMock(side_effect=RuntimeError("fail")),
            ), patch.object(s.__class__, "manifest_file", return_value=None):
                h, a, src = await get_catalog_html_and_all(s)
            assert h == []
            assert a == []
            assert src is None
        asyncio.run(run())
