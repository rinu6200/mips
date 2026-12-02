import pytest
from unittest.mock import MagicMock, AsyncMock, patch
from fastapi.testclient import TestClient
from application import app
from config.constants import ATTACHMENT_VIEWED, ATTACHMENT_DOWNLOADED, ATTACHMENTS_DOWNLOADED_ALL, ACCOUNT_TYPE_AGENT
from routes.attachments import (
    parse_attachment_id,
    _strip_s3_marker_from_body,
    _strip_media_node_from_body,
    _extract_object_key,
    _is_gtc_object_key,
    _s3_prop_item_object_key,
    clear_ticket_access_cache,
)
from routes.jira import (
    clear_consumed_download_tickets,
    clear_ticket_attachments_cache,
)

client = TestClient(app)

@pytest.fixture(autouse=True)
def reset_ticket_access_cache():
    clear_ticket_access_cache()
    clear_consumed_download_tickets()
    clear_ticket_attachments_cache()
    yield
    clear_ticket_access_cache()
    clear_consumed_download_tickets()
    clear_ticket_attachments_cache()

MOCK_AGENT_SESSION = {
    "email": "agent@mips.com",
    "displayName": "Agent User",
    "name": "Agent User",
    "groups": ["site-support-core"],
    "accountType": "atlassian",
}

MOCK_CUSTOMER_SESSION = {
    "email": "customer@customer.com",
    "displayName": "Customer User",
    "name": "Customer User",
    "groups": ["customer-group"],
    "accountType": "customer",
}


# ============================================================================
# Pure Helper Function Unit Tests
# ============================================================================

def test_parse_attachment_id():
    assert parse_attachment_id("s3-prop-file.txt") == {"kind": "s3_prop"}
    assert parse_attachment_id("gtc-file.txt") == {"kind": "s3_prop"}
    assert parse_attachment_id("s3-1002-uuid") == {"kind": "s3_comment", "comment_id": "1002"}
    assert parse_attachment_id("s3-invalid") == {"kind": "invalid"}
    assert parse_attachment_id("10052") == {"kind": "jira"}


def test_strip_s3_marker_from_body_string():
    raw = "Here is file: [[S3_ATTACHMENT|data.csv|https://download.com]] thanks!"
    new_body, found = _strip_s3_marker_from_body(raw, "data.csv")
    assert found is True
    assert "data.csv" not in new_body
    assert "thanks!" in new_body

    # Marker absent
    new_body_absent, found_absent = _strip_s3_marker_from_body("Simple text", "data.csv")
    assert found_absent is False
    assert new_body_absent == "Simple text"


def test_strip_s3_marker_from_body_adf():
    adf = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "prefix "},
                    {"type": "text", "text": "[[S3_ATTACHMENT|data.csv|http://s3]]"},
                ],
            }
        ],
    }
    new_body, found = _strip_s3_marker_from_body(adf, "data.csv")
    assert found is True
    assert len(new_body["content"][0]["content"]) == 1
    assert new_body["content"][0]["content"][0]["text"] == "prefix"

    # Non doc
    res, f = _strip_s3_marker_from_body(12345, "data.csv")
    assert f is False

    # Empty paragraph fallback
    adf_all_removed = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "[[S3_ATTACHMENT|data.csv|http://s3]]"},
                ],
            }
        ],
    }
    new_body_empty, _ = _strip_s3_marker_from_body(adf_all_removed, "data.csv")
    assert len(new_body_empty["content"]) == 1


def test_strip_media_node_from_body():
    non_doc, found = _strip_media_node_from_body("hello", "m-123")
    assert found is False

    adf = {
        "type": "doc",
        "content": [
            {
                "type": "mediaSingle",
                "content": [
                    {"type": "media", "attrs": {"id": "m-123"}}
                ],
            },
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "keep me"}],
            },
        ],
    }
    new_adf, found = _strip_media_node_from_body(adf, "m-123")
    assert found is True
    assert len(new_adf["content"]) == 1
    assert new_adf["content"][0]["type"] == "paragraph"


def test_object_key_helpers():
    assert _extract_object_key("https://starling/api/jira/attachments/s3/download?objectKey=PROJ-1/uuid/file.txt") == "PROJ-1/uuid/file.txt"
    assert _extract_object_key("PROJ-1/uuid/file.txt") is None
    assert _extract_object_key(None) is None

    assert _is_gtc_object_key("PROJ-1/gtc/uuid/file.txt") is True
    assert _is_gtc_object_key("temp/gtc/uuid/file.txt") is True
    assert _is_gtc_object_key("PROJ-1/uuid/file.txt") is False
    assert _is_gtc_object_key(None) is False

    assert _s3_prop_item_object_key({"objectKey": "PROJ-1/uuid/test.txt"}) == "PROJ-1/uuid/test.txt"
    assert _s3_prop_item_object_key({"url": "https://starling/api/jira/attachments/s3/download?objectKey=PROJ-1/uuid/old.txt"}) == "PROJ-1/uuid/old.txt"


# ============================================================================
# POST /api/jira/attachments/log-event & PATCH /api/jira/attachments/log-event
# ============================================================================

def test_log_attachment_event_unauthorized():
    res = client.post("/api/jira/attachments/log-event", json={"ticket_id": "T-1", "event": ATTACHMENT_VIEWED, "filename": "f.txt"})
    assert res.status_code == 401


def test_log_attachment_event_success_standard_and_gtc():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.log", new_callable=AsyncMock) as mock_log:
        
        mock_jira = MagicMock()
        mock_jira.get_issue_property = AsyncMock(return_value={"value": [{"name": "confidential.pdf", "isGtc": True}]})
        mock_get_jira.return_value = mock_jira

        mock_log.return_value = {"activity_id": "act-1", "timestamp": "2026-11-04T12:00:00Z"}

        # 1. Standard event
        res = client.post(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "T-1", "event": ATTACHMENT_VIEWED, "filename": "normal.pdf"},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["activity_id"] == "act-1"

        # 2. GTC event via property match
        res_gtc = client.post(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "T-1", "event": ATTACHMENT_DOWNLOADED, "filename": "confidential.pdf"},
            cookies={"user_session": "val"},
        )
        assert res_gtc.status_code == 200

        # 3. GTC event explicit flag
        res_gtc_flag = client.post(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "T-1", "event": ATTACHMENTS_DOWNLOADED_ALL, "filename": "all.zip", "is_gtc": True},
            cookies={"user_session": "val"},
        )
        assert res_gtc_flag.status_code == 200


def test_update_attachment_log_event():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("services.activity_logger.ActivityLogger") as mock_logger_cls:
        
        mock_inst = MagicMock()
        mock_inst.table.update_item.return_value = {}
        mock_logger_cls.return_value = mock_inst

        res = client.patch(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "T-1", "original_timestamp": "2026-11-04T10:00:00Z"},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["updated"] is True


# ============================================================================
# Multipart Upload: Initiate, Presigned-URL, Complete
# ============================================================================

