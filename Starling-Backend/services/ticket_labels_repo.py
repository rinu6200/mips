from __future__ import annotations

import time
from typing import Any, Dict, List, Optional, Tuple
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from services.dynamodb_crud_template import DynamoCrudTemplateRepo
from utils.logger import logger


class TicketLabelsSyncError(RuntimeError):
    """Raised when DynamoDB sync partially fails (e.g., upsert succeeded but deletions failed)."""
    def __init__(
        self,
        message: str,
        synced_labels: Optional[List[str]] = None,
        failed_delete_labels: Optional[List[str]] = None,
    ):
        super().__init__(message)
        self.synced_labels = synced_labels or []
        self.failed_delete_labels = failed_delete_labels or []


class TicketLabelsRepo(DynamoCrudTemplateRepo):
    """
    Repository for managing Support Request custom labels in DynamoDB.

    DynamoDB Table Schema (`starling-ticket-labels`):
        Partition Key (PK): ticket_id (String) — e.g. "UN-1234"
        Sort Key (SK):      label (String)     — e.g. "Board Bringup"

    Optional Global Secondary Index (GSI):
        Index Name:    site_id-label-index
        Partition Key: site_id (String)
        Sort Key:      label (String)

    Attributes stored per item:
        - ticket_id (String)
        - label (String)
        - organization (String)
        - site_id (String)
        - site_ids (List[String], optional when ticket has multiple site IDs)
        - created_by (String)
        - created_time (String, ISO-8601 UTC)
    """

    GSI_NAME = "site_id-label-index"
    MULTI_SITE_GSI_NAME = "multi_site-index"
    CACHE_TTL_SECONDS: float = 60.0
    _all_labels_cache: Optional[Tuple[float, List[str]]] = None

    def __init__(self):
        super().__init__(
            table_env_var="DYNAMODB_TICKET_LABELS_TABLE",
            table_default_name="starling-ticket-labels",
        )

    def invalidate_cache(self) -> None:
        """Invalidate the in-memory labels cache."""
        TicketLabelsRepo._all_labels_cache = None

    def get_ticket_label_items(self, ticket_id: str) -> List[Dict[str, Any]]:
        """Fetch all label records for a given ticket_id."""
        clean_id = (ticket_id or "").strip().upper()
        if not clean_id:
            return []
        try:
            items = self.query_by_pk(pk_name="ticket_id", pk_value=clean_id)
            return items
        except Exception as e:
            logger.error(f"[ticket_labels_repo] [get_ticket_label_items][{clean_id}] ✗ {e}")
            return []

    def get_ticket_labels(self, ticket_id: str) -> List[str]:
        """Return sorted list of label strings attached to a ticket_id."""
        items = self.get_ticket_label_items(ticket_id)
        labels = [str(item.get("label")).strip() for item in items if item.get("label")]
        return sorted(list(dict.fromkeys(labels)), key=lambda s: s.lower())

    def _extract_unique_sorted_labels(self, items: List[Dict[str, Any]]) -> List[str]:
        """Deduplicate labels case-insensitively while preserving display casing, sorted alphabetically."""
        seen_lower: set[str] = set()
        unique_labels: List[str] = []
        for item in items:
            lbl = str(item.get("label") or "").strip()
            if lbl and lbl.lower() not in seen_lower:
                seen_lower.add(lbl.lower())
                unique_labels.append(lbl)
        unique_labels.sort(key=lambda s: s.lower())
        return unique_labels

    def get_labels_by_site_ids(self, site_ids: List[str]) -> List[str]:
        """
        Fetch distinct labels attached to tickets that belong to any of the given site_ids.
        First attempts to query the `site_id-label-index` GSI for each site_id, and
        also checks multi-site tickets or falls back to a filtered scan if the GSI is not available.
        """
        normalized_sids = sorted({str(s).strip().lower() for s in (site_ids or []) if s and str(s).strip()})
        if not normalized_sids:
            return []

        collected_items: List[Dict[str, Any]] = []
        gsi_succeeded = True

        for sid in normalized_sids:
            try:
                kwargs: Dict[str, Any] = {
                    "IndexName": self.GSI_NAME,
                    "KeyConditionExpression": Key("site_id").eq(sid),
                }
                while True:
                    response = self.table.query(**kwargs)
                    collected_items.extend(response.get("Items", []))
                    last_key = response.get("LastEvaluatedKey")
                    if not last_key:
                        break
                    kwargs["ExclusiveStartKey"] = last_key
            except ClientError as ce:
                # Fallback to scan if the GSI is not yet provisioned/active or in case of ValidationException
                logger.warning(
                    f"[ticket_labels_repo] [get_labels_by_site_ids] GSI query fallback for site_id={sid}: {ce}"
                )
                gsi_succeeded = False
                break
            except Exception as e:
                logger.warning(
                    f"[ticket_labels_repo] [get_labels_by_site_ids] GSI query error for site_id={sid}: {e}"
                )
                gsi_succeeded = False
                break

        # 2. Query sparse multi-site GSI to catch tickets shared with these sites
        multi_site_succeeded = True
        try:
            sid_set = set(normalized_sids)
            kwargs = {
                "IndexName": self.MULTI_SITE_GSI_NAME,
                "KeyConditionExpression": Key("multi_site").eq("1"),
            }
            while True:
                response = self.table.query(**kwargs)
                for item in response.get("Items", []):
                    item_sid_raw = str(item.get("site_id") or item.get("siteId") or "").strip().lower()
                    item_sids = {s.strip() for s in item_sid_raw.split(",") if s.strip()}
                    extra_sids = item.get("site_ids")
                    if isinstance(extra_sids, list):
                        item_sids.update(str(s).strip().lower() for s in extra_sids if s)
                    if item_sids & sid_set:
                        collected_items.append(item)
                last_key = response.get("LastEvaluatedKey")
                if not last_key:
                    break
                kwargs["ExclusiveStartKey"] = last_key
        except ClientError as ce:
            logger.warning(
                f"[ticket_labels_repo] [get_labels_by_site_ids] multi_site-index query fallback: {ce}"
            )
            multi_site_succeeded = False
        except Exception as e:
            logger.warning(
                f"[ticket_labels_repo] [get_labels_by_site_ids] multi_site-index query error: {e}"
            )
            multi_site_succeeded = False

        # 3. Only fall back to full table scan if either GSI query failed or index is not provisioned
        if not gsi_succeeded or not multi_site_succeeded:
            try:
                all_items = self.scan_all()
                sid_set = set(normalized_sids)
                for item in all_items:
                    item_sid_raw = str(item.get("site_id") or item.get("siteId") or "").strip().lower()
                    item_sids = {s.strip() for s in item_sid_raw.split(",") if s.strip()}
                    extra_sids = item.get("site_ids")
                    if isinstance(extra_sids, list):
                        item_sids.update(str(s).strip().lower() for s in extra_sids if s)
                    if item_sids & sid_set:
                        collected_items.append(item)
            except Exception as scan_err:
                logger.error(f"[ticket_labels_repo] [get_labels_by_site_ids] ✗ scan matching fallback failed: {scan_err}")

        return self._extract_unique_sorted_labels(collected_items)

    def get_all_labels(self) -> List[str]:
        """Fetch all distinct labels across the table (used for internal agents global filter). Cached for 60s."""
        now = time.time()
        if TicketLabelsRepo._all_labels_cache is not None:
            cache_time, cached_labels = TicketLabelsRepo._all_labels_cache
            if now - cache_time < self.CACHE_TTL_SECONDS:
                return list(cached_labels)

        try:
            items = self.scan_all()
            result = self._extract_unique_sorted_labels(items)
            TicketLabelsRepo._all_labels_cache = (now, result)
            return list(result)
        except Exception as e:
            logger.error(f"[ticket_labels_repo] [get_all_labels] ✗ {e}")
            return []

    def sync_ticket_labels(
        self,
        *,
        ticket_id: str,
        labels: List[str],
        organization: str,
        site_id: str,
        created_by: str,
    ) -> List[str]:
        """
        Synchronize the label associations for `ticket_id` in DynamoDB:
        - Retains existing labels that are still present (keeping their original created_by and created_time).
        - Inserts newly added labels.
        - Deletes removed labels.
        """
        clean_ticket_id = (ticket_id or "").strip().upper()
        if not clean_ticket_id:
            raise ValueError("ticket_id is required")

        existing_items = self.get_ticket_label_items(clean_ticket_id)
        existing_by_lower: Dict[str, Dict[str, Any]] = {}
        for item in existing_items:
            lbl = str(item.get("label") or "").strip()
            if lbl:
                existing_by_lower[lbl.lower()] = item

        desired_by_lower: Dict[str, str] = {}
        for lbl in (labels or []):
            clean_lbl = str(lbl or "").strip()
            if clean_lbl and clean_lbl.lower() not in desired_by_lower:
                desired_by_lower[clean_lbl.lower()] = clean_lbl

        # Parse site_id string (can be single "mips100001" or comma-separated "mips100001, mips100002")
        raw_site_ids = [s.strip().lower() for s in (site_id or "").split(",") if s and s.strip()]
        primary_site_id = raw_site_ids[0] if raw_site_ids else "unassigned"
        clean_org = (organization or "").strip() or "—"
        clean_creator = (created_by or "").strip().lower() or "unknown"
        now_str = self.now_iso()

        # 1. Upsert new/retained labels first (so if upsert fails, old labels are not lost)
        final_labels: List[str] = []
        items_to_upsert: List[Dict[str, Any]] = []

        for lower_lbl, desired_lbl in desired_by_lower.items():
            if lower_lbl in existing_by_lower:
                existing_item = existing_by_lower[lower_lbl]
                exact_lbl = str(existing_item.get("label") or desired_lbl)
                final_labels.append(exact_lbl)

                # Check if existing item needs site_id or organization update
                existing_sid = str(existing_item.get("site_id") or "").strip().lower()
                needs_site_update = (
                    primary_site_id != "unassigned"
                    and (not existing_sid or existing_sid == "unassigned" or existing_sid != primary_site_id)
                )
                existing_org = str(existing_item.get("organization") or "").strip()
                needs_org_update = (clean_org != "—" and existing_org in ("—", "", "Unknown", None))

                if needs_site_update or needs_org_update:
                    updated_item = dict(existing_item)
                    if needs_site_update:
                        updated_item["site_id"] = primary_site_id
                        if len(raw_site_ids) > 1:
                            updated_item["site_ids"] = raw_site_ids
                            updated_item["multi_site"] = "1"
                        else:
                            updated_item.pop("site_ids", None)
                            updated_item.pop("multi_site", None)
                    if needs_org_update:
                        updated_item["organization"] = clean_org
                    items_to_upsert.append(updated_item)
            else:
                new_item: Dict[str, Any] = {
                    "ticket_id": clean_ticket_id,
                    "label": desired_lbl,
                    "organization": clean_org,
                    "site_id": primary_site_id,
                    "created_by": clean_creator,
                    "created_time": now_str,
                }
                if len(raw_site_ids) > 1:
                    new_item["site_ids"] = raw_site_ids
                    new_item["multi_site"] = "1"
                items_to_upsert.append(new_item)
                final_labels.append(desired_lbl)

        if items_to_upsert:
            self.batch_upsert_items(items_to_upsert)

        # 2. Delete labels that were removed (only after successful upsert)
        deletion_errors: List[str] = []
        failed_delete_labels: List[str] = []
        for lower_lbl, existing_item in existing_by_lower.items():
            if lower_lbl not in desired_by_lower:
                exact_key_label = existing_item.get("label")
                if exact_key_label:
                    try:
                        self.delete_item(key={"ticket_id": clean_ticket_id, "label": exact_key_label})
                    except Exception as del_err:
                        deletion_errors.append(f"'{exact_key_label}': {del_err}")
                        failed_delete_labels.append(exact_key_label)
                        logger.error(
                            f"[ticket_labels_repo] [sync_ticket_labels][{clean_ticket_id}] "
                            f"✗ failed deleting label '{exact_key_label}': {del_err}"
                        )

        if deletion_errors:
            raise TicketLabelsSyncError(
                f"Failed to delete removed labels from DynamoDB: {', '.join(deletion_errors)}",
                synced_labels=final_labels,
                failed_delete_labels=failed_delete_labels,
            )

        self.invalidate_cache()
        return final_labels


_ticket_labels_repo: Optional[TicketLabelsRepo] = None


def get_ticket_labels_repo() -> TicketLabelsRepo:
    global _ticket_labels_repo
    if _ticket_labels_repo is None:
        _ticket_labels_repo = TicketLabelsRepo()
    return _ticket_labels_repo

