"""
Parse Entra security group display names for configurator access.

Expected shape (no hyphens inside logoName or ipId):

    partner-{logoName}-{ipId}-{logoId}

Examples: ``partner-logoX-ip2401-123456``, ``partner-tesla-ip8527-987654``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import FrozenSet, Optional


@dataclass(frozen=True)
class PartnerGroupEntitlement:
    logo_name: str
    ip_id: str
    logo_id: str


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
    logo_name, ip_id, logo_id = parts[1], parts[2], parts[3]
    if not logo_name or not ip_id or not logo_id:
        return None
    return PartnerGroupEntitlement(
        logo_name=logo_name,
        ip_id=ip_id,
        logo_id=logo_id,
    )


def normalize_ip_id(ip_id: str) -> str:
    return ip_id.strip().lower()


def ip_allowed(ip_id: str, allowed: FrozenSet[str]) -> bool:
    """True when ``allowed`` contains the normalized ipId."""
    return normalize_ip_id(ip_id) in allowed


def logo_id_and_allowed_ip_ids_from_display_names(
    display_names: list[str],
) -> tuple[Optional[str], FrozenSet[str]]:
    """
    From Graph group display names, derive the single ``logoId`` and allowed ipIds.

    - Ignores strings that do not parse as partner groups.
    - If no partner groups: ``(None, frozenset())``.
    - If more than one distinct ``logoId``: raises ``ValueError`` (caller maps to HTTP).
    - Returns ``(logo_id, frozenset of normalized ip ids))`` for that logo.
    """
    entitlements: list[PartnerGroupEntitlement] = []
    for name in display_names:
        parsed = parse_partner_group_display_name(name)
        if parsed:
            entitlements.append(parsed)

    if not entitlements:
        return None, frozenset()

    logo_ids = {e.logo_id for e in entitlements}
    if len(logo_ids) > 1:
        raise ValueError(
            "Multiple logoIds found in partner-* Entra groups; expected exactly one",
        )

    logo_id = next(iter(logo_ids))
    ip_ids = frozenset(
        normalize_ip_id(e.ip_id) for e in entitlements if e.logo_id == logo_id
    )
    return logo_id, ip_ids
