from __future__ import annotations

from datetime import datetime, timezone
import inspect
from pathlib import Path
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
import pytest

from config.settings import Settings, settings
import routes.video_hub as video_hub_module
from routes.video_hub import (
    PDF_PROXY_MAX_BYTES,
    STREAM_OPEN_RANGE_CHUNK_BYTES,
    WatchEventRequest,
    _build_content_disposition,
    _generate_stream_url,
    _iter_s3_body_chunks,
    _make_video_id,
    _parse_and_cap_range,
    _require_video_bucket,
    _video_to_dict,
    get_stream_url,
    list_folders,
    list_videos,
    record_watch_event,
    router,
    stream_video,
    stream_video_pdf,
)
from services.video_hub_utils import human_title, infer_category
from utils.session import require_session

MOCK_USER_SESSION = {
    "email": "user@example.com",
    "name": "Test User",
    "groups": ["e2791ed3-368c-4ad2-8f75-eb216a5a8abe"],
}

MOCK_UNAUTHORIZED_SESSION = {
    "email": "unauthorized@example.com",
    "name": "Unauthorized User",
    "groups": ["some-other-group"],
}

TEST_BUCKET = "test-training-videos"
TEST_PREFIX = "Asip-Designer-Training-2608/"
SAMPLE_KEY = f"{TEST_PREFIX}ArcEMModel.mp4"
SAMPLE_VIDEO_ID = _make_video_id(TEST_BUCKET, SAMPLE_KEY)

SAMPLE_VIDEO_ITEM = {
    "video_id": SAMPLE_VIDEO_ID,
    "title": "Arc EM Model",
    "description": "",
    "video_source": "s3",
    "s3_bucket": TEST_BUCKET,
    "s3_key": SAMPLE_KEY,
    "pdf_key": "",
    "thumbnail_url": "",
    "tags": [],
    "category": "Training",
    "created_at": "2026-10-11T10:00:00+00:00",
    "updated_at": "2026-10-11T10:00:00+00:00",
}


@pytest.fixture(autouse=True)
def _configure_video_hub_test_env(monkeypatch):
    monkeypatch.setattr(
        settings,
        "ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID",
        MOCK_USER_SESSION["groups"][0],
    )
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_BUCKET", TEST_BUCKET)
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_PREFIX", TEST_PREFIX)
    monkeypatch.setattr(settings, "VIDEO_HUB_PRESIGN_EXPIRY", 7200)
    monkeypatch.setattr(settings, "ENVIRONMENT", "development")

    video_hub_module._s3_catalog_cache.clear()
    video_hub_module._s3_folders_cache.clear()
    video_hub_module._video_by_id_cache.clear()
    video_hub_module._recent_watch_events.clear()


def _make_s3_mock(contents: list[dict], common_prefixes: list[dict] | None = None) -> MagicMock:
    page: dict = {"Contents": contents}
    if common_prefixes is not None:
        page["CommonPrefixes"] = common_prefixes
    mock_paginator = MagicMock()
    mock_paginator.paginate.return_value = [page]
    mock_s3 = MagicMock()
    mock_s3.get_paginator.return_value = mock_paginator
    mock_s3.head_object.return_value = {"ContentLength": 1024}
    return mock_s3


def _make_request(headers: dict[str, str] | None = None) -> MagicMock:
    req = MagicMock()
    req.headers = headers or {}
    return req


def _make_test_client(session_data: dict) -> TestClient:
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.dependency_overrides[require_session] = lambda: session_data
    return TestClient(app)


# ──────────────────────────────────────────────
# Tests: Utility Functions
# ──────────────────────────────────────────────
def test_human_title_converts_keys():
    assert human_title("evalportal_training/videos/ArcEMArchitect.mp4") == "Arc EM Architect"
    assert human_title("evalportal_training/videos/AnalogDesignVideo_v1_86.mp4") == "Analog Design Video v1 86"
    assert human_title("test/Configuration_Options.mp4") == "Configuration Options"


def test_infer_category_from_s3_key_and_empty_prefix():
    assert infer_category("evalportal_training/videos/ArcEMArchitect.mp4") == "Training"
    assert infer_category("evalportal_training/videos/arcEM/ArcEMArchitect.mp4") == "arcEM"
    # Empty prefix must NOT drop the first directory segment (off-by-one regression)
    assert infer_category("Security/KeyManagement.mp4", "") == "Security"
    assert infer_category("ArcEMModel.mp4", "") == "Training"
    assert infer_category("Asip-Designer-Training-2608/Security/KeyManagement.mp4", "Asip-Designer-Training-2608/") == "Security"


