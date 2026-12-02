"""DynamoDB storage for evaluation intake drafts and submitted intake versions.

Payloads are stored as JSON strings: answers contain nested lists/maps, floats and
empty strings that DynamoDB maps either reject or convert to Decimal.
"""

import json
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from botocore.exceptions import ClientError

from config.settings import settings
from services.dynamodb_crud_template import get_table_repo

DRAFT_TTL_SECONDS = 30 * 24 * 60 * 60
MAX_PAYLOAD_BYTES = 350_000


class PayloadTooLargeError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _dumps(payload: Dict[str, Any]) -> str:
    data = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    if len(data.encode("utf-8")) > MAX_PAYLOAD_BYTES:
        raise PayloadTooLargeError("The evaluation request is too large to save.")
    return data


def _loads(raw: Any) -> Dict[str, Any]:
    try:
        value = json.loads(raw) if isinstance(raw, str) else {}
    except ValueError:
        value = {}
    return value if isinstance(value, dict) else {}


class EvalDraftStore:
    """One draft per user per draft key ("new" or the ticket key being amended)."""

    def __init__(self, repo: Any = None):
        self._repo = repo

    def _table(self):
        if self._repo is None:
            self._repo = get_table_repo(
                "DYNAMODB_EVAL_REQUEST_DRAFTS_TABLE",
                settings.DYNAMODB_EVAL_REQUEST_DRAFTS_TABLE or "starling-eval-request-drafts",
            )
        return self._repo

    def get(self, owner: str, draft_key: str) -> Optional[Dict[str, Any]]:
        item = self._table().get_item(key={"pk": owner, "sk": draft_key})
        if not item:
            return None
        return {"draft": _loads(item.get("data")), "updatedAt": item.get("updatedAt") or ""}

    def put(self, owner: str, draft_key: str, draft: Dict[str, Any]) -> str:
        updated_at = _now()
        self._table().upsert_item({
            "pk": owner,
            "sk": draft_key,
            "data": _dumps(draft),
            "updatedAt": updated_at,
            "ttl": int(time.time()) + DRAFT_TTL_SECONDS,
        })
        return updated_at

    def delete(self, owner: str, draft_key: str) -> None:
        self._table().delete_item(key={"pk": owner, "sk": draft_key})


class EvalIntakeStore:
    """Immutable intake versions per ticket: 0001 is the original, later rows are resubmissions."""

    def __init__(self, repo: Any = None):
        self._repo = repo

    def _table(self):
        if self._repo is None:
            self._repo = get_table_repo(
                "DYNAMODB_EVAL_REQUEST_INTAKE_TABLE",
                settings.DYNAMODB_EVAL_REQUEST_INTAKE_TABLE or "starling-eval-request-intake",
            )
        return self._repo

    def list_versions(self, ticket_key: str) -> List[Dict[str, Any]]:
        items = self._table().query_by_pk(pk_name="pk", pk_value=ticket_key, scan_index_forward=True)
        versions = []
        for item in items or []:
            versions.append({
                "version": int(item.get("version") or 0),
                "kind": item.get("kind") or "original",
                "submittedAt": item.get("submittedAt") or "",
                "submittedBy": item.get("submittedBy") or "",
                "intake": _loads(item.get("payload")),
            })
        versions.sort(key=lambda v: v["version"])
        return versions

    def add_version(self, ticket_key: str, intake: Dict[str, Any], submitted_by: str) -> int:
        payload = _dumps(intake)
        for _ in range(3):
            version = len(self.list_versions(ticket_key)) + 1
            try:
                self._table().create_item(
                    {
                        "pk": ticket_key,
                        "sk": f"{version:04d}",
                        "version": version,
                        "kind": "original" if version == 1 else "resubmitted",
                        "submittedAt": _now(),
                        "submittedBy": submitted_by,
                        "payload": payload,
                    },
                    condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
                )
                return version
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
        raise RuntimeError(f"Could not store intake version for {ticket_key}")


def get_draft_store() -> EvalDraftStore:
    return EvalDraftStore()


def get_intake_store() -> EvalIntakeStore:
    return EvalIntakeStore()
