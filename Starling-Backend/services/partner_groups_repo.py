"""
DynamoDB repository for partner groups shown in Admin Panel.

Table schema (expected):
- PK: groupId (string)
- Attributes: groupName/displayName, logoId, siteId, logoName, siteName, description, allowedDomains
"""

import asyncio
import os
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import boto3

from utils.logger import logger


class PartnerGroupsRepo:
    def __init__(self) -> None:
        region = os.environ.get("AWS_REGION")
        table_name = os.environ.get("DYNAMODB_PARTNER_GROUPS_TABLE") or "starling-partner-groups"
        access_key = os.environ.get("AWS_ACCESS_KEY_ID")
        secret_key = os.environ.get("AWS_SECRET_ACCESS_KEY")

        if not region:
            raise ValueError("AWS_REGION not set in environment")

        kwargs: Dict[str, Any] = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    def _to_group_payload(self, item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        group_id = item.get("groupId")
        if not group_id:
            return None

        display_name = item.get("groupName") or item.get("displayName") or ""
        return {
            "id": group_id,
            "displayName": display_name,
            "mail": item.get("mail"),
            "description": item.get("description"),
            "logoId": item.get("logoId"),
            "siteId": item.get("siteId"),
            "logoName": item.get("logoName"),
            "siteName": item.get("siteName"),
            "allowedDomains": self._normalize_available_domains(item.get("allowedDomains", [])),
        }

    def _normalize_available_domains(self, allowed_domains: Optional[List[str]]) -> List[str]:
        if not allowed_domains:
            return []
        normalized = [
            domain.strip().lower().lstrip("@")
            for domain in allowed_domains
            if isinstance(domain, str) and domain.strip()
        ]
        return sorted(list(set([domain for domain in normalized if domain])))
    def _parse_group_name(self, display_name: str) -> Dict[str, Optional[str]]:
        result: Dict[str, Optional[str]] = {"logoId": None, "siteId": None}
        m = re.match(
            r"^partner[-_](?P<logo>[^-_]+)[-_](?:pyrenees|mips)[-_](?P<site>[^-_]+)$",
            (display_name or "").strip(),
            re.IGNORECASE,
        )
        if m:
            result["logoId"] = m.group("logo")
            result["siteId"] = m.group("site")
        return result

    def _parse_description(self, description: Optional[str]) -> Dict[str, Optional[str]]:
        result: Dict[str, Optional[str]] = {"logoName": None, "siteName": None}
        if not description:
            return result

        desc = description.strip()
        kv_pattern = re.compile(
            r"(?P<key>logoname|logo_name|logo name|sitename|site_name|site name|primary site name)"
            r"\s*[:\=]\s*(?P<value>[^\n\r\|]+)",
            re.IGNORECASE,
        )
        for match in kv_pattern.finditer(desc):
            key = match.group("key").lower().replace(" ", "").replace("_", "")
            value = match.group("value").strip()
            if key == "logoname":
                result["logoName"] = value
            elif key in {"sitename", "primarysitename"}:
                result["siteName"] = value

        return result

    def upsert_group(self, group: Dict[str, Any], metadata: Optional[Dict[str, Any]] = None) -> None:
        """Upsert a group record into the partner groups table."""
        group_id = (group.get("id") or "").strip()
        if not group_id:
            raise ValueError("group.id is required for upsert")

        metadata = metadata or {}
        display_name = (group.get("displayName") or "").strip()
        description = (group.get("description") or "").strip()

        id_parsed = self._parse_group_name(display_name)
        name_parsed = self._parse_description(description)

        existing_item = self.table.get_item(Key={"groupId": group_id}).get("Item") or {}
        item: Dict[str, Any] = {
            "groupId": group_id,
            "groupName": display_name,
            "displayName": display_name,
            "description": description,
            "lastSyncedAt": datetime.now(timezone.utc).isoformat(),
        }
        if group.get("mail"):
            item["mail"] = group.get("mail")
        item["logoId"] = (
            str(metadata.get("logoId") or "").strip()
            or str(id_parsed.get("logoId") or "").strip()
            or str(existing_item.get("logoId") or "").strip()
        )
        item["siteId"] = (
            str(metadata.get("siteId") or "").strip()
            or str(id_parsed.get("siteId") or "").strip()
            or str(existing_item.get("siteId") or "").strip()
        )
        item["logoName"] = (
            str(metadata.get("logoName") or "").strip()
            or str(name_parsed.get("logoName") or "").strip()
            or str(existing_item.get("logoName") or "").strip()
        )
        item["siteName"] = (
            str(metadata.get("siteName") or "").strip()
            or str(name_parsed.get("siteName") or "").strip()
            or str(existing_item.get("siteName") or "").strip()
        )

        for required_key in ["logoId", "siteId", "logoName", "siteName"]:
            if not item.get(required_key):
                item.pop(required_key, None)

        metadata_allowed_domains = metadata.get("allowedDomains")
        if metadata_allowed_domains is not None:
            item["allowedDomains"] = self._normalize_available_domains(metadata_allowed_domains)

        # Preserve group domain-policy fields across sync/upsert writes.
        for key in [
            "allowedDomains",
            "allowedDomainsUpdatedAt",
            "allowedDomainsUpdatedBy",
            "allowedDomainsSource",
            "allowedDomainsMemberCount",
        ]:
            if key in existing_item and key not in item:
                item[key] = existing_item[key]

        self.table.put_item(Item=item)

    def get_group_allowed_domains(self, group_id: str) -> List[str]:
        if not group_id.strip():
            return []
        try:
            item = self.table.get_item(Key={"groupId": group_id.strip()}).get("Item") or {}
            return self._normalize_available_domains(item.get("allowedDomains", []))
        except Exception as exc:
            logger.error(f"Failed to read allowed domains for group {group_id}: {exc}")
            return []

    def get_group_by_id(self, group_id: str) -> Optional[Dict[str, Any]]:
        """Fetch one partner-group record by groupId."""
        if not group_id.strip():
            return None
        try:
            item = self.table.get_item(Key={"groupId": group_id.strip()}).get("Item") or None
            if not item:
                return None
            return self._to_group_payload(item)
        except Exception as exc:
            logger.error(f"Failed to read partner group {group_id}: {exc}")
            return None

    def get_group_by_site_id(self, site_id: str) -> Optional[Dict[str, Any]]:
        """Fetch one partner-group record by normalized siteId."""
        normalized_site_id = str(site_id or "").strip().lower()
        if not normalized_site_id:
            return None

        try:
            response = self.table.scan()
            items = response.get("Items", [])

            while "LastEvaluatedKey" in response:
                response = self.table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
                items.extend(response.get("Items", []))

            for item in items:
                item_site_id = str(item.get("siteId") or "").strip().lower()
                if item_site_id != normalized_site_id:
                    continue

                return self._to_group_payload(item)

            return None
        except Exception as exc:
            logger.error(f"Failed to read partner group by siteId {site_id}: {exc}")
            return None

    async def get_site_names_by_ids(self, site_ids: List[str], total_segments: int = 4) -> Dict[str, str]:
        """
        Fetch siteName for multiple siteIds using a parallel (segmented) scan.

        siteId isn't an indexed key on this table, so a scan is unavoidable
        without a schema change - but DynamoDB lets a scan be split into
        independent segments that can run concurrently instead of paging
        through the whole table sequentially. This keeps wall-clock time low
        as the table grows, without needing a new index.
        """
        normalized_map = {
            str(site_id or "").strip().lower(): site_id
            for site_id in site_ids
            if str(site_id or "").strip()
        }
        if not normalized_map:
            return {}

        async def scan_segment(segment: int) -> List[Dict[str, Any]]:
            items: List[Dict[str, Any]] = []
            scan_kwargs: Dict[str, Any] = {"Segment": segment, "TotalSegments": total_segments}
            response = await asyncio.to_thread(self.table.scan, **scan_kwargs)
            items.extend(response.get("Items", []))

            while "LastEvaluatedKey" in response:
                response = await asyncio.to_thread(
                    self.table.scan,
                    ExclusiveStartKey=response["LastEvaluatedKey"],
                    **scan_kwargs,
                )
                items.extend(response.get("Items", []))

            return items

        result: Dict[str, str] = {}
        try:
            segment_results = await asyncio.gather(
                *(scan_segment(segment) for segment in range(total_segments))
            )

            for items in segment_results:
                for item in items:
                    item_site_id = str(item.get("siteId") or "").strip().lower()
                    original_site_id = normalized_map.get(item_site_id)
                    if not original_site_id or original_site_id in result:
                        continue
                    site_name = item.get("siteName")
                    if site_name:
                        result[original_site_id] = site_name

            return result
        except Exception as exc:
            logger.error(f"Failed to read partner group siteNames for {site_ids}: {exc}")
            return {}

    def set_group_allowed_domains(
        self,
        group_id: str,
        allowed_domains: List[str],
        updated_by: Optional[str] = None,
        source: str = "manual",
        member_count: Optional[int] = None,
    ) -> None:
        if not group_id.strip():
            raise ValueError("groupId is required")

        normalized_domains = self._normalize_available_domains(allowed_domains)
        now_iso = datetime.now(timezone.utc).isoformat()

        update_expr = "SET allowedDomains = :domains, allowedDomainsUpdatedAt = :updatedAt, allowedDomainsSource = :source"
        expr_values: Dict[str, Any] = {
            ":domains": normalized_domains,
            ":updatedAt": now_iso,
            ":source": source,
        }

        if updated_by:
            update_expr += ", allowedDomainsUpdatedBy = :updatedBy"
            expr_values[":updatedBy"] = updated_by
        if member_count is not None:
            update_expr += ", allowedDomainsMemberCount = :memberCount"
            expr_values[":memberCount"] = int(member_count)

        self.table.update_item(
            Key={"groupId": group_id.strip()},
            UpdateExpression=update_expr,
            ExpressionAttributeValues=expr_values,
        )

    def get_all_group_allowed_domains(self) -> Dict[str, List[str]]:
        try:
            response = self.table.scan(
                ProjectionExpression="groupId, allowedDomains"
            )
            items = response.get("Items", [])

            while "LastEvaluatedKey" in response:
                response = self.table.scan(
                    ProjectionExpression="groupId, allowedDomains",
                    ExclusiveStartKey=response["LastEvaluatedKey"],
                )
                items.extend(response.get("Items", []))

            result: Dict[str, List[str]] = {}
            for item in items:
                group_id = item.get("groupId")
                if not group_id:
                    continue
                result[group_id] = self._normalize_available_domains(item.get("allowedDomains", []))
            logger.info(f"Successfully loaded {len(result)} groups with allowed domains")
            return result
        except Exception as exc:
            logger.error(f"Failed to read all partner-group allowed domains from table: {exc}", exc_info=True)
            return {}

    def list_all_group_ids(self) -> List[str]:
        try:
            response = self.table.scan(ProjectionExpression="groupId")
            items = response.get("Items", [])

            while "LastEvaluatedKey" in response:
                response = self.table.scan(
                    ProjectionExpression="groupId",
                    ExclusiveStartKey=response["LastEvaluatedKey"],
                )
                items.extend(response.get("Items", []))

            return sorted(list(set([item.get("groupId") for item in items if item.get("groupId")])) )
        except Exception as exc:
            logger.error(f"Failed to list all partner-group ids: {exc}")
            return []
    def delete_group(self, group_id: str) -> None:
        """Delete a group record from the partner groups table."""
        if not group_id.strip():
            return
        self.table.delete_item(Key={"groupId": group_id.strip()})

    def list_groups_page(
        self,
        limit: int = 100,
        next_key: Optional[Dict[str, Any]] = None,
        allowed_group_ids: Optional[set[str]] = None,
    ) -> Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]:
        """Return one page of groups from DynamoDB table."""
        try:
            if allowed_group_ids is not None:
                # Paginate the admin's groups, not a table-wide scan whose
                # first page may contain none of their assignments.
                page_size = max(1, min(limit, 200))
                after_id = (next_key or {}).get("assignedGroupId", "")
                groups = []
                for group_id in sorted(allowed_group_ids):
                    if group_id <= after_id:
                        continue
                    item = self.table.get_item(Key={"groupId": group_id}).get("Item")
                    group = self._to_group_payload(item) if item else None
                    if group:
                        groups.append(group)
                    # Look ahead one actual result, skipping deleted records,
                    # so a cursor means there really is another assigned group.
                    if len(groups) > page_size:
                        break

                last_key = (
                    {"assignedGroupId": groups[page_size - 1]["id"]}
                    if len(groups) > page_size else None
                )
                groups = groups[:page_size]
                groups.sort(key=lambda g: (g.get("displayName") or "").lower())
                return groups, last_key

            kwargs: Dict[str, Any] = {"Limit": max(1, min(limit, 200))}
            if next_key:
                kwargs["ExclusiveStartKey"] = next_key

            response = self.table.scan(**kwargs)
            items = response.get("Items", [])
            groups: List[Dict[str, Any]] = []

            for item in items:
                group = self._to_group_payload(item)
                if not group:
                    continue
                groups.append(group)

            groups.sort(key=lambda g: (g.get("displayName") or "").lower())
            return groups, response.get("LastEvaluatedKey")
        except Exception as exc:
            logger.error(f"Failed to list partner groups page from DynamoDB: {exc}")
            return [], None

    def search_groups(
        self,
        query: str,
        allowed_group_ids: Optional[set[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Search assigned records directly, or scan all groups for global admins."""
        needle = query.strip().lower()
        if not needle:
            return []

        try:
            if allowed_group_ids is not None:
                items = []
                for group_id in sorted(allowed_group_ids):
                    item = self.table.get_item(Key={"groupId": group_id}).get("Item")
                    if item:
                        items.append(item)
            else:
                response = self.table.scan()
                items = response.get("Items", [])

                while "LastEvaluatedKey" in response:
                    response = self.table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
                    items.extend(response.get("Items", []))

            groups: List[Dict[str, Any]] = []
            for item in items:
                group = self._to_group_payload(item)
                if not group:
                    continue
                if allowed_group_ids is not None and group["id"] not in allowed_group_ids:
                    continue

                haystack = [
                    group.get("displayName", ""),
                    group.get("id", ""),
                    group.get("logoId", ""),
                    group.get("siteId", ""),
                    group.get("logoName", ""),
                    group.get("siteName", ""),
                    group.get("description", ""),
                ]
                if any(needle in str(value).lower() for value in haystack if value is not None):
                    groups.append(group)

            groups.sort(key=lambda g: (g.get("displayName") or "").lower())
            return groups
        except Exception as exc:
            logger.error(f"Failed to search partner groups from DynamoDB: {exc}")
            return []


_repo: PartnerGroupsRepo | None = None


def get_partner_groups_repo() -> PartnerGroupsRepo:
    global _repo
    if _repo is None:
        _repo = PartnerGroupsRepo()
    return _repo
