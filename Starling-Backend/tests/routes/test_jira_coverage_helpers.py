import pytest
import json
from unittest.mock import AsyncMock, MagicMock

from fastapi import HTTPException
from starlette.requests import Request

from routes.jira import (
    JIRA_ADF_MAX_CHARS,
    _build_attachment_uuid_map,
    _dedupe_starling_author_headers,
    _parse_comment_to_adf,
    _parse_comment_to_adf_with_meta,
    _parse_update_comment_request,
    _prepare_comment_adf_for_jira,
    _prepare_description_adf_for_jira,
    _resolve_description_adf_field,
    _upload_comment_attachment_map,
    _validate_adf_size_for_jira,
)


def test_parse_comment_plain_adf_and_size_validation():
    plain = _parse_comment_to_adf("hello")
    assert plain["content"][0]["content"][0]["text"] == "hello"

    adf = {
        "type": "doc",
        "content": [{"type": "media", "attrs": {"type": "external", "url": "https://example.com/image.png"}}],
    }
    assert _parse_comment_to_adf(json.dumps(adf))["content"] == []

    with pytest.raises(HTTPException) as too_large:
        _parse_comment_to_adf("x" * (JIRA_ADF_MAX_CHARS + 1))
    assert too_large.value.status_code == 413

    oversized_with_upload, parsed_as_adf = _parse_comment_to_adf_with_meta(
        "x" * (JIRA_ADF_MAX_CHARS + 1), has_file_uploads=True
    )
    assert parsed_as_adf is False
    assert oversized_with_upload["content"] == []


@pytest.mark.asyncio
async def test_comment_and_description_adf_cleaning_paths():
    jira = MagicMock()
    jira.get_media_id_from_attachment = AsyncMock(return_value=None)
    body = {
        "type": "doc",
        "content": [
            {"type": "mediaSingle", "content": [{"type": "media", "attrs": {"id": "123?width=20"}}]},
            {"type": "media", "attrs": {"id": "unresolved"}},
            {"type": "mediaGroup", "content": [{"type": "media", "attrs": {"id": "unresolved"}}]},
            {"type": "paragraph", "content": [{"type": "text", "text": "visible"}]},
        ],
    }
    cleaned = await _prepare_comment_adf_for_jira(body, jira, attachment_map={})
    assert [node["type"] for node in cleaned["content"]] == ["paragraph"]
    assert cleaned["content"][0]["content"][0]["text"] == "visible"
    jira.get_media_id_from_attachment.assert_awaited_once_with("123")

    passthrough = await _prepare_description_adf_for_jira("plain description", jira)
    assert passthrough == "plain description"
    prepared = await _prepare_description_adf_for_jira(
        {"type": "doc", "content": [{"type": "media", "attrs": {"type": "external"}}]},
        jira,
    )
    assert prepared["content"] == []
    assert await _resolve_description_adf_field("not adf", jira) == "not adf"
    assert (await _resolve_description_adf_field({"type": "doc", "content": []}, jira))["type"] == "doc"


def test_author_header_deduplication_and_adf_size_fallbacks():
    header = {"type": "paragraph", "content": [{"type": "text", "text": "Alice commented:"}]}
    body = {"type": "doc", "content": [header, {"type": "paragraph"}, header.copy()]}
    deduped = _dedupe_starling_author_headers(body)
    assert len(deduped["content"]) == 2
    assert _dedupe_starling_author_headers("not a document") == "not a document"

    stripped = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [
            {"type": "text", "text": "data:image/png;base64," + ("A" * JIRA_ADF_MAX_CHARS)}
        ]}],
    }
    _validate_adf_size_for_jira(stripped, allow_file_uploads=True)
    assert stripped["content"] == [{"type": "paragraph", "content": []}]

    still_oversized = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "x" * JIRA_ADF_MAX_CHARS}]}],
    }
    _validate_adf_size_for_jira(still_oversized, allow_file_uploads=True)
    assert still_oversized == {"type": "doc", "version": 1, "content": []}


@pytest.mark.asyncio
async def test_build_attachment_uuid_map_filters_and_resolves():
    jira = MagicMock()
    jira._make_request = AsyncMock(return_value={
        "fields": {
            "attachment": [
                {"id": "10", "filename": "existing.png", "mediaId": "UUID-10"},
                {"id": "11", "filename": "requested.png"},
                {"id": "12", "filename": "unrequested.png"},
            ]
        }
    })
    jira.get_media_id_from_attachment = AsyncMock(return_value="UUID-11")

    mapping = await _build_attachment_uuid_map(jira, "PROJ-1", required_ids={"11"})
    assert mapping["10"] == "uuid-10"
    assert mapping["existing.png"] == "uuid-10"
    assert mapping["11"] == "uuid-11"
    assert mapping["requested.png"] == "uuid-11"
    jira.get_media_id_from_attachment.assert_awaited_once_with("11")


