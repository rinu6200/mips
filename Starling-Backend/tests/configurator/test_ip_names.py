"""Unit tests for configurator IP names registry."""

from unittest.mock import MagicMock

from configurator.ip_names import IpNamesRegistry


def test_snapshot_indexes_by_id():
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "ip2401", "displayName": "M8500"},
            {"ipId": "ip8527", "displayName": "I8500"},
        ]
    }
    registry = IpNamesRegistry(table)
    snap = registry.snapshot()

    assert snap.get_by_id("ip2401").display_name == "M8500"
    assert snap.get_by_id("ip8527").display_name == "I8500"
    assert snap.get_by_id("missing") is None


def test_snapshot_all_ids_are_normalized():
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "IP2401", "displayName": "M8500"},
            {"ipId": "ip8527", "displayName": "I8500"},
        ]
    }
    snap = IpNamesRegistry(table).snapshot()

    assert snap.all_ids() == frozenset({"ip2401", "ip8527"})
    assert snap.get_by_id("ip2401").display_name == "M8500"
    assert snap.get_by_id("IP2401").ip_id == "IP2401"


def test_published_ids_skip_draft_and_archived():
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "ip2401", "displayName": "M8500", "status": "published"},
            {"ipId": "ip8527", "displayName": "I8500", "status": "draft"},
            {"ipId": "ip3878", "displayName": "P8700", "status": "Archived"},
        ]
    }
    snap = IpNamesRegistry(table).snapshot()

    assert snap.published_ids() == frozenset({"ip2401"})
    assert snap.get_by_id("ip8527").status == "draft"
    assert snap.get_by_id("ip3878").status == "archived"


def test_snapshot_uses_cache_on_second_call():
    table = MagicMock()
    table.scan.return_value = {"Items": []}
    registry = IpNamesRegistry(table)

    registry.snapshot()
    registry.snapshot()

    table.scan.assert_called_once()


def test_find_by_display_name_is_case_insensitive_and_returns_all_matches():
    table = MagicMock()
    table.scan.return_value = {
        "Items": [
            {"ipId": "ip2401", "displayName": "M8500"},
            {"ipId": "ip8527", "displayName": "I8500"},
            {"ipId": "ip9999", "displayName": "i8500"},
        ]
    }
    snap = IpNamesRegistry(table).snapshot()

    assert [r.ip_id for r in snap.find_by_display_name(" I8500 ")] == ["ip8527", "ip9999"]
    assert snap.find_by_display_name("missing") == []
    assert snap.find_by_display_name("") == []
