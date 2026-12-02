"""Shared typing helpers for the configurator package."""

from __future__ import annotations

from typing import FrozenSet, TypedDict


class CurrentUser(TypedDict):
    """Configurator session user. IP access is published products plus explicit partner groups."""

    userId: str
    email: str
    displayName: str
    logoId: str | None
    allowedIpIds: FrozenSet[str]
    entraGroupDisplayNames: FrozenSet[str]