def test_initiate_multipart_upload():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments._is_gtc_user", return_value=True), \
         patch("routes.attachments.s3_client") as mock_s3:
        
        # Disallowed file type
        mock_s3.is_allowed_file.return_value = False
        res_bad = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "bad.exe", "contentType": "application/x-msdownload", "fileSize": 100, "ticketKey": "PROJ-1"},
            cookies={"user_session": "val"},
        )
        assert res_bad.status_code == 400

        # Allowed file type, with ticketKey and is_gtc
        mock_s3.is_allowed_file.return_value = True
        mock_s3.initiate_multipart_upload.return_value = "upload-123"

        res_gtc = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "doc.pdf", "contentType": "application/pdf", "fileSize": 100, "ticketKey": "PROJ-10", "is_gtc": True},
            cookies={"user_session": "val"},
        )
        assert res_gtc.status_code == 200
        data = res_gtc.json()
        assert data["uploadId"] == "upload-123"
        assert "/gtc/" in data["objectKey"]

        # Filename sanitization (L4): strips path traversal components
        res_trav = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "../../OTHER-99/report.pdf", "contentType": "application/pdf", "fileSize": 100, "ticketKey": "PROJ-10"},
            cookies={"user_session": "val"},
        )
        assert res_trav.status_code == 200
        assert res_trav.json()["objectKey"].endswith("/report.pdf")
        assert ".." not in res_trav.json()["objectKey"]

        # Invalid dot-only filename -> 400
        res_dot = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "..", "contentType": "application/pdf", "fileSize": 100, "ticketKey": "PROJ-10"},
            cookies={"user_session": "val"},
        )
        assert res_dot.status_code == 400

    # Non-GTC user attempting is_gtc=True upload -> 403 (L3)
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments._is_gtc_user", return_value=False):
        res_gtc_denied = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "doc.pdf", "contentType": "application/pdf", "fileSize": 100, "ticketKey": "PROJ-10", "is_gtc": True},
            cookies={"user_session": "val"},
        )
        assert res_gtc_denied.status_code == 403

        # Missing ticketKey -> 422 (ticketKey is mandatory, temp uploads disallowed)
        res_missing = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "temp.pdf", "contentType": "application/pdf", "fileSize": 100},
            cookies={"user_session": "val"},
        )
        assert res_missing.status_code == 422


def test_multipart_log_error():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.logger.error") as mock_log_err:
        res = client.post(
            "/api/jira/attachments/multipart/log-error",
            json={
                "ticketKey": "PROJ-10",
                "filename": "model.onnx",
                "error": "net::ERR_NETWORK_IO_SUSPENDED",
                "phase": "chunk_upload",
                "partNumber": 2,
            },
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json() == {"success": True}
        mock_log_err.assert_called_once()
        assert "[S3 CLIENT ERROR]" in mock_log_err.call_args[0][0]
        assert "PROJ-10" in mock_log_err.call_args[0][0]
        assert "model.onnx" in mock_log_err.call_args[0][0]

    with patch("routes.attachments.get_user_session_data", return_value=None):
        res_anon = client.post(
            "/api/jira/attachments/multipart/log-error",
            json={
                "ticketKey": "PROJ-10",
                "filename": "model.onnx",
                "error": "Failed to fetch",
            },
        )
        assert res_anon.status_code == 401

    # CRLF injection test
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.logger.error") as mock_log_err:
        res_inject = client.post(
            "/api/jira/attachments/multipart/log-error",
            json={
                "ticketKey": "PROJ-10\nFAKE LOG LINE",
                "filename": "model.onnx\r\nANOTHER FAKE LINE",
                "error": "Error message\nwith newlines",
                "phase": "chunk_upload\n",
            },
            cookies={"user_session": "val"},
        )
        assert res_inject.status_code == 200
        logged_str = mock_log_err.call_args[0][0]
        assert "\n" not in logged_str
        assert "\r" not in logged_str


def test_multipart_presigned_url():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client") as mock_s3:
        
        mock_s3.generate_presigned_part_url.return_value = "https://s3.amazonaws.com/part-1"
        res = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "PROJ-1/uuid/file.txt", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["url"] == "https://s3.amazonaws.com/part-1"

        # Malformed objectKey in presigned-url -> 400 (L2)
        res_malformed = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "single_segment", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res_malformed.status_code == 400

        # Non-GTC user requesting presigned-url for GTC key -> 403 (L3)
        with patch("routes.attachments._is_gtc_user", return_value=False):
            res_gtc_part = client.post(
                "/api/jira/attachments/multipart/presigned-url",
                json={"objectKey": "PROJ-1/gtc/uuid/file.txt", "uploadId": "up-1", "partNumber": 1},
                cookies={"user_session": "val"},
            )
            assert res_gtc_part.status_code == 403


def test_complete_multipart_upload():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments._is_gtc_user", return_value=True), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("routes.attachments.s3_client") as mock_s3, \
         patch("services.activity_logger.ActivityLogger.log", new_callable=AsyncMock):
        
        mock_s3.complete_multipart_upload.return_value = True
        mock_jira = MagicMock()
        mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "comm-1"})
        mock_jira.get_issue_property = AsyncMock(return_value={"success": True, "value": []})
        mock_jira.add_issue_property = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = mock_jira

        # 1. Normal comment attachment
        res = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "objectKey": "PROJ-10/uuid/test.txt",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "ticketKey": "PROJ-10",
                "filename": "test.txt",
            },
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["success"] is True

        # 2. GTC or attachments tab (updates hidden property)
        res_gtc = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "objectKey": "PROJ-10/gtc/uuid/secret.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "ticketKey": "PROJ-10",
                "filename": "secret.pdf",
                "is_gtc": True,
            },
            cookies={"user_session": "val"},
        )
        assert res_gtc.status_code == 200
        assert res_gtc.json()["success"] is True

        # 3. Mismatched ticketKey vs objectKey prefix -> 400 (L1)
        res_mismatch = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "objectKey": "OTHER-99/uuid/secret.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "ticketKey": "PROJ-10",
                "filename": "secret.pdf",
            },
            cookies={"user_session": "val"},
        )
        assert res_mismatch.status_code == 400

        # 4. Non-GTC user completing GTC upload -> 403 (L3)
        with patch("routes.attachments._is_gtc_user", return_value=False):
            res_gtc_forbidden = client.post(
                "/api/jira/attachments/multipart/complete",
                json={
                    "objectKey": "PROJ-10/gtc/uuid/secret.pdf",
                    "uploadId": "up-1",
                    "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                    "ticketKey": "PROJ-10",
                    "filename": "secret.pdf",
                    "is_gtc": True,
                },
                cookies={"user_session": "val"},
            )
            assert res_gtc_forbidden.status_code == 403


# ============================================================================
# S3 Download Endpoint
# ============================================================================

def test_s3_download():
    # Unauthorized redirect to login
    with patch("routes.attachments.get_user_session_data", return_value=None):
        res_unauth = client.get("/api/jira/attachments/s3/download?objectKey=PROJ-10/f.txt", follow_redirects=False)
        assert res_unauth.status_code == 307
        assert "/login" in res_unauth.headers["location"]

    # Malformed objectKey without ticket prefix -> 400
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION):
        res_bad_key = client.get("/api/jira/attachments/s3/download?objectKey=invalid_no_slash_key.zip", cookies={"user_session": "val"})
        assert res_bad_key.status_code == 400

    # Authorized: redirect to fresh presigned url
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client") as mock_s3:
        mock_s3.generate_download_url.return_value = "https://s3.amazonaws.com/download-link"

        res_redirect = client.get(
            "/api/jira/attachments/s3/download?objectKey=PROJ-10/f.txt&redirect=true",
            cookies={"user_session": "val"},
            follow_redirects=False,
        )
        assert res_redirect.status_code == 307
        assert res_redirect.headers["location"] == "https://s3.amazonaws.com/download-link"

        # redirect=false returns JSON
        res_json = client.get(
            "/api/jira/attachments/s3/download?objectKey=PROJ-10/f.txt&redirect=false",
            cookies={"user_session": "val"},
        )
        assert res_json.status_code == 200
        assert res_json.json()["url"] == "https://s3.amazonaws.com/download-link"


