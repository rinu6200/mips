"""
Unit tests for services/training_nda_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
import services.training_nda_repo as repo_module
from botocore.exceptions import ClientError
from services.training_nda_repo import (
    TrainingNDARepo,
    NDAVersionExistsError,
    get_training_nda_repo,
    DEFAULT_TRAINING_NDA_HTML,
    DEFAULT_TRAINING_NDA_VERSION,
    ONLINE_TRAINING_NDA_PK,
)


def _patch_settings(
    region="mock-region",
    table_name="mock-admin-assignments-table",
    access_key=None,
    secret_key=None,
):
    mock_settings = MagicMock()
    mock_settings.AWS_REGION = region
    mock_settings.DYNAMODB_ADMIN_ASSIGNMENTS_TABLE = table_name
    mock_settings.AWS_ACCESS_KEY_ID = access_key
    mock_settings.AWS_SECRET_ACCESS_KEY = secret_key
    return patch("services.training_nda_repo.settings", mock_settings)


@patch("boto3.resource")
def test_training_nda_repo_init(mock_resource):
    with patch("services.training_nda_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "mock-region"
        mock_settings.DYNAMODB_ADMIN_ASSIGNMENTS_TABLE = "mock-admin-assignments-table"
        mock_settings.AWS_ACCESS_KEY_ID = "mock-key"
        mock_settings.AWS_SECRET_ACCESS_KEY = "mock-secret"

        repo = TrainingNDARepo()
        assert repo.table is not None
        mock_resource.assert_called_with(
            "dynamodb",
            region_name="mock-region",
            aws_access_key_id="mock-key",
            aws_secret_access_key="mock-secret",
        )
        mock_resource.return_value.Table.assert_called_with("mock-admin-assignments-table")

    with patch("services.training_nda_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = None
        mock_settings.DYNAMODB_ADMIN_ASSIGNMENTS_TABLE = "mock-admin-assignments-table"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        with pytest.raises(ValueError, match="AWS_REGION"):
            TrainingNDARepo()

    with patch("services.training_nda_repo.settings") as mock_settings:
        mock_settings.AWS_REGION = "mock-region"
        mock_settings.DYNAMODB_ADMIN_ASSIGNMENTS_TABLE = None
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None

        with pytest.raises(ValueError, match="DYNAMODB_ADMIN_ASSIGNMENTS_TABLE"):
            TrainingNDARepo()


@patch("boto3.resource")
def test_get_latest_agreement(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with _patch_settings():
        repo = TrainingNDARepo()
        repo.table = mock_table

        # 1. Item found in DynamoDB
        mock_table.get_item.return_value = {
            "Item": {
                "content": "<p>Updated Training NDA</p>",
                "version": "Dec 7, 2026",
                "updatedAt": "2026-12-07T00:00:00Z",
            }
        }
        res = repo.get_latest_agreement()
        assert res["version"] == "Dec 7, 2026"
        assert res["content"] == "<p>Updated Training NDA</p>"
        mock_table.get_item.assert_called_with(
            Key={"pk": ONLINE_TRAINING_NDA_PK, "sk": "LATEST"}
        )

        # 2. Item not found -> fallback to default
        mock_table.get_item.return_value = {}
        res_default = repo.get_latest_agreement()
        assert res_default["version"] == DEFAULT_TRAINING_NDA_VERSION
        assert res_default["content"] == DEFAULT_TRAINING_NDA_HTML

        # 3. Exception -> fallback to default
        mock_table.get_item.side_effect = Exception("DynamoDB error")
        res_exc = repo.get_latest_agreement()
        assert res_exc["version"] == DEFAULT_TRAINING_NDA_VERSION
        assert res_exc["content"] == DEFAULT_TRAINING_NDA_HTML


@patch("boto3.resource")
def test_get_agreement_by_version(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with _patch_settings():
        repo = TrainingNDARepo()
        repo.table = mock_table

        # 1. Default version returns hardcoded fallback without DB call
        res_def = repo.get_agreement_by_version(DEFAULT_TRAINING_NDA_VERSION)
        assert res_def["version"] == DEFAULT_TRAINING_NDA_VERSION
        assert res_def["content"] == DEFAULT_TRAINING_NDA_HTML
        mock_table.get_item.assert_not_called()

        # 2. Custom version found in DynamoDB
        mock_table.get_item.return_value = {
            "Item": {
                "content": "<p>Custom v2 NDA</p>",
                "version": "Jan 15, 2027",
                "updatedAt": "2027-01-15T00:00:00Z",
            }
        }
        res_v2 = repo.get_agreement_by_version("Jan 15, 2027")
        assert res_v2["version"] == "Jan 15, 2027"
        assert res_v2["content"] == "<p>Custom v2 NDA</p>"
        mock_table.get_item.assert_called_with(
            Key={"pk": ONLINE_TRAINING_NDA_PK, "sk": "VERSION#Jan 15, 2027"}
        )

        # 3. Missing custom version -> returns None (no silent fallback to wrong NDA)
        mock_table.get_item.return_value = {}
        assert repo.get_agreement_by_version("Unknown Version") is None

        # 4. DB exception -> propagates error (no silent fallback to wrong NDA)
        mock_table.get_item.side_effect = RuntimeError("Read error")
        with pytest.raises(RuntimeError):
            repo.get_agreement_by_version("Jan 15, 2027")


@patch("boto3.resource")
def test_save_agreement_writes_version_and_latest(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with _patch_settings():
        repo = TrainingNDARepo()
        repo.table = mock_table

        repo.save_agreement("<p>New NDA</p>", "Dec 7, 2026")

        assert mock_table.put_item.call_count == 2
        assert mock_table.put_item.call_args_list[0].kwargs["ConditionExpression"] == "attribute_not_exists(sk)"
        items = [call.kwargs["Item"] for call in mock_table.put_item.call_args_list]
        assert items[0]["pk"] == "CONFIG#ONLINE_TRAINING_NDA"
        assert items[0]["sk"] == "VERSION#Dec 7, 2026"
        assert items[0]["content"] == "<p>New NDA</p>"
        assert items[0]["version"] == "Dec 7, 2026"
        assert items[0]["updatedAt"].endswith("Z")
        assert "+00:00Z" not in items[0]["updatedAt"]

        assert items[1]["pk"] == "CONFIG#ONLINE_TRAINING_NDA"
        assert items[1]["sk"] == "LATEST"
        assert items[1]["content"] == "<p>New NDA</p>"
        assert items[1]["version"] == "Dec 7, 2026"
        assert items[1]["updatedAt"].endswith("Z")
        assert "+00:00Z" not in items[1]["updatedAt"]

        # Duplicate version raises NDAVersionExistsError and does not update LATEST
        mock_table.put_item.reset_mock()
        mock_table.put_item.side_effect = ClientError(
            {"Error": {"Code": "ConditionalCheckFailedException", "Message": "exists"}},
            "PutItem",
        )
        with pytest.raises(NDAVersionExistsError):
            repo.save_agreement("<p>Overwrite</p>", "Dec 7, 2026")
        assert mock_table.put_item.call_count == 1

        # Reserved default version cannot be overwritten
        with pytest.raises(NDAVersionExistsError):
            repo.save_agreement("<p>Overwrite Default</p>", DEFAULT_TRAINING_NDA_VERSION)


@patch("boto3.resource")
def test_version_exists(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with _patch_settings():
        repo = TrainingNDARepo()
        repo.table = mock_table

        assert repo.version_exists(DEFAULT_TRAINING_NDA_VERSION) is True
        assert repo.version_exists("") is False

        # Matches LATEST
        mock_table.get_item.return_value = {"Item": {"version": "Dec 7, 2026"}}
        assert repo.version_exists("Dec 7, 2026") is True

        # Unknown version
        mock_table.get_item.return_value = {}
        assert repo.version_exists("Fake Version") is False


@patch("boto3.resource")
def test_get_training_nda_repo_singleton(mock_resource):
    repo_module._repo_instance = None
    with _patch_settings():
        r1 = get_training_nda_repo()
        r2 = get_training_nda_repo()
        assert r1 is r2
    repo_module._repo_instance = None