def test_make_video_id_is_deterministic():
    id1 = _make_video_id(TEST_BUCKET, SAMPLE_KEY)
    id2 = _make_video_id(TEST_BUCKET, SAMPLE_KEY)
    id3 = _make_video_id(TEST_BUCKET, f"{TEST_PREFIX}Other.mp4")
    assert id1 == id2
    assert id1 != id3


def test_video_to_dict_omits_raw_s3_keys():
    d = _video_to_dict(SAMPLE_VIDEO_ITEM, include_stream_url=False)
    assert "s3_key" not in d
    assert "s3_bucket" not in d
    assert "pdf_key" not in d
    assert d["video_id"] == SAMPLE_VIDEO_ID
    assert d["title"] == "Arc EM Model"
    assert d["video_source"] == "s3"


def test_generate_stream_url():
    assert _generate_stream_url(SAMPLE_VIDEO_ITEM) == f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream"
    assert _generate_stream_url({**SAMPLE_VIDEO_ITEM, "s3_key": ""}) is None


def test_build_content_disposition_sanitizes_injection_and_unicode():
    assert _build_content_disposition("attachment", "01_Intro.pdf") == 'attachment; filename="01_Intro.pdf"'
    # CRLF and quote injection stripped/escaped
    injected = _build_content_disposition("inline", 'evil"\r\nX-Injected: 1.pdf')
    assert "\r" not in injected
    assert "\n" not in injected
    assert injected.startswith('inline; filename="evil_X-Injected: 1.pdf"')
    # Non-ASCII uses ASCII fallback + RFC 5987 filename*
    unicode_hdr = _build_content_disposition("attachment", "курс_01.pdf")
    unicode_hdr.encode("latin-1")  # Must be latin-1 encodable for HTTP headers
    assert "filename*=UTF-8''" in unicode_hdr


def test_parse_and_cap_range_validation():
    # Missing range caps to first chunk
    assert _parse_and_cap_range(None) == f"bytes=0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}"
    # Open range caps to chunk size
    assert _parse_and_cap_range("bytes=100-") == f"bytes=100-{100 + STREAM_OPEN_RANGE_CHUNK_BYTES - 1}"
    # Small closed range preserved (case-insensitive per RFC 9110)
    assert _parse_and_cap_range("bytes=0-5") == "bytes=0-5"
    assert _parse_and_cap_range("BYTES=0-5") == "bytes=0-5"
    # Huge closed range capped
    assert _parse_and_cap_range("bytes=0-99999999") == f"bytes=0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}"
    # Suffix range capped
    assert _parse_and_cap_range("bytes=-500") == "bytes=-500"
    assert _parse_and_cap_range("bytes=-99999999") == f"bytes=-{STREAM_OPEN_RANGE_CHUNK_BYTES}"

    # Invalid / inverted / multi-range headers raise 416
    for bad in ("bytes=10-5", "bytes=-0", "bytes=0-1, 2-3", "items=0-5", "malformed"):
        with pytest.raises(HTTPException) as exc:
            _parse_and_cap_range(bad)
        assert exc.value.status_code == 416


# ──────────────────────────────────────────────
# Tests: list_folders & list_videos & Prefix Scope
# ──────────────────────────────────────────────
@patch("routes.video_hub._get_s3")
def test_list_folders_returns_top_level_s3_folders(mock_get_s3, monkeypatch):
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_PREFIX", "")
    mock_s3 = _make_s3_mock(
        contents=[],
        common_prefixes=[
            {"Prefix": "Asip-Designer-Training-2608/"},
            {"Prefix": "ASIP Designer CPH/"},
        ],
    )
    mock_get_s3.return_value = mock_s3

    data = list_folders(session=MOCK_USER_SESSION)
    assert data["total"] == 2
    assert data["folders"] == [
        {"name": "ASIP Designer CPH", "prefix": "ASIP Designer CPH/"},
        {"name": "Asip-Designer-Training-2608", "prefix": "Asip-Designer-Training-2608/"},
    ]
    mock_s3.get_paginator.return_value.paginate.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Delimiter="/",
    )


