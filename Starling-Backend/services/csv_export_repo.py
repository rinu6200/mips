import os
import time
import boto3
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional
from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError
from config.settings import settings
from utils.logger import logger

DEFAULT_CSV_EXPORT_JOBS_TABLE = "starling-csv-export-jobs"
RETENTION_PERIOD_SECONDS = 24 * 60 * 60  # 24 hours (86400 seconds)


class CsvExportRepo:
    """
    Repository for managing CSV export jobs in DynamoDB.

    DynamoDB table schema:
        Partition key: job_id (String)
        Fields:
            - job_id: Partition Key (String)
            - user_email: (String)
            - download_csv_job: (Number: 0 = processing, 1 = completed)
            - s3_url: (String | None)
            - created_at: (String ISO timestamp)
            - completed_at: (String ISO timestamp | None)
            - error: (String | None)
            - ttl: (Number, Unix epoch timestamp in seconds for 24-hour auto-deletion)
    """

    def __init__(self):
        region = (settings.AWS_REGION or os.getenv("AWS_REGION", "us-west-2")).strip()
        table_name = (
            settings.DYNAMODB_CSV_EXPORT_JOBS_TABLE
            or os.getenv("DYNAMODB_CSV_EXPORT_JOBS_TABLE")
            or DEFAULT_CSV_EXPORT_JOBS_TABLE
        ).strip()
        access_key = settings.AWS_ACCESS_KEY_ID or os.getenv("AWS_ACCESS_KEY_ID")
        secret_key = settings.AWS_SECRET_ACCESS_KEY or os.getenv("AWS_SECRET_ACCESS_KEY")

        kwargs = {"region_name": region}
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        dynamodb = boto3.resource("dynamodb", **kwargs)
        self.table = dynamodb.Table(table_name)

    @staticmethod
    def calculate_ttl(retention_seconds: int = RETENTION_PERIOD_SECONDS) -> int:
        """Calculate epoch timestamp in seconds for DynamoDB 24-hour TTL auto-deletion."""
        return int(time.time()) + retention_seconds

    def _normalize_email(self, email: str) -> str:
        return email.strip().lower() if email else ""

    def _format_item(self, item: Dict[str, Any]) -> Dict[str, Any]:
        """Convert DynamoDB item to a standardized dictionary"""
        if not item:
            return {}

        # Ensure download_csv_job is an int
        download_status = item.get("download_csv_job", 0)
        try:
            download_status = int(download_status)
        except (ValueError, TypeError):
            download_status = 0

        ttl_val = item.get("ttl")
        if ttl_val is not None:
            try:
                ttl_val = int(ttl_val)
            except (ValueError, TypeError):
                ttl_val = None

        return {
            "job_id": item.get("job_id"),
            "user_email": item.get("user_email"),
            "download_csv_job": download_status,
            "s3_url": item.get("s3_url"),
            "created_at": item.get("created_at"),
            "completed_at": item.get("completed_at"),
            "error": item.get("error"),
            "ttl": ttl_val,
            # Keep the raw item so callers can re-use keys for put_item updates
            "_raw": item,
        }

    def create_job(
        self,
        job_id: str,
        user_email: str,
        created_at: Optional[str] = None,
        ttl: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Create a new CSV export job in DynamoDB with initial status 0 (processing) and 24-hour TTL.
        """
        now_iso = created_at or (datetime.now(timezone.utc).isoformat())
        normalized_email = self._normalize_email(user_email)
        ttl_value = ttl if ttl is not None else self.calculate_ttl()

        item = {
            "job_id": job_id,
            "user_email": normalized_email,
            "download_csv_job": 0,
            "s3_url": None,
            "created_at": now_iso,
            "completed_at": None,
            "error": None,
            "ttl": ttl_value,
        }

        try:
            self.table.put_item(Item=item)
            logger.info(f"Created CSV export job {job_id} for user {normalized_email} (TTL: {ttl_value})")
            return self._format_item(item)
        except Exception as e:
            logger.error(f"Error creating CSV export job {job_id} in DynamoDB: {e}")
            raise

    def _scan_by_job_id(self, job_id: str) -> Optional[Dict[str, Any]]:
        """
        Scan the table filtering by job_id attribute.
        Returns the raw DynamoDB item dict if found, else None.
        Works regardless of the table's key schema.
        """
        try:
            response = self.table.scan(
                FilterExpression=Attr("job_id").eq(job_id),
                Limit=1  # We only expect one match
            )
            items = response.get("Items", [])
            if items:
                return items[0]

            # Handle pagination edge case (Limit=1 with FilterExpression may skip pages)
            while "LastEvaluatedKey" in response and not items:
                response = self.table.scan(
                    FilterExpression=Attr("job_id").eq(job_id),
                    ExclusiveStartKey=response["LastEvaluatedKey"],
                    Limit=1
                )
                items = response.get("Items", [])
                if items:
                    return items[0]

            return None
        except Exception as e:
            logger.error(f"Error scanning for job_id={job_id}: {e}")
            raise

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        """
        Retrieve a CSV export job record by its job_id.
        Uses a scan + FilterExpression to avoid key schema mismatches
        (works whether the table has only a PK, or a composite PK+SK).
        """
        try:
            raw = self._scan_by_job_id(job_id)
            if not raw:
                return None
            return self._format_item(raw)
        except Exception as e:
            logger.error(f"Error fetching CSV export job {job_id}: {e}")
            raise

    def update_job_completed(
        self,
        job_id: str,
        s3_url: str,
        completed_at: Optional[str] = None,
        ttl: Optional[int] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Update job record when CSV generation and S3 upload succeed.
        Reads the existing item first (to retrieve all key attributes),
        then overwrites with put_item to avoid key schema issues.
        """
        now_iso = completed_at or (datetime.now(timezone.utc).isoformat())
        try:
            # Read existing item to get all key attributes (PK + SK if present)
            raw = self._scan_by_job_id(job_id)
            if not raw:
                logger.warning(f"update_job_completed: job {job_id} not found in DynamoDB")
                return None

            # Merge updates into existing item and overwrite
            updated = {**raw}
            updated["download_csv_job"] = 1
            updated["s3_url"] = s3_url
            updated["completed_at"] = now_iso
            updated["error"] = None
            updated["ttl"] = int(ttl if ttl is not None else self.calculate_ttl())

            self.table.put_item(Item=updated)
            logger.info(f"Updated CSV export job {job_id} to completed with S3 URL (TTL: {updated['ttl']})")
            return self._format_item(updated)
        except Exception as e:
            logger.error(f"Error updating CSV export job {job_id} to completed: {e}")
            raise

    def update_job_failed(
        self,
        job_id: str,
        error_message: str,
        completed_at: Optional[str] = None,
        ttl: Optional[int] = None
    ) -> Optional[Dict[str, Any]]:
        """
        Update job record when CSV generation or S3 upload fails.
        Reads the existing item first (to retrieve all key attributes),
        then overwrites with put_item to avoid key schema issues.
        """
        now_iso = completed_at or (datetime.now(timezone.utc).isoformat())
        try:
            # Read existing item to get all key attributes (PK + SK if present)
            raw = self._scan_by_job_id(job_id)
            if not raw:
                logger.warning(f"update_job_failed: job {job_id} not found in DynamoDB")
                return None

            # Merge updates and overwrite
            updated = {**raw}
            updated["download_csv_job"] = 0
            updated["error"] = error_message
            updated["completed_at"] = now_iso
            updated["ttl"] = int(ttl if ttl is not None else self.calculate_ttl())

            self.table.put_item(Item=updated)
            logger.warning(f"Updated CSV export job {job_id} to failed: {error_message} (TTL: {updated['ttl']})")
            return self._format_item(updated)
        except Exception as e:
            logger.error(f"Error updating CSV export job {job_id} to failed: {e}")
            raise

    def get_jobs_by_user(self, user_email: str) -> List[Dict[str, Any]]:
        """
        Retrieve all export jobs for a specific user email.
        Tries the GSI first; falls back to a full scan with FilterExpression.
        """
        normalized_email = self._normalize_email(user_email)
        try:
            # First try GSI if available
            try:
                response = self.table.query(
                    IndexName="UserEmailIndex",
                    KeyConditionExpression=Key("user_email").eq(normalized_email)
                )
                items = [self._format_item(item) for item in response.get("Items", [])]
                while "LastEvaluatedKey" in response:
                    response = self.table.query(
                        IndexName="UserEmailIndex",
                        KeyConditionExpression=Key("user_email").eq(normalized_email),
                        ExclusiveStartKey=response["LastEvaluatedKey"]
                    )
                    items.extend(self._format_item(item) for item in response.get("Items", []))
                items.sort(key=lambda x: x.get("created_at") or "", reverse=True)
                return items
            except ClientError:
                # Fallback to scan with filter
                response = self.table.scan(
                    FilterExpression=Attr("user_email").eq(normalized_email)
                )
                items = [self._format_item(item) for item in response.get("Items", [])]
                while "LastEvaluatedKey" in response:
                    response = self.table.scan(
                        FilterExpression=Attr("user_email").eq(normalized_email),
                        ExclusiveStartKey=response["LastEvaluatedKey"]
                    )
                    items.extend(self._format_item(item) for item in response.get("Items", []))
                items.sort(key=lambda x: x.get("created_at") or "", reverse=True)
                return items
        except Exception as e:
            logger.error(f"Error querying CSV export jobs for user {user_email}: {e}")
            return []


_csv_export_repo = None


def get_csv_export_repo() -> CsvExportRepo:
    global _csv_export_repo
    if _csv_export_repo is None:
        _csv_export_repo = CsvExportRepo()
    return _csv_export_repo
