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
- Jira ambiguous failure (5xx → manual review without reposting)
- Jira ambiguous outcome (unexpected exception → COMMENT_AMBIGUOUS)
- Jira client unavailable (raises RuntimeError)
- Missing S3 bucket/key in payload
"""

from email.mime.multipart import MIMEMultipart
from email.mime.base import MIMEBase
from email.mime.text import MIMEText
from email.mime.message import MIMEMessage
from email import encoders
from email.policy import default as default_email_policy
import email
import asyncio
import io
import json
import os
import pytest
from botocore.exceptions import ClientError
from unittest.mock import AsyncMock, MagicMock, patch

import services.inbound_email_service as inbound_email_module
import features.jira.helpers.adf_helper as adf_helper
from services.inbound_email_service import InboundEmailService
from services.inbound_email_logs_repo import InboundEmailLogsRepo
from services.activity_logger import ActivityLogger, log_comment_activity
from services.inbound_email_poller import InboundEmailPoller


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
def claim_states(mock_logs_repo):
    states = {}

    def claim(**kwargs):
        message_id = kwargs["inbound_message_id"]
        if states.get(message_id) not in (None, "RETRYABLE"):
            return False
        states[message_id] = "PROCESSING"
        return True

    def update(**kwargs):
        states[kwargs["inbound_message_id"]] = kwargs["status"]

    def release(message_id):
        if states.get(message_id) == "PROCESSING":
            states[message_id] = "RETRYABLE"

    mock_logs_repo.claim_processing.side_effect = claim
    mock_logs_repo.update_claim_status.side_effect = update
    mock_logs_repo.mark_retryable.side_effect = release
    return states


@pytest.fixture
def mock_jira_client():
    client = AsyncMock()
    client.add_platform_comment.return_value = {"success": True, "data": {"id": "10050"}}
    return client


@pytest.fixture
def mock_activity_logger():
    return AsyncMock(spec=ActivityLogger)


@pytest.fixture
def inbound_service(mock_thread_service, mock_logs_repo, mock_s3_client, mock_activity_logger):
    return InboundEmailService(
        thread_service=mock_thread_service,
        logs_repo=mock_logs_repo,
        s3_client=mock_s3_client,
        activity_logger=mock_activity_logger,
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
    attachments=None,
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
    for filename, payload, content_type in attachments or []:
        maintype, subtype = content_type.split("/", 1)
        part = MIMEBase(maintype, subtype)
        part.set_payload(payload)
        encoders.encode_base64(part)
        part.add_header("Content-Disposition", "attachment", filename=filename)
        msg.attach(part)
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


def setup_s3(mock_s3_client, mime_bytes, content_length=None, body=None):
    mock_body = body or io.BytesIO(mime_bytes)
    mock_s3_client.get_object.return_value = {
        "Body": mock_body,
        "ContentLength": len(mime_bytes) if content_length is None else content_length,
    }
    return mock_body


# ── Success path ───────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_success_posts_comment_and_logs_accepted(
    inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo, mock_jira_client,
    mock_activity_logger,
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
    assert {
        call.kwargs["status"] for call in mock_logs_repo.update_claim_status.call_args_list
    } == {"COMMENT_AMBIGUOUS", "ACCEPTED"}
    mock_activity_logger.log.assert_awaited_once()
    activity = mock_activity_logger.log.await_args.kwargs
    assert activity["ticket_id"] == "STAR-1234"
    assert activity["session_data"] == {"displayName": "Alice Customer", "email": "alice@customer.com"}
    assert activity["action"] == "COMMENT_TICKET"
    assert activity["skip_email"] is True
    assert activity["metadata"] == [{
        "field": "comment",
        "from": "Alice Customer",
        "comment": call_kwargs["body_adf"],
        "public": True,
        "summary": "Alice Customer (alice@customer.com) commented: Thanks for the update!",
        "mentions": [],
        "inbound_message_id": "reply-msg-999@customer.com",
    }]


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


@pytest.mark.anyio
async def test_inbound_activity_is_readable_as_ticket_activity(
    inbound_service, mock_s3_client, mock_jira_client,
):
    activity_logger = ActivityLogger.__new__(ActivityLogger)
    activity_logger.table = MagicMock()
    inbound_service.activity_logger = activity_logger
    setup_s3(mock_s3_client, make_mime_bytes())

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=(None, {"displayName": "Alice Profile"}, "customer")):
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    item = activity_logger.table.put_item.call_args.kwargs["Item"]
    activity_logger.table.query.return_value = {"Items": [item]}
    activity = activity_logger.get_by_ticket("STAR-1234")[0]
    assert activity["ticket_id"] == "STAR-1234"
    assert activity["username"] == "Alice Profile"
    assert activity["email"] == "alice@customer.com"
    assert activity["action"] == "COMMENT_TICKET"
    assert activity["metadata"][0]["summary"] == (
        "Alice Profile (alice@customer.com) commented: Thanks for the update!"
    )
    assert activity["metadata"][0]["from"] == "Alice Profile"


@pytest.mark.anyio
@pytest.mark.parametrize("skip_email", [False, True])
async def test_comment_activity_notification_behavior(skip_email):
    activity_logger = ActivityLogger.__new__(ActivityLogger)
    activity_logger.table = MagicMock()
    activity_logger.send_email_notification = AsyncMock()
    adf = InboundEmailService._build_adf_body("Alice Customer", "alice@customer.com", "Hello")

    await log_comment_activity(
        activity_logger,
        ticket_id="STAR-1234",
        session_data={"displayName": "Alice Customer", "email": "alice@customer.com"},
        adf_body=adf,
        public=True,
        mentions=[],
        skip_email=skip_email,
    )
    await asyncio.sleep(0)

    activity_logger.table.put_item.assert_called_once()
    if skip_email:
        activity_logger.send_email_notification.assert_not_awaited()
    else:
        activity_logger.send_email_notification.assert_awaited_once()


# ── Deduplication ──────────────────────────────────────────────────────────────

@pytest.mark.anyio
async def test_duplicate_sns_msg_id_skipped(inbound_service, mock_s3_client, mock_logs_repo):
    mock_logs_repo.claim_processing.return_value = False

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    mock_s3_client.get_object.assert_not_called()


@pytest.mark.anyio
@pytest.mark.parametrize("second_sns_id", ["sns-msg-001", "different-sns-id"])
async def test_successful_comment_and_activity_are_not_duplicated_on_redelivery(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client,
    mock_activity_logger, second_sns_id,
):
    claimed_ids = set()

    def claim(**kwargs):
        message_id = kwargs["inbound_message_id"]
        if message_id in claimed_ids:
            return False
        claimed_ids.add(message_id)
        return True

    mock_logs_repo.claim_processing.side_effect = claim
    setup_s3(mock_s3_client, make_mime_bytes())
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
        setup_s3(mock_s3_client, make_mime_bytes())
        assert await inbound_service.process_sqs_message(make_sqs_body(msg_id=second_sns_id)) is True

    mock_jira_client.add_platform_comment.assert_awaited_once()
    mock_activity_logger.log.assert_awaited_once()


@pytest.mark.anyio
async def test_activity_logging_failure_does_not_retry_jira_comment(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client,
    mock_activity_logger, caplog,
):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_logs_repo.claim_processing.side_effect = [True, True, False]
    mock_activity_logger.log.side_effect = RuntimeError("Activity table unavailable")

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    mock_jira_client.add_platform_comment.assert_awaited_once()
    mock_activity_logger.log.assert_awaited_once()
    assert "manual recovery required" in caplog.text
    assert "error_type=RuntimeError" in caplog.text


@pytest.mark.anyio
async def test_terminal_audit_failure_after_post_does_not_allow_duplicate_comment(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, claim_states,
):
    update = mock_logs_repo.update_claim_status.side_effect

    def fail_accepted_update(**kwargs):
        if kwargs["status"] == "ACCEPTED":
            raise RuntimeError("Audit table unavailable")
        update(**kwargs)

    mock_logs_repo.update_claim_status.side_effect = fail_accepted_update
    setup_s3(mock_s3_client, make_mime_bytes())
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError, match="Audit table unavailable"):
            await inbound_service.process_sqs_message(make_sqs_body())
        assert set(claim_states.values()) == {"COMMENT_AMBIGUOUS"}
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
    mock_jira_client.add_platform_comment.assert_awaited_once()


@pytest.mark.anyio
async def test_activity_logger_failure_does_not_log_comment_or_error_payload(caplog):
    activity_logger = ActivityLogger.__new__(ActivityLogger)
    activity_logger.table = MagicMock()
    activity_logger.table.put_item.side_effect = RuntimeError("PRIVATE_COMMENT_CONTENT")
    with pytest.raises(Exception, match="Activity logging failed"):
        await activity_logger.log(
            ticket_id="STAR-1234", session_data={"displayName": "Alice"},
            action="COMMENT_TICKET", metadata=[{"summary": "PRIVATE_COMMENT_CONTENT"}],
            skip_email=True,
        )
    assert "PRIVATE_COMMENT_CONTENT" not in caplog.text
    assert "ticket=STAR-1234" in caplog.text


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


@pytest.mark.anyio
@pytest.mark.parametrize("failed_check", ["dkim", "spf", "dmarc"])
async def test_mime_authentication_headers_cannot_override_failed_ses_verdict(
    inbound_service, mock_s3_client, mock_logs_repo, failed_check,
):
    setup_s3(mock_s3_client, make_mime_bytes())
    assert await inbound_service.process_sqs_message(make_sqs_body(**{failed_check: "FAIL"})) is True
    assert mock_logs_repo.create_log.call_args.kwargs["status"] == "UNAUTHENTICATED"


def test_missing_ses_verdicts_cannot_be_authenticated_by_mime_headers(inbound_service):
    msg = email.message_from_bytes(make_mime_bytes(), policy=default_email_policy)
    assert inbound_service._verify_authentication(msg, None)[0] is False


@pytest.mark.anyio
@pytest.mark.parametrize("stage", ["profile", "post"])
async def test_shutdown_releases_only_pre_comment_claims(
    inbound_service, mock_s3_client, mock_jira_client, claim_states, stage,
):
    setup_s3(mock_s3_client, make_mime_bytes())
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None) as profile:
        if stage == "profile":
            profile.side_effect = asyncio.CancelledError()
        else:
            mock_jira_client.add_platform_comment.side_effect = asyncio.CancelledError()
        with pytest.raises(asyncio.CancelledError):
            await inbound_service.process_sqs_message(make_sqs_body())
    assert set(claim_states.values()) == {"RETRYABLE" if stage == "profile" else "COMMENT_AMBIGUOUS"}


@pytest.mark.anyio
@pytest.mark.parametrize("stage", ["s3", "thread", "authorization", "adf"])
async def test_pre_comment_failure_can_retry_without_losing_message(
    inbound_service, mock_s3_client, mock_thread_service, mock_jira_client,
    mock_activity_logger, claim_states, stage,
):
    setup_s3(mock_s3_client, make_mime_bytes())
    if stage == "s3":
        operation = mock_s3_client.get_object
    elif stage == "thread":
        operation = mock_thread_service.get_thread_by_message_id
    elif stage == "authorization":
        operation = mock_thread_service.was_email_recipient
    else:
        operation = MagicMock(wraps=inbound_service._build_adf_body)
        inbound_service._build_adf_body = operation
    operation.side_effect = RuntimeError("temporary failure")

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError, match="temporary failure"):
            await inbound_service.process_sqs_message(make_sqs_body())
        assert set(claim_states.values()) == {"RETRYABLE"}
        mock_jira_client.add_platform_comment.assert_not_awaited()
        operation.side_effect = None
        setup_s3(mock_s3_client, make_mime_bytes())
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    mock_jira_client.add_platform_comment.assert_awaited_once()
    mock_activity_logger.log.assert_awaited_once()


@pytest.mark.anyio
async def test_comment_rate_limit_can_retry_and_then_deduplicates(
    inbound_service, mock_s3_client, mock_jira_client, mock_activity_logger, claim_states,
):
    mock_jira_client.add_platform_comment.side_effect = [
        {"success": False, "status_code": 429},
        {"success": True, "data": {"id": "10050"}},
    ]
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        setup_s3(mock_s3_client, make_mime_bytes())
        with pytest.raises(RuntimeError, match="rate limited"):
            await inbound_service.process_sqs_message(make_sqs_body())
        assert set(claim_states.values()) == {"RETRYABLE"}
        setup_s3(mock_s3_client, make_mime_bytes())
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    assert mock_jira_client.add_platform_comment.await_count == 2
    mock_activity_logger.log.assert_awaited_once()


@pytest.mark.anyio
async def test_post_failure_cannot_reopen_claim_or_leak_content(
    inbound_service, mock_s3_client, mock_jira_client, claim_states, caplog,
):
    caplog.set_level("DEBUG")
    private_content = "PRIVATE_EMAIL_BODY_AND_SUBJECT"
    setup_s3(mock_s3_client, make_mime_bytes(plain_body=private_content, subject=private_content))
    mock_jira_client.add_platform_comment.side_effect = RuntimeError(private_content)
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError):
            await inbound_service.process_sqs_message(make_sqs_body())
        assert set(claim_states.values()) == {"COMMENT_AMBIGUOUS"}
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
    mock_jira_client.add_platform_comment.assert_awaited_once()
    assert private_content not in caplog.text


def test_attached_email_and_named_text_are_not_used_as_reply_body(inbound_service):
    msg = MIMEMultipart("mixed")
    attached = MIMEMessage(MIMEText("private attached email", "plain"))
    msg.attach(attached)
    named_text = MIMEText("private text attachment", "plain")
    named_text.add_header("Content-Disposition", "inline", filename="notes.txt")
    msg.attach(named_text)
    msg.attach(MIMEText("Actual reply", "plain"))
    parsed = email.message_from_bytes(msg.as_bytes(), policy=default_email_policy)
    assert inbound_service._extract_body_text(parsed).strip() == "Actual reply"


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
async def test_jira_permanent_4xx_logs_rejected(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo, mock_activity_logger):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_jira_client = AsyncMock()
    mock_jira_client.add_platform_comment.return_value = {"success": False, "status_code": 404, "error": "Not found"}

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    mock_activity_logger.log.assert_not_awaited()


@pytest.mark.anyio
async def test_jira_5xx_blocks_reposting_for_ambiguous_outcome(inbound_service, mock_s3_client, mock_thread_service, mock_logs_repo):
    setup_s3(mock_s3_client, make_mime_bytes())
    mock_jira_client = AsyncMock()
    mock_jira_client.add_platform_comment.return_value = {"success": False, "status_code": 503, "error": "Service unavailable"}

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "COMMENT_AMBIGUOUS"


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


def test_attachment_size_and_count_boundaries(inbound_service, monkeypatch, tmp_path):
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", 3)
    monkeypatch.setattr(inbound_email_module, "MAX_TOTAL_ATTACHMENT_SIZE_BYTES", 5)
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_COUNT", 2)
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))

    msg = email.message_from_bytes(
        make_mime_bytes(attachments=[
            ("one.pdf", b"abc", "application/pdf"),
            ("two.png", b"de", "image/png"),
        ]),
        policy=default_email_policy,
    )
    _, temp_paths = inbound_service._validate_and_spool_attachments(msg)
    inbound_service._cleanup_inbound_temp_paths(temp_paths)
    assert list(tmp_path.iterdir()) == []


def test_attachment_count_boundary_and_no_attachments(inbound_service, monkeypatch, tmp_path):
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_COUNT", 10)
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", 10)
    monkeypatch.setattr(inbound_email_module, "MAX_TOTAL_ATTACHMENT_SIZE_BYTES", 10)
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))

    ten_attachments = email.message_from_bytes(
        make_mime_bytes(attachments=[
            (f"file-{index}.txt", b"x", "text/plain") for index in range(10)
        ]),
        policy=default_email_policy,
    )
    _, temp_paths = inbound_service._validate_and_spool_attachments(ten_attachments)
    inbound_service._cleanup_inbound_temp_paths(temp_paths)

    no_attachments = email.message_from_bytes(make_mime_bytes(), policy=default_email_policy)
    _, temp_paths = inbound_service._validate_and_spool_attachments(no_attachments)
    inbound_service._cleanup_inbound_temp_paths(temp_paths)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(
    "attachments,max_file_bytes,max_total_bytes,max_count,reason",
    [
        ([("large.pdf", b"1234", "application/pdf")], 3, 10, 10, "individual limit"),
        ([("one.pdf", b"123", "application/pdf"), ("two.pdf", b"456", "application/pdf")], 10, 5, 10, "Combined"),
        (
            [(f"file-{index}.pdf", b"x", "application/pdf") for index in range(11)],
            10,
            20,
            10,
            "maximum is 10",
        ),
    ],
)
def test_attachment_limits_reject_before_spooling(
    inbound_service, monkeypatch, tmp_path, attachments, max_file_bytes, max_total_bytes, max_count, reason
):
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", max_file_bytes)
    monkeypatch.setattr(inbound_email_module, "MAX_TOTAL_ATTACHMENT_SIZE_BYTES", max_total_bytes)
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_COUNT", max_count)
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    msg = email.message_from_bytes(make_mime_bytes(attachments=attachments), policy=default_email_policy)

    with pytest.raises(inbound_email_module.MimeValidationError, match=reason):
        inbound_service._validate_and_spool_attachments(msg)

    assert list(tmp_path.iterdir()) == []


def test_malformed_attachment_cleans_temp_files(inbound_service, monkeypatch, tmp_path):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    msg = email.message_from_bytes(
        make_mime_bytes(attachments=[("file.pdf", b"a", "application/pdf")]).replace(b"YQ==", b"YQ=!"),
        policy=default_email_policy,
    )

    with pytest.raises(inbound_email_module.MimeValidationError, match="Malformed MIME attachment"):
        inbound_service._validate_and_spool_attachments(msg)

    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize("content_type", ["application/pdf", "text/csv"])
def test_unmarked_file_like_mime_part_is_size_limited(inbound_service, monkeypatch, content_type):
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", 2)
    msg = email.message_from_bytes(make_mime_bytes(), policy=default_email_policy)
    maintype, subtype = content_type.split("/", 1)
    part = MIMEBase(maintype, subtype)
    part.set_payload(b"123")
    encoders.encode_base64(part)
    msg.attach(part)

    with pytest.raises(inbound_email_module.MimeValidationError, match="individual limit"):
        inbound_service._validate_and_spool_attachments(msg)


def test_spooling_failure_cleans_created_temp_files(inbound_service, monkeypatch, tmp_path):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", 2)
    msg = email.message_from_bytes(
        make_mime_bytes(attachments=[("file.pdf", b"a", "application/pdf")]),
        policy=default_email_policy,
    )
    monkeypatch.setattr(
        inbound_service,
        "_decode_mime_attachment",
        MagicMock(side_effect=[b"a", b"too"]),
    )

    with pytest.raises(inbound_email_module.MimeValidationError, match="changed during validation"):
        inbound_service._validate_and_spool_attachments(msg)

    assert list(tmp_path.iterdir()) == []


def test_temp_cleanup_failure_is_not_reported_as_success(inbound_service, monkeypatch, tmp_path):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    real_unlink = inbound_email_module.os.unlink

    def fail_unlink(path):
        if str(path).startswith(str(tmp_path)):
            raise PermissionError("locked temp file")
        real_unlink(path)

    monkeypatch.setattr(inbound_email_module.os, "unlink", fail_unlink)
    msg = email.message_from_bytes(
        make_mime_bytes(attachments=[("file.pdf", b"a", "application/pdf")]),
        policy=default_email_policy,
    )

    _, temp_paths = inbound_service._validate_and_spool_attachments(msg)
    with pytest.raises(RuntimeError, match="Failed to clean up"):
        inbound_service._cleanup_inbound_temp_paths(temp_paths)

    for path in tmp_path.iterdir():
        real_unlink(path)


def test_raw_mime_reader_returns_spooled_file():
    raw_bytes = b"bounded raw MIME"
    body = io.BytesIO(raw_bytes)

    raw_file = InboundEmailService._read_s3_body_limited(body, len(raw_bytes))
    try:
        assert raw_file.read() == raw_bytes
        assert body.closed
    finally:
        raw_file.close()


@pytest.mark.anyio
async def test_rejection_claim_status_update_failure_raises(inbound_service, mock_s3_client, mock_logs_repo, monkeypatch):
    monkeypatch.setattr(inbound_email_module, "MAX_RAW_MIME_SIZE_BYTES", 1)
    mock_s3_client.get_object.return_value = {
        "Body": MagicMock(),
        "ContentLength": 2,
    }
    mock_logs_repo.update_claim_status.side_effect = RuntimeError("DynamoDB unavailable")

    with pytest.raises(RuntimeError, match="Failed to record REJECTED status"):
        await inbound_service.process_sqs_message(make_sqs_body())

    assert mock_logs_repo.update_claim_status.call_args.kwargs["raise_on_error"] is True


def test_update_claim_status_can_propagate_failures():
    repo = InboundEmailLogsRepo.__new__(InboundEmailLogsRepo)
    repo.table = MagicMock()
    repo.table.update_item.side_effect = RuntimeError("DynamoDB unavailable")

    with pytest.raises(RuntimeError, match="DynamoDB unavailable"):
        repo.update_claim_status(
            inbound_message_id="msg-1",
            status="REJECTED",
            raise_on_error=True,
        )


@pytest.mark.parametrize(
    ("method", "table_method", "operation"),
    [
        ("get_attachment_progress", "get_item", "GetItem"),
        ("update_attachment_progress", "update_item", "UpdateItem"),
    ],
)
def test_attachment_progress_logs_and_reraises_client_error(method, table_method, operation, caplog):
    repo = InboundEmailLogsRepo.__new__(InboundEmailLogsRepo)
    repo.table_name = "test-inbound-logs"
    repo.table = MagicMock()
    error = ClientError(
        {
            "Error": {"Code": "ValidationException", "Message": "Invalid document path"},
            "private_response": "private-response-value",
        },
        operation,
    )
    getattr(repo.table, table_method).side_effect = error
    args = ["<msg-1>"]
    if method == "update_attachment_progress":
        args.extend(["attachment-key", {"content": "private-attachment-value"}])

    with pytest.raises(ClientError) as raised:
        getattr(repo, method)(*args)

    assert raised.value is error
    record = next(record for record in caplog.records if "Inbound attachment progress failed" in record.message)
    assert f"operation={operation}" in record.message
    assert "table=test-inbound-logs" in record.message
    assert "msg_id=msg-1" in record.message
    assert "error_code=ValidationException" in record.message
    assert "error_message=Invalid document path" in record.message
    assert record.exc_info is not None
    assert record.exc_info[1] is error
    assert record.exc_info[2] is not None
    assert "private-response-value" not in caplog.text
    assert "private-attachment-value" not in caplog.text


def test_retryable_inbound_claim_can_be_reacquired():
    class ConditionalCheckFailed(Exception):
        pass

    repo = InboundEmailLogsRepo.__new__(InboundEmailLogsRepo)
    repo.table = MagicMock()
    repo.table.meta.client.exceptions.ConditionalCheckFailedException = ConditionalCheckFailed
    repo.table.put_item.side_effect = ConditionalCheckFailed()

    assert repo.claim_processing(
        inbound_message_id="msg-1",
        sender_email="customer@example.com",
    ) is True
    assert repo.table.update_item.call_args.kwargs["ConditionExpression"] == "#s = :retryable"


def test_retry_release_is_conditional_and_does_not_reopen_terminal_claim():
    class ConditionalCheckFailed(Exception):
        pass

    repo = InboundEmailLogsRepo.__new__(InboundEmailLogsRepo)
    repo.table = MagicMock()
    repo.table.meta.client.exceptions.ConditionalCheckFailedException = ConditionalCheckFailed
    repo.table.update_item.side_effect = ConditionalCheckFailed()
    repo.mark_retryable("<msg-1>")
    request = repo.table.update_item.call_args.kwargs
    assert request["Key"] == {"inbound_message_id": "msg-1"}
    assert request["ConditionExpression"] == "#s = :processing"
    assert request["ExpressionAttributeValues"][":processing"] == "PROCESSING"


def test_failed_audit_write_propagates_without_logging_error_payload(caplog):
    repo = InboundEmailLogsRepo.__new__(InboundEmailLogsRepo)
    repo.table_name = "test-inbound-logs"
    repo.table = MagicMock()
    repo.table.put_item.side_effect = RuntimeError("private error payload")
    with pytest.raises(RuntimeError):
        repo.create_log(inbound_message_id="msg-1", sender_email="user@example.com", status="REJECTED")
    assert "private error payload" not in caplog.text
    assert "table=test-inbound-logs" in caplog.text
    assert "msg_id=msg-1" in caplog.text


@pytest.mark.anyio
@pytest.mark.parametrize("outcome", ["handled", "unhandled", "processing_error", "delete_error"])
async def test_sqs_deletes_only_handled_messages_and_retains_failures(outcome, caplog):
    service = AsyncMock()
    sqs = MagicMock()
    sqs.receive_message.return_value = {"Messages": [{
        "MessageId": "sqs-1", "Body": "private payload", "ReceiptHandle": "receipt",
    }]}
    poller = InboundEmailPoller(queue_url="test-queue", inbound_service=service, sqs_client=sqs)
    poller._running = True

    async def process(_body):
        poller._running = False
        if outcome == "processing_error":
            raise RuntimeError("private error payload")
        return outcome != "unhandled"

    service.process_sqs_message.side_effect = process
    if outcome == "delete_error":
        sqs.delete_message.side_effect = RuntimeError("private error payload")
    await poller._poll_loop()
    if outcome in {"handled", "delete_error"}:
        sqs.delete_message.assert_called_once_with(QueueUrl="test-queue", ReceiptHandle="receipt")
    else:
        sqs.delete_message.assert_not_called()
    assert "private payload" not in caplog.text
    assert "private error payload" not in caplog.text


@pytest.mark.anyio
async def test_raw_mime_content_length_rejected_before_body_read(
    inbound_service, mock_s3_client, mock_logs_repo, monkeypatch
):
    monkeypatch.setattr(inbound_email_module, "MAX_RAW_MIME_SIZE_BYTES", 10)
    body = MagicMock()
    mock_s3_client.get_object.return_value = {"Body": body, "ContentLength": 11}

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    body.read.assert_not_called()
    body.close.assert_called_once()
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "Raw MIME size" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]


@pytest.mark.anyio
async def test_raw_mime_exact_size_boundary_is_accepted(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch
):
    mime_bytes = make_mime_bytes()
    monkeypatch.setattr(inbound_email_module, "MAX_RAW_MIME_SIZE_BYTES", len(mime_bytes))
    setup_s3(mock_s3_client, mime_bytes)

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "ACCEPTED"


@pytest.mark.anyio
async def test_raw_mime_read_limit_rejects_actual_oversize(
    inbound_service, mock_s3_client, mock_logs_repo, monkeypatch
):
    mime_bytes = make_mime_bytes()
    monkeypatch.setattr(inbound_email_module, "MAX_RAW_MIME_SIZE_BYTES", len(mime_bytes) - 1)
    setup_s3(mock_s3_client, mime_bytes, content_length=len(mime_bytes) - 2)

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "Raw MIME size exceeds" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]


@pytest.mark.anyio
async def test_malformed_attachment_is_audited(
    inbound_service, mock_s3_client, mock_logs_repo
):
    malformed = make_mime_bytes(
        attachments=[("file.pdf", b"a", "application/pdf")]
    ).replace(b"YQ==", b"YQ=!")
    setup_s3(mock_s3_client, malformed)

    result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "Malformed MIME attachment" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]


@pytest.mark.anyio
async def test_attachment_size_rejection_is_audited_and_skips_jira(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch
):
    monkeypatch.setattr(inbound_email_module, "MAX_ATTACHMENT_SIZE_BYTES", 2)
    setup_s3(
        mock_s3_client,
        make_mime_bytes(attachments=[("large.pdf", b"123", "application/pdf")]),
    )

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "individual limit" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]
    updated_ids = {
        call.kwargs["inbound_message_id"]
        for call in mock_logs_repo.update_claim_status.call_args_list
    }
    assert updated_ids == {"sns-msg-001", "reply-msg-999@customer.com"}
    mock_jira_client.add_platform_comment.assert_not_called()


@pytest.mark.anyio
@pytest.mark.parametrize("filename", ["blocked.exe", "blocked.PS1"])
async def test_blocked_comment_file_is_rejected_before_upload(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch, tmp_path, filename
):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    setup_s3(mock_s3_client, make_mime_bytes(attachments=[
        ("allowed.pdf", b"pdf", "application/pdf"),
        (filename, b"file", "application/octet-stream"),
    ]))

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "not allowed for security reasons" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]
    mock_jira_client.upload_attachments_streamed.assert_not_called()
    mock_jira_client.add_platform_comment.assert_not_called()
    assert list(tmp_path.iterdir()) == []


@pytest.mark.anyio
async def test_inbound_uses_shared_comment_file_size_limit(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch
):
    monkeypatch.setattr(adf_helper, "MAX_COMMENT_FILE_SIZE_BYTES", 2)
    setup_s3(mock_s3_client, make_mime_bytes(attachments=[("file.pdf", b"123", "application/pdf")]))

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_logs_repo.update_claim_status.call_args.kwargs["status"] == "REJECTED"
    assert "size limit" in mock_logs_repo.update_claim_status.call_args.kwargs["reason"]
    mock_jira_client.upload_attachments_streamed.assert_not_called()
    mock_jira_client.add_platform_comment.assert_not_called()


@pytest.mark.anyio
@pytest.mark.parametrize(
    "attachments",
    [
        [("screen.png", b"\x89PNG image", "image/png")],
        [("photo.jpg", b"\xff\xd8\xffJPEG image", "image/jpeg")],
        [("report.pdf", b"%PDF sample", "application/pdf")],
        [
            ("screen.png", b"\x89PNG image", "image/png"),
            ("report.pdf", b"%PDF sample", "application/pdf"),
        ],
    ],
)
async def test_inbound_attachments_upload_and_embed(
    inbound_service, mock_s3_client, mock_jira_client, mock_activity_logger,
    monkeypatch, tmp_path, attachments, caplog
):
    caplog.set_level("INFO")
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    setup_s3(mock_s3_client, make_mime_bytes(attachments=attachments))
    def upload_and_check_paths(_issue_key, files, **_kwargs):
        assert all(os.path.exists(file["tmp_path"]) for file in files)
        filename = files[0]["filename"]
        return {
            "success": True,
            "data": [{"id": f"jira-{filename}", "filename": filename}],
        }

    mock_jira_client.upload_attachments_streamed.side_effect = upload_and_check_paths
    mock_jira_client.get_media_id_from_attachment.side_effect = [
        f"00000000-0000-0000-0000-{index + 1:012d}"
        for index in range(len(attachments))
    ]
    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    assert mock_jira_client.upload_attachments_streamed.await_count == len(attachments)
    summary = mock_activity_logger.log.await_args.kwargs["metadata"][0]["summary"]
    assert summary == (
        "Alice Customer (alice@customer.com) commented: Thanks for the update! with file "
        + ", ".join(name for name, _, _ in attachments)
    )
    comment_adf = mock_jira_client.add_platform_comment.call_args.kwargs["body_adf"]
    inline_images = [
        node for node in comment_adf["content"] if node["type"] == "mediaSingle"
    ]
    downloadable_groups = [
        node for node in comment_adf["content"] if node["type"] == "mediaGroup"
    ]
    image_count = sum(content_type.startswith("image/") for _, _, content_type in attachments)
    file_count = len(attachments) - image_count
    assert len(inline_images) == image_count
    assert sum(len(group["content"]) for group in downloadable_groups) == file_count
    for node in inline_images:
        assert node["attrs"] == {"layout": "center"}
        assert node["content"][0]["type"] == "media"
        assert node["content"][0]["attrs"]["type"] == "file"
        assert node["content"][0]["attrs"]["collection"] == ""
        assert node["content"][0]["attrs"]["id"].count("-") == 4
        assert node["content"][0]["attrs"]["alt"].lower().endswith((".png", ".jpg"))
    if any(content_type == "application/pdf" for _, _, content_type in attachments):
        log_text = "\n".join(record.getMessage() for record in caplog.records)
        assert "[INBOUND][ATTACHMENTS] S3 raw MIME retrieval started." in log_text
        assert "[INBOUND][ATTACHMENTS] MIME parsing completed." in log_text
        assert "Attachment accepted. filename=report.pdf extension=.pdf" in log_text
        assert "content_type=application/pdf" in log_text
        assert "Temporary attachment spooling completed. filename=report.pdf" in log_text
        assert "Jira attachment mapped. ticket=STAR-1234 filename=report.pdf" in log_text
        assert "ADF attachment reference. ticket=STAR-1234 filename=report.pdf" in log_text
        assert "included=True node_type=mediaGroup" in log_text
        assert "Jira comment creation completed. ticket=STAR-1234" in log_text
        assert "comment_id=10050" in log_text
        assert "Thanks for the update!" not in log_text
    assert list(tmp_path.iterdir()) == []


@pytest.mark.anyio
async def test_attachment_upload_failure_prevents_comment_and_cleans_temp(
    inbound_service, mock_s3_client, mock_jira_client, monkeypatch, tmp_path, caplog
):
    caplog.set_level("INFO")
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    setup_s3(
        mock_s3_client,
        make_mime_bytes(attachments=[("file.pdf", b"%PDF", "application/pdf")]),
    )
    mock_jira_client.upload_attachments_streamed.return_value = {
        "success": False,
        "status_code": 400,
        "error": "Jira rejected attachment",
    }

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client):
        result = await inbound_service.process_sqs_message(make_sqs_body())

    assert result is True
    mock_jira_client.add_platform_comment.assert_not_called()
    assert any(
        "[INBOUND][ATTACHMENTS] Jira attachment upload failed." in record.getMessage()
        and "filename=file.pdf" in record.getMessage()
        and "status=400" in record.getMessage()
        for record in caplog.records
    )
    assert list(tmp_path.iterdir()) == []


@pytest.mark.anyio
async def test_comment_failure_after_upload_is_not_duplicated_on_redelivery(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch, tmp_path
):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    setup_s3(
        mock_s3_client,
        make_mime_bytes(attachments=[("file.pdf", b"%PDF", "application/pdf")]),
    )
    mock_jira_client.upload_attachments_streamed.return_value = {
        "success": True,
        "data": [{"id": "jira-1", "filename": "file.pdf"}],
    }
    mock_jira_client.get_media_id_from_attachment.return_value = "media-1"
    mock_jira_client.add_platform_comment.return_value = {
        "success": False,
        "status_code": 400,
        "error": "Invalid comment",
    }
    mock_logs_repo.claim_processing.side_effect = [True, True, False]

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    mock_jira_client.upload_attachments_streamed.assert_awaited_once()
    mock_jira_client.add_platform_comment.assert_awaited_once()
    assert list(tmp_path.iterdir()) == []


@pytest.mark.anyio
async def test_retry_resumes_checkpoints_without_reuploading_completed_files(
    inbound_service, mock_s3_client, mock_logs_repo, mock_jira_client, monkeypatch, tmp_path
):
    monkeypatch.setattr(inbound_email_module.tempfile, "tempdir", str(tmp_path))
    attachments = [
        ("one.pdf", b"%PDF one", "application/pdf"),
        ("two.pdf", b"%PDF two", "application/pdf"),
    ]
    setup_s3(mock_s3_client, make_mime_bytes(attachments=attachments))
    progress = {}
    mock_logs_repo.get_attachment_progress.side_effect = lambda _message_id: dict(progress)
    mock_logs_repo.update_attachment_progress.side_effect = (
        lambda _message_id, key, checkpoint: progress.update({key: checkpoint})
    )
    mock_jira_client.upload_attachments_streamed.side_effect = [
        {"success": True, "data": [{"id": "jira-1", "filename": "one.pdf"}]},
        {"success": False, "status_code": 429, "error": "rate limited"},
        {"success": True, "data": [{"id": "jira-2", "filename": "two.pdf"}]},
    ]
    mock_jira_client.get_media_id_from_attachment.side_effect = ["media-1", "media-2"]

    with patch("services.inbound_email_service.get_jira_client", return_value=mock_jira_client), \
         patch("services.inbound_email_service.resolve_graph_client_and_user_for_email", new_callable=AsyncMock, return_value=None):
        with pytest.raises(RuntimeError, match="Transient Jira attachment upload failure"):
            await inbound_service.process_sqs_message(make_sqs_body())
        setup_s3(mock_s3_client, make_mime_bytes(attachments=attachments))
        assert await inbound_service.process_sqs_message(make_sqs_body()) is True

    assert mock_jira_client.upload_attachments_streamed.await_count == 3
    assert mock_jira_client.add_platform_comment.await_count == 1
    assert {
        call.kwargs["status"] for call in mock_logs_repo.update_claim_status.call_args_list
    } >= {"RETRYABLE", "ACCEPTED"}
    assert list(tmp_path.iterdir()) == []
