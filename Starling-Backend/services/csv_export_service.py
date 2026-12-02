"""
Service for asynchronous CSV export jobs with DynamoDB and S3.
Processes data in batches of 100 records and generates presigned download URLs.
"""
import asyncio
import csv
import io
import os
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional

from config.settings import settings
from services.csv_export_repo import get_csv_export_repo, CsvExportRepo
from utils.csv_s3_client import csv_s3_client
from utils.logger import logger


class CsvExportService:
    def __init__(self, repo: Optional[CsvExportRepo] = None):
        self.repo = repo or get_csv_export_repo()

    @staticmethod
    def _normalize_support_request_name(val: Any) -> Any:
        """Replace legacy 'Submit a request or incident' request type with 'Support Request' for CSV export."""
        if isinstance(val, str) and val.strip().lower() == "submit a request or incident":
            return "Support Request"
        return val

    def _flatten_item(self, item: Dict[str, Any], prefix: str = "") -> Dict[str, Any]:
        """
        Flatten nested dictionaries and format list values safely for CSV output.
        """
        flat = {}
        for key, value in item.items():
            full_key = f"{prefix}.{key}" if prefix else str(key)
            if isinstance(value, dict):
                # Recursively flatten dictionaries
                nested = self._flatten_item(value, prefix=full_key)
                flat.update(nested)
            elif isinstance(value, list):
                # Format lists as comma-separated values or JSON strings
                if all(isinstance(x, (str, int, float, bool)) for x in value):
                    flat[full_key] = ", ".join(str(self._normalize_support_request_name(x)) for x in value)
                else:
                    import json
                    flat[full_key] = json.dumps(value, default=str)
            else:
                flat[full_key] = self._normalize_support_request_name(value)
        return flat

    def generate_csv_bytes(self, records: List[Dict[str, Any]], request_params: Optional[Dict[str, Any]] = None) -> bytes:
        """
        Convert list of record dicts to UTF-8 CSV bytes.
        Formats columns and text values cleanly to match Agent/Customer UI.
        """
        if not records:
            output = io.StringIO()
            writer = csv.writer(output)
            writer.writerow(["message"])
            writer.writerow(["No records found for export"])
            return output.getvalue().encode("utf-8")
        # Determine if this is a tickets export
        is_tickets_export = False
        if request_params:
            export_type = request_params.get("export_type") or request_params.get("activeTab")
            is_tickets_export = bool(export_type)
        if not is_tickets_export and any("issueKey" in r or "key" in r for r in records[:5]):
            is_tickets_export = True
        if is_tickets_export:
            # 1. Check if Customer or Agent export
            is_customer = False
            if request_params:
                is_customer = bool(request_params.get("isCustomer") or request_params.get("is_customer"))
            
            active_tab = request_params.get("activeTab") if request_params else None
            is_unassigned = (active_tab == "All Unassigned Requests")
            # 2. Define headers to match UI columns
            if is_customer:
                headers = [
                    "Type", "ID", "Subject", "Case Number", 
                    "Priority", "Status", "Product L1", "Product L2", 
                    "Updated", "Reporter"
                ]
            elif is_unassigned:
                headers = [
                    "Type", "ID", "Subject", "Case Number", 
                    "Priority", "Status", "Organization", 
                    "Product L1", "Product L2", "Updated", "Reporter"
                ]
            else:
                headers = [
                    "Type", "ID", "Subject", "Case Number", 
                    "Priority", "Status", "Organization", 
                    "Product L1", "Product L2", "Assignee", 
                    "Updated", "Reporter"
                ]

            # Filter headers by visible_columns if specified
            visible_cols = (request_params or {}).get("visible_columns") or (request_params or {}).get("visibleColumns")
            if visible_cols and isinstance(visible_cols, list):
                key_to_header = {
                    "requestType": "Type",
                    "id": "ID",
                    "subject": "Subject",
                    "caseNumber": "Case Number",
                    "priority": "Priority",
                    "status": "Status",
                    "organization": "Organization",
                    "productL1": "Product L1",
                    "productL2": "Product L2",
                    "assignee": "Assignee",
                    "updatedDate": "Updated",
                    "reporter": "Reporter",
                }
                # Keep ID, Subject and any checked visible column
                filtered_headers = [
                    h for k, h in key_to_header.items()
                    if (k in ["id", "subject"] or k in visible_cols or h in visible_cols) and h in headers
                ]
                if filtered_headers:
                    headers = filtered_headers

            formatted_records = []
            for t in records:
                # Type (Value instead of Icon)
                req_type = t.get("requestType")
                type_str = "—"
                if isinstance(req_type, dict):
                    type_str = req_type.get("name") or req_type.get("label") or req_type.get("description") or "—"
                elif isinstance(req_type, str) and req_type.strip():
                    type_str = req_type.strip()
                else:
                    # Fallback: check other common field names
                    for field in ("type", "issueType", "issuetype", "issue_type", "requestTypeName"):
                        val = t.get(field)
                        if isinstance(val, dict):
                            resolved = val.get("name") or val.get("label") or val.get("description")
                            if resolved and resolved.strip():
                                type_str = resolved.strip()
                                break
                        elif isinstance(val, str) and val.strip():
                            type_str = val.strip()
                            break
                type_str = self._normalize_support_request_name(type_str)
                # ID
                id_str = t.get("id") or t.get("issueKey") or ""
                # Subject
                subject_str = t.get("subject") or t.get("summary") or "—"
                # Case Number
                case_number_str = t.get("caseNumber") or "—"
                # Priority (Clean text)
                priority = t.get("priority")
                priority_str = "Medium"
                if isinstance(priority, dict):
                    priority_str = priority.get("name") or priority.get("label") or "Medium"
                elif isinstance(priority, str) and priority.strip():
                    priority_str = priority.strip()
                import re
                priority_str = re.sub(r'^\d+-', '', priority_str).strip() or "Medium"
                # Status
                status = t.get("status")
                status_str = "Unknown"
                if isinstance(status, dict):
                    status_str = status.get("name") or status.get("label") or "Unknown"
                elif isinstance(status, str) and status.strip():
                    status_str = status.strip()
                # Organization Names resolver
                def resolve_orgs(ticket: dict) -> str:
                    org_val = ticket.get("organization")
                    if org_val:
                        if isinstance(org_val, str):
                            trimmed = org_val.strip()
                            if trimmed.startswith('[') or trimmed.startswith('{'):
                                try:
                                    import json
                                    parsed = json.loads(trimmed)
                                    if isinstance(parsed, list):
                                        return ", ".join([x.get("name") or x.get("label") for x in parsed if isinstance(x, dict)])
                                    elif isinstance(parsed, dict):
                                        return parsed.get("name") or parsed.get("label") or trimmed
                                except:
                                    pass
                            if trimmed and trimmed != "—":
                                return trimmed
                    orgs = ticket.get("organizations")
                    if isinstance(orgs, str) and orgs.strip().startswith('['):
                        try:
                            import json
                            orgs = json.loads(orgs.strip())
                        except:
                            pass
                    if isinstance(orgs, list) and orgs:
                        names = []
                        for x in orgs:
                            if isinstance(x, dict):
                                n = x.get("name") or x.get("label")
                                if n: names.append(n)
                            elif isinstance(x, str):
                                names.append(x)
                        return ", ".join(names)
                    return "—"
                org_str = resolve_orgs(t)
                # Product L1 & L2
                product_l1 = t.get("productL1") or "—"
                product_l2 = t.get("productL2") or t.get("product_l2") or "—"
                # Assignee
                assignee = t.get("assignee")
                assignee_str = "Unassigned"
                if isinstance(assignee, dict):
                    assignee_str = assignee.get("displayName") or assignee.get("name") or "Unassigned"
                elif isinstance(assignee, str) and assignee.strip():
                    assignee_str = assignee.strip()
                # Updated Date formatted
                updated_date = t.get("updatedDate")
                updated_str = "—"
                if updated_date:
                    try:
                        from datetime import datetime
                        dt = datetime.fromisoformat(updated_date.replace("Z", "+00:00"))
                        updated_str = dt.strftime("%b %d, %Y, %I:%M %p")
                    except Exception:
                        updated_str = str(updated_date)
                # Reporter
                reporter = t.get("reporter")
                reporter_str = "—"
                if isinstance(reporter, dict):
                    reporter_str = reporter.get("displayName") or reporter.get("name") or reporter.get("emailAddress") or "—"
                elif isinstance(reporter, str) and reporter.strip():
                    reporter_str = reporter.strip()
                # Create the row structure
                row = {
                    "Type": type_str,
                    "ID": id_str,
                    "Subject": subject_str,
                    "Case Number": case_number_str,
                    "Priority": priority_str,
                    "Status": status_str,
                    "Product L1": product_l1,
                    "Product L2": product_l2,
                    "Updated": updated_str,
                    "Reporter": reporter_str
                }
                if not is_customer:
                    row["Organization"] = org_str
                    if not is_unassigned:
                        row["Assignee"] = assignee_str
                for k, v in row.items():
                    row[k] = self._normalize_support_request_name(v)
                formatted_records.append(row)
            
            flattened_records = formatted_records
        else:
            # Fallback to general dynamic flattening if not a ticket export
            flattened_records = [self._flatten_item(r) for r in records]
            headers_dict = {}
            for r in flattened_records:
                for k in r.keys():
                    headers_dict[k] = None
            headers = list(headers_dict.keys())
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=headers, extrasaction="ignore")
        writer.writeheader()
        for r in flattened_records:
            cleaned_row = {k: self._normalize_support_request_name(v) for k, v in r.items()}
            writer.writerow(cleaned_row)
        return output.getvalue().encode("utf-8")

    async def fetch_batch_data(
        self,
        request_params: Dict[str, Any],
        session_data: Optional[Dict[str, Any]] = None,
        batch_size: int = 100,
        user_session_str: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Fetch data in batches of 100 records.
        Supports directly provided dataset, ticket searches, and configurable sources.
        """
        all_records: List[Dict[str, Any]] = []

        # 1. Direct dataset passed in request
        raw_data = request_params.get("data")
        if raw_data and isinstance(raw_data, list):
            logger.info(f"Exporting direct dataset with {len(raw_data)} total items in batches of {batch_size}")
            # Chunk through dataset in batches of batch_size (100)
            for i in range(0, len(raw_data), batch_size):
                batch = raw_data[i:i + batch_size]
                all_records.extend(batch)
                # Yield control to event loop between chunks
                await asyncio.sleep(0)
            return all_records

        # 2. Check for ticket/activity or JIRA search
        export_type = request_params.get("export_type") or request_params.get("activeTab")
        active_tab = request_params.get("activeTab")

        # Support JIRA ticket searching if JIRA is enabled and tickets tab is requested
        if active_tab or export_type == "tickets":
            try:
                from routes.jira import get_tickets, TicketSearchRequest
                from fastapi.responses import JSONResponse
                
                logger.info(f"Using get_tickets logic to fetch Jira data for export_type={export_type}")

                # Build search request matching the frontend payload
                # Use nested 'params' block if present, fallback to top-level fields
                params = request_params.get("params") or {}
                filters = request_params.get("filters") or {}

                next_page_token = None
                
                while True:
                    search_req = TicketSearchRequest(
                        filter=params.get("filter") or active_tab or "All Open Requests",
                        search=params.get("search") or request_params.get("debouncedSearchQuery"),
                        orderBy=params.get("orderBy"),
                        orderDirection=params.get("orderDirection"),
                        status=filters.get("status"),
                        priority=filters.get("priority"),
                        assignee=filters.get("assignee"),
                        organization=filters.get("organization"),
                        requestType=filters.get("requestType"),
                        product=filters.get("product"),
                        siteId=filters.get("siteId"),
                        maxResults=batch_size,
                        nextPageToken=next_page_token
                    )

                    # Call get_tickets directly to reuse all security, parsing, and JQL logic
                    res = await get_tickets(body=search_req, user_session=user_session_str)
                    
                    if isinstance(res, JSONResponse):
                        import json
                        res_body = json.loads(res.body.decode('utf-8'))
                    else:
                        res_body = res

                    if not res_body.get("success"):
                        logger.error(f"get_tickets returned failure: {res_body}")
                        break

                    batch_items = res_body.get("tickets", [])
                    if not batch_items:
                        break

                    all_records.extend(batch_items)
                    
                    next_page_token = res_body.get("nextPageToken")
                    if not next_page_token or res_body.get("isLast"):
                        break

                    # Yield to event loop between pages
                    await asyncio.sleep(0)

                if all_records:
                    return all_records
            except Exception as e:
                logger.warning(f"Batch ticket fetch encountered exception, checking fallback parameters: {e}")

        # 3. Fallback: Return any items from params or empty placeholder
        params = request_params.get("params") or {}
        if isinstance(params, list):
            all_records = params
        elif isinstance(params, dict) and "records" in params and isinstance(params["records"], list):
            all_records = params["records"]

        return all_records

    def _blocking_upload_and_presign(self, csv_bytes: bytes, object_key: str) -> Optional[str]:
        """
        Synchronous S3 upload and download URL generation for asyncio.to_thread.
        Uses the dedicated CSV export bucket (starling-ticketing-csvdownload).
        """
        csv_s3_client.upload_bytes(csv_bytes, object_key=object_key, content_type="text/csv")
        s3_url = csv_s3_client.generate_download_url(object_key=object_key)
        return s3_url

    async def process_csv_export_job(
        self,
        job_id: str,
        request_params: Dict[str, Any],
        session_data: Optional[Dict[str, Any]] = None,
        user_session_str: Optional[str] = None
    ) -> None:
        """
        Asynchronous background task that:
        1. Fetches data in batches (100 records/batch).
        2. Generates CSV file in memory.
        3. Uploads CSV file to S3.
        4. Generates S3 presigned download URL.
        5. Updates DynamoDB table with completed status (download_csv_job = 1) or error.
        """
        logger.info(f"[CSV Export] ▶ Background task STARTED for job {job_id}")
        user_email = (
            request_params.get("user_email")
            or request_params.get("userEmail")
            or "unknown"
        )
        safe_email = "".join(
            c if c.isalnum() or c in ("-", "_") else "_"
            for c in user_email.replace("@", "_at_").replace(".", "_")
        )

        try:
            # 1. Batch fetch records
            logger.info(f"[CSV Export] [{job_id}] Step 1/4: Fetching data…")
            records = await self.fetch_batch_data(
                request_params=request_params,
                session_data=session_data,
                batch_size=100,
                user_session_str=user_session_str
            )
            logger.info(f"[CSV Export] [{job_id}] Step 1/4: Fetched {len(records)} record(s)")

            # 2. Generate CSV bytes in thread pool
            logger.info(f"[CSV Export] [{job_id}] Step 2/4: Generating CSV bytes…")
            csv_bytes = await asyncio.to_thread(self.generate_csv_bytes, records, request_params)
            logger.info(f"[CSV Export] [{job_id}] Step 2/4: CSV generated ({len(csv_bytes)} bytes)")

            # 3. Upload to S3 and generate presigned URL in thread pool
            filename = request_params.get("filename") or f"export_{job_id[:8]}.csv"
            if not filename.endswith(".csv"):
                filename += ".csv"

            object_key = f"exports/{safe_email}/{job_id}/{filename}"
            logger.info(f"[CSV Export] [{job_id}] Step 3/4: Uploading to S3 key: {object_key}")
            s3_url = await asyncio.to_thread(
                self._blocking_upload_and_presign,
                csv_bytes,
                object_key
            )
            logger.info(f"[CSV Export] [{job_id}] Step 3/4: S3 upload complete, presigned URL generated")

            if not s3_url:
                raise ValueError("S3 upload succeeded but generate_download_url returned None — check S3 bucket permissions")

            # 4. Update DynamoDB to completed (download_csv_job = 1) with 24-hour TTL
            logger.info(f"[CSV Export] [{job_id}] Step 4/4: Updating DynamoDB to completed…")
            completed_at = datetime.now(timezone.utc).isoformat()
            ttl = self.repo.calculate_ttl()
            await asyncio.to_thread(
                self.repo.update_job_completed,
                job_id,
                s3_url,
                completed_at,
                ttl
            )
            logger.info(f"[CSV Export] [{job_id}] ✅ COMPLETED. S3 URL: {s3_url} (TTL: {ttl})")

        except Exception as e:
            logger.exception(f"[CSV Export] [{job_id}] ❌ FAILED at background task: {e}")
            error_msg = str(e)
            completed_at = datetime.now(timezone.utc).isoformat()
            ttl = self.repo.calculate_ttl()
            try:
                await asyncio.to_thread(
                    self.repo.update_job_failed,
                    job_id,
                    error_msg,
                    completed_at,
                    ttl
                )
                logger.info(f"[CSV Export] [{job_id}] DynamoDB error status updated successfully (TTL: {ttl})")
            except Exception as update_err:

                logger.error(f"Failed to update error status for job {job_id} in DynamoDB: {update_err}")


_csv_export_service = None


def get_csv_export_service() -> CsvExportService:
    global _csv_export_service
    if _csv_export_service is None:
        _csv_export_service = CsvExportService()
    return _csv_export_service