@patch("routes.video_hub._get_s3")
def test_list_folders_returns_base_prefix_when_it_contains_videos_directly(mock_get_s3):
    mock_s3 = _make_s3_mock(
        contents=[{"Key": SAMPLE_KEY}],
        common_prefixes=[],
    )
    mock_get_s3.return_value = mock_s3

    data = list_folders(session=MOCK_USER_SESSION)
    assert data["total"] == 1
    assert data["folders"] == [
        {"name": "Asip-Designer-Training-2608", "prefix": TEST_PREFIX},
    ]
    mock_s3.get_paginator.return_value.paginate.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Delimiter="/",
        Prefix=TEST_PREFIX,
    )


def test_list_folders_and_videos_return_empty_when_bucket_unset(monkeypatch):
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_BUCKET", None)
    assert list_folders(session=MOCK_USER_SESSION) == {"folders": [], "total": 0}
    assert list_videos(category=None, search=None, prefix=None, session=MOCK_USER_SESSION) == {
        "videos": [],
        "total": 0,
    }


@patch("routes.video_hub._get_s3")
def test_list_videos_discovers_s3_videos_and_sorts_naturally(mock_get_s3):
    ts = datetime(2026, 10, 11, 10, 0, tzinfo=timezone.utc)
    mock_s3 = _make_s3_mock(
        contents=[
            {"Key": f"{TEST_PREFIX}13_maseeha_test.mp4", "LastModified": ts},
            {"Key": f"{TEST_PREFIX}01_Intro.mp4", "LastModified": ts},
            {"Key": f"{TEST_PREFIX}01_Intro.pdf", "LastModified": ts},
            {"Key": f"{TEST_PREFIX}readme.txt", "LastModified": ts},
        ]
    )
    mock_get_s3.return_value = mock_s3

    data = list_videos(category=None, search=None, prefix=None, session=MOCK_USER_SESSION)
    assert data["total"] == 2
    assert [v["title"] for v in data["videos"]] == ["01 Intro", "13 maseeha test"]
    assert data["videos"][0]["pdf_name"] == "01_Intro.pdf"
    assert "s3_key" not in data["videos"][0]
    mock_s3.get_paginator.return_value.paginate.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Prefix=TEST_PREFIX,
    )


@patch("routes.video_hub._get_s3")
def test_list_videos_blocks_prefix_scope_escape_and_unknown_prefixes(mock_get_s3):
    mock_s3 = _make_s3_mock(
        contents=[],
        common_prefixes=[{"Prefix": f"{TEST_PREFIX}Module1/"}],
    )
    mock_get_s3.return_value = mock_s3

    for bad_prefix in (
        "../secret/",
        "/leading-slash/",
        "OtherFolder/",
        f"{TEST_PREFIX}../escape/",
        f"{TEST_PREFIX}UnknownRandomFolder/",
        "bad\\backslash/",
    ):
        with pytest.raises(HTTPException) as exc:
            list_videos(category=None, search=None, prefix=bad_prefix, session=MOCK_USER_SESSION)
        assert exc.value.status_code == 400

    # Cache must NOT have been polluted with invalid prefixes
    assert len(video_hub_module._s3_catalog_cache) == 0


@patch("routes.video_hub._get_s3")
def test_list_videos_filtering(mock_get_s3):
    mock_s3 = _make_s3_mock(
        contents=[
            {"Key": f"{TEST_PREFIX}ArcEMModel.mp4"},
            {"Key": f"{TEST_PREFIX}Security/KeyManagement.mp4"},
        ]
    )
    mock_get_s3.return_value = mock_s3

    data_cat = list_videos(category="Security", search=None, prefix=None, session=MOCK_USER_SESSION)
    assert data_cat["total"] == 1
    assert data_cat["videos"][0]["title"] == "Key Management"

    data_search = list_videos(category=None, search="Model", prefix=None, session=MOCK_USER_SESSION)
    assert data_search["total"] == 1
    assert data_search["videos"][0]["title"] == "Arc EM Model"


