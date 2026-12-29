"""
Video Hub Routes — S3-only video hosting.

Videos and paired PDFs are discovered directly from S3 and mapped to
deterministic opaque IDs (UUIDv5) so raw S3 object keys are never exposed
to the browser.

Endpoints
─────────────────────
GET  /api/video-hub/folders                      – list top-level S3 training folders
GET  /api/video-hub/videos                       – list videos in S3 prefix
GET  /api/video-hub/videos/{video_id}/stream     – authenticated video proxy stream (Range support)
GET  /api/video-hub/videos/{video_id}/pdf        – stream paired PDF from S3 (or presigned redirect > 8 MiB)
GET  /api/video-hub/videos/{video_id}/stream-url – stream endpoint descriptor
POST /api/video-hub/videos/{video_id}/watch      – record a watch event (logged, throttled)
"""

from __future__ import annotations

from collections import OrderedDict
import logging
import os
import re
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse, StreamingResponse
from pydantic import BaseModel, Field

from config.settings import settings
from services.video_hub_utils import human_title, infer_category
from utils.session import require_session

logger = logging.getLogger(__name__)

router = APIRouter()

# ──────────────────────────────────────────────
# Constants & Safe Limits
# ──────────────────────────────────────────────
VIDEO_CONTENT_TYPES: dict[str, str] = {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".m4v": "video/x-m4v",
}
VIDEO_EXTENSIONS = set(VIDEO_CONTENT_TYPES.keys())

# In-memory throttle cache for watch events: (video_id, user_email) -> epoch timestamp
_watch_lock = threading.Lock()
_recent_watch_events: OrderedDict[tuple[str, str], float] = OrderedDict()
WATCH_EVENT_THROTTLE_SECONDS = 300  # 5 minutes
WATCH_EVENTS_MAX_ENTRIES = 10_000

# Short-lived, bounded in-memory S3 catalog caches
_catalog_lock = threading.Lock()
_s3_catalog_cache: OrderedDict[tuple[str, str], tuple[float, list[dict]]] = OrderedDict()
_s3_folders_cache: OrderedDict[tuple[str, str], tuple[float, list[dict]]] = OrderedDict()
_video_by_id_cache: OrderedDict[str, tuple[float, dict, bool]] = OrderedDict()
CATALOG_CACHE_TTL_SECONDS = 60
CATALOG_CACHE_MAX_ENTRIES = 32
FOLDER_CACHE_MAX_ENTRIES = 16
VIDEO_BY_ID_CACHE_MAX_ENTRIES = 10_000

# Cap Range requests (open, closed, suffix, and non-Range) to 2 MiB per chunk so
# S3/proxy returns 206 Partial Content immediately and never hits Amplify's ~10 MB limit.
STREAM_OPEN_RANGE_CHUNK_BYTES = 2 * 1024 * 1024
STREAM_CHUNK_SIZE_BYTES = 512 * 1024
PDF_PROXY_MAX_BYTES = 8 * 1024 * 1024
PDF_PRESIGN_EXPIRY_SECONDS = 300
MAX_PREFIX_LENGTH = 256

_OPEN_RANGE_RE = re.compile(r"^bytes=(\d+)-$", re.IGNORECASE)
_CLOSED_RANGE_RE = re.compile(r"^bytes=(\d+)-(\d+)$", re.IGNORECASE)
_SUFFIX_RANGE_RE = re.compile(r"^bytes=-(\d+)$", re.IGNORECASE)
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")

# S3 client pool & timeout settings
S3_MAX_POOL_CONNECTIONS = 50
S3_CONNECT_TIMEOUT_SECONDS = 5
S3_READ_TIMEOUT_SECONDS = 30

# ──────────────────────────────────────────────
# Dynamic Settings Helpers
# ──────────────────────────────────────────────
def _get_aws_region() -> Optional[str]:
    return settings.AWS_REGION


def _get_video_bucket() -> Optional[str]:
    bucket = (settings.VIDEO_HUB_S3_BUCKET or "").strip()
    return bucket or None


