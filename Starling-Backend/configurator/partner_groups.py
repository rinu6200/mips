"""
Parse Entra security group display names for configurator access.

Expected shape (no hyphens inside any segment):

    partner-<logoName>-<ipId>-<siteId>

Examples: ``partner-logoX-ip2401-site123``, ``partner-tesla-pyrenees-987654``.
Logos are identified by ``logoName``. ``siteId`` does not change the logo.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import FrozenSet, Optional


@dataclass(frozen=True)
class PartnerGroupEntitlement:
    logo_name: str
    ip_id: str


def parse_partner_group_display_name(display_name: str) -> Optional[PartnerGroupEntitlement]:
    """
    Return a parsed entitlement if ``display_name`` matches the partner contract; otherwise None.
    Non-``partner-`` groups should be ignored by callers (this returns None).
    """
    raw = (display_name or "").strip()
    if not raw.startswith("partner-"):
        return None
    parts = raw.split("-")
    if len(parts) != 4 or parts[0] != "partner":
        return None
    logo_name, ip_id, site_id = parts[1], parts[2], parts[3]
    if not logo_name or not ip_id or not site_id:
        return None
    return PartnerGroupEntitlement(logo_name=logo_name, ip_id=ip_id)


def normalize_ip_id(ip_id: str) -> str:
    return ip_id.strip().lower()


def ip_allowed(ip_id: str, allowed: FrozenSet[str]) -> bool:
    """True when ``allowed`` contains the normalized ipId."""
    return normalize_ip_id(ip_id) in allowed


def logo_memberships_from_display_names(
    display_names: list[str],
) -> dict[str, FrozenSet[str]]:
    """
    From Graph group display names, derive one set of IP ids per logo name.

    Ignores strings that do not parse as partner groups. Returns an empty dict when
    none match. IP products are normalized. Groups for the same logo at different
    sites contribute IP products to that one logo.
    """
    ips_by_logo: dict[str, set[str]] = {}
    for name in display_names:
        parsed = parse_partner_group_display_name(name)
        if parsed is None:
            continue
        ips_by_logo.setdefault(parsed.logo_name, set()).add(normalize_ip_id(parsed.ip_id))
    return {logo_name: frozenset(ip_ids) for logo_name, ip_ids in ips_by_logo.items()}