@patch("routes.video_hub._get_s3")
def test_resolve_video_by_id_scans_configured_prefix_and_preserves_cached_category(mock_get_s3):
    nested_key = f"{TEST_PREFIX}Security/KeyManagement.mp4"
    nested_id = _make_video_id(TEST_BUCKET, nested_key)
    mock_s3 = _make_s3_mock(contents=[{"Key": nested_key}])
    mock_get_s3.return_value = mock_s3

    # Miss triggers scan under TEST_PREFIX (not "")
    item = video_hub_module._resolve_video_by_id(nested_id)
    assert item is not None
    assert item["category"] == "Security"
    mock_s3.get_paginator.return_value.paginate.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Prefix=TEST_PREFIX,
    )


# ──────────────────────────────────────────────
# Tests: stream_url, stream, pdf, watch, helpers
# ──────────────────────────────────────────────
def test_iter_s3_body_chunks_closes_body():
    mock_body = MagicMock()
    mock_body.iter_chunks.return_value = [b"a", b"b"]
    assert list(_iter_s3_body_chunks(mock_body)) == [b"a", b"b"]
    mock_body.close.assert_called_once()


def test_require_video_bucket_raises_when_unconfigured(monkeypatch):
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_BUCKET", None)
    with pytest.raises(HTTPException) as exc_info:
        _require_video_bucket({})
    assert exc_info.value.status_code == 500
    assert "VIDEO_HUB_S3_BUCKET" in exc_info.value.detail


@patch("routes.video_hub._get_s3")
def test_get_stream_url_success_and_not_found(mock_get_s3):
    mock_get_s3.return_value = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])

    data = get_stream_url(SAMPLE_VIDEO_ID, session=MOCK_USER_SESSION)
    assert data["stream_url"] == f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream"
    assert data["video_id"] == SAMPLE_VIDEO_ID
    assert data["expires_in_seconds"] == 7200

    with pytest.raises(HTTPException) as exc_info:
        get_stream_url("non-existent", session=MOCK_USER_SESSION)
    assert exc_info.value.status_code == 404


def test_stream_video_blocks_direct_browser_navigation():
    with pytest.raises(HTTPException) as exc_info:
        stream_video(
            SAMPLE_VIDEO_ID,
            _make_request({"sec-fetch-dest": "document", "sec-fetch-mode": "navigate"}),
            session=MOCK_USER_SESSION,
        )
    assert exc_info.value.status_code == 403

    with pytest.raises(HTTPException) as exc_info2:
        stream_video(
            SAMPLE_VIDEO_ID,
            _make_request({"sec-fetch-mode": "navigate"}),
            session=MOCK_USER_SESSION,
        )
    assert exc_info2.value.status_code == 403


@patch("routes.video_hub._get_s3")
def test_stream_video_allows_video_element_and_overrides_spoofed_content_type(mock_get_s3):
    mock_body = MagicMock()
    mock_body.iter_chunks.return_value = [b"chunk1"]
    mock_s3 = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])
    # Simulate malicious S3 ContentType (Stored XSS attempt)
    mock_s3.get_object.return_value = {
        "Body": mock_body,
        "ContentType": "text/html",
        "ContentRange": "bytes 0-5/100",
        "ContentLength": 6,
    }
    mock_get_s3.return_value = mock_s3

    resp = stream_video(
        SAMPLE_VIDEO_ID,
        _make_request({"sec-fetch-dest": "video", "range": "bytes=0-5"}),
        session=MOCK_USER_SESSION,
    )
    assert resp.status_code == 206
    assert resp.headers["content-type"] == "video/mp4"
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["cache-control"] == "no-store, private"
    assert resp.headers["content-range"] == "bytes 0-5/100"
    mock_s3.get_object.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Key=SAMPLE_KEY,
        Range="bytes=0-5",
    )