# ============================================================================
# DELETE /api/jira/attachments/{attachment_id}
# ============================================================================

def test_delete_attachment_customer_denied():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": "customer"})
        mock_get_jira.return_value = mock_jira

        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403


def test_delete_attachment_rejects_missing_session_email_client_and_id():
    endpoint = "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf"
    with patch("routes.attachments.get_user_session_data", return_value=None):
        assert client.delete(endpoint, cookies={"user_session": "val"}).status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value={}):
        assert client.delete(endpoint, cookies={"user_session": "val"}).status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client", return_value=None):
        assert client.delete(endpoint, cookies={"user_session": "val"}).status_code == 500

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira:
        jira = MagicMock()
        jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = jira
        invalid_id = client.delete(
            "/api/jira/attachments/s3-invalid?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
    assert invalid_id.status_code == 403
    assert invalid_id.json()["detail"] == "Invalid attachment ID format"


def test_delete_attachment_agent_success():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act, \
         patch("routes.attachments._log_attachment_deletion", new_callable=AsyncMock):
        
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_jira.delete_attachment = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = mock_jira

        # Activity log showing user uploaded file via attachments_tab
        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [
                    {
                        "field": "file",
                        "filename": "file.pdf",
                        "source": "attachments_tab",
                    }
                ],
            }
        ]

        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=file.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["success"] is True


def test_delete_attachment_s3_prop_success():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("routes.attachments.s3_client") as mock_s3, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act, \
         patch("routes.attachments._log_attachment_deletion", new_callable=AsyncMock):
        
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_jira.get_issue_property = AsyncMock(return_value={
            "success": True,
            "value": [{"name": "file.pdf", "objectKey": "PROJ-1/uuid/file.pdf"}]
        })
        mock_jira.add_issue_property = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = mock_jira
        mock_s3.delete_file.return_value = True

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [
                    {
                        "field": "file",
                        "filename": "file.pdf",
                        "source": "attachments_tab",
                    }
                ],
            }
        ]

        res = client.delete(
            "/api/jira/attachments/s3-prop-123?ticket_key=PROJ-1&filename=file.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["success"] is True


@pytest.mark.asyncio
async def test_delete_s3_comment_reference_branches():
    from routes.attachments import _delete_s3_comment_reference
    from fastapi import HTTPException

    mock_jira = MagicMock()

    # 1. 404 comment not found
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 404})
    res_404 = await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert res_404["success"] is True

    # 2. 401 unauth
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 401})
    with pytest.raises(HTTPException) as exc_401:
        await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert exc_401.value.status_code == 401

    # 3. 403 forbidden
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as exc_403:
        await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert exc_403.value.status_code == 403

    # 4. 502 Jira error
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Jira down"})
    with pytest.raises(HTTPException) as exc_502:
        await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert exc_502.value.status_code == 502

    # 5. Marker not found in body
    mock_jira.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {"body": "Plain comment without marker"}
    })
    res_nomark = await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert res_nomark["success"] is True

    # 6. Marker found, update success
    mock_jira.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {"body": "Here [[S3_ATTACHMENT|f.txt|http://s3]]"}
    })
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": True})
    res_ok = await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert res_ok["success"] is True

    # 7. Marker found, update fails 403
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as exc_up403:
        await _delete_s3_comment_reference(mock_jira, "T-1", "c-1", "f.txt")
    assert exc_up403.value.status_code == 403


@pytest.mark.asyncio
async def test_delete_comment_referenced_jira_attachment_branches():
    from routes.attachments import _delete_comment_referenced_jira_attachment
    from fastapi import HTTPException

    mock_jira = MagicMock()

    # 1. Ticket not found -> 404
    mock_jira.get_ticket_full_details = AsyncMock(return_value=None)
    with pytest.raises(HTTPException) as exc:
        await _delete_comment_referenced_jira_attachment(mock_jira, "T-1", "att-1", "media-1")
    assert exc.value.status_code == 404

    # 2. Comment matches media, stripped and deleted
    ticket_data = {
        "description": {"type": "doc", "content": []},
        "comments": [
            {
                "id": "c-100",
                "body": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "mediaSingle",
                            "content": [{"type": "media", "attrs": {"id": "media-1"}}],
                        }
                    ],
                },
            }
        ],
    }
    mock_jira.get_ticket_full_details = AsyncMock(return_value=ticket_data)
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": True})
    mock_jira.delete_attachment = AsyncMock(return_value={"success": True})

    res = await _delete_comment_referenced_jira_attachment(mock_jira, "T-1", "att-1", "media-1")
    assert res["success"] is True


def test_delete_attachment_validation_branches():
    # 1. Uploader cannot be verified -> 403
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket", return_value=[]):
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403
        assert "uploader cannot be verified" in res.json()["detail"]

    # 2. Uploader is another user -> 403
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "another_agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "attachments_tab"}],
            }
        ]
        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403
        assert "personally uploaded" in res.json()["detail"]

    # 3. Uploaded during creation -> 403
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "CREATED_TICKET",
                "email": "agent@mips.com",
                "metadata": [{"summary": "Uploaded doc.pdf during creation"}],
            }
        ]
        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403
        assert "while creating a ticket cannot be deleted" in res.json()["detail"]


# ============================================================================
# Additional Comprehensive Tests for 100% Coverage of routes/attachments.py
# ============================================================================

def test_strip_media_node_from_body_branches():
    # Non-dict node in content + matching direct media node + mediaSingle with matching child
    body = {
        "type": "doc",
        "content": [
            "non-dict-string",
            {"type": "media", "attrs": {"id": "target-media"}},
            {
                "type": "mediaSingle",
                "content": [{"type": "media", "attrs": {"id": "target-media"}}]
            },
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Keep me"}]
            }
        ]
    }
    cleaned, found = _strip_media_node_from_body(body, "TARGET-MEDIA")
    assert found is True
    assert len(cleaned["content"]) == 2  # string and paragraph remain

    # Case where everything is cleaned out -> creates empty paragraph
    empty_body = {
        "type": "doc",
        "content": [{"type": "media", "attrs": {"id": "target-media"}}]
    }
    cleaned_empty, found_empty = _strip_media_node_from_body(empty_body, "target-media")
    assert found_empty is True
    assert cleaned_empty["content"] == [{"type": "paragraph", "content": []}]


