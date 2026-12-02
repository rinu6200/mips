"""
DynamoDB repository for group membership change requests.

Data model:
- pk = GROUP#<groupId>
- sk = REQUEST#<requestId>

GSI1 for requester lookup:
- gsi1pk = REQUESTER#<email>
- gsi1sk = CREATED#<timestamp>#REQUEST#<requestId>
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

import boto3

from utils.logger import logger


class GroupMembershipRequestsRepo:
    def __init__(self):
        region = os.environ.get("AWS_REGION")
        table_name = os.environ.get("DYNAMODB_GROUP_REQUESTS_TABLE", "starling-group-membership-requests")
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    def _group_pk(self, group_id: str) -> str:
        return f"GROUP#{group_id}"

    def _request_sk(self, request_id: str) -> str:
        return f"REQUEST#{request_id}"

    def _requester_gsi_pk(self, email: str) -> str:
        return f"REQUESTER#{email.strip().lower()}"

    def create_request(
        self,
        *,
        group_id: str,
        action: str,
        target_user_email: str,
        requested_by: str,
        requested_by_role: str,
        target_user_id: Optional[str] = None,
        target_user_display_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        now_iso = datetime.utcnow().isoformat() + "Z"
        request_id = str(uuid.uuid4())
        item = {
            "pk": self._group_pk(group_id),
            "sk": self._request_sk(request_id),
            "requestId": request_id,
            "groupId": group_id,
            "action": action,
            "targetUserEmail": target_user_email.strip().lower(),
            "targetUserId": target_user_id or "",
            "targetUserDisplayName": target_user_display_name or "",
            "requestedBy": requested_by.strip().lower(),
            "requestedByRole": requested_by_role,
            "status": "pending",
            "approvals": [],
            "createdAt": now_iso,
            "updatedAt": now_iso,
            "gsi1pk": self._requester_gsi_pk(requested_by),
            "gsi1sk": f"CREATED#{now_iso}#REQUEST#{request_id}",
        }
        self.table.put_item(Item=item)
        return item

    def get_request(self, group_id: str, request_id: str) -> Optional[Dict[str, Any]]:
        response = self.table.get_item(
            Key={"pk": self._group_pk(group_id), "sk": self._request_sk(request_id)}
        )
        return response.get("Item")

    def put_request(self, item: Dict[str, Any]) -> Dict[str, Any]:
        item["updatedAt"] = datetime.utcnow().isoformat() + "Z"
        self.table.put_item(Item=item)
        return item

    def list_requests_for_group(self, group_id: str) -> List[Dict[str, Any]]:
        response = self.table.query(
            KeyConditionExpression="pk = :pk",
            ExpressionAttributeValues={":pk": self._group_pk(group_id)},
        )
        items = response.get("Items", [])
        return sorted(items, key=lambda item: item.get("createdAt", ""), reverse=True)

    def list_requests_for_groups(self, group_ids: List[str]) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for group_id in group_ids:
            items.extend(self.list_requests_for_group(group_id))
        return sorted(items, key=lambda item: item.get("createdAt", ""), reverse=True)

    def list_all_requests(self) -> List[Dict[str, Any]]:
        scan_kwargs: Dict[str, Any] = {}
        items: List[Dict[str, Any]] = []
        while True:
            response = self.table.scan(**scan_kwargs)
            items.extend(response.get("Items", []))
            last_key = response.get("LastEvaluatedKey")
            if not last_key:
                break
            scan_kwargs["ExclusiveStartKey"] = last_key
        return sorted(items, key=lambda item: item.get("createdAt", ""), reverse=True)

    def delete_requests_for_group(self, group_id: str) -> int:
        items = self.list_requests_for_group(group_id)
        if not items:
            return 0

        with self.table.batch_writer() as batch:
            for item in items:
                batch.delete_item(
                    Key={
                        "pk": self._group_pk(group_id),
                        "sk": item["sk"],
                    }
                )

        logger.info(f"Deleted {len(items)} membership request(s) for group {group_id}")
        return len(items)


_group_membership_requests_repo: Optional[GroupMembershipRequestsRepo] = None


def get_group_membership_requests_repo() -> GroupMembershipRequestsRepo:
    global _group_membership_requests_repo
    if _group_membership_requests_repo is None:
        _group_membership_requests_repo = GroupMembershipRequestsRepo()
    return _group_membership_requests_repo