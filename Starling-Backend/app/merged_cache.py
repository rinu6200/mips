"""Persistent merged HTML cache (disk backend)."""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from typing import Optional


def _safe_key(source_path: str, for_download: bool) -> str:
    raw = f"{source_path.strip('/')}|download={int(for_download)}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def cache_file_path(cache_dir: Path, source_path: str, for_download: bool) -> Path:
    key = _safe_key(source_path, for_download)
    # Nested folders keep large caches manageable on disk.
    return cache_dir / key[:2] / f"{key}.json"


def load_cached_html(
    cache_dir: Path,
    source_path: str,
    for_download: bool,
    now_ts: Optional[float] = None,
) -> Optional[str]:
    fp = cache_file_path(cache_dir, source_path, for_download)
    if not fp.is_file():
        return None
    try:
        payload = json.loads(fp.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        # Corrupt cache entry: remove and force re-render.
        try:
            fp.unlink(missing_ok=True)
        except OSError:
            pass
        return None

    html = payload.get("html")
    expires_at = payload.get("expires_at")
    if not isinstance(html, str) or not isinstance(expires_at, (int, float)):
        try:
            fp.unlink(missing_ok=True)
        except OSError:
            pass
        return None

    ts = time.time() if now_ts is None else now_ts
    if float(expires_at) <= ts:
        try:
            fp.unlink(missing_ok=True)
        except OSError:
            pass
        return None
    return html


def store_cached_html(
    cache_dir: Path,
    source_path: str,
    for_download: bool,
    html: str,
    ttl_seconds: int,
    now_ts: Optional[float] = None,
) -> None:
    fp = cache_file_path(cache_dir, source_path, for_download)
    fp.parent.mkdir(parents=True, exist_ok=True)
    ts = time.time() if now_ts is None else now_ts
    expires_at = ts + max(0, int(ttl_seconds))
    payload = {
        "source_path": source_path.strip("/"),
        "for_download": bool(for_download),
        "created_at": ts,
        "expires_at": expires_at,
        "html": html,
    }
    data = json.dumps(payload, ensure_ascii=True, separators=(",", ":"))
    tmp = fp.with_suffix(fp.suffix + f".tmp.{os.getpid()}")
    tmp.write_text(data, encoding="utf-8")
    os.replace(tmp, fp)


def invalidate_cached_html(cache_dir: Path, source_path: str) -> int:
    deleted = 0
    for mode in (False, True):
        fp = cache_file_path(cache_dir, source_path, mode)
        try:
            if fp.is_file():
                fp.unlink()
                deleted += 1
        except OSError:
            pass
    return deleted


def invalidate_all_cached_html(cache_dir: Path) -> int:
    if not cache_dir.exists():
        return 0
    deleted = 0
    for p in cache_dir.rglob("*.json"):
        try:
            p.unlink()
            deleted += 1
        except OSError:
            pass
    return deleted
