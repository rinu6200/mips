import pytest
from unittest.mock import patch, AsyncMock, MagicMock
from services.notification_service import notify_activity_change_async, notify_comment_mention_async, aws_region

@pytest.mark.asyncio
@patch("services.notification_service.load_template")
@patch("services.notification_service.render_template")
@patch("services.notification_service.send_email_async", new_callable=AsyncMock)
@patch("services.notification_service.email_logs_repo.create_log")
@patch("services.notification_service.thread_service.get_last_message_id")
@patch("services.notification_service.thread_service.save_last_message_id")
async def test_notify_activity_change_async_disabled(
    mock_save, mock_get, mock_log, mock_send, mock_render, mock_load
):
    with patch.dict("os.environ", {"SES_SEND_ACTIVITY_EMAIL": "0"}):
        res = await notify_activity_change_async(
            recipients=["user@mips.com"],
            activity_summery="Status changed",
            updated_by="Admin",
            is_customer_account=True,
            org_name="TestOrg",
            formatted_time="25-Sep-2026",
            request_link="http://link",
            request_title="PROJ-1 Test",
            bcc_recipients=[],
            cc_recipients=[],
        )
        assert res == []
        mock_send.assert_not_called()

@pytest.mark.asyncio
@patch("services.notification_service.load_template")
@patch("services.notification_service.render_template")
@patch("services.notification_service.send_email_async", new_callable=AsyncMock)
@patch("services.notification_service.email_logs_repo.create_log")
@patch("services.notification_service.thread_service.get_last_message_id")
@patch("services.notification_service.thread_service.save_last_message_id")
async def test_notify_activity_change_async_enabled_success(
    mock_save, mock_get, mock_log, mock_send, mock_render, mock_load
):
    mock_load.return_value = "<html>{{summery}}</html>"
    mock_render.return_value = "<html>Status changed</html>"
    mock_send.return_value = {"MessageId": "MSG-999"}
    mock_get.return_value = None

    with patch.dict("os.environ", {"SES_SEND_ACTIVITY_EMAIL": "1"}):
        res = await notify_activity_change_async(
            recipients=["user@mips.com"],
            activity_summery="Status changed",
            updated_by="Admin",
            is_customer_account=True,
            org_name="Acme Corp",
            formatted_time="25-Sep-2026",
            request_link="http://link",
            request_title="PROJ-1 Test",
            bcc_recipients=["admin@mips.com"],
            cc_recipients=[],
            ticket_key="PROJ-1",
        )
        assert len(res) == 1
        assert res[0]["status"] == "sent"
        assert res[0]["message_id"] == "MSG-999"
        mock_send.assert_called_once()
        mock_log.assert_called_once()
        mock_save.assert_called_once_with("PROJ-1", "user@mips.com", f"<MSG-999@{aws_region}.amazonses.com>")

@pytest.mark.asyncio
@patch("services.notification_service.load_template")
@patch("services.notification_service.render_template")
@patch("services.notification_service.send_email_async", new_callable=AsyncMock)
@patch("services.notification_service.email_logs_repo.create_log")
@patch("services.notification_service.thread_service.get_last_message_id")
@patch("services.notification_service.thread_service.save_last_message_id")
async def test_notify_activity_change_async_exceptions_and_batch_list(
    mock_save, mock_get, mock_log, mock_send, mock_render, mock_load
):
    mock_load.return_value = "template"
    mock_render.return_value = "rendered"
    mock_get.return_value = "PREV-MSG-ID"

    # 3 recipients: 1 Exception, 1 Batch list, 1 Result without MessageId
    mock_send.side_effect = [
        Exception("SES Connection Refused"),
        [{"MessageId": "BATCH-1"}, {"MessageId": "BATCH-2"}],
        {"status_code": 200} # missing MessageId
    ]

    with patch.dict("os.environ", {"SES_SEND_ACTIVITY_EMAIL": "true"}):
        res = await notify_activity_change_async(
            recipients=["fail@mips.com", "batch@mips.com", "nodict@mips.com"],
            activity_summery="Summary",
            updated_by="Tester",
            is_customer_account=False,
            org_name="",
            formatted_time="now",
            request_link="link",
            request_title="title",
            bcc_recipients=[],
            cc_recipients=[],
            ticket_key="TICK-1",
        )

        assert len(res) == 3
        assert res[0]["status"] == "failed"
        assert "SES Connection Refused" in res[0]["error"]

        assert res[1]["status"] == "sent"
        assert res[1]["message_ids"] == ["BATCH-1", "BATCH-2"]

        assert res[2]["status"] == "sent"
        assert res[2]["message_id"] is None

        mock_log.assert_called_once()

@pytest.mark.asyncio
@patch("services.notification_service.load_template")
@patch("services.notification_service.render_template")
@patch("services.notification_service.send_email_async", new_callable=AsyncMock)
@patch("services.notification_service.email_logs_repo.create_log")
@patch("services.notification_service.thread_service.get_last_message_id")
@patch("services.notification_service.thread_service.save_last_message_id")
async def test_notify_comment_mention_async(
    mock_save, mock_get, mock_log, mock_send, mock_render, mock_load
):
    mock_load.return_value = "<html>{{comment}}</html>"
    mock_render.return_value = "<html>Mentioned</html>"
    mock_send.return_value = {"MessageId": "MSG-888"}

    with patch.dict("os.environ", {"SES_SEND_ACTIVITY_EMAIL": "true"}):
        res = await notify_comment_mention_async(
            recipients=["tagged@mips.com"],
            displayName="Tagged User",
            issue_key="PROJ-1",
            updated_by="Author",
            formatted_time="25-Sep-2026",
            request_link="http://link",
            request_title="PROJ-1 Title",
            metadata=[{"field": "comment", "comment": "Hello @Tagged User"}],
        )
        assert len(res) == 1
        assert res[0]["status"] == "sent"
        assert res[0]["message_id"] == "MSG-888"

@pytest.mark.asyncio
@patch("services.notification_service.load_template")
@patch("services.notification_service.render_template")
@patch("services.notification_service.send_email_async", new_callable=AsyncMock)
@patch("services.notification_service.email_logs_repo.create_log")
@patch("services.notification_service.thread_service.get_last_message_id")
@patch("services.notification_service.thread_service.save_last_message_id")
async def test_notify_comment_mention_async_failure_handling(
    mock_save, mock_get, mock_log, mock_send, mock_render, mock_load
):
    mock_load.return_value = "template"
    mock_render.return_value = "rendered"
    mock_send.side_effect = Exception("Mention Email Failed")

    with patch.dict("os.environ", {"SES_SEND_ACTIVITY_EMAIL": "true"}):
        res = await notify_comment_mention_async(
            recipients=["error@mips.com"],
            displayName="User",
            issue_key="KEY-10",
            updated_by="Updater",
            formatted_time="time",
            request_link="link",
            request_title="title",
            metadata=[],
        )
        assert len(res) == 1
        assert res[0]["status"] == "failed"
        assert "Mention Email Failed" in res[0]["error"]
        mock_log.assert_called_once()
