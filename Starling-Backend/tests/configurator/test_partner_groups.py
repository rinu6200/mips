"""Unit tests for Entra partner group display name parsing."""

from configurator.partner_groups import (
    ip_allowed,
    logo_memberships_from_display_names,
    parse_partner_group_display_name,
)


def test_parse_partner_valid():
    e = parse_partner_group_display_name("partner-logoX-ip2401-site123")
    assert e is not None
    assert e.logo_name == "logoX"
    assert e.ip_id == "ip2401"


def test_parse_partner_ignores_non_partner():
    assert parse_partner_group_display_name("Everyone") is None
    assert parse_partner_group_display_name("partner-only-three") is None


def test_logo_memberships_single_logo():
    logos = logo_memberships_from_display_names(
        [
            "partner-tesla-ip8527-site1",
            "partner-tesla-ip2401-site2",
            "Everyone",
        ]
    )
    assert logos == {"tesla": frozenset({"ip8527", "ip2401"})}


def test_logo_memberships_empty():
    assert logo_memberships_from_display_names(["OtherGroup"]) == {}


def test_logo_memberships_multiple_logos_keep_ip_grants_separate():
    logos = logo_memberships_from_display_names(
        [
            "partner-logoA-ip1-site1",
            "partner-logoA-ip2-site1",
            "partner-logoB-ip2-site9",
            "partner-logoB-IP4-site9",
        ]
    )
    assert logos["logoA"] == frozenset({"ip1", "ip2"})
    assert logos["logoB"] == frozenset({"ip2", "ip4"})
    assert "site1" not in logos
    assert "site9" not in logos


def test_ip_allowed_matches_normalized_id():
    assert ip_allowed("ip3878", frozenset({"ip2401"})) is False
    assert ip_allowed("IP2401", frozenset({"ip2401"})) is True
