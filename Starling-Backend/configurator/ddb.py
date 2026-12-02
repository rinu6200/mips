"""
DynamoDB resource and table handles for configurator tables (boto3, no ORM).

Environment variables:
- AWS_REGION
- DDB_PROJECTS_TABLE
- DDB_CONFIGURATIONS_TABLE
- DDB_IP_NAMES_TABLE
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config as BotoConfig


@dataclass(frozen=True)
class ConfiguratorTables:
    """Low-level DynamoDB Table resources for configurator data."""

    projects: Any
    configurations: Any
    ip_names: Any


def _require_env(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


@lru_cache(maxsize=1)
def get_dynamodb_resource():
    region = _require_env("AWS_REGION")
    return boto3.resource(
        "dynamodb",
        region_name=region,
        config=BotoConfig(retries={"max_attempts": 5, "mode": "standard"}),
    )


def get_configurator_tables() -> ConfiguratorTables:
    """Build table handles from environment variable names."""
    dynamodb = get_dynamodb_resource()
    return ConfiguratorTables(
        projects=dynamodb.Table(_require_env("DDB_PROJECTS_TABLE")),
        configurations=dynamodb.Table(_require_env("DDB_CONFIGURATIONS_TABLE")),
        ip_names=dynamodb.Table(_require_env("DDB_IP_NAMES_TABLE")),
    )