@pytest.mark.asyncio
async def test_delete_s3_comment_reference_branches():
    from routes.attachments import _delete_s3_comment_reference
    from fastapi import HTTPException

    mock_jira = MagicMock()
    
    # 401 error looking up comment
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 401})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 401

    # 403 error looking up comment
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 403

    # 502 error looking up comment
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Jira err"})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 502

    # Update errors: 401, 403, 502
    mock_jira.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {"body": "Here is [[S3_ATTACHMENT|file.txt|https://s3]]"}
    })
    
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 401})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 401

    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 403

    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Fail"})
    with pytest.raises(HTTPException) as exc:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.txt")
    assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_delete_comment_referenced_jira_attachment_branches():
    from routes.attachments import _delete_comment_referenced_jira_attachment
    from fastapi import HTTPException

    mock_jira = MagicMock()
    # Ticket not found
    mock_jira.get_ticket_full_details = AsyncMock(return_value=None)
    with pytest.raises(HTTPException) as exc:
        await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
    assert exc.value.status_code == 404

    # Comment update fails: 401, 403, 502
    doc_body = {
        "type": "doc",
        "content": [{"type": "media", "attrs": {"id": "media-1"}}]
    }
    details = {
        "comments": [{"id": "c-1", "body": doc_body, "isInternal": False}],
        "description": {}
    }
    mock_jira.get_ticket_full_details = AsyncMock(return_value=details)
    with patch("routes.attachments._collect_media_attrs_by_id", return_value={"media-1"}):
        mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 401})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 401

        mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 403})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 403

        mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 502

    # Still referenced in another comment or description
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": True})
    refreshed_details = {
        "comments": [{"id": "c-2", "body": doc_body}],
        "description": {}
    }
    mock_jira.get_ticket_full_details = AsyncMock(side_effect=[details, refreshed_details])
    with patch("routes.attachments._collect_media_attrs_by_id", side_effect=[{"media-1"}, set(), {"media-1"}]):
        res = await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert "file kept" in res["message"]

    # Delete attachment error branches: 401, 403, 502
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"comments": [], "description": {}})
    with patch("routes.attachments._collect_media_attrs_by_id", return_value=set()):
        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 401})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 401

        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 403})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 403

        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
        with pytest.raises(HTTPException) as exc:
            await _delete_comment_referenced_jira_attachment(mock_jira, "PROJ-1", "att-1", "media-1")
        assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_log_attachment_deletion_and_event_errors():
    from routes.attachments import _log_attachment_deletion

    # _log_attachment_deletion swallows exception
    with patch("services.activity_logger.ActivityLogger.log", side_effect=RuntimeError("DB fail")):
        # Should not raise
        await _log_attachment_deletion("PROJ-1", {"displayName": "User"}, "file.txt", is_gtc=True)

    # log_attachment_event error branch
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("services.activity_logger.ActivityLogger.log", side_effect=RuntimeError("Fail")):
        res = client.post(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "PROJ-1", "event": ATTACHMENT_VIEWED, "filename": "doc.pdf"},
            cookies={"user_session": "val"}
        )
        assert res.status_code == 500

    # update_attachment_log_event unauthorized & error
    res_unauth = client.patch(
        "/api/jira/attachments/log-event",
        json={"ticket_id": "PROJ-1", "original_timestamp": "2026-01-01T00:00:00Z"}
    )
    assert res_unauth.status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("services.activity_logger.ActivityLogger") as mock_logger_cls:
        mock_inst = MagicMock()
        mock_inst.table.update_item.side_effect = RuntimeError("DB fail")
        mock_logger_cls.return_value = mock_inst
        res_err = client.patch(
            "/api/jira/attachments/log-event",
            json={"ticket_id": "PROJ-1", "original_timestamp": "2026-01-01T00:00:00Z"},
            cookies={"user_session": "val"}
        )
        assert res_err.status_code == 500


def test_multipart_upload_branches():
    # 1. Initiate upload: unauthorized, GTC paths, S3 fail, Exception
    res = client.post("/api/jira/attachments/multipart/initiate", json={"filename": "a.txt", "contentType": "text/plain", "ticketKey": "P-1"})
    assert res.status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments._is_gtc_user", return_value=True), \
         patch("routes.attachments.s3_client") as mock_s3:
        mock_s3.is_allowed_file.return_value = True
        mock_s3.initiate_multipart_upload.return_value = "up-123"

        # GTC with ticketKey
        r1 = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "a.txt", "contentType": "text/plain", "ticketKey": "P-1", "is_gtc": True},
            cookies={"user_session": "val"}
        )
        assert r1.status_code == 200
        assert "P-1/gtc/" in r1.json()["objectKey"]

        # GTC without ticketKey -> 422 (ticketKey mandatory)
        r2 = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "a.txt", "contentType": "text/plain", "is_gtc": True},
            cookies={"user_session": "val"}
        )
        assert r2.status_code == 422

        # Non-GTC without ticketKey -> 422 (ticketKey mandatory)
        r3 = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "a.txt", "contentType": "text/plain", "is_gtc": False},
            cookies={"user_session": "val"}
        )
        assert r3.status_code == 422

        # S3 returns None
        mock_s3.initiate_multipart_upload.return_value = None
        r4 = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "a.txt", "contentType": "text/plain", "ticketKey": "P-1"},
            cookies={"user_session": "val"}
        )
        assert r4.status_code == 500

        # General Exception
        mock_s3.initiate_multipart_upload.side_effect = RuntimeError("Crash")
        r5 = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={"filename": "a.txt", "contentType": "text/plain", "ticketKey": "P-1"},
            cookies={"user_session": "val"}
        )
        assert r5.status_code == 500

    # 2. Presigned URL branches
    res = client.post(
        "/api/jira/attachments/multipart/presigned-url",
        json={"objectKey": "k", "uploadId": "u", "partNumber": 1}
    )
    assert res.status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client") as mock_s3:
        mock_s3.generate_presigned_part_url.return_value = None
        res_none = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "P-1/k.txt", "uploadId": "u", "partNumber": 1},
            cookies={"user_session": "val"}
        )
        assert res_none.status_code == 500

        mock_s3.generate_presigned_part_url.side_effect = RuntimeError("Crash")
        res_err = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "P-1/k.txt", "uploadId": "u", "partNumber": 1},
            cookies={"user_session": "val"}
        )
        assert res_err.status_code == 500

    # 3. Download S3 attachment branches
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client") as mock_s3:
        mock_s3.generate_download_url.return_value = None
        res_d_none = client.get("/api/jira/attachments/s3/download?objectKey=P-1/k.txt&redirect=false", cookies={"user_session": "val"})
        assert res_d_none.status_code == 500

        mock_s3.generate_download_url.side_effect = RuntimeError("Crash")
        res_d_err = client.get("/api/jira/attachments/s3/download?objectKey=P-1/k.txt&redirect=false", cookies={"user_session": "val"})
        assert res_d_err.status_code == 500

    # 4. Complete multipart upload branches
    res = client.post(
        "/api/jira/attachments/multipart/complete",
        json={"ticketKey": "P-1", "objectKey": "k", "uploadId": "u", "parts": [], "filename": "f.txt"}
    )
    assert res.status_code == 401

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client") as mock_s3, \
         patch("routes.attachments.get_jira_client") as mock_get_jira:
        mock_s3.complete_multipart_upload.return_value = False
        res_fail = client.post(
            "/api/jira/attachments/multipart/complete",
            json={"ticketKey": "P-1", "objectKey": "P-1/k.txt", "uploadId": "u", "parts": [], "filename": "f.txt"},
            cookies={"user_session": "val"}
        )
        assert res_fail.status_code == 500

        # Success with inner comment & prop error branches handled gracefully
        mock_s3.complete_multipart_upload.return_value = True
        mock_jira = MagicMock()
        mock_jira.add_jsm_comment = AsyncMock(side_effect=RuntimeError("Comment error"))
        mock_jira.get_issue_property = AsyncMock(side_effect=RuntimeError("Property error"))
        mock_jira.add_issue_property = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = mock_jira

        with patch("services.activity_logger.ActivityLogger.log", side_effect=RuntimeError("Log error")):
            res_succ = client.post(
                "/api/jira/attachments/multipart/complete",
                json={
                    "ticketKey": "P-1",
                    "objectKey": "P-1/k.txt",
                    "uploadId": "u",
                    "parts": [{"PartNumber": 1, "ETag": "e1"}],
                    "filename": "f.txt",
                    "is_attachments_tab": True
                },
                cookies={"user_session": "val"}
            )
            assert res_succ.status_code == 200

        # Outer exception
        mock_s3.complete_multipart_upload.side_effect = RuntimeError("Fatal S3 error")
        res_fatal = client.post(
            "/api/jira/attachments/multipart/complete",
            json={"ticketKey": "P-1", "objectKey": "P-1/k.txt", "uploadId": "u", "parts": [], "filename": "f.txt"},
            cookies={"user_session": "val"}
        )
        assert res_fatal.status_code == 500

        # Non-GTC user attempting to download GTC attachment -> 403 (L3)
        with patch("routes.attachments._is_gtc_user", return_value=False):
            res_gtc_dl = client.get(
                "/api/jira/attachments/s3/download?objectKey=P-1/gtc/uuid/secret.pdf&redirect=false",
                cookies={"user_session": "val"}
            )
            assert res_gtc_dl.status_code == 403


