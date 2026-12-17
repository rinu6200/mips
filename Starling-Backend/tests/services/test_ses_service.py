from email import policy
from email.parser import BytesParser

import pytest
from unittest.mock import MagicMock, patch
from services.ses_service import (
    is_valid_email,
    normalize_recipients,
    build_email_batches,
    send_email_sync,
    send_email_async,
)

def test_is_valid_email():
    assert is_valid_email("user@mips.com") is True
    assert is_valid_email("John Doe <john@mips.com>") is True
    assert is_valid_email("") is False
    assert is_valid_email(None) is False
    assert is_valid_email("invalid-email-address") is False

def test_normalize_recipients():
    tos = ["user1@mips.com", "user1@mips.com", "invalid-email"]
    ccs = ["user1@mips.com", "user2@mips.com"]
    bccs = ["user2@mips.com", "user3@mips.com"]

    norm_to, norm_cc, norm_bcc = normalize_recipients(tos, ccs, bccs)
    assert norm_to == ["user1@mips.com"]
    assert norm_cc == ["user2@mips.com"]
    assert norm_bcc == ["user3@mips.com"]

def test_build_email_batches_fallback_to_addresses():
    batches_bcc = build_email_batches(to_emails=[], cc_emails=[], bcc_emails=["bcc1@mips.com"])
    assert len(batches_bcc) == 1
    assert batches_bcc[0]["ToAddresses"] == ["bcc1@mips.com"]

    batches_cc = build_email_batches(to_emails=[], cc_emails=["cc1@mips.com"], bcc_emails=[])
    assert len(batches_cc) == 1
    assert batches_cc[0]["ToAddresses"] == ["cc1@mips.com"]

def test_send_email_sync_inline_images_and_fallback():
    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.return_value = {"MessageId": "RAW-MSG-1"}

        inline = {
            "logo": (b"imagebytes", "image/png", "logo.png"),
            "doc": (b"docbytes", "application/pdf", "doc.pdf"),
            "unknown": (b"bytes", None, "file.bin"),
        }

        responses = send_email_sync(
            to_email=["to@mips.com"],
            subject="Test Subject",
            html_body="<p>Hello <img src='cid:logo'/></p>",
            cc_emails=["cc@mips.com"],
            bcc_emails=["bcc@mips.com"],
            inline_images=inline,
            references="<ref1>",
            in_reply_to="<ref1>"
        )

        assert len(responses) == 1
        assert responses[0]["MessageId"] == "RAW-MSG-1"

        # Fallback to standard send_email when send_raw_email fails
        mock_ses.send_raw_email.side_effect = Exception("Raw Send Error")
        mock_ses.send_email.return_value = {"MessageId": "STD-MSG-1"}

        res_fallback = send_email_sync(
            to_email=["to@mips.com"],
            subject="Fallback Subject",
            html_body="<p>Body</p>",
            inline_images=inline
        )
        assert len(res_fallback) == 1
        assert res_fallback[0]["MessageId"] == "STD-MSG-1"

def test_send_email_sync_standard_email_without_inline():
    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.return_value = {"MessageId": "STD-RAW-MSG"}

        responses = send_email_sync(
            to_email=["to@mips.com"],
            subject="No Inline",
            html_body="<p>Standard text</p>",
            cc_emails=["cc@mips.com"],
            references="<ref>",
            in_reply_to="<ref>",
        )

        assert len(responses) == 1
        assert responses[0]["MessageId"] == "STD-RAW-MSG"

def test_send_email_sync_uses_configured_from_and_reply_to_headers(monkeypatch):
    sender = "no-reply@atlasportal.mips.com"
    reply_to = "local-case-replies@atlasportal.mips.com"
    monkeypatch.setenv("SES_VERIFIED_EMAIL", sender)
    monkeypatch.setenv("SES_REPLY_TO_EMAIL", reply_to)

    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.return_value = {"MessageId": "RAW-MSG"}

        send_email_sync(
            to_email=["to@example.com"],
            subject="Plain email",
            html_body="<p>Body</p>",
        )
        send_email_sync(
            to_email=["to@example.com"],
            subject="Email with inline image",
            html_body="<p><img src='cid:logo'></p>",
            inline_images={"logo": (b"image-bytes", "image/png", "logo.png")},
        )

        assert mock_ses.send_raw_email.call_count == 2
        for call in mock_ses.send_raw_email.call_args_list:
            message = BytesParser(policy=policy.default).parsebytes(
                call.kwargs["RawMessage"]["Data"]
            )
            assert message["From"] == sender
            assert message["Reply-To"] == reply_to
            assert call.kwargs["Source"] == sender

def test_send_email_sync_fallback_uses_configured_from_and_reply_to(monkeypatch):
    sender = "no-reply@atlasportal.mips.com"
    reply_to = "local-case-replies@atlasportal.mips.com"
    monkeypatch.setenv("SES_VERIFIED_EMAIL", sender)
    monkeypatch.setenv("SES_REPLY_TO_EMAIL", reply_to)

    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.side_effect = RuntimeError("raw send unavailable")
        mock_ses.send_email.return_value = {"MessageId": "FALLBACK-MSG"}

        responses = send_email_sync(
            to_email=["to@example.com"],
            subject="Fallback email",
            html_body="<p>Body</p>",
            inline_images={"logo": (b"image-bytes", "image/png", "logo.png")},
        )

        assert responses == [{"MessageId": "FALLBACK-MSG"}]
        fallback_call = mock_ses.send_email.call_args.kwargs
        assert fallback_call["Source"] == sender
        assert fallback_call["ReplyToAddresses"] == [reply_to]

def test_send_email_sync_batch_exception():
    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.side_effect = Exception("Fatal error")
        mock_ses.send_email.side_effect = Exception("Fatal error")

        responses = send_email_sync(
            to_email=["to@mips.com"],
            subject="Crash",
            html_body="Body",
        )
        assert responses == []

def test_send_email_sync_size_limit_exceeded():
    with patch("services.ses_service.ses_client") as mock_ses:
        mock_ses.send_raw_email.return_value = {"MessageId": "MSG-OVERSIZED"}

        huge_bytes = b"X" * (11 * 1024 * 1024)
        inline = {"large": (huge_bytes, "image/png", "large.png")}

        responses = send_email_sync(
            to_email=["to@mips.com"],
            subject="Oversized",
            html_body="body",
            inline_images=inline
        )
        assert len(responses) == 1

@pytest.mark.asyncio
async def test_send_email_async():
    with patch("services.ses_service.send_email_sync", return_value=[{"MessageId": "ASYNC-1"}]) as mock_sync:
        res = await send_email_async(
            to_email=["async@mips.com"],
            subject="Async Subject",
            html_body="<p>Async</p>"
        )
        assert len(res) == 1
        assert res[0]["MessageId"] == "ASYNC-1"
        mock_sync.assert_called_once()
