import pytest
from unittest.mock import MagicMock, patch
import os

from services.partner_groups_repo import PartnerGroupsRepo, get_partner_groups_repo


@pytest.fixture
def repo_with_mock_table(monkeypatch):
    monkeypatch.setenv("AWS_REGION", "us-east-1")
    monkeypatch.setenv("DYNAMODB_PARTNER_GROUPS_TABLE", "test-partner-groups")
    mock_dynamo = MagicMock()
    mock_table = MagicMock()
    mock_dynamo.Table.return_value = mock_table

    with patch("boto3.resource", return_value=mock_dynamo):
        repo = PartnerGroupsRepo()
        repo.table = mock_table
        return repo, mock_table


def test_init_missing_region(monkeypatch):
    monkeypatch.delenv("AWS_REGION", raising=False)
    with pytest.raises(ValueError, match="AWS_REGION not set"):
        PartnerGroupsRepo()


def test_to_group_payload_and_parsing(repo_with_mock_table):
    repo, _ = repo_with_mock_table

    # 1. Missing groupId returns None
    assert repo._to_group_payload({}) is None

    # 2. Valid item
    item = {
        "groupId": "grp-1",
        "groupName": "Site_123_Logo_ABC",
        "mail": "grp@mips.com",
        "description": "Logo: LOGO1, Site: SITE1",
        "logoId": "LOGO1",
        "siteId": "SITE1",
        "logoName": "Logo One",
        "siteName": "Site One",
    }
    payload = repo._to_group_payload(item)
    assert payload["id"] == "grp-1"
    assert payload["displayName"] == "Site_123_Logo_ABC"
    assert payload["logoId"] == "LOGO1"

    # 3. _normalize_available_domains
    assert repo._normalize_available_domains([" @DOMAIN.COM ", "test.org"]) == ["domain.com", "test.org"]
    assert repo._normalize_available_domains([]) == []

    # 4. _parse_group_name
    parsed = repo._parse_group_name("my_partner_group")
    assert isinstance(parsed, dict)

    # 5. _parse_description
    desc_parsed = repo._parse_description("Logo ID: L1 | Site ID: S1 | Logo Name: LN | Site Name: SN")
    assert isinstance(desc_parsed, dict)


