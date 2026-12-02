"""
Unit tests for services/notification_preferences_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from services.notification_preferences_repo import (
    NotificationPreferencesRepo,
    get_notification_preferences_repo,
)


@patch("boto3.resource")
def test_notification_preferences_repo_init(mock_resource):
    with patch.dict("os.environ", {
        "AWS_REGION": "us-west-2",
        "DYNAMODB_STARLING_JSM_AGENTS_TABLE": "agents-table",
        "AWS_ACCESS_KEY_ID": "k",
        "AWS_SECRET_ACCESS_KEY": "s",
    }):
        repo = NotificationPreferencesRepo()
        assert repo.table is not None

    with patch.dict("os.environ", {"AWS_REGION": ""}, clear=True):
        with pytest.raises(ValueError):
            NotificationPreferencesRepo()


@patch("boto3.resource")
def test_update_notification_preferences(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_STARLING_JSM_AGENTS_TABLE": "t"}):
        repo = NotificationPreferencesRepo()
        repo.table = mock_table

        # 1. Missing accountId
        with pytest.raises(ValueError) as exc:
            repo.update_notification_preferences("", [])
        assert "accountId is required" in str(exc.value)

        # 2. Missing l1Id in preference
        with pytest.raises(ValueError) as exc:
            repo.update_notification_preferences("acc-1", [{"l1Id": ""}])
        assert "l1Id is required" in str(exc.value)

        # 3. Successful update with allL2=True and allL2=False
        prefs = [
            {"l1Id": "l1-1", "allL2": True},
            {"l1Id": "l1-2", "allL2": False, "l2Ids": ["l2-a", "l2-b", " "]},
        ]
        repo.update_notification_preferences("acc-1", prefs)
        mock_table.update_item.assert_called_once()

        # 4. Exception raises
        mock_table.update_item.side_effect = RuntimeError("DB down")
        with pytest.raises(RuntimeError):
            repo.update_notification_preferences("acc-1", [{"l1Id": "1", "allL2": True}])


@patch("boto3.resource")
def test_get_notification_preferences(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_STARLING_JSM_AGENTS_TABLE": "t"}):
        repo = NotificationPreferencesRepo()
        repo.table = mock_table

        # 1. Missing accountId
        with pytest.raises(ValueError):
            repo.get_notification_preferences("")

        # 2. Success with preferences
        mock_table.get_item.return_value = {"Item": {"notificationPreferences": [{"l1Id": "1"}]}}
        res = repo.get_notification_preferences("acc-1")
        assert len(res) == 1

        # 3. Success empty Item
        mock_table.get_item.return_value = {}
        assert repo.get_notification_preferences("acc-1") == []

        # 4. Error raises
        mock_table.get_item.side_effect = RuntimeError("Fail")
        with pytest.raises(RuntimeError):
            repo.get_notification_preferences("acc-1")


def test_notification_preferences_repo_singleton():
    with patch("services.notification_preferences_repo.NotificationPreferencesRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.notification_preferences_repo._notification_preferences_repo", None):
            r1 = get_notification_preferences_repo()
            r2 = get_notification_preferences_repo()
            assert r1 is r2

