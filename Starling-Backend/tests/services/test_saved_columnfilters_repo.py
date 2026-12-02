"""
Unit tests for services/saved_columnfilters_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from botocore.exceptions import ClientError
from services.saved_columnfilters_repo import (
    SavedFiltersRepo as SavedColumnFiltersRepo,
    get_saved_filters_repo as get_saved_columnfilters_repo,
)


@patch("boto3.resource")
def test_saved_columnfilters_repo_init(mock_resource):
    with patch("services.saved_columnfilters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_COLUMN_FILTERS_TABLE = "col-filters-table"
        mock_settings.AWS_ACCESS_KEY_ID = "key"
        mock_settings.AWS_SECRET_ACCESS_KEY = "sec"

        repo = SavedColumnFiltersRepo()
        assert repo.table is not None

        mock_settings.AWS_REGION = None
        with pytest.raises(ValueError):
            SavedColumnFiltersRepo()


@patch("boto3.resource")
def test_get_and_update_saved_preferences(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch("services.saved_columnfilters_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-west-2"
        mock_settings.DYNAMODB_SAVED_COLUMN_FILTERS_TABLE = "tab"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        repo = SavedColumnFiltersRepo()
        repo.table = mock_table

        # 1. Get preferences: item exists
        mock_table.get_item.return_value = {"Item": {"preferences": {"cols": ["id", "title"]}}}
        prefs = repo.get_saved_preferences("USER@mips.com ")
        assert prefs == {"cols": ["id", "title"]}

        # 2. Get preferences: item not found
        mock_table.get_item.return_value = {}
        assert repo.get_saved_preferences("user@mips.com") == {}

        # 3. Get preferences: error raises
        mock_table.get_item.side_effect = ClientError({"Error": {"Code": "500"}}, "get_item")
        with pytest.raises(ClientError):
            repo.get_saved_preferences("user@mips.com")

        # 4. Update preference: value given
        mock_table.update_item.side_effect = [
            {},  # step 1 ensure map
            {"Attributes": {"preferences": {"cols": ["id"]}}},  # step 2 set val
        ]
        res_up = repo.update_saved_preference("user@mips.com", "cols", ["id"])
        assert res_up == {"cols": ["id"]}

        # 5. Update preference with None calls remove_saved_preference
        mock_table.update_item.side_effect = [
            {"Attributes": {"preferences": {}}}
        ]
        res_del = repo.update_saved_preference("user@mips.com", "cols", None)
        assert res_del == {}

        # 6. Remove preference when ValidationException occurs (no-op)
        mock_table.get_item.side_effect = None
        mock_table.get_item.return_value = {"Item": {"preferences": {}}}
        mock_table.update_item.side_effect = ClientError({"Error": {"Code": "ValidationException"}}, "update_item")
        assert repo.remove_saved_preference("user@mips.com", "cols") == {}

        # 7. Remove preference generic ClientError raises
        mock_table.update_item.side_effect = ClientError({"Error": {"Code": "InternalServerError"}}, "update_item")
        with pytest.raises(ClientError):
            repo.remove_saved_preference("user@mips.com", "cols")


def test_saved_columnfilters_repo_singleton():
    with patch("services.saved_columnfilters_repo.SavedFiltersRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.saved_columnfilters_repo._saved_filters_repo", None):
            r1 = get_saved_columnfilters_repo()
            r2 = get_saved_columnfilters_repo()
            assert r1 is r2