def test_delete_attachment_discovery_and_enclosure_branches():
    # 1. Attachment enclosed in comment wiki markup -> 403
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_jira.get_ticket_full_details = AsyncMock(return_value={
            "attachments": [{"id": "10001", "mediaId": "med-1"}],
            "description": {},
            "comments": [{"body": "See !doc.pdf! for info"}]
        })
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "standalone"}],
            }
        ]
        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403
        assert "enclosed with the Description or Comments" in res.json()["detail"]

    # 2. Uploaded via comment (not s3): media_id in description -> 403
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "creation_or_comment"}],
            }
        ]
        mock_jira.get_ticket_full_details = AsyncMock(return_value={
            "attachments": [{"id": "10001", "mediaId": "med-123"}],
            "description": {"text": "enclosed med-123 here"},
            "comments": []
        })
        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 403
        assert "enclosed with the Description section" in res.json()["detail"]

    # 3. Uploaded via comment: media_id not found in ticket details -> 404
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_jira.get_ticket_full_details = AsyncMock(return_value={"attachments": [], "description": {}, "comments": []})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "creation_or_comment"}],
            }
        ]
        res = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 404
        assert "media reference" in res.json()["detail"]

    # 4. S3 comment reference delete execution
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act, \
         patch("routes.attachments._delete_s3_comment_reference", return_value={"success": True, "message": "done"}):
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf"}],
            }
        ]
        res = client.delete(
            "/api/jira/attachments/s3-999-uuid?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
        assert res.status_code == 200
        assert res.json()["success"] is True


def test_delete_attachment_legacy_activity_metadata_and_object_key_matching():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket", return_value=[
             {
                 "action": "FILE_UPLOAD",
                 "email": "agent@mips.com",
                 "metadata": {
                     "field": "file",
                     "filename": "doc.pdf",
                     "object_key": "PROJ-1/upload/doc.pdf",
                     "source": "attachments_tab",
                 },
             },
         ]), \
         patch("routes.attachments._log_attachment_deletion", new_callable=AsyncMock):
        jira = MagicMock()
        jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        jira.delete_attachment = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = jira
        response = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf"
            "&attachment_url=https%3A%2F%2Fexample.test%2Fdownload%3FobjectKey%3DPROJ-1%2Fupload%2Fdoc.pdf",
            cookies={"user_session": "val"},
        )
    assert response.status_code == 200

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket", return_value=[
             {
                 "action": "CREATED_TICKET",
                 "email": "agent@mips.com",
                 "metadata": {
                     "changes": [
                         {"field": "summary", "from": "", "to": "unrelated"},
                         {"field": "attachment", "from": "", "to": "doc.pdf"},
                     ],
                 },
             },
         ]):
        jira = MagicMock()
        jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = jira
        response = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
    assert response.status_code == 403
    assert "creating a ticket" in response.json()["detail"]

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket", return_value=[
             {
                 "action": "COMMENT_TICKET",
                 "email": "agent@mips.com",
                 "metadata": [{"summary": ["Uploaded doc.pdf in a comment"]}],
             },
         ]), \
         patch("routes.attachments._delete_comment_referenced_jira_attachment", new_callable=AsyncMock, return_value={"success": True}), \
         patch("routes.attachments._log_attachment_deletion", new_callable=AsyncMock):
        jira = MagicMock()
        jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        jira.get_ticket_full_details = AsyncMock(return_value={
            "attachments": [{"id": "10001", "mediaId": "media-1"}],
            "description": {},
            "comments": [],
        })
        mock_get_jira.return_value = jira
        response = client.delete(
            "/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"},
        )
    assert response.status_code == 200


def test_delete_attachment_s3_prop_and_jira_errors():
    # 1. S3 prop get failure: 404, 401, 403, 502
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "attachments_tab"}],
            }
        ]

        # 404
        mock_jira.get_issue_property = AsyncMock(return_value={"success": False, "status_code": 404})
        r_404 = client.delete("/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"})
        assert r_404.status_code == 200
        assert "already deleted" in r_404.json()["message"]

        # 401
        mock_jira.get_issue_property = AsyncMock(return_value={"success": False, "status_code": 401})
        r_401 = client.delete("/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"})
        assert r_401.status_code == 401

        # 403
        mock_jira.get_issue_property = AsyncMock(return_value={"success": False, "status_code": 403})
        r_403 = client.delete("/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"})
        assert r_403.status_code == 403

        # 502
        mock_jira.get_issue_property = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
        r_502 = client.delete("/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"})
        assert r_502.status_code == 502

    # 2. S3 prop deletion with unsafe object key vs matched key fallback
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act, \
         patch("routes.attachments.s3_client") as mock_s3:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_jira.get_issue_property = AsyncMock(return_value={
            "success": True,
            "value": [{"name": "doc.pdf", "objectKey": "OTHER/key/doc.pdf"}]
        })
        mock_jira.add_issue_property = AsyncMock(return_value={"success": True})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "attachments_tab"}],
            }
        ]

        # Pass unsafe explicit object_key
        res_unsafe = client.delete(
            "/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf&object_key=EVIL/doc.pdf",
            cookies={"user_session": "val"}
        )
        assert res_unsafe.status_code == 200

        # Pass without object_key, unsafe matched key in prop
        res_matched_unsafe = client.delete(
            "/api/jira/attachments/s3-prop-doc.pdf?ticket_key=PROJ-1&filename=doc.pdf",
            cookies={"user_session": "val"}
        )
        assert res_matched_unsafe.status_code == 200

    # 3. Standard JIRA attachment delete errors: 401, 403, 502
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client") as mock_get_jira, \
         patch("services.activity_logger.ActivityLogger.get_by_ticket") as mock_get_act:
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": ACCOUNT_TYPE_AGENT})
        mock_get_jira.return_value = mock_jira

        mock_get_act.return_value = [
            {
                "action": "FILE_UPLOAD",
                "email": "agent@mips.com",
                "metadata": [{"field": "file", "filename": "doc.pdf", "source": "attachments_tab"}],
            }
        ]

        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 401})
        assert client.delete("/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"}).status_code == 401

        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 403})
        assert client.delete("/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"}).status_code == 403

        mock_jira.delete_attachment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
        assert client.delete("/api/jira/attachments/10001?ticket_key=PROJ-1&filename=doc.pdf", cookies={"user_session": "val"}).status_code == 502



# ============================================================================
# Additional Comprehensive Unit Tests for routes/attachments.py branches
# ============================================================================