def _get_video_prefix() -> str:
    raw = (settings.VIDEO_HUB_S3_PREFIX or "").strip().lstrip("/")
    if not raw:
        return ""
    return raw if raw.endswith("/") else f"{raw}/"


def _get_presign_expiry() -> int:
    return settings.VIDEO_HUB_PRESIGN_EXPIRY


# ──────────────────────────────────────────────
# AWS S3 Client (thread-safe lazy singleton)
# ──────────────────────────────────────────────
_s3_lock = threading.Lock()
_s3_client = None
_s3_client_region: Optional[str] = None


def _get_s3():
    global _s3_client, _s3_client_region
    region = _get_aws_region()
    if _s3_client is not None and _s3_client_region == region:
        return _s3_client
    with _s3_lock:
        if _s3_client is None or _s3_client_region != region:
            s3_config = Config(
                max_pool_connections=S3_MAX_POOL_CONNECTIONS,
                connect_timeout=S3_CONNECT_TIMEOUT_SECONDS,
                read_timeout=S3_READ_TIMEOUT_SECONDS,
                retries={"max_attempts": 3, "mode": "standard"},
                signature_version="s3v4",
            )
            _s3_client = boto3.client("s3", region_name=region, config=s3_config)
            _s3_client_region = region
        return _s3_client


# ──────────────────────────────────────────────
# Auth Helpers
# ──────────────────────────────────────────────
def has_training_video_access(session_data: dict) -> bool:
    """Return True if the session belongs to the configured ASIPDesignerTrainingAccess group."""
    required_group_id = (settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID or "").strip().lower()
    if not required_group_id:
        return False
    groups = session_data.get("groups") or []
    normalized_groups = {str(g).strip().lower() for g in groups if isinstance(g, str)}
    return required_group_id in normalized_groups


def _require_training_video_access(session_data: dict) -> None:
    """Restrict viewing/streaming training videos to ASIPDesignerTrainingAccess members."""
    if not has_training_video_access(session_data):
        raise HTTPException(
            status_code=403,
            detail="Access restricted to ASIPDesignerTrainingAccess group members",
        )


# ──────────────────────────────────────────────
# Pydantic schemas
# ──────────────────────────────────────────────
class WatchEventRequest(BaseModel):
    duration_watched_seconds: Optional[int] = Field(None, ge=0, le=86400)


# ──────────────────────────────────────────────
# Utilities
# ──────────────────────────────────────────────
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_video_id(bucket: str, s3_key: str) -> str:
    """Derive a deterministic opaque UUID for an S3 video object."""
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"s3://{bucket}/{s3_key}"))


def _validate_video_id(video_id: str) -> str:
    """Validate that video_id is a canonical UUID string, raising 404 otherwise."""
    try:
        parsed = uuid.UUID(str(video_id))
    except (ValueError, AttributeError, TypeError):
        raise HTTPException(status_code=404, detail="Video not found")
    return str(parsed)


def _sanitize_log_value(value: str, max_len: int = 200) -> str:
    """Strip CR/LF/control characters before writing values to logs."""
    cleaned = _CONTROL_CHARS_RE.sub("", str(value or ""))
    return cleaned[:max_len]


def _build_content_disposition(disposition: str, filename: str) -> str:
    """Build a safe, RFC 5987-compliant Content-Disposition header immune to header injection."""
    safe_disposition = "attachment" if disposition == "attachment" else "inline"
    base = os.path.basename((filename or "").replace("\\", "/"))
    clean_utf8 = _CONTROL_CHARS_RE.sub("", base).replace("/", "").replace("\\", "").strip()
    if not clean_utf8:
        clean_utf8 = "document.pdf"

    ascii_chars = []
    for ch in clean_utf8:
        code = ord(ch)
        if 32 <= code <= 126 and ch not in ('"', ";", "\\"):
            ascii_chars.append(ch)
        else:
            ascii_chars.append("_")
    ascii_name = "".join(ascii_chars).strip() or "document.pdf"

    if ascii_name == clean_utf8:
        return f'{safe_disposition}; filename="{ascii_name}"'

    encoded_utf8 = quote(clean_utf8, safe="")
    return f'{safe_disposition}; filename="{ascii_name}"; filename*=UTF-8\'\'{encoded_utf8}'


