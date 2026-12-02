"""
Unit tests for InboundEmailService.

Covers:
- Full success path (ACCEPTED)
- Near-empty reply (ACCEPTED_PARSER_WARN)
- Duplicate dedup via claim_processing
- UNAUTHENTICATED: dkim fail, spf fail, dmarc fail, only two of three pass
- NO_MATCH: no thread record for In-Reply-To/References
- FORBIDDEN: sender not in thread table for this ticket
- MIME body decode failure (REJECTED)
- Jira permanent failure (4xx → REJECTED)
- Jira transient failure (5xx → raises for retry)
- Jira ambiguous outcome (unexpected exception → COMMENT_AMBIGUOUS)
- Jira client unavailable (raises RuntimeError)
- Missing S3 bucket/key in payload
"""

from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from services.inbound_email_service import InboundEmailService


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def mock_s3_client():
    return MagicMock()


@pytest.fixture
def mock_thread_service():
    svc = MagicMock()
    svc.was_email_recipient.return_value = True
    svc.get_thread_by_message_id.return_value = {
        "ticket_key": "STAR-1234",
        "recipient_email": "alice@customer.com",
    }
    return svc


@pytest.fixture
def mock_logs_repo():
    repo = MagicMock()
    repo.claim_processing.return_value = True
    return repo


@pytest.fixture
def mock_jira_client():
    client = AsyncMock()
    client.add_platform_comment.return_value = {"success": True, "data": {"id": "10050"}}
    return client


@pytest.fixture
def inbound_service(mock_thread_service, mock_logs_repo, mock_s3_client):
    return InboundEmailService(
        thread_service=mock_thread_service,
        logs_repo=mock_logs_repo,
        s3_client=mock_s3_client,
    )


# ── Helpers ────────────────────────────────────────────────────────────────────

def make_mime_bytes(
    from_email="alice@customer.com",
    from_name="Alice Customer",
    subject="Re: STAR-1234 issue",
    in_reply_to="<orig-msg-123@atlasportal.mips.com>",
    references="<orig-msg-123@atlasportal.mips.com>",
    auth_header="mx.google.com; dkim=pass header.i=@customer.com; spf=pass; dmarc=pass",
    plain_body="Thanks for the update!\n\nOn Tue wrote:\n> Hello Alice",
) -> bytes:
    msg = MIMEMultipart("alternative")
    msg["From"] = f"{from_name} <{from_email}>"
    msg["To"] = "case-replies@atlasportal.mips.com"
    msg["Subject"] = subject
    msg["Message-ID"] = "<reply-msg-999@customer.com>"
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
    if references:
        msg["References"] = references
    if auth_header:
        msg["Authentication-Results"] = auth_header
    msg.attach(MIMEText(plain_body, "plain", "utf-8"))
    return msg.as_bytes()


def make_sqs_body(
    bucket="atlasportal-inbound-email-dev",
    key="emails/raw-mime-123",
    msg_id="sns-msg-001",
    dkim="PASS",
    spf="PASS",
    dmarc="PASS",
) -> str:
    inner = {
        "receipt": {
            "action": {"bucketName": bucket, "objectKey": key},
            "dkimVerdict": {"status": dkim},
            "spfVerdict": {"status": spf},
            "dmarcVerdict": {"status": dmarc},
        },
        "mail": {"messageId": msg_id},
    }
    return json.dumps({"Type": "Notification", "Message": json.dumps(inner)})


def setup_s3(mock_s3_client, mime_bytes):
    mock_body = MagicMock()
    mock_body.read.return_value = mime_bytes
    mock_s3_client.get_object.return_value = {"Body": mock_body}


# ── Success path ───────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_success_posts_comment_and_logs_accepted(
    inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo, mock_jira_client
):
    setup_s3(mock_s3_client, make_mime_bytes())

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    mock_jira_client.add_platform_comment.assert_called_once()
    call_kwargs = mock_jira_client.add_platform_comment.call_args.kwargs
    assert call_kwargs["issue_key"] == "STAR-1234"
    assert call_kwargs["public"] is True
    mock_logs_repo.update_claim_status.assert_called_once()
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "ACCEPTED"


@pytest.mark.anyio
async def test_success_near_empty_reply_logs_accepted_parser_warn(
    inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo, mock_jira_client
):
    # Body that strips to near-empty after EmailReplyParser removes quoted history
    setup_s3(mock_s3_client, make_mime_bytes(plain_body="On Tue wrote:\n> Hello Alice\n> Quoted text"))

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    mock_jira_client.add_platform_comment.assert_called_once()
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "ACCEPTED_PARSER_WARN"


# ── Deduplication ──────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_duplicate_sns_msg_id_skipped(inbound_service, mock_s3_client, mock_logs_repo):
    mock_logs_repo.claim_processing.return_value = False

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    mock_s3_client.get_object.assert_not_called()


