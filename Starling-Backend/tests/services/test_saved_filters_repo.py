"""
Unit tests for services/saved_filters_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from services.saved_filters_repo import (
    SavedFiltersRepo,
    get_saved_filters_repo,
)


@patch("boto3.resource")
def test_saved_filters_repo_init(mock_resource):
    with patch("services.saved_filters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_FILTERS_TABLE = "saved-filters-table"
        mock_settings.AWS_ACCESS_KEY_ID = "key"
        mock_settings.AWS_SECRET_ACCESS_KEY = "sec"

        repo = SavedFiltersRepo()
        assert repo.table is not None

        # Missing region
        mock_settings.AWS_REGION = None
        with pytest.raises(ValueError) as exc:
            SavedFiltersRepo()
        assert "AWS_REGION not set" in str(exc.value)


@patch("boto3.resource")
def test_get_saved_filters(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch("services.saved_filters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_FILTERS_TABLE = "tab"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        repo = SavedFiltersRepo()
        repo.table = mock_table

        # 1. Success with pagination
        mock_table.scan.side_effect = [
            {
                "Items": [
                    {"id": "f1", "email": "user@mips.com", "name": "Filter 1", "createdAt": "2026-11-01T00:00:00Z"},
                ],
                "LastEvaluatedKey": "k1",
            },
            {
                "Items": [
                    {"id": "f2", "email": "user@mips.com", "name": "Filter 2", "createdAt": "2026-11-02T00:00:00Z"},
                ],
            },
        ]
        filters = repo.get_saved_filters("USER@MIPS.COM ")
        assert len(filters) == 2
        # Clean item removed email and sorted descending by createdAt
        assert "email" not in filters[0]
        assert filters[0]["id"] == "f2"
        assert filters[1]["id"] == "f1"

        # 2. Exception returns empty list
        mock_table.scan.side_effect = Exception("DB timeout")
        assert repo.get_saved_filters("user@mips.com") == []


@patch("boto3.resource")
def test_create_saved_filter(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch("services.saved_filters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_FILTERS_TABLE = "tab"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        repo = SavedFiltersRepo()
        repo.table = mock_table

        # Success
        item = repo.create_saved_filter(
            email="test@mips.com",
            name="My Filter",
            tab="all",
            filters={"status": "open"}
        )
        assert item["name"] == "My Filter"
        assert item["tab"] == "all"
        assert "email" not in item
        mock_table.put_item.assert_called_once()

        # Error
        mock_table.put_item.side_effect = Exception("Put failed")
        with pytest.raises(Exception):
            repo.create_saved_filter("test@mips.com", "Fail", "all", {})


@patch("boto3.resource")
def test_update_and_delete_saved_filter(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    # Mock ConditionalCheckFailedException
    class MockCondException(Exception):
        pass

    mock_table.meta.client.exceptions.ConditionalCheckFailedException = MockCondException

    with patch("services.saved_filters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_FILTERS_TABLE = "tab"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        repo = SavedFiltersRepo()
        repo.table = mock_table

        # 1. Update success with filters dict
        mock_table.update_item.return_value = {
            "Attributes": {"id": "f1", "name": "New Name", "email": "u@mips.com", "filters": {"k": "v"}}
        }
        res_up = repo.update_saved_filter("u@mips.com", "f1", "New Name", {"k": "v"})
        assert res_up["name"] == "New Name"
        assert "email" not in res_up

        # 2. Update without filters dict
        repo.update_saved_filter("u@mips.com", "f1", "New Name", filters=None)

        # 3. Update not found / not owned
        mock_table.update_item.side_effect = MockCondException("Not found")
        assert repo.update_saved_filter("u@mips.com", "f1", "New Name") is None

        # 4. Update generic error
        mock_table.update_item.side_effect = RuntimeError("Fatal DB")
        with pytest.raises(RuntimeError):
            repo.update_saved_filter("u@mips.com", "f1", "New Name")

        # 5. Delete success
        mock_table.delete_item.side_effect = None
        assert repo.delete_saved_filter("u@mips.com", "f1") is True

        # 6. Delete condition failed
        mock_table.delete_item.side_effect = MockCondException("Not owned")
        assert repo.delete_saved_filter("u@mips.com", "f1") is False

        # 7. Delete generic error
        mock_table.delete_item.side_effect = RuntimeError("Delete error")
        with pytest.raises(RuntimeError):
            repo.delete_saved_filter("u@mips.com", "f1")


def test_get_saved_filters_repo_singleton():
    with patch("services.saved_filters_repo.SavedFiltersRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.saved_filters_repo._saved_filters_repo", None):
            r1 = get_saved_filters_repo()
            r2 = get_saved_filters_repo()
            assert r1 is r2