def _parse_and_cap_range(range_header: Optional[str], max_chunk_bytes: int = STREAM_OPEN_RANGE_CHUNK_BYTES) -> str:
    """
    Validate an HTTP Range header and cap the requested span to max_chunk_bytes.
    Non-Range requests are capped to the first chunk to avoid hitting proxy size limits.
    Raises HTTP 416 for malformed, inverted, zero-length suffix, or multi-range headers.
    """
    if not range_header or not range_header.strip():
        return f"bytes=0-{max_chunk_bytes - 1}"

    raw = range_header.strip()

    open_match = _OPEN_RANGE_RE.match(raw)
    if open_match:
        start = int(open_match.group(1))
        end = start + max_chunk_bytes - 1
        return f"bytes={start}-{end}"

    closed_match = _CLOSED_RANGE_RE.match(raw)
    if closed_match:
        start = int(closed_match.group(1))
        end = int(closed_match.group(2))
        if end < start:
            raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")
        capped_end = min(end, start + max_chunk_bytes - 1)
        return f"bytes={start}-{capped_end}"

    suffix_match = _SUFFIX_RANGE_RE.match(raw)
    if suffix_match:
        suffix_len = int(suffix_match.group(1))
        if suffix_len <= 0:
            raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")
        capped_suffix = min(suffix_len, max_chunk_bytes)
        return f"bytes=-{capped_suffix}"

    raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")


def _is_watch_throttled(video_id: str, user_email: str) -> bool:
    """Throttle watch events to at most once per 5 minutes per user/video (thread-safe & bounded)."""
    now = time.time()
    cache_key = (video_id, user_email.lower())
    with _watch_lock:
        stale_keys = [
            k for k, ts in _recent_watch_events.items()
            if now - ts > (WATCH_EVENT_THROTTLE_SECONDS * 2)
        ]
        for k in stale_keys:
            _recent_watch_events.pop(k, None)

        last_seen = _recent_watch_events.get(cache_key)
        if last_seen and (now - last_seen < WATCH_EVENT_THROTTLE_SECONDS):
            _recent_watch_events.move_to_end(cache_key)
            return True

        while len(_recent_watch_events) >= WATCH_EVENTS_MAX_ENTRIES:
            _recent_watch_events.popitem(last=False)

        _recent_watch_events[cache_key] = now
        return False


def _generate_stream_url(item: dict) -> Optional[str]:
    """Return the backend-authenticated proxy stream URL for an S3 video."""
    video_id = item.get("video_id")
    key = item.get("s3_key")
    if not video_id or not key:
        return None
    return f"/api/video-hub/videos/{video_id}/stream"


def _video_to_dict(item: dict, include_stream_url: bool = True) -> dict:
    stream_url = _generate_stream_url(item) if include_stream_url else None
    video_id = item.get("video_id")
    pdf_key = item.get("pdf_key") or ""
    pdf_name = os.path.basename(pdf_key) if pdf_key else None
    pdf_url = f"/api/video-hub/videos/{video_id}/pdf" if (video_id and pdf_key) else None
    return {
        "video_id": video_id,
        "title": item.get("title"),
        "description": item.get("description", ""),
        "video_source": "s3",
        "thumbnail_url": item.get("thumbnail_url", ""),
        "stream_url": stream_url,
        "pdf_name": pdf_name,
        "pdf_url": pdf_url,
        "tags": item.get("tags", []),
        "category": item.get("category"),
        "created_at": item.get("created_at"),
        "updated_at": item.get("updated_at"),
        "is_active": True,
    }


