"""
Unit tests for app/merged_cache.py

Coverage targets:
  - _safe_key()              -> deterministic SHA-256 key for (path, for_download)
  - cache_file_path()        -> nested directory structure
  - load_cached_html()       -> miss (no file), hit (fresh), expired, corrupt JSON, invalid payload
  - store_cached_html()      -> creates directories, writes JSON, atomic rename
  - invalidate_cached_html() -> deletes 0/1/2 entries
  - invalidate_all_cached_html() -> non-existent dir, empty dir, multi-file

Pattern: AAA (Arrange - Act - Assert)
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path

import pytest

from app.merged_cache import (
    _safe_key,
    cache_file_path,
    load_cached_html,
    store_cached_html,
    invalidate_cached_html,
    invalidate_all_cached_html,
)


# ---------------------------------------------------------------------------
# Shared fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def cache_dir(tmp_path: Path) -> Path:
    """A temporary directory that acts as the disk cache root."""
    d = tmp_path / "merged-html-cache"
    d.mkdir()
    return d


@pytest.fixture
def source_path() -> str:
    return "KB/articles/guide/topic.html"


# ---------------------------------------------------------------------------
# Helper to write a raw cache entry directly on disk
# ---------------------------------------------------------------------------

def _write_raw_entry(
    cache_dir: Path,
    source_path: str,
    for_download: bool,
    payload: dict,
) -> Path:
    fp = cache_file_path(cache_dir, source_path, for_download)
    fp.parent.mkdir(parents=True, exist_ok=True)
    fp.write_text(json.dumps(payload), encoding="utf-8")
    return fp


# ===========================================================================
# 1. _safe_key()
# ===========================================================================

class TestSafeKey:
    def test_returns_64_char_hex_sha256(self, source_path):
        key = _safe_key(source_path, False)
        assert len(key) == 64
        assert all(c in "0123456789abcdef" for c in key)

    def test_download_flag_changes_key(self, source_path):
        k1 = _safe_key(source_path, False)
        k2 = _safe_key(source_path, True)
        assert k1 != k2

    def test_different_paths_produce_different_keys(self):
        k1 = _safe_key("path/a.html", False)
        k2 = _safe_key("path/b.html", False)
        assert k1 != k2

    def test_key_is_deterministic(self, source_path):
        assert _safe_key(source_path, False) == _safe_key(source_path, False)

    def test_leading_trailing_slashes_are_stripped(self):
        # /foo/bar/ and foo/bar must produce the same key
        k1 = _safe_key("/foo/bar/", False)
        k2 = _safe_key("foo/bar", False)
        assert k1 == k2


# ===========================================================================
# 2. cache_file_path()
# ===========================================================================

class TestCacheFilePath:
    def test_returns_path_inside_cache_dir(self, cache_dir, source_path):
        fp = cache_file_path(cache_dir, source_path, False)
        assert str(fp).startswith(str(cache_dir))

    def test_nested_two_char_prefix_directory(self, cache_dir, source_path):
        fp = cache_file_path(cache_dir, source_path, False)
        # Parent dir name must be first 2 chars of SHA-256
        key = _safe_key(source_path, False)
        assert fp.parent.name == key[:2]

    def test_filename_is_key_dot_json(self, cache_dir, source_path):
        fp = cache_file_path(cache_dir, source_path, False)
        key = _safe_key(source_path, False)
        assert fp.name == f"{key}.json"

    def test_download_true_different_file(self, cache_dir, source_path):
        fp_view = cache_file_path(cache_dir, source_path, False)
        fp_dl = cache_file_path(cache_dir, source_path, True)
        assert fp_view != fp_dl


# ===========================================================================
# 3. load_cached_html()
# ===========================================================================

class TestLoadCachedHtml:
    # --- Cache miss ---

    def test_returns_none_when_file_does_not_exist(self, cache_dir, source_path):
        result = load_cached_html(cache_dir, source_path, False)
        assert result is None

    # --- Cache hit (fresh entry) ---

    def test_returns_html_for_fresh_entry(self, cache_dir, source_path):
        # Arrange
        now = time.time()
        payload = {"html": "<p>Hello</p>", "expires_at": now + 9999}
        _write_raw_entry(cache_dir, source_path, False, payload)
        # Act
        result = load_cached_html(cache_dir, source_path, False, now_ts=now)
        # Assert
        assert result == "<p>Hello</p>"

    # --- Expired entry ---

    def test_returns_none_and_deletes_expired_entry(self, cache_dir, source_path):
        # Arrange
        now = time.time()
        payload = {"html": "<p>Old</p>", "expires_at": now - 1}  # already expired
        fp = _write_raw_entry(cache_dir, source_path, False, payload)
        # Act
        result = load_cached_html(cache_dir, source_path, False, now_ts=now)
        # Assert
        assert result is None
        assert not fp.exists()

    # --- Corrupt JSON ---

    def test_returns_none_and_deletes_corrupt_json(self, cache_dir, source_path):
        # Arrange – write invalid JSON
        fp = cache_file_path(cache_dir, source_path, False)
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text("NOT-VALID-JSON{{{", encoding="utf-8")
        # Act
        result = load_cached_html(cache_dir, source_path, False)
        # Assert
        assert result is None
        assert not fp.exists()

    # --- Invalid payload (html not a string) ---

    def test_returns_none_when_html_field_missing(self, cache_dir, source_path):
        now = time.time()
        payload = {"html": 12345, "expires_at": now + 9999}
        fp = _write_raw_entry(cache_dir, source_path, False, payload)
        result = load_cached_html(cache_dir, source_path, False, now_ts=now)
        assert result is None
        assert not fp.exists()

    def test_returns_none_when_expires_at_missing(self, cache_dir, source_path):
        now = time.time()
        payload = {"html": "<p>OK</p>"}   # no expires_at key
        fp = _write_raw_entry(cache_dir, source_path, False, payload)
        result = load_cached_html(cache_dir, source_path, False, now_ts=now)
        assert result is None
        assert not fp.exists()

    # --- Download flag isolation ---

    def test_download_and_view_entries_are_independent(self, cache_dir, source_path):
        now = time.time()
        payload_view = {"html": "<p>View</p>", "expires_at": now + 9999}
        payload_dl = {"html": "<p>Download</p>", "expires_at": now + 9999}
        _write_raw_entry(cache_dir, source_path, False, payload_view)
        _write_raw_entry(cache_dir, source_path, True, payload_dl)

        assert load_cached_html(cache_dir, source_path, False, now_ts=now) == "<p>View</p>"
        assert load_cached_html(cache_dir, source_path, True, now_ts=now) == "<p>Download</p>"

    # --- now_ts defaults to time.time() ---

    def test_uses_current_time_when_now_ts_is_none(self, cache_dir, source_path):
        payload = {"html": "<p>Fresh</p>", "expires_at": time.time() + 9999}
        _write_raw_entry(cache_dir, source_path, False, payload)
        result = load_cached_html(cache_dir, source_path, False, now_ts=None)
        assert result == "<p>Fresh</p>"


# ===========================================================================
# 4. store_cached_html()
# ===========================================================================

class TestStoreCachedHtml:
    def test_creates_cache_file_with_correct_content(self, cache_dir, source_path):
        # Arrange
        now = time.time()
        html = "<p>Stored HTML</p>"
        ttl = 3600
        # Act
        store_cached_html(cache_dir, source_path, False, html, ttl, now_ts=now)
        # Assert – file must exist and contain expected fields
        fp = cache_file_path(cache_dir, source_path, False)
        assert fp.exists()
        payload = json.loads(fp.read_text(encoding="utf-8"))
        assert payload["html"] == html
        assert payload["for_download"] is False
        assert payload["source_path"] == source_path.strip("/")
        assert payload["expires_at"] == pytest.approx(now + ttl, abs=1)
        assert payload["created_at"] == pytest.approx(now, abs=1)

    def test_creates_parent_directories_automatically(self, tmp_path, source_path):
        # Arrange – cache_dir does NOT exist yet
        cache_dir = tmp_path / "deep" / "nested" / "cache"
        # Act
        store_cached_html(cache_dir, source_path, False, "<p>Hi</p>", 100)
        # Assert
        fp = cache_file_path(cache_dir, source_path, False)
        assert fp.exists()

    def test_ttl_zero_produces_expires_at_equal_to_now(self, cache_dir, source_path):
        now = time.time()
        store_cached_html(cache_dir, source_path, False, "<p>X</p>", 0, now_ts=now)
        fp = cache_file_path(cache_dir, source_path, False)
        payload = json.loads(fp.read_text(encoding="utf-8"))
        assert payload["expires_at"] == pytest.approx(now, abs=1)

    def test_negative_ttl_clamped_to_zero(self, cache_dir, source_path):
        now = time.time()
        store_cached_html(cache_dir, source_path, False, "<p>X</p>", -100, now_ts=now)
        fp = cache_file_path(cache_dir, source_path, False)
        payload = json.loads(fp.read_text(encoding="utf-8"))
        assert payload["expires_at"] == pytest.approx(now, abs=1)

    def test_uses_current_time_when_now_ts_is_none(self, cache_dir, source_path):
        before = time.time()
        store_cached_html(cache_dir, source_path, True, "<p>X</p>", 60, now_ts=None)
        fp = cache_file_path(cache_dir, source_path, True)
        payload = json.loads(fp.read_text(encoding="utf-8"))
        assert payload["created_at"] >= before

    def test_overwrites_existing_entry(self, cache_dir, source_path):
        now = time.time()
        store_cached_html(cache_dir, source_path, False, "<p>Old</p>", 100, now_ts=now)
        store_cached_html(cache_dir, source_path, False, "<p>New</p>", 200, now_ts=now)
        fp = cache_file_path(cache_dir, source_path, False)
        payload = json.loads(fp.read_text(encoding="utf-8"))
        assert payload["html"] == "<p>New</p>"


# ===========================================================================
# 5. invalidate_cached_html()
# ===========================================================================

class TestInvalidateCachedHtml:
    def test_returns_zero_when_no_entries_exist(self, cache_dir, source_path):
        result = invalidate_cached_html(cache_dir, source_path)
        assert result == 0

    def test_deletes_view_entry_only(self, cache_dir, source_path):
        now = time.time()
        _write_raw_entry(cache_dir, source_path, False, {"html": "<p>V</p>", "expires_at": now + 9999})
        result = invalidate_cached_html(cache_dir, source_path)
        assert result == 1
        fp = cache_file_path(cache_dir, source_path, False)
        assert not fp.exists()

    def test_deletes_download_entry_only(self, cache_dir, source_path):
        now = time.time()
        _write_raw_entry(cache_dir, source_path, True, {"html": "<p>D</p>", "expires_at": now + 9999})
        result = invalidate_cached_html(cache_dir, source_path)
        assert result == 1
        fp = cache_file_path(cache_dir, source_path, True)
        assert not fp.exists()

    def test_deletes_both_entries_and_returns_two(self, cache_dir, source_path):
        now = time.time()
        _write_raw_entry(cache_dir, source_path, False, {"html": "<p>V</p>", "expires_at": now + 9999})
        _write_raw_entry(cache_dir, source_path, True, {"html": "<p>D</p>", "expires_at": now + 9999})
        result = invalidate_cached_html(cache_dir, source_path)
        assert result == 2

    def test_does_not_delete_other_paths(self, cache_dir, source_path):
        other_path = "KB/articles/other.html"
        now = time.time()
        _write_raw_entry(cache_dir, other_path, False, {"html": "<p>O</p>", "expires_at": now + 9999})
        invalidate_cached_html(cache_dir, source_path)
        fp_other = cache_file_path(cache_dir, other_path, False)
        assert fp_other.exists()


# ===========================================================================
# 6. invalidate_all_cached_html()
# ===========================================================================

class TestInvalidateAllCachedHtml:
    def test_returns_zero_when_cache_dir_does_not_exist(self, tmp_path):
        missing = tmp_path / "nonexistent"
        result = invalidate_all_cached_html(missing)
        assert result == 0

    def test_returns_zero_when_cache_dir_is_empty(self, cache_dir):
        result = invalidate_all_cached_html(cache_dir)
        assert result == 0

    def test_deletes_all_json_files_and_returns_count(self, cache_dir):
        # Arrange – write 3 cache entries for 3 different paths
        now = time.time()
        for i in range(3):
            path = f"KB/articles/item{i}.html"
            _write_raw_entry(cache_dir, path, False, {"html": f"<p>{i}</p>", "expires_at": now + 9999})
        # Act
        result = invalidate_all_cached_html(cache_dir)
        # Assert
        assert result == 3
        remaining = list(cache_dir.rglob("*.json"))
        assert remaining == []

    def test_deletes_both_view_and_download_variants(self, cache_dir, source_path):
        now = time.time()
        _write_raw_entry(cache_dir, source_path, False, {"html": "<p>V</p>", "expires_at": now + 9999})
        _write_raw_entry(cache_dir, source_path, True, {"html": "<p>D</p>", "expires_at": now + 9999})
        result = invalidate_all_cached_html(cache_dir)
        assert result == 2
