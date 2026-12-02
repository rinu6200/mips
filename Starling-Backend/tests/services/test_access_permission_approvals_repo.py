"""
Unit tests for services/access_permission_approvals_repo.py
"""
import pytest
from unittest.mock import MagicMock, patch
import os
from botocore.exceptions import ClientError
from services.access_permission_approvals_repo import (
    AccessPermissionApprovalsRepo,
    ConcurrentUpdateError,
    get_access_permission_approvals_repo,
)
from services.access_permissions import STATUS_PENDING, STATUS_APPROVED


@pytest.fixture
def mock_approvals_repo():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}):
        with patch("boto3.resource") as mock_boto:
            mock_table = MagicMock()
            mock_boto.return_value.Table.return_value = mock_table
            repo = AccessPermissionApprovalsRepo()
            repo.table = mock_table
            return repo


def test_init_missing_region():
    with patch.dict(os.environ, {}, clear=True):
        with pytest.raises(ValueError, match="AWS_REGION not set"):
            AccessPermissionApprovalsRepo()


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
            AccessPermissionApprovalsRepo()
            mock_boto.assert_called_with(
                "dynamodb",
                region_name="us-east-1",
                aws_access_key_id="fake_key",
                aws_secret_access_key="fake_secret",
            )


def test_key_helpers(mock_approvals_repo):
    assert mock_approvals_repo._pk("req-123") == "REQUEST#req-123"
    assert mock_approvals_repo._suffix({"sk": "META"}) == "META"
    assert mock_approvals_repo._suffix({"sk": "PERMISSION#repo_access"}) == "PERMISSION#repo_access"


def test_apply_index_keys(mock_approvals_repo):
    item = {
        "requestId": "req-1",
        "sk": "META",
        "requesterEmail": "USER@mips.com",
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": "2026-01-01T00:00:00Z",
        "status": "pending",
    }
    indexed = mock_approvals_repo._apply_index_keys(item)
    assert indexed["pk"] == "REQUEST#req-1"
    assert indexed["gsi2pk"] == "REQUESTER#user@mips.com"
    assert indexed["gsi3pk"] == "STATUS#PENDING"
    assert "gsi1pk" not in indexed

    # Item with currentApproverGroupId and STATUS_PENDING gets GSI1
    perm_item = {
        "requestId": "req-1",
        "sk": "PERMISSION#p1",
        "requesterEmail": "user@mips.com",
        "createdAt": "2026-01-01T00:00:00Z",
        "updatedAt": "2026-01-01T00:00:00Z",
        "status": STATUS_PENDING,
        "currentApproverGroupId": "grp-approver",
    }
    perm_indexed = mock_approvals_repo._apply_index_keys(perm_item)
    assert perm_indexed["gsi1pk"] == "APPROVER#grp-approver"


def test_create_request(mock_approvals_repo):
    mock_batch = MagicMock()
    mock_approvals_repo.table.batch_writer.return_value.__enter__.return_value = mock_batch

    meta = mock_approvals_repo.create_request(
        request_id="req-1",
        requester_email="user@mips.com",
        requester_name="Alice",
        created_at="2026-01-01T00:00:00Z",
        permission_items=[
            {
                "requestId": "req-1",
                "permissionKey": "perm1",
                "status": STATUS_PENDING,
                "requesterEmail": "user@mips.com",
                "createdAt": "2026-01-01T00:00:00Z",
            }
        ],
        meta_status="pending",
    )
    assert meta["requestId"] == "req-1"
    assert meta["permissions"] == ["perm1"]
    assert mock_batch.put_item.call_count == 2


def test_save_permission_success(mock_approvals_repo):
    item = {
        "requestId": "req-1",
        "sk": "PERMISSION#p1",
        "requesterEmail": "user@mips.com",
        "createdAt": "2026-01-01T00:00:00Z",
        "status": STATUS_PENDING,
    }
    res = mock_approvals_repo.save_permission(item)
    assert res["sk"] == "PERMISSION#p1"
    mock_approvals_repo.table.put_item.assert_called_once()


def test_save_permission_conditional_check_failed(mock_approvals_repo):
    mock_approvals_repo.table.put_item.side_effect = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem"
    )
    item = {
        "requestId": "req-1",
        "sk": "PERMISSION#p1",
        "requesterEmail": "user@mips.com",
        "createdAt": "2026-01-01T00:00:00Z",
        "status": STATUS_PENDING,
    }
    with pytest.raises(ConcurrentUpdateError):
        mock_approvals_repo.save_permission(item, expected_status=STATUS_PENDING, expected_stage="stage1")


def test_save_meta(mock_approvals_repo):
    meta = {
        "requestId": "req-1",
        "sk": "META",
        "requesterEmail": "user@mips.com",
        "createdAt": "2026-01-01T00:00:00Z",
        "status": "pending",
    }
    res = mock_approvals_repo.save_meta(meta)
    assert res["sk"] == "META"
    mock_approvals_repo.table.put_item.assert_called_once()


def test_claim_execution(mock_approvals_repo):
    mock_approvals_repo.table.update_item.return_value = {
        "Attributes": {"requestId": "req-1", "status": "executing"}
    }
    claimed = mock_approvals_repo.claim_execution("req-1", ["pending", "approved"])
    assert claimed is not None
    assert claimed["status"] == "executing"

    # Test conditional check failed -> returns None
    mock_approvals_repo.table.update_item.side_effect = ClientError(
        {"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem"
    )
    assert mock_approvals_repo.claim_execution("req-1", ["pending"]) is None


def test_reads(mock_approvals_repo):
    mock_approvals_repo.table.query.return_value = {
        "Items": [{"requestId": "req-1", "sk": "META"}],
        "LastEvaluatedKey": None,
    }
    items = mock_approvals_repo.get_request_items("req-1")
    assert len(items) == 1

    requester_items = mock_approvals_repo.list_by_requester("user@mips.com")
    assert len(requester_items) == 1

    group_items = mock_approvals_repo.list_pending_for_group("grp-1")
    assert len(group_items) == 1

    status_items = mock_approvals_repo.list_by_status("pending")
    assert len(status_items) == 1


def test_list_approved_by_page(mock_approvals_repo):
    mock_approvals_repo.table.scan.return_value = {
        "Items": [
            {
                "requestId": "req-1",
                "sk": "PERMISSION#p1",
                "approvals": [
                    {"approverEmail": "approver@mips.com", "decision": "approved"},
                ],
            },
            {
                "requestId": "req-2",
                "sk": "PERMISSION#p2",
                "approvals": [
                    {"approverEmail": "other@mips.com", "decision": "approved"},
                ],
            },
        ],
        "LastEvaluatedKey": {"pk": "k1"},
    }
    items, last_key = mock_approvals_repo.list_approved_by_page("approver@mips.com")
    assert len(items) == 1
    assert items[0]["requestId"] == "req-1"
    assert last_key == {"pk": "k1"}


def test_singleton():
    with patch.dict(os.environ, {"AWS_REGION": "us-east-1"}), patch("boto3.resource"):
        repo = get_access_permission_approvals_repo()
        assert repo is not None
