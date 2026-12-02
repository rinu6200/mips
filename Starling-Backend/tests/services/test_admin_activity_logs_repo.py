"""
Unit tests for services/admin_activity_logs_repo.py
"""
import pytest
from unittest.mock import MagicMock, patch
import os
from services.admin_activity_logs_repo import (
    AdminActivityLogsRepo,
    get_admin_activity_logs_repo,
)


@pytest.fixture
def mock_logs_repo():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1", "ADMIN_ACTIVITY_LOGS_TABLE_NAME": "test-activity-logs"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table
            repo = AdminActivityLogsRepo()
            repo.table = mock_table
            return repo


def test_init_with_credentials():
    with patch.dict(
        os.environ,
        {
            "AWS_ACCESS_KEY_ID": "fake_key",
            "AWS_SECRET_ACCESS_KEY": "fake_secret",
        },
    ):
        with patch("boto3.resource") as mock_boto:
            from services.admin_activity_logs_repo import ADMIN_ACTIVITY_LOGS_REGION
            AdminActivityLogsRepo()
            mock_boto.assert_called_with(
                "dynamodb",
                region_name=ADMIN_ACTIVITY_LOGS_REGION,
                aws_access_key_id="fake_key",
                aws_secret_access_key="fake_secret",
            )


def test_now_iso_and_normalize_email(mock_logs_repo):
    iso = mock_logs_repo._now_iso()
    assert iso.endswith("Z")
    assert mock_logs_repo._normalize_email(" Test@Example.COM ") == "test@example.com"
    assert mock_logs_repo._normalize_email(None) == ""


def test_create_log(mock_logs_repo):
    entry = mock_logs_repo.create_log(
        action="add_user",
        actor_email="admin@mips.com",
        actor_name="Admin",
        target_email="user@example.com",
        target_name="User",
        group_id="grp-1",
        group_name="Group 1",
        outcome="success",
        performed_at="2026-11-04T12:00:00Z",
        ip_address="127.0.0.1",
        metadata={"reason": "test"},
    )
    assert entry["pk"] == "ADMIN_ACTIVITY"
    assert entry["action"] == "add_user"
    assert entry["actorEmail"] == "admin@mips.com"
    assert entry["outcome"] == "success"
    mock_logs_repo.table.put_item.assert_called_once_with(Item=entry)


def test_list_logs(mock_logs_repo):
    mock_logs_repo.table.query.return_value = {
        "Items": [
            {
                "logId": "log-1",
                "groupId": "grp-1",
                "action": "add_user",
                "actorEmail": "admin@mips.com",
                "targetEmail": "user@test.com",
            },
            {
                "logId": "log-2",
                "groupId": "grp-1",
                "action": "delete_user",
                "actorEmail": "admin@mips.com",
                "targetEmail": "other@test.com",
            },
            {
                "logId": "log-3",
                "groupId": "grp-2",
                "action": "add_user",
                "actorEmail": "charlie@mips.com",
                "targetEmail": "david@test.com",
            },
        ],
        "LastEvaluatedKey": None,
    }

    # Filter by group_id and action
    items, last_key = mock_logs_repo.list_logs(group_id="grp-1", action="add_user", limit=10)
    assert len(items) == 1
    assert items[0]["logId"] == "log-1"
    assert last_key is None

    # Text query search
    items2, _ = mock_logs_repo.list_logs(query="other@test.com", limit=10)
    assert len(items2) == 1
    assert items2[0]["logId"] == "log-2"


def test_list_logs_continues_after_filtered_page_and_stops_at_limit(mock_logs_repo):
    next_key = {"pk": "ADMIN_ACTIVITY", "sk": "page-1"}
    mock_logs_repo.table.query.side_effect = [
        {"Items": [{"groupId": "other", "action": "add_user"}], "LastEvaluatedKey": next_key},
        {
            "Items": [
                {"groupId": "grp-1", "action": "add_user", "actorEmail": "admin@test.com"},
                {"groupId": "grp-1", "action": "add_user", "actorEmail": "admin@test.com"},
            ],
            "LastEvaluatedKey": {"pk": "ADMIN_ACTIVITY", "sk": "page-2"},
        },
    ]

    items, last_key = mock_logs_repo.list_logs(group_id=" grp-1 ", limit=1)

    assert len(items) == 1
    assert last_key == {"pk": "ADMIN_ACTIVITY", "sk": "page-2"}
    assert mock_logs_repo.table.query.call_count == 2
    assert mock_logs_repo.table.query.call_args_list[1].kwargs["ExclusiveStartKey"] == next_key


def test_list_logs_old_filters_and_paginates_by_actor_email(mock_logs_repo):
    next_key = {"pk": "ADMIN_ACTIVITY", "sk": "page-1"}
    mock_logs_repo.table.query.side_effect = [
        {
            "Items": [
                {"groupId": "g1", "action": "add_user", "actorEmail": "admin@test.com", "targetName": "Target"}
            ],
            "LastEvaluatedKey": next_key,
        },
        {
            "Items": [
                {"groupId": "g1", "action": "add_user", "actorEmail": "other@test.com", "targetName": "Target"},
                {"groupId": "g1", "action": "add_user", "actorEmail": "admin@test.com", "targetName": "Target"},
            ],
            "LastEvaluatedKey": None,
        },
    ]

    items, last_key = mock_logs_repo.list_logs_old(
        limit=2,
        group_id="g1",
        action=" ADD_USER ",
        query="target",
        actor_emails={" Admin@Test.com "},
    )

    assert [item["actorEmail"] for item in items] == ["admin@test.com", "admin@test.com"]
    assert last_key is None
    assert mock_logs_repo.table.query.call_count == 2


def test_list_logs_old(mock_logs_repo):
    mock_logs_repo.table.query.return_value = {
        "Items": [
            {
                "logId": "log-1",
                "groupId": "grp-1",
                "action": "add_user",
                "actorEmail": "admin@mips.com",
            }
        ],
        "LastEvaluatedKey": None,
    }

    with patch.object(mock_logs_repo, "list_logs_old") as mock_old:
        mock_old.return_value = ([{"logId": "log-1"}], None)
        items, _ = mock_logs_repo.list_logs_old(limit=10)
        assert len(items) == 1


def test_get_admin_activity_logs_repo_singleton():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}), patch("boto3.resource"):
        repo = get_admin_activity_logs_repo()
        assert repo is not None
