"""
DynamoDB repository for admin group assignments.

Data model:
- pk = GROUP#<groupId>
- sk = ADMIN#<email-lowercase>

GSI for reverse lookup:
- gsi1pk = ADMIN#<email-lowercase>
- gsi1sk = GROUP#<groupId>
"""

import boto3
import os
from typing import Dict, List, Optional
from datetime import datetime
from boto3.dynamodb.conditions import Attr
from utils.logger import logger
from utils.security import is_valid_email


class AdminAssignmentsRepo:
    """Repository for managing admin group assignments in DynamoDB."""

    def __init__(self):
        """Initialize DynamoDB client and table."""
        # Read directly from os.environ so it works regardless of settings load order
        region = os.environ.get("AWS_REGION")
        table_name = os.environ.get("DYNAMODB_ADMIN_ASSIGNMENTS_TABLE", "starling-admin-assignments")
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        self.region = region
        self.table_name = table_name

        # Pass explicit credentials if provided; otherwise boto3 falls back to its default chain
        kwargs = {"region_name": self.region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(self.table_name)

    def _normalize_email(self, email: str) -> str:
        """Normalize email to lowercase."""
        return email.strip().lower()

    def _group_pk(self, group_id: str) -> str:
        """Partition key for group: GROUP#<groupId>"""
        return f"GROUP#{group_id}"

    def _admin_sk(self, email: str) -> str:
        """Sort key for admin: ADMIN#<email>"""
        return f"ADMIN#{self._normalize_email(email)}"

    def _admin_gsi1pk(self, email: str) -> str:
        """GSI1 partition key: ADMIN#<email>"""
        return f"ADMIN#{self._normalize_email(email)}"

    def _admin_gsi1sk(self, group_id: str) -> str:
        """GSI1 sort key: GROUP#<groupId>"""
        return f"GROUP#{group_id}"

    def _group_domains_sk(self) -> str:
        """Sort key for group-level domain policy."""
        return "CONFIG#GROUP_DOMAINS"

    def _normalize_domain(self, domain: str) -> str:
        return domain.strip().lower().lstrip("@")

    def _normalize_available_domains(self, available_domains: Optional[List[str]]) -> List[str]:
        if not available_domains:
            return []
        normalized = [
            self._normalize_domain(domain)
            for domain in available_domains
            if isinstance(domain, str) and self._normalize_domain(domain)
        ]
        return sorted(list(set(normalized)))

    def get_assignment_records_for_group(self, group_id: str) -> List[Dict[str, str]]:
        """Get full assignment records for a specific group."""
        try:
            response = self.table.query(
                KeyConditionExpression="pk = :pk",
                ExpressionAttributeValues={":pk": self._group_pk(group_id)},
            )
            items = response.get("Items", [])
            return sorted(items, key=lambda item: item.get("adminEmail", ""))
        except Exception as e:
            logger.error(f"Error fetching assignment records for group {group_id}: {str(e)}")
            return []

    def get_assignment_for_admin(self, group_id: str, email: str) -> Optional[Dict[str, str]]:
        """Return a single assignment record for a group/admin pair."""
        try:
            response = self.table.get_item(
                Key={
                    "pk": self._group_pk(group_id),
                    "sk": self._admin_sk(email),
                }
            )
            return response.get("Item")
        except Exception as e:
            logger.error(f"Error fetching assignment for {email} in {group_id}: {str(e)}")
            return None

    def get_admins_for_group(self, group_id: str) -> List[str]:
        """
        Get all admin emails for a specific group.

        Query table by pk (GROUP#<groupId>).
        """
        items = self.get_assignment_records_for_group(group_id)
        emails = [item.get("adminEmail") for item in items if item.get("adminEmail")]
        return sorted(list(set(emails)))

    def get_groups_for_admin(self, email: str) -> List[str]:
        """
        Get all groups an admin can manage.

        Query GSI1 by gsi1pk (ADMIN#<email>).
        """
        try:
            normalized_email = self._normalize_email(email)
            response = self.table.query(
                IndexName="gsi1-index",
                KeyConditionExpression="gsi1pk = :gsi1pk",
                ExpressionAttributeValues={":gsi1pk": self._admin_gsi1pk(email)},
                ProjectionExpression="groupId",
            )
            items = response.get("Items", [])
            group_ids = [item.get("groupId") for item in items if item.get("groupId")]
            return sorted(list(set(group_ids)))
        except Exception as e:
            logger.error(f"Error fetching groups for admin {email}: {str(e)}")
            return []

    def get_group_allowed_domains(self, group_id: str) -> List[str]:
        """Get group-level allowed domains. Empty means no users can be added."""
        try:
            response = self.table.get_item(
                Key={
                    "pk": self._group_pk(group_id),
                    "sk": self._group_domains_sk(),
                }
            )
            item = response.get("Item") or {}
            return self._normalize_available_domains(item.get("allowedDomains", []))
        except Exception as e:
            logger.error(f"Error fetching group allowed domains for {group_id}: {str(e)}")
            return []

    def set_group_allowed_domains(self, group_id: str, allowed_domains: List[str], actor_email: str) -> None:
        """Set group-level allowed domains for user additions."""
        if not group_id.strip():
            raise ValueError("groupId is required")

        normalized_domains = self._normalize_available_domains(allowed_domains)
        now_iso = datetime.utcnow().isoformat() + "Z"

        try:
            existing = self.table.get_item(
                Key={
                    "pk": self._group_pk(group_id),
                    "sk": self._group_domains_sk(),
                }
            ).get("Item", {})

            self.table.put_item(
                Item={
                    "pk": self._group_pk(group_id),
                    "sk": self._group_domains_sk(),
                    "groupId": group_id,
                    "entityType": "group_domain_policy",
                    "allowedDomains": normalized_domains,
                    "createdAt": existing.get("createdAt", now_iso),
                    "updatedAt": now_iso,
                    "updatedBy": actor_email,
                }
            )
        except Exception as e:
            logger.error(f"Error setting group allowed domains for {group_id}: {str(e)}")
            raise

    def get_all_group_allowed_domains(self) -> Dict[str, List[str]]:
        """Get map of groupId -> allowed domains list for all groups."""
        try:
            response = self.table.scan(
                FilterExpression=Attr("sk").eq(self._group_domains_sk())
            )
            result: Dict[str, List[str]] = {}
            for item in response.get("Items", []):
                group_id = item.get("groupId")
                if not group_id:
                    continue
                result[group_id] = self._normalize_available_domains(item.get("allowedDomains", []))
            return result
        except Exception as e:
            logger.error(f"Error scanning group allowed domains: {str(e)}")
            return {}

    def set_group_admins(
        self, group_id: str, admins: List[Dict[str, object] | str], actor_email: str
    ) -> None:
        """
        Set the complete list of admins for a group.

        1. Get current admins for group
        2. Delete removed mappings
        3. Insert new mappings
        4. Log who made the change
        """
        if not group_id.strip():
            raise ValueError("groupId is required")

        # Validate and normalize admins
        normalized_admins: List[Dict[str, object]] = []
        seen_emails = set()
        for admin in admins:
            email = admin if isinstance(admin, str) else admin.get("email") or admin.get("adminEmail")
            if not email or not is_valid_email(email):
                raise ValueError(f"Invalid admin email: {email}")

            normalized_email = self._normalize_email(email)
            if normalized_email in seen_emails:
                continue
            seen_emails.add(normalized_email)

            # All assignments grant the same group-scoped role. Ignore legacy
            # type/domain fields; add-user policy belongs to the group itself.
            normalized_admins.append({
                "email": normalized_email,
                "role": "group_admin",
            })

        normalized_admins = sorted(normalized_admins, key=lambda item: item["email"])

        try:
            # Get current admins
            current_records = {
                item.get("adminEmail"): item
                for item in self.get_assignment_records_for_group(group_id)
                if item.get("adminEmail")
            }

            # Determine which to delete and which to add
            normalized_emails = {item["email"] for item in normalized_admins}
            current_emails = set(current_records.keys())
            to_delete = current_emails - normalized_emails

            now_iso = datetime.utcnow().isoformat() + "Z"

            # Batch write: delete + insert
            with self.table.batch_writer(
                overwrite_by_pkeys=["pk", "sk"]
            ) as batch:
                # Delete removed mappings
                for email in to_delete:
                    batch.delete_item(
                        Key={"pk": self._group_pk(group_id), "sk": self._admin_sk(email)}
                    )

                # Upsert desired mappings
                for admin in normalized_admins:
                    email = str(admin["email"])
                    existing = current_records.get(email, {})
                    batch.put_item(
                        Item={
                            "pk": self._group_pk(group_id),
                            "sk": self._admin_sk(email),
                            "groupId": group_id,
                            "adminEmail": email,
                            "role": "group_admin",
                            "gsi1pk": self._admin_gsi1pk(email),
                            "gsi1sk": self._admin_gsi1sk(group_id),
                            "createdAt": existing.get("createdAt", now_iso),
                            "updatedAt": now_iso,
                            "updatedBy": actor_email,
                        }
                    )

            logger.info(
                f"Super admin {actor_email} updated group-admin assignments for group {group_id}: "
                f"removed {len(to_delete)}, final list: {normalized_admins}"
            )
        except Exception as e:
            logger.error(
                f"Error setting admins for group {group_id}: {str(e)}"
            )
            raise

    def get_all_assignments_dict(self) -> Dict[str, List[Dict[str, object]]]:
        """
        Get all assignments as dict: {groupId: [{email, role}, ...]}.
        Legacy assignments are group admins regardless of their stored type.

        Scans entire table (slow for large tables, but needed for compatibility).
        """
        try:
            response = self.table.scan()
            assignments: Dict[str, List[Dict[str, object]]] = {}

            items = response.get("Items", [])
            for item in items:
                group_id = item.get("groupId")
                admin_email = item.get("adminEmail")
                if group_id and admin_email:
                    if group_id not in assignments:
                        assignments[group_id] = []
                    assignments[group_id].append({
                        "email": admin_email,
                        "role": "group_admin",
                    })

            # Sort admin lists
            for group_id in assignments:
                unique: Dict[str, Dict[str, str]] = {}
                for admin in assignments[group_id]:
                    unique[admin["email"]] = admin
                assignments[group_id] = sorted(unique.values(), key=lambda item: item["email"])

            return assignments
        except Exception as e:
            logger.error(f"Error scanning all assignments: {str(e)}")
            return {}

    def delete_group_assignments(self, group_id: str) -> int:
        """Delete all admin assignment records for a group and return deleted count."""
        try:
            records = self.get_assignment_records_for_group(group_id)
            if not records:
                return 0

            with self.table.batch_writer() as batch:
                for record in records:
                    batch.delete_item(
                        Key={
                            "pk": self._group_pk(group_id),
                            "sk": record["sk"],
                        }
                    )

            logger.info(f"Deleted {len(records)} admin assignment(s) for group {group_id}")
            return len(records)
        except Exception as e:
            logger.error(f"Error deleting admin assignments for group {group_id}: {str(e)}")
            raise


# Singleton instance
_admin_assignments_repo: Optional[AdminAssignmentsRepo] = None


def get_admin_assignments_repo() -> AdminAssignmentsRepo:
    """Get or create singleton repo instance."""
    global _admin_assignments_repo
    if _admin_assignments_repo is None:
        _admin_assignments_repo = AdminAssignmentsRepo()
    return _admin_assignments_repo
