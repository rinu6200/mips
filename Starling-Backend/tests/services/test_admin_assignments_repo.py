"""
Unit tests for services/admin_assignments_repo.py
"""
import pytest
from unittest.mock import MagicMock, patch
import os
from services.admin_assignments_repo import (
    AdminAssignmentsRepo,
    get_admin_assignments_repo,
)


@pytest.fixture
def mock_repo():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1", "DYNAMODB_ADMIN_ASSIGNMENTS_TABLE": "test-table"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table
            repo = AdminAssignmentsRepo()
            repo.table = mock_table
            return repo


def test_init_missing_region():
    with patch.dict(os.environ, {}, clear=True):
        with pytest.raises(ValueError, match="AWS_REGION not set"):
            AdminAssignmentsRepo()


def test_init_with_credentials():
    with patch.dict(
        os.environ,
        {
            "AWS_REGION": "us-east-1",
            "AWS_ACCESS_KEY_ID": "fake_key",
            "AWS_SECRET_ACCESS_KEY": "fake_secret",
        },
    ):
        with patch("boto3.resource") as mock_boto:
            repo = AdminAssignmentsRepo()
            mock_boto.assert_called_with(
                "dynamodb",
                region_name="us-east-1",
                aws_access_key_id="fake_key",
                aws_secret_access_key="fake_secret",
            )


def test_helpers(mock_repo):
    assert mock_repo._normalize_email(" User@Example.COM ") == "user@example.com"
    assert mock_repo._group_pk("grp-1") == "GROUP#grp-1"
    assert mock_repo._admin_sk("user@example.com") == "ADMIN#user@example.com"
    assert mock_repo._admin_gsi1pk("user@example.com") == "ADMIN#user@example.com"
    assert mock_repo._admin_gsi1sk("grp-1") == "GROUP#grp-1"
    assert mock_repo._group_domains_sk() == "CONFIG#GROUP_DOMAINS"
    assert mock_repo._normalize_domain(" @Example.COM ") == "example.com"
    assert mock_repo._normalize_available_domains(["Example.COM", "test.org", ""]) == ["example.com", "test.org"]


def test_get_assignment_records_for_group(mock_repo):
    mock_repo.table.query.return_value = {
        "Items": [
            {"adminEmail": "beta@mips.com"},
            {"adminEmail": "alpha@mips.com"},
        ]
    }
    records = mock_repo.get_assignment_records_for_group("grp-1")
    assert len(records) == 2
    assert records[0]["adminEmail"] == "alpha@mips.com"

    mock_repo.table.query.side_effect = Exception("DB error")
    assert mock_repo.get_assignment_records_for_group("grp-1") == []


def test_get_assignment_for_admin(mock_repo):
    mock_repo.table.get_item.return_value = {"Item": {"adminEmail": "a@mips.com"}}
    assert mock_repo.get_assignment_for_admin("grp-1", "a@mips.com") == {"adminEmail": "a@mips.com"}

    mock_repo.table.get_item.side_effect = Exception("DB error")
    assert mock_repo.get_assignment_for_admin("grp-1", "a@mips.com") is None


def test_get_admins_for_group(mock_repo):
    mock_repo.get_assignment_records_for_group = MagicMock(return_value=[
        {"adminEmail": "b@mips.com"},
        {"adminEmail": "a@mips.com"},
        {"adminEmail": "a@mips.com"},
    ])
    admins = mock_repo.get_admins_for_group("grp-1")
    assert admins == ["a@mips.com", "b@mips.com"]


def test_get_groups_for_admin(mock_repo):
    mock_repo.table.query.return_value = {
        "Items": [{"groupId": "g2"}, {"groupId": "g1"}, {"groupId": "g1"}]
    }
    groups = mock_repo.get_groups_for_admin("a@mips.com")
    assert groups == ["g1", "g2"]

    mock_repo.table.query.side_effect = Exception("DB error")
    assert mock_repo.get_groups_for_admin("a@mips.com") == []


def test_get_group_allowed_domains(mock_repo):
    mock_repo.table.get_item.return_value = {
        "Item": {"allowedDomains": ["Mips.com", "partner.org"]}
    }
    domains = mock_repo.get_group_allowed_domains("grp-1")
    assert domains == ["mips.com", "partner.org"]

    mock_repo.table.get_item.side_effect = Exception("DB error")
    assert mock_repo.get_group_allowed_domains("grp-1") == []


def test_set_group_allowed_domains(mock_repo):
    with pytest.raises(ValueError, match="groupId is required"):
        mock_repo.set_group_allowed_domains("", ["mips.com"], "admin@mips.com")

    mock_repo.table.get_item.return_value = {"Item": {"createdAt": "2026-01-01T00:00:00Z"}}
    mock_repo.set_group_allowed_domains("grp-1", ["mips.com"], "admin@mips.com")
    mock_repo.table.put_item.assert_called_once()