def test_upsert_group(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    group_data = {
        "id": "grp-100",
        "displayName": "Partner Group 100",
        "description": "Logo: L1",
        "mail": "p100@mips.com",
    }
    repo.upsert_group(group_data)
    assert mock_table.put_item.called


def test_partner_repo_upsert_preserves_domain_policy_and_handles_read_failures(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table
    with pytest.raises(ValueError, match="group.id is required"):
        repo.upsert_group({"id": " "})

    mock_table.get_item.return_value = {
        "Item": {
            "logoId": "old-logo",
            "siteId": "old-site",
            "logoName": "Old Logo",
            "siteName": "Old Site",
            "allowedDomains": ["old.example"],
            "allowedDomainsUpdatedAt": "2026-01-01",
            "allowedDomainsUpdatedBy": "admin@example.com",
            "allowedDomainsSource": "manual",
            "allowedDomainsMemberCount": 4,
        }
    }
    repo.upsert_group({"id": "grp-1", "displayName": "Partner"})
    stored = mock_table.put_item.call_args.kwargs["Item"]
    assert stored["logoId"] == "old-logo"
    assert stored["allowedDomains"] == ["old.example"]
    assert stored["allowedDomainsUpdatedBy"] == "admin@example.com"
    assert stored["allowedDomainsMemberCount"] == 4

    repo.set_group_allowed_domains(
        " grp-1 ",
        [" @New.Example ", "new.example"],
        updated_by="admin@example.com",
        source="sync",
        member_count="2",
    )
    update = mock_table.update_item.call_args.kwargs
    assert update["Key"] == {"groupId": "grp-1"}
    assert update["ExpressionAttributeValues"][":domains"] == ["new.example"]
    assert update["ExpressionAttributeValues"][":memberCount"] == 2
    with pytest.raises(ValueError, match="groupId is required"):
        repo.set_group_allowed_domains(" ", [])

    mock_table.get_item.side_effect = RuntimeError("DynamoDB unavailable")
    assert repo.get_group_by_id("grp-1") is None
    assert repo.get_group_allowed_domains("grp-1") == []

    mock_table.scan.side_effect = RuntimeError("DynamoDB unavailable")
    assert repo.get_group_by_site_id("SITE-1") is None


def test_get_group_by_id_and_allowed_domains(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    # get_group_by_id found
    mock_table.get_item.return_value = {
        "Item": {
            "groupId": "grp-100",
            "groupName": "Partner Group 100",
            "allowedDomains": ["partner.com"]
        }
    }
    group = repo.get_group_by_id("grp-100")
    assert group is not None
    assert group["id"] == "grp-100"

    # get_group_allowed_domains
    domains = repo.get_group_allowed_domains("grp-100")
    assert domains == ["partner.com"]

    # get_group_by_id not found
    mock_table.get_item.return_value = {}
    assert repo.get_group_by_id("missing") is None
    assert repo.get_group_allowed_domains("missing") == []


def test_get_group_by_site_id(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    # Found in scan
    mock_table.scan.return_value = {
        "Items": [
            {
                "groupId": "grp-100",
                "siteId": "SITE-1",
                "groupName": "Group 100"
            }
        ]
    }
    grp = repo.get_group_by_site_id("SITE-1")
    assert grp is not None
    assert grp["siteId"] == "SITE-1"

    # Empty siteId or not found
    assert repo.get_group_by_site_id("") is None
    mock_table.scan.return_value = {"Items": []}
    assert repo.get_group_by_site_id("SITE-999") is None


@pytest.mark.asyncio
async def test_get_site_names_by_ids(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    mock_table.scan.return_value = {
        "Items": [
            {"siteId": "SITE-1", "siteName": "Primary Site"},
            {"siteId": "SITE-2", "siteName": "Secondary Site"}
        ]
    }
    names = await repo.get_site_names_by_ids(["SITE-1", "SITE-3"])
    assert names["SITE-1"] == "Primary Site"


@pytest.mark.asyncio
async def test_partner_repo_paginated_scans_scoping_and_failures(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    assert await repo.get_site_names_by_ids([], total_segments=1) == {}
    mock_table.scan.side_effect = [
        {
            "Items": [{"siteId": "SITE-1", "siteName": "One"}],
            "LastEvaluatedKey": {"pk": "next"},
        },
        {"Items": [{"siteId": "SITE-2", "siteName": "Two"}]},
    ]
    assert await repo.get_site_names_by_ids([" site-1 ", "SITE-2"], total_segments=1) == {
        " site-1 ": "One",
        "SITE-2": "Two",
    }

    mock_table.get_item.side_effect = [
        {"Item": {"groupId": "g-1", "groupName": "Alpha"}},
        {},
        {"Item": {"groupId": "g-3", "groupName": "Gamma"}},
    ]
    groups, cursor = repo.list_groups_page(limit=1, allowed_group_ids={"g-1", "g-2", "g-3"})
    assert [group["id"] for group in groups] == ["g-1"]
    assert cursor == {"assignedGroupId": "g-1"}

    mock_table.get_item.side_effect = [
        {"Item": {"groupId": "g-1", "groupName": "Alpha"}},
        {"Item": {"groupId": "g-2", "groupName": "Beta", "siteName": "North"}},
    ]
    assert [group["id"] for group in repo.search_groups("north", {"g-1", "g-2"})] == ["g-2"]

    mock_table.scan.side_effect = [
        {
            "Items": [{"groupId": "g-1", "allowedDomains": [" @one.example "]}],
            "LastEvaluatedKey": {"pk": "next"},
        },
        {"Items": [{"groupId": "g-2", "allowedDomains": ["two.example"]}]},
    ]
    assert repo.get_all_group_allowed_domains() == {
        "g-1": ["one.example"],
        "g-2": ["two.example"],
    }

    mock_table.scan.side_effect = [
        {"Items": [{"groupId": "g-1"}, {"groupId": "g-1"}], "LastEvaluatedKey": {"pk": "next"}},
        {"Items": [{"groupId": "g-2"}]},
    ]
    assert repo.list_all_group_ids() == ["g-1", "g-2"]

    mock_table.scan.side_effect = RuntimeError("DynamoDB unavailable")
    assert repo.get_all_group_allowed_domains() == {}
    assert repo.list_all_group_ids() == []
    assert repo.list_groups_page() == ([], None)
    assert repo.search_groups("alpha") == []


def test_set_group_allowed_domains_and_delete(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    repo.set_group_allowed_domains("grp-100", [" @newdomain.com "])
    assert mock_table.update_item.called

    # Delete group
    repo.delete_group("grp-100")
    assert mock_table.delete_item.called


def test_get_all_group_allowed_domains_and_list_all(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    mock_table.scan.return_value = {
        "Items": [
            {"groupId": "grp-1", "allowedDomains": ["dom1.com"]},
            {"groupId": "grp-2", "allowedDomains": ["dom2.com"]},
        ]
    }
    all_domains = repo.get_all_group_allowed_domains()
    assert all_domains["grp-1"] == ["dom1.com"]
    assert all_domains["grp-2"] == ["dom2.com"]

    all_ids = repo.list_all_group_ids()
    assert all_ids == ["grp-1", "grp-2"]


def test_list_groups_page_and_search_groups(repo_with_mock_table):
    repo, mock_table = repo_with_mock_table

    # list_groups_page
    mock_table.scan.return_value = {
        "Items": [
            {"groupId": "grp-1", "groupName": "Alpha Group"},
            {"groupId": "grp-2", "groupName": "Beta Group"}
        ],
        "LastEvaluatedKey": {"groupId": "grp-2"}
    }
    groups, next_key = repo.list_groups_page(limit=10, next_key=None)
    assert len(groups) == 2
    assert next_key == {"groupId": "grp-2"}

    # search_groups
    mock_table.scan.return_value = {
        "Items": [
            {"groupId": "grp-1", "groupName": "Alpha Group"},
            {"groupId": "grp-2", "groupName": "Beta Group"}
        ]
    }
    results = repo.search_groups("Alpha")
    assert len(results) == 1
    assert results[0]["id"] == "grp-1"


def test_get_partner_groups_repo_singleton(monkeypatch):
    monkeypatch.setenv("AWS_REGION", "us-east-1")
    with patch("boto3.resource"):
        r1 = get_partner_groups_repo()
        assert r1 is not None

