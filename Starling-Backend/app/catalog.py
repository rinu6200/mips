"""Catalog provider: Artifactory Storage API first, manifest fallback."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Optional

from app.artifactory import list_all_files_recursive_storage_api
from app.config import Settings

_storage_cache: dict[str, tuple[float, list[str], list[str]]] = {}


def _manifest_lists(path: Path) -> tuple[list[str], list[str]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    all_files = [p for p in (data.get("files") or []) if isinstance(p, str)]
    html_only = sorted(p for p in all_files if p.lower().endswith((".html", ".htm")))
    return html_only, all_files


def _cache_key(settings: Settings) -> str:
    return (
        f"{settings.ARTIFACTORY_URL}|{settings.ARTIFACTORY_REPO}|"
        f"{settings.ARTIFACTORY_PATH_PREFIX}|{settings.ARTIFACTORY_VERIFY_SSL}"
    )


def invalidate_catalog_cache() -> None:
    _storage_cache.clear()


async def _from_artifactory(settings: Settings) -> tuple[list[str], list[str]]:
    key = _cache_key(settings)
    now = time.time()
    ttl = max(0, int(settings.CATALOG_CACHE_TTL_SECONDS))
    hit = _storage_cache.get(key)
    if hit and ttl > 0 and now - hit[0] < ttl:
        return hit[1], hit[2]

    root = (settings.ARTIFACTORY_PATH_PREFIX or "").strip().strip("/")
    all_files = await list_all_files_recursive_storage_api(settings, root)
    html_only = sorted(p for p in all_files if p.lower().endswith((".html", ".htm")))
    if ttl > 0:
        _storage_cache[key] = (now, html_only, all_files)
    return html_only, all_files


def _from_manifest(settings: Settings) -> tuple[list[str], list[str], Optional[str]]:
    mf = settings.manifest_file()
    if not mf:
        return [], [], None
    try:
        html, all_files = _manifest_lists(mf)
        return html, all_files, str(mf)
    except (OSError, json.JSONDecodeError):
        return [], [], str(mf)


async def get_catalog_html_and_all(settings: Settings) -> tuple[list[str], list[str], Optional[str]]:
    """
    Returns (html_paths, all_paths, source_label).
    source_label examples: "artifactory:storage-api", "/abs/path/artifactory_manifest.json"
    """
    mode = settings.catalog_source_normalized()
    fallback_allowed = settings.CATALOG_FALLBACK_TO_MANIFEST

    if mode == "manifest":
        h, a, src = _from_manifest(settings)
        return h, a, src

    if mode in ("artifactory", "auto"):
        try:
            h, a = await _from_artifactory(settings)
            if h or a:
                return h, a, "artifactory:storage-api"
            # Empty tree should still be treated as success for explicit artifactory mode.
            if mode == "artifactory":
                return h, a, "artifactory:storage-api"
        except Exception:
            if mode == "artifactory" and not fallback_allowed:
                raise

    h, a, src = _from_manifest(settings)
    if src:
        return h, a, src
    return [], [], None
