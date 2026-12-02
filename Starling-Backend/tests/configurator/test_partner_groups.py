"""Unit tests for Entra partner group display name parsing."""

import pytest

from configurator.partner_groups import (
    ip_allowed,
    logo_id_and_allowed_ip_ids_from_display_names,
    parse_partner_group_display_name,
)


def test_parse_partner_valid():
    e = parse_partner_group_display_name("partner-logoX-ip2401-123456")
    assert e is not None
    assert e.logo_name == "logoX"
    assert e.ip_id == "ip2401"
    assert e.logo_id == "123456"


def test_parse_partner_ignores_non_partner():
    assert parse_partner_group_display_name("Everyone") is None
    assert parse_partner_group_display_name("partner-only-three") is None


def test_logo_id_and_ip_ids_single_logo():
    names = [
        "partner-tesla-ip8527-987654",
        "partner-tesla-ip2401-987654",
        "Everyone",
    ]
    logo_id, ip_ids = logo_id_and_allowed_ip_ids_from_display_names(names)
    assert logo_id == "987654"
    assert ip_ids == frozenset({"ip8527", "ip2401"})


def test_logo_id_and_ip_ids_empty():
    logo_id, ip_ids = logo_id_and_allowed_ip_ids_from_display_names(["OtherGroup"])
    assert logo_id is None
    assert ip_ids == frozenset()


def test_logo_id_multiple_raises():
    with pytest.raises(ValueError, match="Multiple logoIds"):
        logo_id_and_allowed_ip_ids_from_display_names(
            ["partner-a-ip2401-1", "partner-b-ip8527-2"],
        )


def test_ip_allowed_matches_normalized_id():
    assert ip_allowed("ip3878", frozenset({"ip2401"})) is False
    assert ip_allowed("IP2401", frozenset({"ip2401"})) is True
