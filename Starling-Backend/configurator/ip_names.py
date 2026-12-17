"""
IP name registry: ipId -> displayName from DynamoDB ``ip-names`` table.

Table schema (partition key ``ipId``):
- ``ipId`` (String)
- ``displayName`` (String)
- ``status`` (String): ``published``, ``draft``, or ``archived``
"""

from __future__ import annotations

from dataclasses import dataclass
from threading import RLock
from typing import Any, FrozenSet, Optional

from cachetools import TTLCache

from configurator.partner_groups import normalize_ip_id

_CACHE_TTL_SECONDS = 300
STATUS_PUBLISHED = "published"


@dataclass(frozen=True)
class IpNameRecord:
    ip_id: str
    display_name: str
    status: str = ""


@dataclass(frozen=True)
class IpNamesSnapshot:
    by_id: dict[str, IpNameRecord]

    def get_by_id(self, ip_id: str) -> Optional[IpNameRecord]:
        return self.by_id.get(normalize_ip_id(ip_id or ""))

    def find_by_display_name(self, display_name: str) -> list[IpNameRecord]:
        """Case-insensitive display name lookup; returns every match, ordered by ipId."""
        wanted = (display_name or "").strip().lower()
        if not wanted:
            return []
        return sorted(
            (r for r in self.by_id.values() if r.display_name.lower() == wanted),
            key=lambda r: r.ip_id,
        )

    def all_ids(self) -> FrozenSet[str]:
        return frozenset(self.by_id)

    def published_ids(self) -> FrozenSet[str]:
        return frozenset(
            ip_id for ip_id, record in self.by_id.items() if record.status == STATUS_PUBLISHED
        )


def _item_to_record(item: dict[str, Any]) -> Optional[IpNameRecord]:
    ip_id = str(item.get("ipId") or "").strip()
    display_name = str(item.get("displayName") or "").strip()
    if not ip_id:
        return None
    return IpNameRecord(
        ip_id=ip_id,
        display_name=display_name,
        status=str(item.get("status") or "").strip().lower(),
    )


class IpNamesRegistry:
    """Cached read-only view of the ip-names DynamoDB table."""

    def __init__(self, table: Any) -> None:
        self._table = table
        self._cache: TTLCache[str, IpNamesSnapshot] = TTLCache(maxsize=1, ttl=_CACHE_TTL_SECONDS)
        self._lock = RLock()

    def _scan_all_items(self) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        kwargs: dict[str, Any] = {}
        while True:
            response = self._table.scan(**kwargs)
            items.extend(response.get("Items", []))
            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                break
            kwargs = {"ExclusiveStartKey": last_key}
        return items

    def snapshot(self) -> IpNamesSnapshot:
        with self._lock:
            cached = self._cache.get("snapshot")
            if cached is not None:
                return cached
            by_id: dict[str, IpNameRecord] = {}
            for item in self._scan_all_items():
                record = _item_to_record(item)
                if record is not None:
                    by_id[normalize_ip_id(record.ip_id)] = record
            snap = IpNamesSnapshot(by_id=by_id)
            self._cache["snapshot"] = snap
            return snap