def _natural_sort_key(value: str) -> list:
    """Numeric-aware sort key so '2_Intro' sorts before '10_Setup'."""
    return [int(chunk) if chunk.isdigit() else chunk.lower() for chunk in re.split(r"(\d+)", value or "")]


def _stem_lookup_key(s3_key: str) -> tuple[str, str]:
    dirname = os.path.dirname(s3_key)
    stem = os.path.splitext(os.path.basename(s3_key))[0].lower()
    return dirname, stem


def _format_last_modified(value) -> str:
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat()
    return _now_iso()


def _prune_bounded_cache(cache: OrderedDict, max_entries: int, now: float) -> None:
    """Remove expired entries and enforce LRU max size. Caller must hold _catalog_lock."""
    expired = [k for k, entry in cache.items() if entry[0] <= now]
    for k in expired:
        cache.pop(k, None)
    while len(cache) >= max_entries:
        cache.popitem(last=False)


def _list_s3_folders(bucket: str, base_prefix: str) -> list[dict]:
    """List top-level training folders under base_prefix with a bounded short TTL cache."""
    cache_key = (bucket, base_prefix)
    now = time.time()
    with _catalog_lock:
        cached = _s3_folders_cache.get(cache_key)
        if cached and cached[0] > now:
            _s3_folders_cache.move_to_end(cache_key)
            return cached[1]

        try:
            paginator = _get_s3().get_paginator("list_objects_v2")
            paginate_kwargs: dict = {"Bucket": bucket, "Delimiter": "/"}
            if base_prefix:
                paginate_kwargs["Prefix"] = base_prefix
            pages = paginator.paginate(**paginate_kwargs)
            folders = []
            seen: set[str] = set()
            has_direct_videos = False
            for page in pages:
                for cp in page.get("CommonPrefixes", []):
                    prefix = cp.get("Prefix") or ""
                    if not prefix or prefix in seen:
                        continue
                    seen.add(prefix)
                    display_name = prefix[len(base_prefix):] if (base_prefix and prefix.startswith(base_prefix)) else prefix
                    display_name = display_name.rstrip("/")
                    if not display_name:
                        continue
                    folders.append({
                        "name": display_name,
                        "prefix": prefix,
                    })
                if base_prefix and not has_direct_videos:
                    for obj in page.get("Contents", []):
                        key = obj.get("Key") or ""
                        if key and not key.endswith("/") and os.path.splitext(key)[1].lower() in VIDEO_EXTENSIONS:
                            has_direct_videos = True
                            break
            if not folders and base_prefix and has_direct_videos:
                folder_name = base_prefix.rstrip("/").split("/")[-1]
                folders.append({
                    "name": folder_name,
                    "prefix": base_prefix,
                })
            folders.sort(key=lambda f: _natural_sort_key(f["name"]))
        except ClientError as e:
            logger.error("Failed to list S3 folders for bucket=%s prefix=%s: %s", bucket, base_prefix, e)
            raise HTTPException(status_code=500, detail="Failed to list training folders")

        expires_at = time.time() + CATALOG_CACHE_TTL_SECONDS
        _prune_bounded_cache(_s3_folders_cache, FOLDER_CACHE_MAX_ENTRIES, now)
        _s3_folders_cache[cache_key] = (expires_at, folders)
        return folders


def _validate_and_normalize_prefix(requested_prefix: Optional[str], bucket: str, base_prefix: str) -> str:
    """
    Validate a caller-supplied ?prefix= against base_prefix and known S3 folders.
    Prevents scope escape (e.g. '..' or sibling prefixes) and unbounded cache/S3 DoS.
    """
    if requested_prefix is None or not requested_prefix.strip():
        return base_prefix

    cleaned = requested_prefix.strip()
    if (
        len(cleaned) > MAX_PREFIX_LENGTH
        or cleaned.startswith("/")
        or "\\" in cleaned
        or ".." in cleaned.split("/")
        or _CONTROL_CHARS_RE.search(cleaned)
    ):
        raise HTTPException(status_code=400, detail="Invalid prefix")

    normalized = cleaned if cleaned.endswith("/") else f"{cleaned}/"

    if base_prefix and not normalized.startswith(base_prefix):
        raise HTTPException(status_code=400, detail="Prefix is outside the allowed scope")

    if normalized == base_prefix:
        return normalized

    known_folders = _list_s3_folders(bucket, base_prefix)
    known_prefixes = {f["prefix"] for f in known_folders}
    if normalized not in known_prefixes:
        raise HTTPException(status_code=400, detail="Unknown training folder prefix")

    return normalized


