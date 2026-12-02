"""
Migrate configurator configuration rows from legacy IP code names to ipIds.

For each configuration with a legacy ``type`` (or mismatched ``ipId``):
- Resolve the token through the ``ip-names`` table (codeName or existing ipId)
- ``SET ipId = <resolved>`` and ``REMOVE type``

Rows with no IP token (null/blank ``type`` and no ``ipId``) are left unchanged.

Usage:
    # Preview changes (default)
    python scripts/migrate_configurator_ip_type.py

    # Apply changes
    python scripts/migrate_configurator_ip_type.py --execute

Requires AWS_REGION, DDB_CONFIGURATIONS_TABLE, DDB_IP_NAMES_TABLE (e.g. from .env.local).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any, Literal, Optional

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from dotenv import load_dotenv

load_dotenv(ROOT / ".env.local")

from configurator.ddb import get_configurator_tables
from configurator.partner_groups import normalize_ip_id

MigrationAction = Literal["migrate", "skip", "warn"]


def _build_migration_lookup(ip_names_table: Any) -> dict[str, str]:
    """Map ipId or legacy codeName token -> canonical ipId (migration script only)."""
    lookup: dict[str, str] = {}
    for item in _scan_all(ip_names_table):
        ip_id = str(item.get("ipId") or "").strip()
        if not ip_id:
            continue
        lookup[ip_id] = ip_id
        codename = str(item.get("ipCodename") or item.get("codeName") or "").strip()
        if codename:
            lookup[normalize_ip_id(codename)] = ip_id
    return lookup


def _resolve_migration_token(lookup: dict[str, str], token: str) -> Optional[str]:
    raw = token.strip()
    if not raw:
        return None
    if raw in lookup:
        return lookup[raw]
    return lookup.get(normalize_ip_id(raw))


def _scan_all(table: Any) -> list[dict[str, Any]]:
    items: list[dict[str, Any]]
    items = []
    kwargs: dict[str, Any] = {}
    while True:
        resp = table.scan(**kwargs)
        items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs = {**kwargs, "ExclusiveStartKey": last_key}
    return items


def _stored_ip_token(item: dict[str, Any]) -> Optional[str]:
    raw = item.get("type")
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        raw = item.get("ipId")
    if raw is None or (isinstance(raw, str) and raw.strip() == ""):
        return None
    return str(raw).strip()


def plan_configuration_ip_migration(
    item: dict[str, Any], lookup: dict[str, str]
) -> tuple[MigrationAction, Optional[str], str]:
    """
    Return (action, target_ip_id, detail).

    - migrate: apply SET ipId / REMOVE type
    - skip: already migrated or no IP token
    - warn: unknown token; no write
    """
    configuration_id = str(item.get("configurationId") or item.get("sk") or "?")
    token = _stored_ip_token(item)
    if token is None:
        return "skip", None, f"{configuration_id}: no IP token"

    existing_ip_id = item.get("ipId")
    if isinstance(existing_ip_id, str) and existing_ip_id.strip():
        existing_ip_id = existing_ip_id.strip()
    else:
        existing_ip_id = None

    resolved = _resolve_migration_token(lookup, token)
    if resolved is None:
        return "warn", None, f"{configuration_id}: unknown token {token!r}"

    has_type = item.get("type") is not None and str(item.get("type", "")).strip() != ""
    if existing_ip_id == resolved and not has_type:
        return "skip", None, f"{configuration_id}: already ipId={resolved!r}"

    if existing_ip_id == resolved and has_type and str(item.get("type")).strip() == resolved:
        return "migrate", resolved, f"{configuration_id}: {token!r} -> ipId={resolved!r} (remove type)"

    if existing_ip_id and existing_ip_id != resolved:
        return (
            "warn",
            None,
            f"{configuration_id}: conflicting ipId={existing_ip_id!r} vs resolved {resolved!r}",
        )

    return "migrate", resolved, f"{configuration_id}: {token!r} -> ipId={resolved!r}"


def migrate_configuration_ip_types(*, execute: bool) -> int:
    tables = get_configurator_tables()
    lookup = _build_migration_lookup(tables.ip_names)

    items = [
        i
        for i in _scan_all(tables.configurations)
        if str(i.get("sk", "")).startswith("CONFIG#")
    ]

    to_migrate: list[tuple[dict[str, Any], str]] = []
    skipped = 0
    warnings: list[str] = []

    for item in items:
        action, target_ip_id, detail = plan_configuration_ip_migration(item, lookup)
        if action == "migrate" and target_ip_id is not None:
            to_migrate.append((item, target_ip_id))
        elif action == "skip":
            skipped += 1
        else:
            warnings.append(detail)

    print(f"configurations scanned: {len(items)}")
    print(f"  to migrate: {len(to_migrate)}")
    print(f"  skipped:    {skipped}")
    print(f"  warnings:   {len(warnings)}")
    print(f"  mode: {'EXECUTE' if execute else 'DRY RUN'}")

    for item, target_ip_id in to_migrate:
        _, _, detail = plan_configuration_ip_migration(item, lookup)
        print(f"  [migrate] {detail}")

    for detail in warnings:
        print(f"  [warn]    {detail}")

    if not execute:
        return 0

    migrated = 0
    for item, target_ip_id in to_migrate:
        tables.configurations.update_item(
            Key={"pk": item["pk"], "sk": item["sk"]},
            UpdateExpression="SET ipId = :ipId REMOVE #type",
            ExpressionAttributeNames={"#type": "type"},
            ExpressionAttributeValues={":ipId": target_ip_id},
        )
        migrated += 1

    print(f"Done. Migrated {migrated} configuration(s).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Migrate configuration IP code names to ipIds.",
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        help="Apply changes. Without this flag, only prints a dry-run summary.",
    )
    args = parser.parse_args()

    try:
        return migrate_configuration_ip_types(execute=args.execute)
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