def test_set_group_allowed_domains_reraises_write_error(mock_repo):
    mock_repo.table.get_item.side_effect = RuntimeError("DB error")
    with pytest.raises(RuntimeError, match="DB error"):
        mock_repo.set_group_allowed_domains("grp-1", ["mips.com"], "admin@mips.com")


def test_get_all_group_allowed_domains(mock_repo):
    mock_repo.table.scan.return_value = {
        "Items": [
            {"groupId": "g1", "allowedDomains": ["domain1.com"]},
            {"groupId": "g2", "allowedDomains": ["domain2.com"]},
        ]
    }
    res = mock_repo.get_all_group_allowed_domains()
    assert res == {"g1": ["domain1.com"], "g2": ["domain2.com"]}

    mock_repo.table.scan.side_effect = Exception("DB error")
    assert mock_repo.get_all_group_allowed_domains() == {}


def test_get_all_group_allowed_domains_skips_records_without_group_id(mock_repo):
    mock_repo.table.scan.return_value = {
        "Items": [
            {"allowedDomains": ["ignored.com"]},
            {"groupId": "grp-1", "allowedDomains": ["MIPS.COM", "", None]},
        ]
    }

    assert mock_repo.get_all_group_allowed_domains() == {"grp-1": ["mips.com"]}


def test_set_group_admins(mock_repo):
    with pytest.raises(ValueError, match="groupId is required"):
        mock_repo.set_group_admins("", ["admin@mips.com"], "actor@mips.com")

    with pytest.raises(ValueError, match="Invalid admin email"):
        mock_repo.set_group_admins("grp-1", ["not-an-email"], "actor@mips.com")

    mock_repo.get_assignment_records_for_group = MagicMock(return_value=[
        {"adminEmail": "old_admin@mips.com"},
    ])
    mock_batch = MagicMock()
    mock_repo.table.batch_writer.return_value.__enter__.return_value = mock_batch

    mock_repo.set_group_admins("grp-1", ["new_admin@mips.com"], "actor@mips.com")
    mock_batch.delete_item.assert_called_once()
    mock_batch.put_item.assert_called_once()


def test_set_group_admins_deduplicates_and_reraises_batch_failure(mock_repo):
    admins = ["admin@mips.com", "ADMIN@mips.com"]
    mock_repo.get_assignment_records_for_group = MagicMock(return_value=[])
    batch = MagicMock()
    batch.put_item.side_effect = RuntimeError("write failed")
    mock_repo.table.batch_writer.return_value.__enter__.return_value = batch

    with pytest.raises(RuntimeError, match="write failed"):
        mock_repo.set_group_admins("grp-1", admins, "actor@mips.com")

    batch.put_item.assert_called_once()


def test_get_all_assignments_dict(mock_repo):
    mock_repo.table.scan.return_value = {
        "Items": [
            {"groupId": "grp-1", "adminEmail": "admin1@mips.com"},
            {"groupId": "grp-1", "adminEmail": "admin2@mips.com"},
            {"groupId": "grp-2", "adminEmail": "admin3@mips.com"},
        ]
    }
    res = mock_repo.get_all_assignments_dict()
    assert "grp-1" in res
    assert len(res["grp-1"]) == 2
    assert "grp-2" in res

    mock_repo.table.scan.side_effect = Exception("DB error")
    assert mock_repo.get_all_assignments_dict() == {}


def test_delete_group_assignments(mock_repo):
    mock_repo.get_assignment_records_for_group = MagicMock(return_value=[])
    assert mock_repo.delete_group_assignments("grp-1") == 0

    mock_repo.get_assignment_records_for_group = MagicMock(return_value=[
        {"sk": "ADMIN#a@mips.com"}
    ])
    mock_batch = MagicMock()
    mock_repo.table.batch_writer.return_value.__enter__.return_value = mock_batch
    count = mock_repo.delete_group_assignments("grp-1")
    assert count == 1
    mock_batch.delete_item.assert_called_once()


def test_delete_group_assignments_reraises_batch_failure(mock_repo):
    mock_repo.get_assignment_records_for_group = MagicMock(
        return_value=[{"sk": "ADMIN#a@mips.com"}]
    )
    batch = MagicMock()
    batch.delete_item.side_effect = RuntimeError("delete failed")
    mock_repo.table.batch_writer.return_value.__enter__.return_value = batch

    with pytest.raises(RuntimeError, match="delete failed"):
        mock_repo.delete_group_assignments("grp-1")


def test_singleton():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}), patch("boto3.resource"):
        repo = get_admin_assignments_repo()
        assert repo is not None

