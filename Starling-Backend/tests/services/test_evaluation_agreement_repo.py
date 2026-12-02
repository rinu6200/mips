"""
Unit tests for services/evaluation_agreement_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from services.evaluation_agreement_repo import (
    EvaluationAgreementRepo,
    get_evaluation_agreement_repo,
    DEFAULT_AGREEMENT_HTML,
)


@patch("boto3.resource")
def test_evaluation_agreement_repo_init(mock_resource):
    with patch.dict("os.environ", {
        "AWS_REGION": "us-west-2",
        "DYNAMODB_ADMIN_ASSIGNMENTS_TABLE": "assign-table",
        "AWS_ACCESS_KEY_ID": "k",
        "AWS_SECRET_ACCESS_KEY": "s",
    }):
        repo = EvaluationAgreementRepo()
        assert repo.table is not None

    with patch.dict("os.environ", {"AWS_REGION": ""}, clear=True):
        with pytest.raises(ValueError):
            EvaluationAgreementRepo()


@patch("boto3.resource")
def test_get_latest_agreement(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = EvaluationAgreementRepo()
        repo.table = mock_table

        # 1. Item found in DynamoDB
        mock_table.get_item.return_value = {
            "Item": {
                "content": "<p>Updated</p>",
                "version": "June 1, 2026",
                "updatedAt": "2026-06-01T00:00:00Z"
            }
        }
        res = repo.get_latest_agreement()
        assert res["version"] == "June 1, 2026"
        assert res["content"] == "<p>Updated</p>"

        # 2. Item not found -> fallback to default
        mock_table.get_item.return_value = {}
        res_default = repo.get_latest_agreement()
        assert res_default["version"] == "May 29, 2026"
        assert res_default["content"] == DEFAULT_AGREEMENT_HTML

        # 3. Exception -> fallback to default
        mock_table.get_item.side_effect = Exception("DB error")
        res_exc = repo.get_latest_agreement()
        assert res_exc["version"] == "May 29, 2026"


@patch("boto3.resource")
def test_get_agreement_by_version(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = EvaluationAgreementRepo()
        repo.table = mock_table

        # 1. Matches default version directly
        res_def = repo.get_agreement_by_version("May 29, 2026")
        assert res_def["version"] == "May 29, 2026"
        mock_table.get_item.assert_not_called()

        # 2. Found custom version in DynamoDB
        mock_table.get_item.return_value = {
            "Item": {
                "content": "<p>v2</p>",
                "version": "v2",
                "updatedAt": "2026-07-01T00:00:00Z"
            }
        }
        res_v2 = repo.get_agreement_by_version("v2")
        assert res_v2["version"] == "v2"

        # 3. Custom version not found -> fallback to default
        mock_table.get_item.return_value = {}
        res_missing = repo.get_agreement_by_version("v99")
        assert res_missing["version"] == "May 29, 2026"

        # 4. Exception -> fallback to default
        mock_table.get_item.side_effect = Exception("Lookup failed")
        res_err = repo.get_agreement_by_version("v_err")
        assert res_err["version"] == "May 29, 2026"


@patch("boto3.resource")
def test_save_agreement(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = EvaluationAgreementRepo()
        repo.table = mock_table

        repo.save_agreement("<p>New Version</p>", "v3")
        assert mock_table.put_item.call_count == 2


def test_get_evaluation_agreement_repo_singleton():
    with patch("services.evaluation_agreement_repo.EvaluationAgreementRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.evaluation_agreement_repo._repo_instance", None):
            r1 = get_evaluation_agreement_repo()
            r2 = get_evaluation_agreement_repo()
            assert r1 is r2

