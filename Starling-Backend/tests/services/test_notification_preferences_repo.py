"""
Unit tests for services/notification_preferences_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from botocore.exceptions import ClientError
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

        # 3. Missing row: strongly consistent pre-read + conditional metadata writes
        mock_table.get_item.return_value = {}
        prefs = [
            {"l1Id": "l1-1", "allL2": True},
            {"l1Id": "l1-2", "allL2": False, "l2Ids": ["l2-a", "l2-b", " "]},
        ]
        repo.update_notification_preferences(
            "acc-1",
            prefs,
            display_name="Jane Agent",
            email="jane.agent@mips.com",
            role="Agent",
        )
        mock_table.get_item.assert_called_with(Key={"accountId": "acc-1"}, ConsistentRead=True)
        mock_table.update_item.assert_called_once()
        call_kwargs = mock_table.update_item.call_args.kwargs
        assert call_kwargs["Key"] == {"accountId": "acc-1"}
        assert "displayName = :displayName" in call_kwargs["UpdateExpression"]
        assert "email = :email" in call_kwargs["UpdateExpression"]
        assert "#role = :role" in call_kwargs["UpdateExpression"]
        assert call_kwargs["ExpressionAttributeNames"] == {"#role": "role"}
        assert call_kwargs["ExpressionAttributeValues"][":displayName"] == "Jane Agent"
        assert call_kwargs["ExpressionAttributeValues"][":email"] == "jane.agent@mips.com"
        assert call_kwargs["ExpressionAttributeValues"][":role"] == "Agent"
        assert call_kwargs["ExpressionAttributeValues"][":nullType"] == "NULL"
        assert call_kwargs["ExpressionAttributeValues"][":emptyStr"] == ""
        assert "attribute_not_exists(displayName)" in call_kwargs["ConditionExpression"]
        assert "attribute_not_exists(email)" in call_kwargs["ConditionExpression"]
        assert "attribute_not_exists(#role)" in call_kwargs["ConditionExpression"]

        # 3b. Existing row with empty ("") / whitespace / None overwrites them conditionally, preserves existing role
        mock_table.update_item.reset_mock()
        mock_table.get_item.return_value = {
            "Item": {
                "accountId": "acc-1",
                "displayName": "   ",
                "email": None,
                "role": "CAE",
            }
        }
        repo.update_notification_preferences(
            "acc-1",
            [{"l1Id": "1", "allL2": True}],
            display_name="Jane Agent",
            email="jane.agent@mips.com",
            role="Agent",
        )
        call_kwargs = mock_table.update_item.call_args.kwargs
        assert "displayName = :displayName" in call_kwargs["UpdateExpression"]
        assert "email = :email" in call_kwargs["UpdateExpression"]
        assert "#role" not in call_kwargs["UpdateExpression"]
        assert "ExpressionAttributeNames" not in call_kwargs
        assert "displayName = :prev_displayName" in call_kwargs["ConditionExpression"]
        assert call_kwargs["ExpressionAttributeValues"][":prev_displayName"] == "   "
        assert "#role" not in call_kwargs["ConditionExpression"]

        # 3c. Existing row with populated displayName, email, and role leaves all three untouched (no ConditionExpression)
        mock_table.update_item.reset_mock()
        mock_table.get_item.return_value = {
            "Item": {
                "accountId": "acc-1",
                "displayName": "Existing Name",
                "email": "existing@mips.com",
                "role": "Agent",
            }
        }
        repo.update_notification_preferences(
            "acc-1",
            [{"l1Id": "1", "allL2": True}],
            display_name="Jane Agent",
            email="jane.agent@mips.com",
            role="Agent",
        )
        call_kwargs = mock_table.update_item.call_args.kwargs
        assert "displayName" not in call_kwargs["UpdateExpression"]
        assert "email" not in call_kwargs["UpdateExpression"]
        assert "#role" not in call_kwargs["UpdateExpression"]
        assert "ConditionExpression" not in call_kwargs
        assert ":nullType" not in call_kwargs["ExpressionAttributeValues"]
        assert ":emptyStr" not in call_kwargs["ExpressionAttributeValues"]

        # 3d. Omitting optional display_name / email on missing row still sets role conditionally
        mock_table.update_item.reset_mock()
        mock_table.get_item.return_value = {}
        repo.update_notification_preferences("acc-1", [{"l1Id": "1", "allL2": True}])
        call_kwargs = mock_table.update_item.call_args.kwargs
        assert "displayName" not in call_kwargs["UpdateExpression"]
        assert "email" not in call_kwargs["UpdateExpression"]
        assert "#role = :role" in call_kwargs["UpdateExpression"]
        assert call_kwargs["ExpressionAttributeValues"][":role"] == "Agent"
        assert "attribute_not_exists(#role)" in call_kwargs["ConditionExpression"]

        # 3e. Concurrent write detected via ConditionalCheckFailedException: retries and preserves newly filled fields
        mock_table.update_item.reset_mock()
        mock_table.get_item.reset_mock()
        cond_err = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "Conditional check failed"}},
            "UpdateItem",
        )
        mock_table.get_item.side_effect = [
            {"Item": {"accountId": "acc-1", "displayName": "", "email": "", "role": "Agent"}},
            {"Item": {"accountId": "acc-1", "displayName": "Concurrent Name", "email": "concurrent@mips.com", "role": "Agent"}},
        ]
        mock_table.update_item.side_effect = [cond_err, {}]
        repo.update_notification_preferences(
            "acc-1",
            [{"l1Id": "1", "allL2": True}],
            display_name="Jane Agent",
            email="jane.agent@mips.com",
            role="Agent",
        )
        assert mock_table.get_item.call_count == 2
        assert mock_table.update_item.call_count == 2
        retry_kwargs = mock_table.update_item.call_args_list[1].kwargs
        assert "displayName" not in retry_kwargs["UpdateExpression"]
        assert "email" not in retry_kwargs["UpdateExpression"]
        assert "ConditionExpression" not in retry_kwargs

        # 3f. Exhausting ConditionalCheckFailedException retries raises ClientError
        mock_table.get_item.side_effect = None
        mock_table.get_item.return_value = {}
        mock_table.update_item.reset_mock()
        mock_table.update_item.side_effect = cond_err
        with pytest.raises(ClientError):
            repo.update_notification_preferences(
                "acc-1",
                [{"l1Id": "1", "allL2": True}],
                display_name="Jane Agent",
                email="jane.agent@mips.com",
                role="Agent",
            )
        assert mock_table.update_item.call_count == 3

        # 3g. Pre-read failure propagates error instead of silently skipping backfill
        mock_table.update_item.reset_mock()
        mock_table.update_item.side_effect = None
        mock_table.get_item.side_effect = RuntimeError("Temporary read error")
        with pytest.raises(RuntimeError, match="Temporary read error"):
            repo.update_notification_preferences(
                "acc-1",
                [{"l1Id": "1", "allL2": True}],
                display_name="Jane Agent",
                email="jane.agent@mips.com",
                role="Agent",
            )
        mock_table.update_item.assert_not_called()

        # 4. Exception raises
        mock_table.get_item.side_effect = None
        mock_table.get_item.return_value = {}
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