@patch("routes.video_hub._get_s3")
def test_stream_video_caps_open_closed_and_missing_ranges(mock_get_s3):
    mock_body = MagicMock()
    mock_body.iter_chunks.return_value = [b"chunk1"]
    mock_s3 = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])
    mock_s3.get_object.return_value = {
        "Body": mock_body,
        "ContentType": "video/mp4",
        "ContentRange": f"bytes 0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}/50000000",
        "ContentLength": STREAM_OPEN_RANGE_CHUNK_BYTES,
    }
    mock_get_s3.return_value = mock_s3

    # Open-ended range
    resp = stream_video(
        SAMPLE_VIDEO_ID,
        _make_request({"sec-fetch-dest": "video", "range": "bytes=0-"}),
        session=MOCK_USER_SESSION,
    )
    assert resp.status_code == 206
    mock_s3.get_object.assert_called_with(
        Bucket=TEST_BUCKET,
        Key=SAMPLE_KEY,
        Range=f"bytes=0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}",
    )

    # Huge closed range
    resp2 = stream_video(
        SAMPLE_VIDEO_ID,
        _make_request({"sec-fetch-dest": "video", "range": "bytes=0-50000000"}),
        session=MOCK_USER_SESSION,
    )
    assert resp2.status_code == 206
    mock_s3.get_object.assert_called_with(
        Bucket=TEST_BUCKET,
        Key=SAMPLE_KEY,
        Range=f"bytes=0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}",
    )

    # Missing Range header still caps to first chunk
    resp3 = stream_video(
        SAMPLE_VIDEO_ID,
        _make_request({"sec-fetch-dest": "video"}),
        session=MOCK_USER_SESSION,
    )
    assert resp3.status_code == 206
    mock_s3.get_object.assert_called_with(
        Bucket=TEST_BUCKET,
        Key=SAMPLE_KEY,
        Range=f"bytes=0-{STREAM_OPEN_RANGE_CHUNK_BYTES - 1}",
    )


@patch("routes.video_hub._get_s3")
def test_list_videos_pairs_matching_pdf_and_streams_pdf_safely(mock_get_s3, monkeypatch):
    monkeypatch.setattr(settings, "VIDEO_HUB_S3_PREFIX", "")
    mock_body = MagicMock()
    mock_body.iter_chunks.return_value = [b"%PDF-1.4"]
    mock_s3 = _make_s3_mock(
        contents=[
            {"Key": "ASIP Designer CPH/01_Intro.mp4"},
            {"Key": "ASIP Designer CPH/01_Intro.pdf"},
        ],
        common_prefixes=[{"Prefix": "ASIP Designer CPH/"}],
    )
    mock_s3.get_object.return_value = {
        "Body": mock_body,
        "ContentType": "image/svg+xml",  # Spoofed S3 MIME must be ignored
        "ContentLength": 8,
    }
    mock_get_s3.return_value = mock_s3

    data = list_videos(category=None, search=None, prefix="ASIP Designer CPH/", session=MOCK_USER_SESSION)
    assert data["total"] == 1
    video = data["videos"][0]
    assert video["pdf_name"] == "01_Intro.pdf"
    assert video["pdf_url"] == f"/api/video-hub/videos/{video['video_id']}/pdf"

    resp = stream_video_pdf(video["video_id"], request=_make_request(), download=True, session=MOCK_USER_SESSION)
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/pdf"
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["content-disposition"] == 'attachment; filename="01_Intro.pdf"'
    mock_s3.get_object.assert_called_once_with(
        Bucket=TEST_BUCKET,
        Key="ASIP Designer CPH/01_Intro.pdf",
    )


@patch("routes.video_hub._get_s3")
def test_stream_video_pdf_redirects_large_pdf_to_presigned_url(mock_get_s3):
    mock_s3 = _make_s3_mock(
        contents=[
            {"Key": SAMPLE_KEY},
            {"Key": f"{TEST_PREFIX}ArcEMModel.pdf"},
        ]
    )
    mock_s3.head_object.return_value = {"ContentLength": PDF_PROXY_MAX_BYTES + 1024}
    mock_s3.generate_presigned_url.return_value = "https://s3.example.com/presigned.pdf?sig=abc"
    mock_get_s3.return_value = mock_s3

    resp = stream_video_pdf(SAMPLE_VIDEO_ID, request=_make_request(), download=True, session=MOCK_USER_SESSION)
    assert resp.status_code == 302
    assert resp.headers["location"] == "https://s3.example.com/presigned.pdf?sig=abc"
    assert resp.headers["x-content-type-options"] == "nosniff"
    mock_s3.get_object.assert_not_called()
    mock_s3.generate_presigned_url.assert_called_once()
    call_kwargs = mock_s3.generate_presigned_url.call_args.kwargs
    assert call_kwargs["Params"]["ResponseContentType"] == "application/pdf"