def _list_s3_videos(bucket: str, prefix: str, *, is_folder_scoped: bool = True) -> list[dict]:
    """List videos and paired PDFs directly from S3 with a bounded short TTL cache."""
    cache_key = (bucket, prefix)
    now = time.time()
    with _catalog_lock:
        cached = _s3_catalog_cache.get(cache_key)
        if cached and cached[0] > now:
            _s3_catalog_cache.move_to_end(cache_key)
            return cached[1]

        try:
            paginator = _get_s3().get_paginator("list_objects_v2")
            all_objects = []
            for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
                all_objects.extend(page.get("Contents", []))
        except ClientError as e:
            logger.error("S3 list failed for bucket=%s prefix=%s: %s", bucket, prefix, e)
            raise HTTPException(status_code=500, detail="Failed to list S3 videos")

        pdf_by_stem: dict[tuple[str, str], str] = {}
        for obj in all_objects:
            obj_key: str = obj.get("Key", "")
            if obj_key and not obj_key.endswith("/") and os.path.splitext(obj_key)[1].lower() == ".pdf":
                pdf_by_stem[_stem_lookup_key(obj_key)] = obj_key

        items: list[dict] = []
        expires_at = time.time() + CATALOG_CACHE_TTL_SECONDS
        for obj in all_objects:
            key: str = obj.get("Key", "")
            if not key or key.endswith("/"):
                continue
            if os.path.splitext(key)[1].lower() not in VIDEO_EXTENSIONS:
                continue

            video_id = _make_video_id(bucket, key)
            ts = _format_last_modified(obj.get("LastModified"))
            item = {
                "video_id": video_id,
                "title": human_title(key),
                "description": "",
                "video_source": "s3",
                "s3_bucket": bucket,
                "s3_key": key,
                "pdf_key": pdf_by_stem.get(_stem_lookup_key(key), ""),
                "thumbnail_url": "",
                "tags": [],
                "category": infer_category(key, prefix),
                "created_at": ts,
                "updated_at": ts,
            }
            items.append(item)

            existing = _video_by_id_cache.get(video_id)
            # Do not overwrite a fresh folder-scoped cache entry's category from a broad fallback scan
            if existing and existing[0] > now and existing[2] and not is_folder_scoped:
                _video_by_id_cache.move_to_end(video_id)
            else:
                _prune_bounded_cache(_video_by_id_cache, VIDEO_BY_ID_CACHE_MAX_ENTRIES, now)
                _video_by_id_cache[video_id] = (expires_at, item, is_folder_scoped)

        _prune_bounded_cache(_s3_catalog_cache, CATALOG_CACHE_MAX_ENTRIES, now)
        _s3_catalog_cache[cache_key] = (expires_at, items)
        return items


def _resolve_video_by_id(video_id: str) -> Optional[dict]:
    """Resolve a video_id to its S3 metadata using cache, refreshing within VIDEO_HUB_S3_PREFIX on miss."""
    try:
        canonical_id = str(uuid.UUID(str(video_id)))
    except (ValueError, AttributeError, TypeError):
        return None

    now = time.time()
    with _catalog_lock:
        cached = _video_by_id_cache.get(canonical_id)
        if cached and cached[0] > now:
            _video_by_id_cache.move_to_end(canonical_id)
            return cached[1]

    bucket = _get_video_bucket()
    if not bucket:
        raise HTTPException(status_code=500, detail="VIDEO_HUB_S3_BUCKET is not configured")

    base_prefix = _get_video_prefix()
    _list_s3_videos(bucket, base_prefix, is_folder_scoped=False)

    with _catalog_lock:
        refreshed = _video_by_id_cache.get(canonical_id)
        if refreshed and refreshed[0] > time.time():
            return refreshed[1]
    return None


