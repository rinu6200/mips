"""
Environment variables:
- AWS_REGION
- DDB_AE_CONTAINERS_TABLE  (e.g. starling-ae-containers)

Keys: PK = PRODUCT#<ipId>, SK = IMAGE_VERSION#<version>.
"""

from __future__ import annotations

import os
from functools import lru_cache
from typing import Any

import boto3
from botocore.config import Config as BotoConfig


def _require_env(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


@lru_cache(maxsize=1)
def get_dynamodb_resource():
    return boto3.resource(
        "dynamodb",
        region_name=_require_env("AWS_REGION"),
        config=BotoConfig(retries={"max_attempts": 5, "mode": "standard"}),
    )


def get_ae_containers_table() -> Any:
    return get_dynamodb_resource().Table(_require_env("DDB_AE_CONTAINERS_TABLE"))