@patch("routes.video_hub._get_s3")
def test_stream_video_returns_404_and_evicts_cache_on_missing_s3_object(mock_get_s3):
    mock_s3 = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])
    mock_s3.get_object.side_effect = ClientError(
        {"Error": {"Code": "NoSuchKey", "Message": "Not found"}},
        "GetObject",
    )
    mock_get_s3.return_value = mock_s3

    with pytest.raises(HTTPException) as exc_info:
        stream_video(SAMPLE_VIDEO_ID, _make_request({"sec-fetch-dest": "video"}), session=MOCK_USER_SESSION)
    assert exc_info.value.status_code == 404
    assert SAMPLE_VIDEO_ID not in video_hub_module._video_by_id_cache


@patch("routes.video_hub._get_s3")
def test_stream_video_pdf_returns_404_when_missing_in_s3(mock_get_s3):
    mock_s3 = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])
    mock_s3.head_object.side_effect = ClientError(
        {"Error": {"Code": "404", "Message": "Not found"}},
        "HeadObject",
    )
    mock_get_s3.return_value = mock_s3

    with pytest.raises(HTTPException) as exc_info:
        stream_video_pdf(SAMPLE_VIDEO_ID, request=_make_request(), session=MOCK_USER_SESSION)
    assert exc_info.value.status_code == 404


@patch("routes.video_hub._get_s3")
def test_record_watch_event_throttling_validation_and_impersonation(mock_get_s3):
    mock_get_s3.return_value = _make_s3_mock(contents=[{"Key": SAMPLE_KEY}])

    # Invalid/malicious video_id rejected BEFORE throttling or logging
    with pytest.raises(HTTPException) as exc:
        record_watch_event("bad-id\nforged=log", body=WatchEventRequest(), session=MOCK_USER_SESSION)
    assert exc.value.status_code == 404
    assert len(video_hub_module._recent_watch_events) == 0

    # Impersonated session skips watch recording cleanly
    impersonated = {**MOCK_USER_SESSION, "isImpersonating": True}
    skipped = record_watch_event(SAMPLE_VIDEO_ID, body=WatchEventRequest(), session=impersonated)
    assert skipped["status"] == "skipped"
    assert len(video_hub_module._recent_watch_events) == 0

    body = WatchEventRequest(duration_watched_seconds=45)
    data = record_watch_event(SAMPLE_VIDEO_ID, body=body, session=MOCK_USER_SESSION)
    assert data["status"] == "recorded"
    assert "event_id" in data

    throttled = record_watch_event(SAMPLE_VIDEO_ID, body=body, session=MOCK_USER_SESSION)
    assert throttled["status"] == "throttled"


