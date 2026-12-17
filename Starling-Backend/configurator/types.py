"""Shared typing helpers for the configurator package."""

from __future__ import annotations

from typing import FrozenSet, NotRequired, TypedDict


class CurrentUser(TypedDict):
    """Configurator session user.

    ``logos`` maps a logo name to the IP ids granted for that logo. ``allowedIpIds``
    is the union of those sets, plus published IPs for a MIPS employee who has no logos.
    AE container routes use that union. Configurator routes use ``logos``.
    """

    userId: str
    email: str
    displayName: str
    logos: dict[str, FrozenSet[str]]
    allowedIpIds: FrozenSet[str]
    entraGroupDisplayNames: FrozenSet[str]
    servicePrincipal: NotRequired[bool]  # App token (no Entra user). Skips group lookup; AE container admin.
