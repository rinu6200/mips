import pytest
from unittest.mock import MagicMock, patch, AsyncMock
from services.activity_logger import (
    normalize_unique_emails,
    exclude_user_email,
    check_is_assignee,
    ActivityLogger,
)

def test_normalize_unique_emails():
    assert normalize_unique_emails(None) == []
    assert normalize_unique_emails("test1@mips.com, TEST2@mips.com, test1@mips.com") == [
        "test1@mips.com",
        "test2@mips.com",
    ]
    assert normalize_unique_emails(["user1@mips.com", "USER1@MIPS.COM", "user2@mips.com", None, 123]) == [
        "user1@mips.com",
        "user2@mips.com",
    ]

def test_exclude_user_email():
    emails = ["user1@mips.com", "user2@mips.com", "user3@mips.com"]
    assert exclude_user_email(emails, "USER2@mips.com") == ["user1@mips.com", "user3@mips.com"]
    assert exclude_user_email(emails, None) == emails
    assert exclude_user_email(None, "user1@mips.com") == []

def test_check_is_assignee():
    assignees = ["dev1@mips.com", "dev2@mips.com"]
    assert check_is_assignee("DEV1@mips.com", assignees) is True
    assert check_is_assignee("dev3@mips.com", assignees) is False
    assert check_is_assignee(None, assignees) is False
    assert check_is_assignee("dev1@mips.com", None) is False

@patch("services.activity_logger.boto3.resource")
def test_activity_logger_init_and_get_user(mock_boto):
    mock_table = MagicMock()
    mock_boto.return_value.Table.return_value = mock_table
    mock_table.get_item.return_value = {"Item": {"accountId": "acc123", "email": "user@mips.com"}}

    logger_inst = ActivityLogger()
    user = logger_inst.get_user_by_account_id("acc123")
    assert user["email"] == "user@mips.com"

@patch("services.activity_logger.boto3.resource")
def test_format_changes(mock_boto):
    logger_inst = ActivityLogger()
    changes = [
        {"field": "priority", "from_lbl": "Low", "to_lbl": "High"},
        {"field": "assignee", "from_lbl": "Unassigned", "to_lbl": "Dev User"},
        {
            "field": "Watchers",
            "from_lbl": ["user1@mips.com"],
            "to_lbl": ["user1@mips.com", "user2@mips.com"],
        },
    ]

    formatted = logger_inst.format_changes(changes)
    assert len(formatted) == 3
    assert "Priority changed from 'Low' to 'High'" in formatted[0]["summary"]
    assert "Request Assigned to 'Dev User'" in formatted[1]["summary"]

@pytest.mark.asyncio
@patch("services.activity_logger.boto3.resource")
async def test_log_activity_success(mock_boto):
    mock_table = MagicMock()
    mock_boto.return_value.Table.return_value = mock_table

    logger_inst = ActivityLogger()

    with patch.object(logger_inst, "send_email_notification", new_callable=AsyncMock) as mock_send_email:
        res = await logger_inst.log(
            ticket_id="PROJ-101",
            session_data={"displayName": "Tester", "email": "tester@mips.com"},
            action="UPDATED_STATUS",
            metadata=[{"field": "status", "summary": "Status changed to Done"}],
            skip_email=True,
        )
        assert res["ticket_id"] == "PROJ-101"
        assert res["action"] == "UPDATED_STATUS"
        mock_table.put_item.assert_called_once()
        mock_send_email.assert_not_called()


@pytest.mark.asyncio
@patch("services.activity_logger.boto3.resource")
@patch("services.activity_logger.DynamoDbService")
@patch("services.activity_logger.get_jira_client")
@patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock)
async def test_comment_file_upload_skips_email_while_attachments_tab_sends_email(
    mock_notify, mock_get_jira, mock_dynamo_svc, mock_boto
):
    logger_inst = ActivityLogger()
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(
        return_value={
            "key": "PROJ-101",
            "summary": "Test Ticket",
            "attachments": [],
        }
    )
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": []})
    mock_get_jira.return_value = mock_jira

    with patch.object(
        logger_inst,
        "extract_user_emails",
        new_callable=AsyncMock,
        return_value=(
            ["reporter@customer.com"],   # reportersEmails
            ["assignee@mips.com"],       # assigneeEmails
            ["watcher@customer.com"],    # watchersEmails
            [],                          # UpdatedWatchersEmails
            [],                          # mentionUserRecipientsList
            ["internalcc@mips.com"],     # internalCcRecipientsEmails
            ["emaillist@mips.com"],      # emailListRecipientsEmails
        ),
    ):
        # 1. File uploaded via a comment (source="creation_or_comment") -> no separate FILE_UPLOAD email
        await logger_inst.send_email_notification(
            ticket_id="PROJ-101",
            item={
                "action": "FILE_UPLOAD",
                "username": "Agent User",
                "timestamp": "2026-11-05T10:00:00+00:00",
                "metadata": [
                    {
                        "field": "file",
                        "filename": "internal_doc.pdf",
                        "source": "creation_or_comment",
                        "summary": "File(s) internal_doc.pdf uploaded by Agent User",
                    }
                ],
            },
            session_data={
                "accountId": "agent-1",
                "email": "agent@mips.com",
                "accountType": "atlassian",
            },
        )
        mock_notify.assert_not_called()

        # 2. File uploaded via Attachments tab (source="attachments_tab") -> sends FILE_UPLOAD email
        await logger_inst.send_email_notification(
            ticket_id="PROJ-101",
            item={
                "action": "FILE_UPLOAD",
                "username": "Agent User",
                "timestamp": "2026-11-05T10:00:00+00:00",
                "metadata": [
                    {
                        "field": "file",
                        "filename": "public_doc.pdf",
                        "source": "attachments_tab",
                        "summary": "File(s) public_doc.pdf uploaded by Agent User",
                    }
                ],
            },
            session_data={
                "accountId": "agent-1",
                "email": "agent@mips.com",
                "accountType": "atlassian",
            },
        )
        mock_notify.assert_called_once()
