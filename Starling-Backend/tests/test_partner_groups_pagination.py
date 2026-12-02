"""Assigned group listing must paginate within the admin's scope."""

from unittest.mock import MagicMock

import pytest

from services.partner_groups_repo import PartnerGroupsRepo


@pytest.fixture
def repo():
    instance = PartnerGroupsRepo.__new__(PartnerGroupsRepo)
    instance.table = MagicMock()
    records = {
        f"group-{i:03}": {
            "groupId": f"group-{i:03}", "groupName": f"Partner {i:03}",
            "logoId": f"logo-{i:03}", "siteId": f"site-{i:03}",
            "logoName": f"Company {i:03}", "siteName": f"Office {i:03}",
            "description": f"Description {i:03}", "allowedDomains": ["@EXAMPLE.COM"],
        }
        for i in range(250)
    }
    instance.table.get_item.side_effect = lambda Key: {"Item": records.get(Key["groupId"])}
    # The assigned group is deliberately absent from the table's first page.
    instance.table.scan.return_value = {
        "Items": list(records.values())[:120],
        "LastEvaluatedKey": {"groupId": "group-119"},
    }
    return instance


def test_single_assignment_is_on_first_page_without_unrelated_cursor(repo):
    groups, cursor = repo.list_groups_page(limit=120, allowed_group_ids={"group-249"})
    assert [group["id"] for group in groups] == ["group-249"]
    assert groups[0]["allowedDomains"] == ["example.com"]
    assert cursor is None
    repo.table.scan.assert_not_called()
    repo.table.get_item.assert_called_once_with(Key={"groupId": "group-249"})


def test_multiple_assigned_pages_have_no_duplicates_or_unassigned_groups(repo):
    assigned = {f"group-{i:03}" for i in range(250)}
    seen = []
    cursor = None
    for expected_count in (120, 120, 10):
        groups, cursor = repo.list_groups_page(limit=120, next_key=cursor, allowed_group_ids=assigned)
        assert len(groups) == expected_count
        seen.extend(group["id"] for group in groups)
    assert cursor is None
    assert len(seen) == len(set(seen)) == 250
    assert set(seen) == assigned
    repo.table.scan.assert_not_called()


def test_deleted_records_do_not_leave_empty_pages_or_false_cursors(repo):
    groups, cursor = repo.list_groups_page(
        limit=1, allowed_group_ids={"group-249", "group-800", "group-900"},
    )
    assert [group["id"] for group in groups] == ["group-249"]
    assert cursor is None


def test_empty_assignment_scope_never_reads_all_groups(repo):
    assert repo.list_groups_page(allowed_group_ids=set()) == ([], None)
    assert repo.search_groups("Partner", allowed_group_ids=set()) == []
    repo.table.scan.assert_not_called()
    repo.table.get_item.assert_not_called()


def test_old_table_scan_cursor_restarts_with_assigned_groups(repo):
    groups, cursor = repo.list_groups_page(
        next_key={"groupId": "group-119"}, allowed_group_ids={"group-249"},
    )
    assert [group["id"] for group in groups] == ["group-249"]
    assert cursor is None


def test_cursor_cannot_expand_current_assignment_scope(repo):
    groups, _ = repo.list_groups_page(
        next_key={"assignedGroupId": "group-001"}, allowed_group_ids={"group-249"},
    )
    assert [group["id"] for group in groups] == ["group-249"]
    repo.table.get_item.assert_called_once_with(Key={"groupId": "group-249"})


@pytest.mark.parametrize("query", [
    " PARTNER 249 ", "group-249", "logo-249", "site-249",
    "Company 249", "Office 249", "Description 249",
])
def test_search_reads_assigned_groups_only_and_matches_metadata(repo, query):
    result = repo.search_groups(query, allowed_group_ids={"group-249"})
    assert [group["id"] for group in result] == ["group-249"]
    repo.table.scan.assert_not_called()


def test_search_never_returns_unassigned_matches(repo):
    assert repo.search_groups("Partner 001", allowed_group_ids={"group-249"}) == []
    repo.table.get_item.assert_called_once_with(Key={"groupId": "group-249"})


def test_global_admin_scan_pagination_is_unchanged(repo):
    groups, cursor = repo.list_groups_page(limit=120)
    assert len(groups) == 120
    assert cursor == {"groupId": "group-119"}
    repo.table.scan.assert_called_once_with(Limit=120)
    repo.table.get_item.assert_not_called()
    repo.list_groups_page(limit=120, next_key=cursor)
    assert repo.table.scan.call_args.kwargs == {
        "Limit": 120, "ExclusiveStartKey": {"groupId": "group-119"},
    }