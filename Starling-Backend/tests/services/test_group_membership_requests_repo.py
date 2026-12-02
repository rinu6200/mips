"""
Unit tests for services/group_membership_requests_repo.py
"""
import pytest
from unittest.mock import patch, MagicMock
from services.group_membership_requests_repo import (
    GroupMembershipRequestsRepo,
    get_group_membership_requests_repo,
)


@patch("boto3.resource")
def test_group_membership_requests_repo_init(mock_resource):
    with patch.dict("os.environ", {
        "AWS_REGION": "us-west-2",
        "DYNAMODB_GROUP_REQUESTS_TABLE": "requests-table",
        "AWS_ACCESS_KEY_ID": "k",
        "AWS_SECRET_ACCESS_KEY": "s",
    }):
        repo = GroupMembershipRequestsRepo()
        assert repo.table is not None

    with patch.dict("os.environ", {"AWS_REGION": ""}, clear=True):
        with pytest.raises(ValueError):
            GroupMembershipRequestsRepo()


@patch("boto3.resource")
def test_create_and_get_request(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = GroupMembershipRequestsRepo()
        repo.table = mock_table

        # 1. create_request
        item = repo.create_request(
            group_id="grp-1",
            action="add_user",
            target_user_email="Target@test.com ",
            requested_by="Admin@test.com ",
            requested_by_role="group_admin",
            target_user_id="uid-1",
            target_user_display_name="Target User"
        )
        assert item["groupId"] == "grp-1"
        assert item["targetUserEmail"] == "target@test.com"
        assert item["requestedBy"] == "admin@test.com"
        assert item["pk"] == "GROUP#grp-1"
        assert item["sk"].startswith("REQUEST#")
        mock_table.put_item.assert_called_once()

        # 2. get_request
        mock_table.get_item.return_value = {"Item": item}
        res = repo.get_request("grp-1", item["requestId"])
        assert res == item

        # 3. put_request
        item["status"] = "approved"
        res_put = repo.put_request(item)
        assert res_put["status"] == "approved"
        assert "updatedAt" in res_put


@patch("boto3.resource")
def test_list_and_delete_requests(mock_resource):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    with patch.dict("os.environ", {"AWS_REGION": "us-west-2"}):
        repo = GroupMembershipRequestsRepo()
        repo.table = mock_table

        # 1. list_requests_for_group
        mock_table.query.return_value = {
            "Items": [
                {"requestId": "r1", "createdAt": "2026-11-01T00:00:00Z", "sk": "REQUEST#r1"},
                {"requestId": "r2", "createdAt": "2026-11-02T00:00:00Z", "sk": "REQUEST#r2"},
            ]
        }
        items = repo.list_requests_for_group("grp-1")
        assert len(items) == 2
        assert items[0]["requestId"] == "r2"

        # 2. list_requests_for_groups
        mock_table.query.side_effect = [
            {"Items": [{"requestId": "r1", "createdAt": "2026-11-01T00:00:00Z", "sk": "REQUEST#r1"}]},
            {"Items": [{"requestId": "r3", "createdAt": "2026-11-03T00:00:00Z", "sk": "REQUEST#r3"}]},
        ]
        items_multi = repo.list_requests_for_groups(["grp-1", "grp-2"])
        assert len(items_multi) == 2
        assert items_multi[0]["requestId"] == "r3"

        # 3. list_all_requests with pagination
        mock_table.scan.side_effect = [
            {"Items": [{"requestId": "r1", "createdAt": "2026-11-01T00:00:00Z"}], "LastEvaluatedKey": "k1"},
            {"Items": [{"requestId": "r4", "createdAt": "2026-11-04T00:00:00Z"}], "LastEvaluatedKey": None},
        ]
        all_reqs = repo.list_all_requests()
        assert len(all_reqs) == 2
        assert all_reqs[0]["requestId"] == "r4"

        # 4. delete_requests_for_group: empty
        mock_table.query.side_effect = None
        mock_table.query.return_value = {"Items": []}
        assert repo.delete_requests_for_group("grp-empty") == 0

        # 5. delete_requests_for_group: with items
        mock_table.query.return_value = {
            "Items": [{"requestId": "r1", "sk": "REQUEST#r1"}]
        }
        deleted = repo.delete_requests_for_group("grp-1")
        assert deleted == 1


def test_get_group_membership_requests_repo_singleton():
    with patch("services.group_membership_requests_repo.GroupMembershipRequestsRepo") as mock_cls:
        mock_cls.return_value = MagicMock()
        with patch("services.group_membership_requests_repo._group_membership_requests_repo", None):
            r1 = get_group_membership_requests_repo()
            r2 = get_group_membership_requests_repo()
            assert r1 is r2