# ── Authentication ─────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_unauthenticated_dkim_fail(inbound_service, mock_s3_client, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes(auth_header="mx.google.com; dkim=fail; spf=pass; dmarc=pass"))

    result = await inbound_service.process_sqs_message(make_sqs_body(dkim="FAIL"))

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "UNAUTHENTICATED"


@pytest.mark.anyio
async def test_unauthenticated_spf_fail(inbound_service, mock_s3_client, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes(auth_header="mx.google.com; dkim=pass; spf=fail; dmarc=pass"))

    result = await inbound_service.process_sqs_message(make_sqs_body(spf="FAIL"))

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "UNAUTHENTICATED"


@pytest.mark.anyio
async def test_unauthenticated_dmarc_fail(inbound_service, mock_s3_client, mock_logs_repo):
    # This is the From-spoofing attack vector — DKIM+SPF pass but DMARC fails
    setup_s3(mock_s3_client, make_mime_bytes(auth_header="mx.google.com; dkim=pass; spf=pass; dmarc=fail"))

    result = await inbound_service.process_sqs_message(make_sqs_body(dmarc="FAIL"))

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "UNAUTHENTICATED"


@pytest.mark.anyio
async def test_unauthenticated_no_auth_header_and_ses_all_fail(inbound_service, mock_s3_client, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes(auth_header=None))

    result = await inbound_service.process_sqs_message(make_sqs_body(dkim="FAIL", spf="FAIL", dmarc="FAIL"))

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "UNAUTHENTICATED"


# ── Thread matching ────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_no_match_unknown_message_id(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_thread_service.get_thread_by_message_id.return_value = None

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "NO_MATCH"


@pytest.mark.anyio
async def test_no_match_no_in_reply_to_header(inbound_service, mock_s3_client, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes(in_reply_to=None, references=None))

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "NO_MATCH"


# ── Authorization ──────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_forbidden_sender_not_in_thread_table(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes(from_email="attacker@evil.com"))
    mock_thread_service.was_email_recipient.return_value = False

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "FORBIDDEN"


@pytest.mark.anyio
async def test_forbidden_does_not_post_jira_comment(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo, mock_jira_client):
    setup_s3(mock_s3_client, make_mime_bytes(from_email="attacker@evil.com"))
    mock_thread_service.was_email_recipient.return_value = False

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client):
        await inbound_service.process_sqs_message(make_sqs_body())

    mock_jira_client.add_platform_comment.assert_not_called()


# ── Jira failures ──────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_jira_permanent_4xx_logs_rejected(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_jira_client = AsyncMock()
    mock_jira_client.add_platform_comment.return_value = {"success": False, "status_code": 404, "error": "Not found"}

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"


@pytest.mark.anyio
async def test_jira_transient_5xx_raises_for_retry(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_jira_client = AsyncMock()
    mock_jira_client.add_platform_comment.return_value = {"success": False, "status_code": 503, "error": "Service unavailable"}

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError, match="transient"):
            await inbound_service.process_sqs_message(make_sqs_body())


@pytest.mark.anyio
async def test_jira_unexpected_exception_logs_comment_ambiguous(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_jira_client = AsyncMock()
    mock_jira_client.add_platform_comment.side_effect = Exception("Network timeout")

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "COMMENT_AMBIGUOUS"


@pytest.mark.anyio
async def test_jira_client_unavailable_raises(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())

    with patch("services.inbound_email_service.get_jira_client", return_value=None), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError, match="Jira API client unavailable"):
            await inbound_service.process_sqs_message(make_sqs_body())


# ── Payload / S3 failures ──────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_missing_s3_bucket_logs_rejected(inbound_service, mock_logs_repo):
    bad_payload = json.dumps({"Message": json.dumps({"receipt": {"action": {}}, "mail": {}})})

    result = await inbound_service.process_sqs_message(bad_payload)

    assert result is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "REJECTED"


@pytest.mark.anyio
async def test_s3_fetch_failure_raises_for_retry(inbound_service, mock_s3_client, mock_logs_repo):
    mock_s3_client.get_object.side_effect = Exception("S3 connection error")

    with pytest.raises(Exception, match="S3 connection error"):
        await inbound_service.process_sqs_message(make_sqs_body())


@pytest.mark.anyio
async def test_mime_body_decode_failure_logs_rejected(
    inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo
):
    setup_s3(mock_s3_client, make_mime_bytes())

    with patch.object(inbound_service, "_extract_body_text", side_effect=__import__("services.inbound_email_service", fromlist=["MimeDecodeError"]).MimeDecodeError("corrupt encoding")):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "MIME body decode" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]


@pytest.mark.anyio
async def test_duplicate_mime_message_id_skipped(inbound_service, mock_s3_client, mock_logs_repo):
    # First claim (SNS key) succeeds, second claim (MIME Message-ID) fails → duplicate
    mock_logs_repo.claim_processing.side_effect = [True, False]
    setup_s3(mock_s3_client, make_mime_bytes())

    result = await inbound_service.process_sqs_message(make_sqs_body(msg_id="different-sns-id"))

    assert result is True
    assert mock_logs_repo.claim_processing.call_count == 2