def _get_video_or_404(video_id: str) -> dict:
    """Resolve a video by ID or raise HTTP 404 if it does not exist."""
    canonical_id = _validate_video_id(video_id)
    item = _resolve_video_by_id(canonical_id)
    if not item:
        raise HTTPException(status_code=404, detail="Video not found")
    return item


def _require_video_bucket(item: dict) -> str:
    """Resolve the S3 bucket for a video item or raise HTTP 500 if unconfigured."""
    bucket = item.get("s3_bucket") or _get_video_bucket()
    if not bucket:
        raise HTTPException(status_code=500, detail="VIDEO_HUB_S3_BUCKET is not configured")
    return bucket


def _iter_s3_body_chunks(body, chunk_size: int = STREAM_CHUNK_SIZE_BYTES):
    """Stream an S3 response body in fixed-size chunks and always close it."""
    try:
        for chunk in body.iter_chunks(chunk_size=chunk_size):
            yield chunk
    finally:
        body.close()


# ──────────────────────────────────────────────
# GET /video-hub/folders
# ──────────────────────────────────────────────
@router.get("/video-hub/folders")
def list_folders(session: dict = Depends(require_session)):
    """List top-level training folders in the configured S3 bucket/prefix."""
    _require_training_video_access(session)
    bucket = _get_video_bucket()
    if not bucket:
        return {"folders": [], "total": 0}
    base_prefix = _get_video_prefix()
    folders = _list_s3_folders(bucket, base_prefix)
    return {"folders": folders, "total": len(folders)}


# ──────────────────────────────────────────────
# GET /video-hub/videos
# ──────────────────────────────────────────────
@router.get("/video-hub/videos")
def list_videos(
    category: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    prefix: Optional[str] = Query(None),
    session: dict = Depends(require_session),
):
    """Return training videos discovered directly from S3 within the configured prefix scope."""
    _require_training_video_access(session)
    bucket = _get_video_bucket()
    if not bucket:
        return {"videos": [], "total": 0}

    base_prefix = _get_video_prefix()
    effective_prefix = _validate_and_normalize_prefix(prefix, bucket, base_prefix)
    items = list(_list_s3_videos(bucket, effective_prefix, is_folder_scoped=True))

    if category:
        items = [i for i in items if (i.get("category") or "").lower() == category.lower()]

    if search:
        q = search.lower()
        items = [
            i for i in items
            if q in (i.get("title") or "").lower()
            or q in (i.get("description") or "").lower()
            or q in (i.get("category") or "").lower()
            or any(q in (t or "").lower() for t in i.get("tags", []))
        ]

    items.sort(key=lambda i: _natural_sort_key(i.get("title") or ""))
    return {"videos": [_video_to_dict(i) for i in items], "total": len(items)}