@pytest.mark.asyncio
async def test_delete_s3_comment_reference_branches():
    from routes.attachments import _delete_s3_comment_reference
    from fastapi import HTTPException

    mock_jira = MagicMock()

    # 1. Comment not found (404) -> already removed
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 404})
    res_404 = await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert res_404["success"] is True

    # 2. Comment lookup 401, 403, 500
    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 401})
    with pytest.raises(HTTPException) as ei_401:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert ei_401.value.status_code == 401

    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as ei_403:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert ei_403.value.status_code == 403

    mock_jira.get_issue_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
    with pytest.raises(HTTPException) as ei_502:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert ei_502.value.status_code == 502

    # 3. Marker not found in comment body
    mock_jira.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {"body": "Plain comment without marker"}
    })
    res_not_found = await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert res_not_found["success"] is True

    # 4. Marker found, update errors: 401, 403, 502
    mock_jira.get_issue_comment = AsyncMock(return_value={
        "success": True,
        "data": {"body": "Text [[S3_ATTACHMENT|file.pdf|https://s3.com]] text"}
    })
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 401})
    with pytest.raises(HTTPException) as u_401:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert u_401.value.status_code == 401

    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 403})
    with pytest.raises(HTTPException) as u_403:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert u_403.value.status_code == 403

    mock_jira.update_platform_comment = AsyncMock(return_value={"success": False, "status_code": 500, "error": "Err"})
    with pytest.raises(HTTPException) as u_502:
        await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert u_502.value.status_code == 502

    # 5. Success
    mock_jira.update_platform_comment = AsyncMock(return_value={"success": True})
    res_ok = await _delete_s3_comment_reference(mock_jira, "PROJ-1", "101", "file.pdf")
    assert res_ok["success"] is True


def test_strip_marker_from_body_branches():
    from routes.attachments import _strip_s3_marker_from_body

    # 1. Non-dict, non-string
    assert _strip_s3_marker_from_body(12345, "test.pdf") == (12345, False)

    # 2. Doc with non-paragraph nodes and non-text nodes
    adf_doc = {
        "type": "doc",
        "content": [
            {"type": "table", "content": []},
            {
                "type": "paragraph",
                "content": [
                    {"type": "mention", "attrs": {"id": "1"}},
                    {"type": "text", "text": "Before [[S3_ATTACHMENT|test.pdf|https://s3.com]] After"}
                ]
            }
        ]
    }
    cleaned_doc, found = _strip_s3_marker_from_body(adf_doc, "test.pdf")
    assert found is True
    assert len(cleaned_doc["content"]) == 2

    # 3. Doc with content completely removed -> default empty paragraph
    empty_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "[[S3_ATTACHMENT|test.pdf|https://s3.com]]"}]
            }
        ]
    }
    cleaned_empty, found_empty = _strip_s3_marker_from_body(empty_doc, "test.pdf")
    assert found_empty is True
    assert cleaned_empty["content"] == [{"type": "paragraph", "content": []}]


# ============================================================================
# S6: Per-Ticket Authorization Unit Tests
# ============================================================================

@pytest.mark.asyncio
async def test_verify_user_ticket_access_unit():
    from routes.attachments import verify_user_ticket_access, clear_ticket_access_cache
    from fastapi import HTTPException
    from config.constants import RESTRICTED_LABEL, RESTRICTED_ORG_AGENT_GROUP

    mock_jira = MagicMock()
    clear_ticket_access_cache()

    # 1. Invalid or missing ticket keys fail closed -> 400
    for bad_key in [None, "", "temp", "temp/uuid/f.txt", "../malicious", "PROJ"]:
        with pytest.raises(HTTPException) as exc:
            await verify_user_ticket_access(bad_key, MOCK_CUSTOMER_SESSION)
        assert exc.value.status_code == 400

    # 2. Ticket not found -> 404
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value=None)
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        with pytest.raises(HTTPException) as exc:
            await verify_user_ticket_access("UN-100", MOCK_AGENT_SESSION)
        assert exc.value.status_code == 404

    # 3. Agent with normal ticket -> allowed
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"key": "UN-100", "labels": []})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        # Should not raise
        await verify_user_ticket_access("UN-100", MOCK_AGENT_SESSION)

    # 4. Agent with restricted ticket without group -> 404
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"key": "UN-100", "labels": [RESTRICTED_LABEL]})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        with pytest.raises(HTTPException) as exc:
            await verify_user_ticket_access("UN-100", {"email": "agent@mips.com", "groups": []})
        assert exc.value.status_code == 404

    # 5. Agent with restricted ticket WITH group -> allowed
    clear_ticket_access_cache()
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        await verify_user_ticket_access("UN-100", {"email": "agent@mips.com", "groups": [RESTRICTED_ORG_AGENT_GROUP]})

    # 6. Customer who is reporter -> allowed
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-100",
        "reporterAccountId": "cust-acc-1",
        "watchers": [],
        "organizations": []
    })
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):
        await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)

    # 7. Customer who is watcher -> allowed
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-100",
        "reporterAccountId": "other-acc",
        "watchers": [{"accountId": "cust-acc-1"}],
        "organizations": []
    })
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):
        await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)

    # 8. Customer with matching organization -> allowed
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-100",
        "reporterAccountId": "other-acc",
        "watchers": [],
        "organizations": [{"name": "Acme Corp"}]
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Acme Corp"}]})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):
        await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)

    # 9. Customer from different organization -> 404
    clear_ticket_access_cache()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-100",
        "reporterAccountId": "other-acc",
        "watchers": [],
        "organizations": [{"name": "Different Corp"}]
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Acme Corp"}]})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):
        with pytest.raises(HTTPException) as exc:
            await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)
        assert exc.value.status_code == 404

    # 10. Malformed ticket keys fail closed with 400
    with pytest.raises(HTTPException) as exc_malformed:
        await verify_user_ticket_access("bad_key_without_dash", MOCK_CUSTOMER_SESSION)
    assert exc_malformed.value.status_code == 400

    with pytest.raises(HTTPException) as exc_invalid_chars:
        await verify_user_ticket_access("UN/100", MOCK_CUSTOMER_SESSION)
    assert exc_invalid_chars.value.status_code == 400

    # 11. Jira client unavailable fails closed with 503
    with patch("routes.attachments.get_jira_client", return_value=None):
        with pytest.raises(HTTPException) as exc_jira_down:
            await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)
        assert exc_jira_down.value.status_code == 503

    # 12. Empty string organization names do not match
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-100",
        "reporterAccountId": "other-acc",
        "watchers": [],
        "organizations": [{"name": ""}]
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": ""}]})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):
        with pytest.raises(HTTPException) as exc_empty_org:
            await verify_user_ticket_access("UN-100", MOCK_CUSTOMER_SESSION)
        assert exc_empty_org.value.status_code == 404


