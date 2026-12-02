"""
DynamoDB key and GSI helper builders for the configurator tables.
"""

from __future__ import annotations

from datetime import datetime, timezone


def now_iso() -> str:
    """UTC ISO-8601 timestamp with Z suffix (stable for lexicographic sort in GSI1 sk)."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def make_project_pk(org_id: str) -> str:
    return f"ORG#{org_id}"


def make_project_sk(project_id: str) -> str:
    return f"PROJECT#{project_id}"


def make_config_pk(project_id: str) -> str:
    return f"PROJECT#{project_id}"


def make_config_sk(config_id: str) -> str:
    return f"CONFIG#{config_id}"


def make_org_config_gsi_pk(org_id: str) -> str:
    return f"ORG#{org_id}"


def make_org_config_gsi_sk(updated_at: str, config_id: str) -> str:
    return f"CONFIG#{updated_at}#{config_id}"


def make_config_by_id_gsi_pk(config_id: str) -> str:
    return f"CONFIG#{config_id}"
