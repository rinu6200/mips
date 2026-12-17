"""
DynamoDB repository for internal access-permission requests.

Table: starling-access-permission-approvals  (pk/sk + GSI1/GSI2/GSI3)

Items (one request = one batch):
- META:        pk = REQUEST#<requestId>, sk = META
- PERMISSION:  pk = REQUEST#<requestId>, sk = PERMISSION#<permissionKey>

Indexes (all items):
- GSI2: gsi2pk = REQUESTER#<email>,   gsi2sk = CREATED#<ts>#REQUEST#<id>#<sk-suffix>
- GSI3: gsi3pk = STATUS#<STATUS>,     gsi3sk = UPDATED#<ts>#REQUEST#<id>#<sk-suffix>
- GSI1 (pending PERMISSION items only):
        gsi1pk = APPROVER#<groupId>,  gsi1sk = CREATED#<ts>#REQUEST#<id>#PERMISSION#<key>
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from config.settings import settings
from services.access_permissions import (
    META_EXECUTING,
    STATUS_PENDING,
    now_iso,
    normalize_email,
)


class ConcurrentUpdateError(Exception):
    """Raised when a conditional write fails because the item changed."""


class AccessPermissionApprovalsRepo:
    def __init__(self):
        region = os.environ.get("AWS_REGION")
        table_name = settings.DYNAMODB_ACCESS_PERMISSION_APPROVALS_TABLE
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        self.table = boto3.resource("dynamodb", **kwargs).Table(table_name)

    # ---- key helpers -------------------------------------------------
    @staticmethod
    def _pk(request_id: str) -> str:
        return f"REQUEST#{request_id}"

    @staticmethod
    def _suffix(item: Dict[str, Any]) -> str:
        return "META" if item.get("sk") == "META" else item["sk"]

    def _apply_index_keys(self, item: Dict[str, Any]) -> Dict[str, Any]:
        suffix = self._suffix(item)
        request_id = item["requestId"]
        item["pk"] = self._pk(request_id)
        item["gsi2pk"] = f"REQUESTER#{normalize_email(item['requesterEmail'])}"
        item["gsi2sk"] = f"CREATED#{item['createdAt']}#REQUEST#{request_id}#{suffix}"
        item["gsi3pk"] = f"STATUS#{str(item['status']).upper()}"
        item["gsi3sk"] = f"UPDATED#{item['updatedAt']}#REQUEST#{request_id}#{suffix}"

        approver_group = item.get("currentApproverGroupId")
        if item.get("sk") != "META" and item.get("status") == STATUS_PENDING and approver_group:
            item["gsi1pk"] = f"APPROVER#{approver_group}"
            item["gsi1sk"] = f"CREATED#{item['createdAt']}#REQUEST#{request_id}#{suffix}"
        else:
            item.pop("gsi1pk", None)
            item.pop("gsi1sk", None)
        return item

    # ---- writes ------------------------------------------------------
    def create_request(
        self,
        *,
        request_id: str,
        requester_email: str,
        requester_name: str,
        created_at: str,
        permission_items: List[Dict[str, Any]],
        meta_status: str,
    ) -> Dict[str, Any]:
        meta = {
            "sk": "META",
            "requestId": request_id,
            "requesterEmail": normalize_email(requester_email),
            "requesterName": requester_name or "",
            "permissions": [p["permissionKey"] for p in permission_items],
            "approvedBy": [],
            "status": meta_status,
            "createdAt": created_at,
            "updatedAt": created_at,
        }
        with self.table.batch_writer() as batch:
            batch.put_item(Item=self._apply_index_keys(meta))
            for permission in permission_items:
                permission["sk"] = f"PERMISSION#{permission['permissionKey']}"
                permission["updatedAt"] = created_at
                batch.put_item(Item=self._apply_index_keys(permission))
        return meta

    def save_permission(
        self,
        item: Dict[str, Any],
        *,
        expected_status: Optional[str] = None,
        expected_stage: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Persist a permission item; optionally guard against concurrent decisions."""
        item["updatedAt"] = now_iso()
        self._apply_index_keys(item)

        kwargs: Dict[str, Any] = {"Item": item}
        if expected_status is not None:
            kwargs["ConditionExpression"] = "#st = :st AND currentStage = :cs"
            kwargs["ExpressionAttributeNames"] = {"#st": "status"}
            kwargs["ExpressionAttributeValues"] = {":st": expected_status, ":cs": expected_stage}
        try:
            self.table.put_item(**kwargs)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                raise ConcurrentUpdateError("Request was updated by someone else") from exc
            raise
        return item

    def save_meta(self, meta: Dict[str, Any]) -> Dict[str, Any]:
        meta["updatedAt"] = now_iso()
        self._apply_index_keys(meta)
        self.table.put_item(Item=meta)
        return meta

    def claim_execution(self, request_id: str, from_statuses: List[str]) -> Optional[Dict[str, Any]]:
        """
        Atomically move META to 'executing' so only one caller runs the
        Entra actions. Returns the claimed META item, or None if lost the race.
        """
        names = {"#st": "status"}
        values = {":exec": META_EXECUTING, ":ts": now_iso()}
        placeholders = []
        for index, status in enumerate(from_statuses):
            placeholders.append(f":s{index}")
            values[f":s{index}"] = status
        try:
            response = self.table.update_item(
                Key={"pk": self._pk(request_id), "sk": "META"},
                UpdateExpression="SET #st = :exec, updatedAt = :ts, gsi3pk = :g3pk",
                ConditionExpression=f"#st IN ({', '.join(placeholders)})",
                ExpressionAttributeNames=names,
                ExpressionAttributeValues={**values, ":g3pk": f"STATUS#{META_EXECUTING.upper()}"},
                ReturnValues="ALL_NEW",
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return None
            raise
        return response.get("Attributes")

    # ---- reads -------------------------------------------------------
    def _query(self, **kwargs) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        while True:
            response = self.table.query(**kwargs)
            items.extend(response.get("Items", []))
            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                return items
            kwargs["ExclusiveStartKey"] = last_key

    def get_request_items(self, request_id: str) -> List[Dict[str, Any]]:
        return self._query(KeyConditionExpression=Key("pk").eq(self._pk(request_id)), ConsistentRead=True)

    def list_by_requester(self, email: str) -> List[Dict[str, Any]]:
        return self._query(
            IndexName="GSI2",
            KeyConditionExpression=Key("gsi2pk").eq(f"REQUESTER#{normalize_email(email)}"),
        )

    def list_pending_for_group(self, group_id: str) -> List[Dict[str, Any]]:
        return self._query(
            IndexName="GSI1",
            KeyConditionExpression=Key("gsi1pk").eq(f"APPROVER#{group_id}"),
        )

    def list_by_status(self, status: str) -> List[Dict[str, Any]]:
        return self._query(
            IndexName="GSI3",
            KeyConditionExpression=Key("gsi3pk").eq(f"STATUS#{status.upper()}"),
        )

    def list_approved_by_page(self, email: str, last_key: Optional[Dict[str, str]] = None):
        """Read a bounded page of existing approval records without a schema migration.

        Approval actors are embedded in a list of maps, not indexed. Filter by
        actor server-side and preserve the cursor even when a page has no matches.
        """
        kwargs: Dict[str, Any] = {
            "Limit": 100,
            "FilterExpression": Attr("sk").begins_with("PERMISSION#"),
            "ConsistentRead": True,
        }
        if last_key:
            kwargs["ExclusiveStartKey"] = last_key
        response = self.table.scan(**kwargs)
        actor = normalize_email(email)
        items = [
            item for item in response.get("Items", [])
            if any(
                approval.get("decision") == "approved"
                and normalize_email(approval.get("approverEmail", "")) == actor
                for approval in item.get("approvals", [])
            )
        ]
        return items, response.get("LastEvaluatedKey")

    def list_all_decided_by_page(self, last_key: Optional[Dict[str, str]] = None):
        """Read a bounded page of permission items with at least one recorded
        approve/decline decision, by any approver (not scoped to one actor).
        """
        kwargs: Dict[str, Any] = {
            "Limit": 100,
            "FilterExpression": Attr("sk").begins_with("PERMISSION#"),
            "ConsistentRead": True,
        }
        if last_key:
            kwargs["ExclusiveStartKey"] = last_key
        response = self.table.scan(**kwargs)
        items = [
            item for item in response.get("Items", [])
            if any(
                approval.get("decision") in ("approved", "declined")
                for approval in item.get("approvals", [])
            )
        ]
        return items, response.get("LastEvaluatedKey")



_repo: Optional[AccessPermissionApprovalsRepo] = None


def get_access_permission_approvals_repo() -> AccessPermissionApprovalsRepo:
    global _repo
    if _repo is None:
        _repo = AccessPermissionApprovalsRepo()
    return _repo