# ──────────────────────────────────────────────
# Tests: Auth, TestClient, S3 Config
# ──────────────────────────────────────────────
def test_all_video_hub_endpoints_forbidden_without_training_group():
    client = _make_test_client(MOCK_UNAUTHORIZED_SESSION)

    assert client.get("/api/video-hub/folders").status_code == 403
    assert client.get("/api/video-hub/videos").status_code == 403
    assert client.get(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream", headers={"sec-fetch-dest": "video"}).status_code == 403
    assert client.get(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/pdf").status_code == 403
    assert client.get(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream-url").status_code == 403
    assert client.post(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/watch", json={}).status_code == 403


@patch("routes.video_hub._get_s3")
def test_video_hub_endpoints_allowed_in_production_env_for_training_group_members(mock_get_s3, monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    mock_get_s3.return_value = _make_s3_mock(
        contents=[{"Key": SAMPLE_KEY}],
        common_prefixes=[{"Prefix": f"{TEST_PREFIX}Sub/"}],
    )

    client = _make_test_client(MOCK_USER_SESSION)
    assert client.get("/api/video-hub/folders").status_code == 200
    assert client.get("/api/video-hub/videos").status_code == 200
    assert client.get(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream-url").status_code == 200


@patch("routes.video_hub._get_s3")
def test_testclient_end_to_end_flows(mock_get_s3):
    mock_body = MagicMock()
    mock_body.iter_chunks.return_value = [b"video-bytes"]
    mock_s3 = _make_s3_mock(
        contents=[{"Key": SAMPLE_KEY}],
        common_prefixes=[{"Prefix": f"{TEST_PREFIX}Sub/"}],
    )
    mock_s3.get_object.return_value = {
        "Body": mock_body,
        "ContentType": "text/html",
        "ContentRange": "bytes 0-10/100",
        "ContentLength": 11,
    }
    mock_get_s3.return_value = mock_s3

    client = _make_test_client(MOCK_USER_SESSION)

    res_videos = client.get("/api/video-hub/videos")
    assert res_videos.status_code == 200
    assert res_videos.json()["total"] == 1

    res_stream = client.get(
        f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream",
        headers={"sec-fetch-dest": "video", "range": "bytes=0-10"},
    )
    assert res_stream.status_code == 206
    assert res_stream.headers["content-type"] == "video/mp4"
    assert res_stream.headers["x-content-type-options"] == "nosniff"
    assert res_stream.content == b"video-bytes"

    res_bad_range = client.get(
        f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/stream",
        headers={"sec-fetch-dest": "video", "range": "bytes=50-10"},
    )
    assert res_bad_range.status_code == 416

    res_watch = client.post(f"/api/video-hub/videos/{SAMPLE_VIDEO_ID}/watch", json={"duration_watched_seconds": 30})
    assert res_watch.status_code == 200
    assert res_watch.json()["status"] == "recorded"


def test_get_s3_configures_pool_and_timeouts(monkeypatch):
    monkeypatch.setattr(video_hub_module, "_s3_client", None)
    monkeypatch.setattr(video_hub_module, "_s3_client_region", None)
    with patch("routes.video_hub.boto3.client") as mock_boto_client:
        mock_boto_client.return_value = MagicMock()
        video_hub_module._get_s3()
        mock_boto_client.assert_called_once()
        cfg = mock_boto_client.call_args.kwargs["config"]
        assert cfg.max_pool_connections == video_hub_module.S3_MAX_POOL_CONNECTIONS
        assert cfg.connect_timeout == video_hub_module.S3_CONNECT_TIMEOUT_SECONDS
        assert cfg.read_timeout == video_hub_module.S3_READ_TIMEOUT_SECONDS


def test_all_route_handlers_are_sync_to_avoid_blocking_event_loop():
    for fn in (list_folders, list_videos, stream_video, stream_video_pdf, get_stream_url, record_watch_event):
        assert not inspect.iscoroutinefunction(fn), f"{fn.__name__} must be sync def for boto3/lock calls"


def test_video_hub_settings_have_no_hardcoded_defaults_or_dynamodb_tables(monkeypatch):
    for var in (
        "VIDEO_HUB_S3_BUCKET",
        "VIDEO_HUB_S3_PREFIX",
        "VIDEO_HUB_PRESIGN_EXPIRY",
    ):
        monkeypatch.delenv(var, raising=False)

    fresh_settings = Settings(_env_file=None)
    assert fresh_settings.VIDEO_HUB_S3_BUCKET is None
    assert fresh_settings.VIDEO_HUB_S3_PREFIX is None
    assert fresh_settings.VIDEO_HUB_PRESIGN_EXPIRY == 7200
    assert not hasattr(fresh_settings, "VIDEO_HUB_S3_REGION")
    assert not hasattr(fresh_settings, "VIDEO_HUB_VIDEOS_TABLE")
    assert not hasattr(fresh_settings, "VIDEO_HUB_WATCH_EVENTS_TABLE")


def test_only_read_and_watch_routes_exist_and_no_dynamodb_or_print():
    route_methods = {(r.path, frozenset(r.methods or ())) for r in router.routes}
    assert ("/video-hub/videos/{video_id}", frozenset({"GET"})) not in route_methods
    assert ("/video-hub/videos/{video_id}", frozenset({"PUT"})) not in route_methods
    assert ("/video-hub/videos/{video_id}", frozenset({"DELETE"})) not in route_methods
    assert ("/video-hub/videos/{video_id}/stats", frozenset({"GET"})) not in route_methods
    assert ("/video-hub/videos", frozenset({"POST"})) not in route_methods
    assert ("/video-hub/sync-s3", frozenset({"POST"})) not in route_methods

    source = (Path(__file__).resolve().parent.parent.parent / "routes" / "video_hub.py").read_text(encoding="utf-8")
    assert "dynamodb" not in source.lower()
    assert "print(" not in source
    assert "os.getenv" not in source
    assert "os.environ" not in source
