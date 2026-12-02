import os
import boto3
from typing import Optional
from botocore.config import Config
from botocore.exceptions import ClientError
from config.settings import settings
from utils.logger import logger


class CsvS3Client:
    """
    Dedicated S3 Client for CSV export storage and presigned download URL generation.
    Operates specifically on the starling-ticketing-csvdownload bucket.
    """

    def __init__(self):
        self.bucket_name = (
            getattr(settings, "S3_CSV_EXPORT_BUCKET_NAME", None)
            or os.getenv("S3_CSV_EXPORT_BUCKET_NAME")
            or "starling-ticketing-csvdownload"
        ).strip()

        region = (settings.AWS_REGION or os.getenv("AWS_REGION", "us-west-2")).strip()
        access_key = (settings.AWS_ACCESS_KEY_ID or os.getenv("AWS_ACCESS_KEY_ID") or "").strip() or None
        secret_key = (settings.AWS_SECRET_ACCESS_KEY or os.getenv("AWS_SECRET_ACCESS_KEY") or "").strip() or None

        kwargs = {
            "region_name": region,
            "config": Config(
                signature_version="s3v4",
                s3={"addressing_style": "virtual"}
            )
        }
        if access_key and secret_key:
            kwargs["aws_access_key_id"] = access_key
            kwargs["aws_secret_access_key"] = secret_key

        self.s3 = boto3.client("s3", **kwargs)

    def upload_bytes(
        self, data: bytes, object_key: str, content_type: str = "text/csv"
    ) -> bool:
        """Upload raw CSV bytes to the CSV export S3 bucket with attachment Content-Disposition"""
        try:
            filename = object_key.split("/")[-1]
            put_params = {
                "Bucket": self.bucket_name,
                "Key": object_key,
                "Body": data,
                "ContentType": content_type,
            }
            if filename:
                put_params["ContentDisposition"] = f'attachment; filename="{filename}"'

            self.s3.put_object(**put_params)
            logger.info(f"[CSV S3] Uploaded {len(data)} bytes to bucket '{self.bucket_name}', key: {object_key}")
            return True
        except ClientError as e:
            logger.error(f"[CSV S3] Error uploading bytes to S3 object key {object_key} in bucket {self.bucket_name}: {e}")
            raise

    def generate_download_url(self, object_key: str, expiration: int = 604800) -> Optional[str]:
        """
        Generate a presigned URL for downloading the exported CSV file (default 7 days / 604800s).
        Because ContentDisposition was saved directly on the object upon put_object,
        we generate a clean presigned URL without complex query parameters that cause SigV4 signature mismatches.
        """
        try:
            params = {
                "Bucket": self.bucket_name,
                "Key": object_key
            }

            url = self.s3.generate_presigned_url(
                "get_object",
                Params=params,
                ExpiresIn=expiration
            )
            return url
        except ClientError as e:
            logger.error(f"[CSV S3] Error generating download URL for key '{object_key}' in bucket '{self.bucket_name}': {e}")
            return None


csv_s3_client = CsvS3Client()