def test_validate_and_parse_object_key_rules():
    from routes.attachments import validate_and_parse_object_key
    from fastapi import HTTPException

    # Valid Standard (3 segments) and Legacy Standard (2 segments)
    assert validate_and_parse_object_key("PROJ-10/uuid-abc/doc.pdf") == ("PROJ-10", False)
    assert validate_and_parse_object_key("PROJ-10/doc.pdf") == ("PROJ-10", False)
    assert validate_and_parse_object_key("/PROJ-10/uuid-abc/doc.pdf/") == ("PROJ-10", False)

    # Valid GTC (4 segments) and Legacy GTC (3 segments)
    assert validate_and_parse_object_key("PROJ-10/gtc/uuid-abc/doc.pdf") == ("PROJ-10", True)
    assert validate_and_parse_object_key("PROJ-10/gtc/doc.pdf") == ("PROJ-10", True)

    # Expected ticket key match
    assert validate_and_parse_object_key("PROJ-10/uuid-abc/doc.pdf", expected_ticket_key="PROJ-10") == ("PROJ-10", False)

    # Invalid cases -> HTTPException 400
    invalid_cases = [
        None,
        "",
        "   ",
        "PROJ-10//doc.pdf",                # Double slash
        "PROJ-10/uuid//doc.pdf",           # Double slash in middle
        "PROJ-10/sub1/sub2/doc.pdf",       # 4 segments without gtc
        "PROJ-10/gtc/sub1/sub2/doc.pdf",   # 5 segments for gtc
        "../PROJ-10/uuid/doc.pdf",         # Path traversal
        "PROJ-10/../uuid/doc.pdf",         # Path traversal
        "PROJ-10\\uuid\\doc.pdf",      # Backslashes
        "invalid_ticket/uuid/doc.pdf",     # Invalid ticket key format
        "PROJ_10/uuid/doc.pdf",            # Underscore in ticket key
    ]

    for bad in invalid_cases:
        with pytest.raises(HTTPException) as exc:
            validate_and_parse_object_key(bad)
        assert exc.value.status_code == 400

    # Mismatch with expected_ticket_key
    with pytest.raises(HTTPException) as exc_mismatch:
        validate_and_parse_object_key("PROJ-10/uuid/doc.pdf", expected_ticket_key="PROJ-99")
    assert exc_mismatch.value.status_code == 400


def test_multipart_routes_integration_with_jira_authorization():
    """
    Route-level integration tests without patching verify_user_ticket_access.
    Exercises the actual ticket access verification logic using mock Jira client responses.
    """
    mock_jira = MagicMock()
    # Ticket exists, user is reporter
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "reporterAccountId": "cust-acc-1",
        "watchers": [],
        "organizations": []
    })
    mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "comm-1"})
    mock_jira.get_issue_property = AsyncMock(return_value={"success": True, "value": []})
    mock_jira.add_issue_property = AsyncMock(return_value={"success": True})

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")), \
         patch("routes.attachments.s3_client") as mock_s3:

        mock_s3.generate_presigned_part_url.return_value = "https://s3.amazonaws.com/part-1"
        mock_s3.complete_multipart_upload.return_value = True

        # 1. Presigned URL success with real Jira authorization
        res_url = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "PROJ-10/uuid-1/file.pdf", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res_url.status_code == 200
        assert res_url.json()["url"] == "https://s3.amazonaws.com/part-1"

        # 2. Complete multipart success with real Jira authorization
        res_comp = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-10",
                "filename": "file.pdf",
                "objectKey": "PROJ-10/uuid-1/file.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "skip_comment": True
            },
            cookies={"user_session": "val"},
        )
        assert res_comp.status_code == 200

        # 3. Download S3 attachment success with real Jira authorization
        mock_s3.generate_download_url.return_value = "https://s3.amazonaws.com/download-link"
        res_dl = client.get(
            "/api/jira/attachments/s3/download?objectKey=PROJ-10/uuid-1/file.pdf&redirect=false",
            cookies={"user_session": "val"},
        )
        assert res_dl.status_code == 200
        assert res_dl.json()["url"] == "https://s3.amazonaws.com/download-link"

        # 4. Positive objectKey format validation rejection via routes (// or extra nested paths)
        # 4a. Presigned URL with double slash -> 400
        res_double_slash = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "PROJ-10//file.pdf", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res_double_slash.status_code == 400

        # 4b. Presigned URL with extra nested path -> 400
        res_nested = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "PROJ-10/other/secret/file.pdf", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res_nested.status_code == 400

        # 4c. Complete with mismatched ticketKey vs objectKey -> 400
        res_mismatch = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-20",
                "filename": "file.pdf",
                "objectKey": "PROJ-10/uuid-1/file.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "skip_comment": True
            },
            cookies={"user_session": "val"},
        )
        assert res_mismatch.status_code == 400

        # 4d. S3 download with double slash -> 400
        res_dl_bad = client.get(
            "/api/jira/attachments/s3/download?objectKey=PROJ-10//file.pdf",
            cookies={"user_session": "val"},
        )
        assert res_dl_bad.status_code == 400


def test_multipart_routes_integration_jira_denied():
    """
    Route-level integration tests without patching verify_user_ticket_access,
    verifying 404/403 when user does not have Jira ticket access.
    """
    mock_jira = MagicMock()
    # Ticket exists, but reporter is someone else, no watchers, no org match
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "reporterAccountId": "stranger-acc",
        "watchers": [],
        "organizations": []
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": []})

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_CUSTOMER_SESSION), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-acc-1")):

        # Presigned-url denied -> 404
        res_url = client.post(
            "/api/jira/attachments/multipart/presigned-url",
            json={"objectKey": "PROJ-10/uuid-1/file.pdf", "uploadId": "up-1", "partNumber": 1},
            cookies={"user_session": "val"},
        )
        assert res_url.status_code == 404

        # Complete multipart denied -> 404
        res_comp = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-10",
                "filename": "file.pdf",
                "objectKey": "PROJ-10/uuid-1/file.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "skip_comment": True
            },
            cookies={"user_session": "val"},
        )
        assert res_comp.status_code == 404

        # S3 download denied -> 404
        res_dl = client.get(
            "/api/jira/attachments/s3/download?objectKey=PROJ-10/uuid-1/file.pdf",
            cookies={"user_session": "val"},
        )
        assert res_dl.status_code == 404


@pytest.mark.asyncio
async def test_b1_gtc_flag_mismatch_rejected():
    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments._is_gtc_user", return_value=True):
        
        # Mismatch: key has /gtc/ but is_gtc is False -> 400
        res1 = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-10",
                "filename": "confidential.pdf",
                "objectKey": "PROJ-10/gtc/uuid-1/confidential.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "is_gtc": False
            },
            cookies={"user_session": "val"}
        )
        assert res1.status_code == 400
        assert "Mismatched GTC flag" in res1.json()["detail"]

        # Mismatch: key has no /gtc/ but is_gtc is True -> 400
        res2 = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-10",
                "filename": "file.pdf",
                "objectKey": "PROJ-10/uuid-1/file.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "is_gtc": True
            },
            cookies={"user_session": "val"}
        )
        assert res2.status_code == 400
        assert "Mismatched GTC flag" in res2.json()["detail"]


