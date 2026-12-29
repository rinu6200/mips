"""DynamoDB storage for evaluation intake drafts and submitted intake versions.

Payloads are stored as JSON strings: answers contain nested lists/maps, floats and
empty strings that DynamoDB maps either reject or convert to Decimal.
"""

import json
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

from config.settings import settings
from services.dynamodb_crud_template import get_table_repo

DRAFT_TTL_SECONDS = 30 * 24 * 60 * 60
SUBMISSION_LEASE_SECONDS = 10 * 60
MAX_PAYLOAD_BYTES = 350_000


class PayloadTooLargeError(ValueError):
    pass


class ResubmitLeaseLostError(RuntimeError):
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

    # ── Submission idempotency ──
    # A submit that outlives the proxy timeout still creates the ticket; these records let the
    # repeated submit return that ticket instead of creating a duplicate.

    @staticmethod
    def _submission_key(owner: str, submission_id: str) -> Dict[str, str]:
        return {"pk": owner, "sk": f"SUBMISSION#{submission_id}"}

    def claim_submission(self, owner: str, submission_id: str, lease_seconds: int = SUBMISSION_LEASE_SECONDS) -> Optional[Dict[str, Any]]:
        """Claim the submission; returns None when claimed, else the existing pending/created record."""
        now = int(time.time())
        try:
            self._table().create_item(
                {
                    **self._submission_key(owner, submission_id),
                    "itemType": "submission",
                    "status": "pending",
                    "leaseUntil": now + lease_seconds,
                    "updatedAt": _now(),
                    "ttl": now + DRAFT_TTL_SECONDS,
                },
                # An abandoned pending claim (worker died before Jira answered) can be taken over.
                condition_expression="attribute_not_exists(pk) OR (#status = :pending AND leaseUntil < :now)",
                expression_attribute_names={"#status": "status"},
                expression_attribute_values={":pending": "pending", ":now": now},
            )
            return None
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
        existing = self._table().get_item(key=self._submission_key(owner, submission_id))
        return existing or {"status": "pending"}

    def complete_submission(
        self, owner: str, submission_id: str, issue_key: str, response: Optional[Dict[str, Any]] = None
    ) -> None:
        updates: Dict[str, Any] = {"status": "created", "issueKey": issue_key, "updatedAt": _now()}
        if response is not None:
            try:
                updates["response"] = _dumps(response)
            except PayloadTooLargeError:
                pass  # The repeat still returns the issue key.
        self._table().update_item(key=self._submission_key(owner, submission_id), updates=updates)

    def release_submission(self, owner: str, submission_id: str) -> None:
        """Drop a pending claim whose ticket was not created so the user can submit again."""
        try:
            self._table().delete_item(
                key=self._submission_key(owner, submission_id),
                condition_expression="attribute_exists(pk) AND #status = :pending",
                expression_attribute_names={"#status": "status"},
                expression_attribute_values={":pending": "pending"},
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise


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
            sk = item.get("sk") or ""
            if sk == "RESUBMIT_LEASE" or sk.startswith("DOC_HASH#") or item.get("itemType") in ("resubmit_lease", "doc_hash"):
                continue
            version = {
                "version": int(item.get("version") or 0),
                "kind": item.get("kind") or "original",
                "submittedAt": item.get("submittedAt") or "",
                "submittedBy": item.get("submittedBy") or "",
                "intake": _loads(item.get("payload")),
            }
            # Mutable delivery state of the Jira Form copy; the payload itself is immutable.
            if item.get("jiraForm"):
                version["jiraForm"] = _loads(item.get("jiraForm"))
            versions.append(version)
        versions.sort(key=lambda v: v["version"])
        return versions

    def verify_version(self, ticket_key: str, version: int) -> bool:
        """Confirm that the newly stored intake version is readable from DynamoDB."""
        item = self._table().get_item(key={"pk": ticket_key, "sk": f"{version:04d}"})
        return bool(item and int(item.get("version") or 0) == version and item.get("payload"))

    def add_version(
        self,
        ticket_key: str,
        intake: Dict[str, Any],
        submitted_by: str,
        jira_form: Optional[Dict[str, Any]] = None,
        *,
        lease_owner: Optional[str] = None,
    ) -> int:
        payload = _dumps(intake)
        repo = self._table()
        for _ in range(3):
            version = len(self.list_versions(ticket_key)) + 1
            item = {
                "pk": ticket_key,
                "sk": f"{version:04d}",
                "version": version,
                "kind": "original" if version == 1 else "resubmitted",
                "submittedAt": _now(),
                "submittedBy": submitted_by,
                "payload": payload,
            }
            if jira_form:
                item["jiraForm"] = _dumps(jira_form)
            if lease_owner is not None:
                now = int(time.time())
                serializer = TypeSerializer()
                table_name = getattr(repo, "table_name", None) or getattr(repo.table, "name", "")
                try:
                    repo.table.meta.client.transact_write_items(
                        TransactItems=[
                            {
                                "ConditionCheck": {
                                    "TableName": table_name,
                                    "Key": {k: serializer.serialize(v) for k, v in {"pk": ticket_key, "sk": "RESUBMIT_LEASE"}.items()},
                                    "ConditionExpression": "leaseOwner = :owner AND leaseUntil >= :now",
                                    "ExpressionAttributeValues": {
                                        ":owner": serializer.serialize(lease_owner),
                                        ":now": serializer.serialize(now),
                                    },
                                }
                            },
                            {
                                "Put": {
                                    "TableName": table_name,
                                    "Item": {k: serializer.serialize(v) for k, v in item.items()},
                                    "ConditionExpression": "attribute_not_exists(pk) AND attribute_not_exists(sk)",
                                }
                            },
                        ]
                    )
                    return version
                except ClientError as exc:
                    if exc.response.get("Error", {}).get("Code") != "TransactionCanceledException":
                        raise
                    reasons = exc.response.get("CancellationReasons") or []
                    if reasons and isinstance(reasons[0], dict) and reasons[0].get("Code") == "ConditionalCheckFailed":
                        raise ResubmitLeaseLostError(f"Resubmission lease lost for {ticket_key}") from exc
                    if len(reasons) > 1 and isinstance(reasons[1], dict) and reasons[1].get("Code") == "ConditionalCheckFailed":
                        continue
                    raise ResubmitLeaseLostError(f"Resubmission transaction cancelled for {ticket_key}") from exc
            try:
                repo.create_item(
                    item,
                    condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
                )
                return version
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise
        raise RuntimeError(f"Could not store intake version for {ticket_key}")

    def claim_jira_form_retry(self, ticket_key: str, version: int, lease_seconds: int = 120) -> bool:
        """Take a short lease so concurrent retries cannot attach or submit the form twice."""
        now = int(time.time())
        try:
            self._table().table.update_item(
                Key={"pk": ticket_key, "sk": f"{version:04d}"},
                UpdateExpression="SET jiraFormLeaseUntil = :until",
                ConditionExpression="attribute_exists(pk) AND (attribute_not_exists(jiraFormLeaseUntil) OR jiraFormLeaseUntil < :now)",
                ExpressionAttributeValues={":until": now + lease_seconds, ":now": now},
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def get_document_attachment(self, ticket_key: str, content_sha256: str) -> Optional[Dict[str, str]]:
        """Look up a previously uploaded Jira attachment by exact SHA-256 content hash."""
        if not content_sha256:
            return None
        item = self._table().get_item(key={"pk": ticket_key, "sk": f"DOC_HASH#{content_sha256}"})
        if not isinstance(item, dict) or not item.get("jiraAttachmentId"):
            return None
        result = {"jiraAttachmentId": str(item["jiraAttachmentId"])}
        if item.get("jiraMediaId"):
            result["jiraMediaId"] = str(item["jiraMediaId"])
        return result

    def record_document_attachment(
        self,
        ticket_key: str,
        content_sha256: str,
        attached: Dict[str, str],
    ) -> Optional[Dict[str, str]]:
        """Atomically persist contentSha256 -> jiraAttachmentId once so concurrent retries cannot corrupt it."""
        if not content_sha256 or not attached.get("jiraAttachmentId"):
            return None
        item = {
            "pk": ticket_key,
            "sk": f"DOC_HASH#{content_sha256}",
            "itemType": "doc_hash",
            "contentSha256": content_sha256,
            "jiraAttachmentId": str(attached["jiraAttachmentId"]),
            **({"jiraMediaId": str(attached["jiraMediaId"])} if attached.get("jiraMediaId") else {}),
            "updatedAt": _now(),
        }
        try:
            self._table().create_item(
                item,
                condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
            return {k: str(item[k]) for k in ("jiraAttachmentId", "jiraMediaId") if item.get(k)}
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return self.get_document_attachment(ticket_key, content_sha256)
            raise

    def set_jira_form_state(self, ticket_key: str, version: int, jira_form: Dict[str, Any]) -> None:
        self._table().update_item(
            key={"pk": ticket_key, "sk": f"{version:04d}"},
            updates={"jiraForm": _dumps(jira_form), "jiraFormLeaseUntil": 0},
            condition_expression="attribute_exists(pk)",
        )

    def acquire_resubmit_lease(self, ticket_key: str, lease_seconds: int = 120) -> Optional[str]:
        """Atomically acquire a conditional resubmission lease for a ticket, or return None if locked."""
        now = int(time.time())
        lease_owner = uuid.uuid4().hex
        try:
            self._table().table.update_item(
                Key={"pk": ticket_key, "sk": "RESUBMIT_LEASE"},
                UpdateExpression="SET itemType = :kind, leaseOwner = :owner, leaseUntil = :until",
                ConditionExpression="attribute_not_exists(pk) OR attribute_not_exists(leaseUntil) OR leaseUntil < :now",
                ExpressionAttributeValues={
                    ":kind": "resubmit_lease",
                    ":owner": lease_owner,
                    ":until": now + lease_seconds,
                    ":now": now,
                },
            )
            return lease_owner
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return None
            raise

    def has_resubmit_lease(self, ticket_key: str, lease_owner: str) -> bool:
        """Check whether this worker still owns an active (unexpired) resubmission lease."""
        if not lease_owner:
            return False
        item = self._table().get_item(key={"pk": ticket_key, "sk": "RESUBMIT_LEASE"})
        if not item:
            return False
        return item.get("leaseOwner") == lease_owner and int(item.get("leaseUntil") or 0) >= int(time.time())

    def renew_resubmit_lease(self, ticket_key: str, lease_owner: str, lease_seconds: int = 120) -> bool:
        """Extend an active resubmission lease only if still owned by lease_owner."""
        if not lease_owner:
            return False
        now = int(time.time())
        try:
            self._table().table.update_item(
                Key={"pk": ticket_key, "sk": "RESUBMIT_LEASE"},
                UpdateExpression="SET leaseUntil = :until",
                ConditionExpression="leaseOwner = :owner AND leaseUntil >= :now",
                ExpressionAttributeValues={":until": now + lease_seconds, ":owner": lease_owner, ":now": now},
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def get_document_attachment(self, ticket_key: str, content_sha256: str) -> Optional[Dict[str, str]]:
        """Look up a previously uploaded Jira attachment by exact SHA-256 content hash."""
        if not content_sha256:
            return None
        item = self._table().get_item(key={"pk": ticket_key, "sk": f"DOC_HASH#{content_sha256}"})
        if not isinstance(item, dict) or not item.get("jiraAttachmentId"):
            return None
        result = {"jiraAttachmentId": str(item["jiraAttachmentId"])}
        if item.get("jiraMediaId"):
            result["jiraMediaId"] = str(item["jiraMediaId"])
        return result

    def record_document_attachment(
        self,
        ticket_key: str,
        content_sha256: str,
        attached: Dict[str, str],
    ) -> Optional[Dict[str, str]]:
        """Atomically persist contentSha256 -> jiraAttachmentId once so concurrent retries cannot corrupt it."""
        if not content_sha256 or not attached.get("jiraAttachmentId"):
            return None
        item = {
            "pk": ticket_key,
            "sk": f"DOC_HASH#{content_sha256}",
            "itemType": "doc_hash",
            "contentSha256": content_sha256,
            "jiraAttachmentId": str(attached["jiraAttachmentId"]),
            **({"jiraMediaId": str(attached["jiraMediaId"])} if attached.get("jiraMediaId") else {}),
            "updatedAt": _now(),
        }
        try:
            self._table().create_item(
                item,
                condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
            return {k: str(item[k]) for k in ("jiraAttachmentId", "jiraMediaId") if item.get(k)}
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return self.get_document_attachment(ticket_key, content_sha256)
            raise

    def release_resubmit_lease(self, ticket_key: str, lease_owner: str) -> bool:
        """Release the resubmission lease only if still owned by lease_owner."""
        if not lease_owner:
            return False
        try:
            self._table().table.update_item(
                Key={"pk": ticket_key, "sk": "RESUBMIT_LEASE"},
                UpdateExpression="SET leaseUntil = :zero REMOVE leaseOwner",
                ConditionExpression="leaseOwner = :owner",
                ExpressionAttributeValues={":zero": 0, ":owner": lease_owner},
            )
            return True
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise

    def get_document_attachment(self, ticket_key: str, content_sha256: str) -> Optional[Dict[str, str]]:
        """Look up a previously uploaded Jira attachment by exact SHA-256 content hash."""
        if not content_sha256:
            return None
        item = self._table().get_item(key={"pk": ticket_key, "sk": f"DOC_HASH#{content_sha256}"})
        if not isinstance(item, dict) or not item.get("jiraAttachmentId"):
            return None
        result = {"jiraAttachmentId": str(item["jiraAttachmentId"])}
        if item.get("jiraMediaId"):
            result["jiraMediaId"] = str(item["jiraMediaId"])
        return result

    def record_document_attachment(
        self,
        ticket_key: str,
        content_sha256: str,
        attached: Dict[str, str],
    ) -> Optional[Dict[str, str]]:
        """Atomically persist contentSha256 -> jiraAttachmentId once so concurrent retries cannot corrupt it."""
        if not content_sha256 or not attached.get("jiraAttachmentId"):
            return None
        item = {
            "pk": ticket_key,
            "sk": f"DOC_HASH#{content_sha256}",
            "itemType": "doc_hash",
            "contentSha256": content_sha256,
            "jiraAttachmentId": str(attached["jiraAttachmentId"]),
            **({"jiraMediaId": str(attached["jiraMediaId"])} if attached.get("jiraMediaId") else {}),
            "updatedAt": _now(),
        }
        try:
            self._table().create_item(
                item,
                condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
            return {k: str(item[k]) for k in ("jiraAttachmentId", "jiraMediaId") if item.get(k)}
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return self.get_document_attachment(ticket_key, content_sha256)
            raise


def get_draft_store() -> EvalDraftStore:
    return EvalDraftStore()


def get_intake_store() -> EvalIntakeStore:
    return EvalIntakeStore()