@pytest.mark.asyncio
async def test_build_attachment_uuid_map_request_failure_propagates():
    jira = MagicMock()
    jira._make_request = AsyncMock(side_effect=RuntimeError("Jira unavailable"))
    with pytest.raises(RuntimeError, match="Jira unavailable"):
        await _build_attachment_uuid_map(jira, "PROJ-1")


def _request_with_body(content_type: str, body: bytes) -> Request:
    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(
        {
            "type": "http",
            "method": "PUT",
            "path": "/",
            "query_string": b"",
            "headers": [(b"content-type", content_type.encode())],
            "server": ("testserver", 80),
            "client": ("testclient", 50000),
            "scheme": "http",
            "http_version": "1.1",
        },
        receive,
    )


@pytest.mark.asyncio
async def test_parse_update_comment_request_json_and_multipart_variants():
    json_request = _request_with_body(
        "application/json",
        json.dumps({
            "comment": "Edited",
            "keptAttachmentIds": [1, None, "2"],
            "deletedAttachmentIds": '"old-id"',
        }).encode(),
    )
    parsed = await _parse_update_comment_request(json_request)
    assert parsed == ("Edited", [], ["1", "2"], ["old-id"])

    malformed_values = _request_with_body(
        "application/json",
        b'{"comment": "Edited", "keptAttachmentIds": "not-json", "deleted_attachment_ids": "not-json"}',
    )
    assert await _parse_update_comment_request(malformed_values) == ("Edited", [], [], [])

    non_object = _request_with_body("application/json", b"[]")
    assert await _parse_update_comment_request(non_object) == (None, [], [], [])

    invalid_json = _request_with_body("application/json", b"{")
    with pytest.raises(HTTPException) as invalid:
        await _parse_update_comment_request(invalid_json)
    assert invalid.value.status_code == 400

    boundary = "coverage-boundary"
    multipart_body = (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"comment\"\r\n\r\nEdit form\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"keptAttachmentIds\"\r\n\r\n[\"keep-1\"]\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"deletedAttachmentIds\"\r\n\r\n[\"delete-1\"]\r\n"
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"new.txt\"\r\n"
        "Content-Type: text/plain\r\n\r\ncontent\r\n"
        f"--{boundary}--\r\n"
    ).encode()
    multipart = _request_with_body(f"multipart/form-data; boundary={boundary}", multipart_body)
    parsed_multipart = await _parse_update_comment_request(multipart)
    assert parsed_multipart[0] == "Edit form"
    assert parsed_multipart[2:] == (["keep-1"], ["delete-1"])
    assert [upload.filename for upload in parsed_multipart[1]] == ["new.txt"]


@pytest.mark.asyncio
async def test_upload_comment_attachment_map_handles_missing_media_and_upload_errors():
    jira = MagicMock()
    assert await _upload_comment_attachment_map(jira, "PROJ-1", []) == {}
    jira.upload_attachments_streamed = AsyncMock(return_value={
        "success": True,
        "data": [
            {"id": 10, "filename": "Report.PDF"},
            {"id": 11, "filename": "unresolved.txt"},
            {"id": 12},
        ],
    })
    jira.get_media_id_from_attachment = AsyncMock(side_effect=[
        "ABCDEF00-0000-0000-0000-000000000001",
        None,
        "ABCDEF00-0000-0000-0000-000000000002",
    ])

    mapping = await _upload_comment_attachment_map(jira, "PROJ-1", [{"filename": "x"}])
    assert mapping["10"] == "abcdef00-0000-0000-0000-000000000001"
    assert mapping["Report.PDF"] == mapping["report.pdf"]
    assert "unresolved.txt" not in mapping
    assert mapping["12"] == "abcdef00-0000-0000-0000-000000000002"

    jira.upload_attachments_streamed = AsyncMock(return_value={
        "success": False,
        "status_code": 413,
    })
    with pytest.raises(HTTPException) as failed:
        await _upload_comment_attachment_map(jira, "PROJ-1", [{"filename": "large.zip"}])
    assert failed.value.status_code == 413