# ──────────────────────────────────────────────
# GET /video-hub/videos/{video_id}/stream
# ──────────────────────────────────────────────
@router.get("/video-hub/videos/{video_id}/stream")
def stream_video(video_id: str, request: Request, session: dict = Depends(require_session)):
    """
    Authenticated proxy stream for video playback.
    Validates user session on every request/chunk, blocks direct browser tab navigation,
    enforces strict MIME allowlisting + nosniff, and caps every Range/non-Range response.
    """
    _require_training_video_access(session)
    sec_fetch_dest = (request.headers.get("sec-fetch-dest") or "").lower()
    sec_fetch_mode = (request.headers.get("sec-fetch-mode") or "").lower()
    if sec_fetch_dest in ("document", "iframe", "frame", "object", "embed") or sec_fetch_mode == "navigate":
        raise HTTPException(
            status_code=403,
            detail="Direct browser navigation is not allowed. Play videos within the application.",
        )

    item = _get_video_or_404(video_id)
    bucket = _require_video_bucket(item)

    key = item.get("s3_key", "")
    if not key:
        raise HTTPException(status_code=500, detail="Video has no s3_key configured")

    ext = os.path.splitext(key)[1].lower()
    content_type = VIDEO_CONTENT_TYPES.get(ext, "video/mp4")

    range_header = request.headers.get("range") or request.headers.get("Range")
    capped_range = _parse_and_cap_range(range_header, STREAM_OPEN_RANGE_CHUNK_BYTES)

    try:
        s3_resp = _get_s3().get_object(Bucket=bucket, Key=key, Range=capped_range)
        status_code = 206 if "ContentRange" in s3_resp else 200

        headers = {
            "Accept-Ranges": "bytes",
            "Content-Type": content_type,
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store, private",
        }
        if "ContentRange" in s3_resp:
            headers["Content-Range"] = s3_resp["ContentRange"]
        if "ContentLength" in s3_resp:
            headers["Content-Length"] = str(s3_resp["ContentLength"])

        return StreamingResponse(
            _iter_s3_body_chunks(s3_resp["Body"]),
            status_code=status_code,
            headers=headers,
        )
    except ClientError as e:
        error_code = e.response.get("Error", {}).get("Code", "")
        if error_code in ("NoSuchKey", "404", "NotFound"):
            with _catalog_lock:
                _video_by_id_cache.pop(item.get("video_id"), None)
            raise HTTPException(status_code=404, detail="Video not found")
        if error_code in ("416", "InvalidRange"):
            raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")
        logger.error("Failed to stream video %s: %s", item.get("video_id"), e)
        raise HTTPException(status_code=500, detail="Failed to stream video")


# ──────────────────────────────────────────────
# GET /video-hub/videos/{video_id}/pdf
# ──────────────────────────────────────────────
@router.get("/video-hub/videos/{video_id}/pdf")
def stream_video_pdf(
    video_id: str,
    request: Request,
    download: bool = Query(False),
    session: dict = Depends(require_session),
):
    """
    Stream the PDF paired with a training video from S3.
    - Forces Content-Type: application/pdf + X-Content-Type-Options: nosniff.
    - Sanitizes/RFC 5987-encodes Content-Disposition.
    - Supports capped HTTP Range requests.
    - Redirects PDFs exceeding PDF_PROXY_MAX_BYTES to a short-lived presigned S3 URL
      to avoid Amplify's ~10 MB response proxy ceiling.
    """
    _require_training_video_access(session)
    item = _get_video_or_404(video_id)
    bucket = _require_video_bucket(item)

    video_key = item.get("s3_key", "")
    pdf_key = item.get("pdf_key") or (f"{os.path.splitext(video_key)[0]}.pdf" if video_key else "")
    if not pdf_key:
        raise HTTPException(status_code=404, detail="PDF not found for this video")

    filename = os.path.basename(pdf_key) or "document.pdf"
    disposition = "attachment" if (isinstance(download, bool) and download) else "inline"
    content_disposition = _build_content_disposition(disposition, filename)

    range_header = request.headers.get("range") or request.headers.get("Range")
    s3_client = _get_s3()

    try:
        if range_header:
            capped_range = _parse_and_cap_range(range_header, STREAM_OPEN_RANGE_CHUNK_BYTES)
            s3_resp = s3_client.get_object(Bucket=bucket, Key=pdf_key, Range=capped_range)
            status_code = 206 if "ContentRange" in s3_resp else 200
            headers = {
                "Accept-Ranges": "bytes",
                "Content-Type": "application/pdf",
                "Content-Disposition": content_disposition,
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "no-store, private",
            }
            if "ContentRange" in s3_resp:
                headers["Content-Range"] = s3_resp["ContentRange"]
            if "ContentLength" in s3_resp:
                headers["Content-Length"] = str(s3_resp["ContentLength"])
            return StreamingResponse(
                _iter_s3_body_chunks(s3_resp["Body"]),
                status_code=status_code,
                headers=headers,
            )

        head_resp = s3_client.head_object(Bucket=bucket, Key=pdf_key)
        content_length = head_resp.get("ContentLength")
        if isinstance(content_length, int) and content_length > PDF_PROXY_MAX_BYTES:
            presigned_url = s3_client.generate_presigned_url(
                "get_object",
                Params={
                    "Bucket": bucket,
                    "Key": pdf_key,
                    "ResponseContentType": "application/pdf",
                    "ResponseContentDisposition": content_disposition,
                },
                ExpiresIn=PDF_PRESIGN_EXPIRY_SECONDS,
            )
            return RedirectResponse(
                url=presigned_url,
                status_code=302,
                headers={
                    "Cache-Control": "no-store, private",
                    "X-Content-Type-Options": "nosniff",
                },
            )

        s3_resp = s3_client.get_object(Bucket=bucket, Key=pdf_key)
        headers = {
            "Accept-Ranges": "bytes",
            "Content-Type": "application/pdf",
            "Content-Disposition": content_disposition,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store, private",
        }
        if "ContentLength" in s3_resp:
            headers["Content-Length"] = str(s3_resp["ContentLength"])

        return StreamingResponse(
            _iter_s3_body_chunks(s3_resp["Body"]),
            status_code=200,
            headers=headers,
        )
    except ClientError as e:
        error_code = e.response.get("Error", {}).get("Code", "")
        if error_code in ("NoSuchKey", "404", "NotFound"):
            raise HTTPException(status_code=404, detail="PDF not found")
        if error_code in ("416", "InvalidRange"):
            raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")
        logger.error("Failed to stream PDF for video %s: %s", item.get("video_id"), e)
        raise HTTPException(status_code=500, detail="Failed to stream PDF")


