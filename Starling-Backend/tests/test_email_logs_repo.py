"""
Unit tests for EmailLogsRepo.
"""

import time
from unittest.mock import MagicMock, patch
import pytest
from services.email_logs_repo import EmailLogsRepo, RETENTION_PERIOD_SECONDS


def test_email_logs_repo_ttl_calculation():
    repo = EmailLogsRepo(table_name="test-table")
    now_epoch = int(time.time())
    ttl = repo.calculate_ttl()

    # Verify TTL is calculated ~30 days in the future
    assert ttl >= now_epoch + RETENTION_PERIOD_SECONDS - 5
    assert ttl <= now_epoch + RETENTION_PERIOD_SECONDS + 5


@patch("boto3.resource")
def test_email_logs_repo_create_log_success(mock_boto_resource):
    mock_table = MagicMock()
    mock_dynamodb = MagicMock()
    mock_dynamodb.Table.return_value = mock_table
    mock_boto_resource.return_value = mock_dynamodb

    repo = EmailLogsRepo(table_name="test-email-logs")
    log_item = repo.create_log(
        ticket_key="STARLINGEX-384",
        event_type="ACTIVITY_CHANGE",
        subject="Activity Updated on STARLINGEX-384",
        to_emails=["user1@example.com"],
        cc_emails=["watcher@example.com"],
        bcc_emails=["agent@example.com"],
        status="sent",
        message_ids=["msg-12345"],
    )

    assert log_item["ticket_key"] == "STARLINGEX-384"
    assert log_item["event_type"] == "ACTIVITY_CHANGE"
    assert log_item["to_emails"] == ["user1@example.com"]
    assert log_item["cc_emails"] == ["watcher@example.com"]
    assert log_item["bcc_emails"] == ["agent@example.com"]
    assert log_item["status"] == "sent"
    assert log_item["message_ids"] == ["msg-12345"]
    assert "log_id" in log_item
    assert "timestamp" in log_item
    assert "ttl" in log_item

    mock_table.put_item.assert_called_once_with(Item=log_item)


@patch("boto3.resource")
def test_email_logs_repo_create_log_exception_handled(mock_boto_resource):
    mock_table = MagicMock()
    mock_table.put_item.side_effect = Exception("DynamoDB connection failed")
    mock_dynamodb = MagicMock()
    mock_dynamodb.Table.return_value = mock_table
    mock_boto_resource.return_value = mock_dynamodb

    repo = EmailLogsRepo(table_name="test-email-logs")
    # Should handle Exception without raising
    log_item = repo.create_log(
        ticket_key="STARLINGEX-384",
        event_type="COMMENT_MENTION",
        subject="You were mentioned",
        to_emails=["mentioned@example.com"],
        status="failed",
        error="SES dispatch error",
    )

    assert log_item["status"] == "failed"
    assert log_item["error"] == "SES dispatch error"