@pytest.mark.asyncio
async def test_b2_temp_key_rejected():
    from routes.attachments import validate_and_parse_object_key
    from fastapi import HTTPException
    # Legacy temp/ keys are strictly rejected now that 0 temp objects exist in S3
    for temp_key in ("temp/uuid-1/doc.pdf", "temp/gtc/uuid-1/doc.pdf"):
        with pytest.raises(HTTPException) as exc:
            validate_and_parse_object_key(temp_key)
        assert exc.value.status_code == 400

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION):
        res = client.get(
            "/api/jira/attachments/s3/download?objectKey=temp/uuid-1/doc.pdf",
            cookies={"user_session": "val"},
            follow_redirects=False
        )
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_b3_ticket_access_cache():
    from routes.attachments import verify_user_ticket_access, clear_ticket_access_cache, _TICKET_ACCESS_CACHE
    clear_ticket_access_cache()

    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"key": "CACHE-1", "labels": []})
    with patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        # First call hits Jira
        await verify_user_ticket_access("CACHE-1", MOCK_AGENT_SESSION)
        assert mock_jira.get_ticket_full_details.await_count == 1

        # Second call with different casing hits normalized cache without calling Jira
        await verify_user_ticket_access("cache-1", {**MOCK_AGENT_SESSION, "email": " AGENT@MIPS.COM "})
        assert mock_jira.get_ticket_full_details.await_count == 1

    # Verify agent path enforces max-size LRU eviction
    with patch("routes.attachments._TICKET_ACCESS_CACHE_MAX_SIZE", 2), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "acc-1")):
        clear_ticket_access_cache()
        mock_jira.get_ticket_full_details = AsyncMock(side_effect=[
            {"key": "CAP-1", "labels": []},
            {"key": "CAP-2", "labels": []},
            {"key": "CAP-3", "labels": []},
        ])
        await verify_user_ticket_access("CAP-1", MOCK_AGENT_SESSION)
        await verify_user_ticket_access("CAP-2", MOCK_AGENT_SESSION)
        await verify_user_ticket_access("CAP-3", MOCK_AGENT_SESSION)
        assert len(_TICKET_ACCESS_CACHE) == 2
        keys = [k[1] for k in _TICKET_ACCESS_CACHE.keys()]
        assert keys == ["CAP-2", "CAP-3"]


@pytest.mark.asyncio
async def test_b4_complete_cleaned_filename():
    mock_jira = MagicMock()
    mock_jira.get_issue_property = AsyncMock(return_value={"success": True, "value": []})
    mock_jira.add_issue_property = AsyncMock(return_value={"success": True})
    mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "comment-1"})

    with patch("routes.attachments.get_user_session_data", return_value=MOCK_AGENT_SESSION), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments.verify_user_ticket_access", new_callable=AsyncMock), \
         patch("routes.attachments.s3_client.initiate_multipart_upload", return_value="up-san") as mock_s3_init, \
         patch("routes.attachments.s3_client.complete_multipart_upload", return_value=True):
        # 1. Initiate sanitizes |, [[, ]], and \r\n before creating objectKey
        res_init = client.post(
            "/api/jira/attachments/multipart/initiate",
            json={
                "ticketKey": "PROJ-10",
                "filename": "corrupted|name[[x]]\r\n.pdf",
                "contentType": "application/pdf",
            },
            cookies={"user_session": "val"},
        )
        assert res_init.status_code == 200
        init_key = res_init.json()["objectKey"]
        assert "|" not in init_key
        assert "[[" not in init_key
        assert "]]" not in init_key
        assert "\r" not in init_key and "\n" not in init_key
        mock_s3_init.assert_called_once()

        # 2. Complete uses cleaned name from objectKey, not messy client filename
        res = client.post(
            "/api/jira/attachments/multipart/complete",
            json={
                "ticketKey": "PROJ-10",
                "filename": "corrupted|name]]payload.pdf",
                "objectKey": "PROJ-10/uuid-1/clean_name.pdf",
                "uploadId": "up-1",
                "parts": [{"PartNumber": 1, "ETag": "etag-1"}],
                "skip_comment": False
            },
            cookies={"user_session": "val"}
        )
        assert res.status_code == 200
        comment_call = mock_jira.add_jsm_comment.call_args[0][1]
        assert "[[S3_ATTACHMENT|clean_name.pdf|" in comment_call


@pytest.mark.asyncio
async def test_f1_jira_attachment_ticket_flow(monkeypatch):
    from config.settings import settings

    mock_jira = MagicMock()
    mock_jira.get_attachment_content = AsyncMock(return_value=(b"file-content", "application/pdf"))
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-10",
        "labels": [],
        "reporterAccountId": "cust-1",
        "attachments": [{"id": "12345"}],
    })

    with patch("routes.jira.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("routes.jira.validate_user_session", return_value=MOCK_AGENT_SESSION):
        # 1. Missing ticketKey rejected -> 400
        res_no_key = client.post(
            "/api/jira/attachments/12345/ticket",
            cookies={"user_session": "val"}
        )
        assert res_no_key.status_code == 400

        # 2. Attachment not owned by ticket -> 404
        res_wrong_att = client.post(
            "/api/jira/attachments/99999/ticket?ticketKey=PROJ-10",
            cookies={"user_session": "val"}
        )
        assert res_wrong_att.status_code == 404

        # 3. Authorized ticket + owned attachment -> 200 & no PII email in token
        res_ticket = client.post(
            "/api/jira/attachments/12345/ticket?ticketKey=PROJ-10",
            cookies={"user_session": "val"}
        )
        assert res_ticket.status_code == 200
        ticket_val = res_ticket.json()["ticket"]
        assert ticket_val
        assert "@" not in ticket_val
        assert "agent@mips.com" not in ticket_val

        # 4. Uses SESSION_SECRET_KEY: rotating secret invalidates minted ticket -> 403
        orig_secret = settings.SESSION_SECRET_KEY
        monkeypatch.setattr(settings, "SESSION_SECRET_KEY", "rotated-different-secret-key-xyz")
        res_rotated = client.get(
            f"/api/jira/attachments/12345?ticket={ticket_val}&filename=test.pdf"
        )
        assert res_rotated.status_code == 403
        monkeypatch.setattr(settings, "SESSION_SECRET_KEY", orig_secret)

        # 5. First download with valid ticket succeeds (no cookies needed) -> 200
        res_dl = client.get(
            f"/api/jira/attachments/12345?ticket={ticket_val}&filename=test.pdf"
        )
        assert res_dl.status_code == 200
        assert res_dl.content == b"file-content"

        # 6. Single-use replay with same ticket rejected -> 403
        res_replay = client.get(
            f"/api/jira/attachments/12345?ticket={ticket_val}&filename=test.pdf"
        )
        assert res_replay.status_code == 403

        # 7. Download with invalid ticket -> 403
        res_bad = client.get(
            "/api/jira/attachments/12345?ticket=bad.sig&filename=test.pdf"
        )
        assert res_bad.status_code == 403

        # 8. Direct GET without ticket requires ticketKey & access check -> 400 / 200
        res_direct_no_key = client.get(
            "/api/jira/attachments/12345",
            cookies={"user_session": "val"}
        )
        assert res_direct_no_key.status_code == 400

        res_direct_ok = client.get(
            "/api/jira/attachments/12345?ticketKey=PROJ-10",
            cookies={"user_session": "val"}
        )
        assert res_direct_ok.status_code == 200

    # 9. Customer without ticket access cannot mint ticket -> 404
    with patch("routes.jira.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "other-cust")), \
         patch("routes.attachments._get_site_ids_from_entra", new_callable=AsyncMock, return_value=[]), \
         patch("routes.jira.validate_user_session", return_value=MOCK_CUSTOMER_SESSION):
        mock_jira.get_user_organizations = AsyncMock(return_value={"values": []})
        res_denied = client.post(
            "/api/jira/attachments/12345/ticket?ticketKey=PROJ-10",
            cookies={"user_session": "val"}
        )
        assert res_denied.status_code == 404

    # 10. Unconfigured SESSION_SECRET_KEY fails closed instead of falling back to hardcoded string
    monkeypatch.setattr(settings, "SESSION_SECRET_KEY", None)
    with patch("routes.jira.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments.get_jira_client", return_value=mock_jira), \
         patch("routes.attachments._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("routes.jira.validate_user_session", return_value=MOCK_AGENT_SESSION):
        with pytest.raises(RuntimeError):
            client.post(
                "/api/jira/attachments/12345/ticket?ticketKey=PROJ-10",
                cookies={"user_session": "val"}
            )