# ──────────────────────────────────────────────
# GET /video-hub/videos/{video_id}/stream-url
# ──────────────────────────────────────────────
@router.get("/video-hub/videos/{video_id}/stream-url")
def get_stream_url(video_id: str, session: dict = Depends(require_session)):
    """Return the backend-authenticated proxy stream URL for the video."""
    _require_training_video_access(session)
    item = _get_video_or_404(video_id)
    _require_video_bucket(item)

    if not item.get("s3_key"):
        raise HTTPException(status_code=500, detail="Video has no s3_key configured")

    canonical_id = item["video_id"]
    return {
        "stream_url": f"/api/video-hub/videos/{canonical_id}/stream",
        "expires_in_seconds": _get_presign_expiry(),
        "video_id": canonical_id,
    }


# ──────────────────────────────────────────────
# POST /video-hub/videos/{video_id}/watch
# ──────────────────────────────────────────────
@router.post("/video-hub/videos/{video_id}/watch")
def record_watch_event(
    video_id: str,
    body: WatchEventRequest,
    session: dict = Depends(require_session),
):
    """Record a watch event in application logs with throttling."""
    _require_training_video_access(session)
    item = _get_video_or_404(video_id)
    canonical_id = item["video_id"]

    if session.get("isImpersonating"):
        return {"status": "skipped", "message": "Watch event skipped during Customer View"}

    user_email = _sanitize_log_value(session.get("email", "unknown"))

    if _is_watch_throttled(canonical_id, user_email):
        logger.info("Watch event throttled for video=%s user=%s", canonical_id, user_email)
        return {"status": "throttled", "message": "Watch event recently recorded"}

    event_id = str(uuid.uuid4())
    logger.info(
        "Watch event recorded: event_id=%s video=%s user=%s duration_seconds=%s",
        event_id,
        canonical_id,
        user_email,
        body.duration_watched_seconds,
    )
    return {"status": "recorded", "event_id": event_id}
