import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from config.settings import settings
from config.constants import BLOCKED_EXTENSIONS
from utils.logger import logger
import os
from typing import Dict, Any, List, Optional

class S3Client:
    def __init__(self):
        self.bucket_name = settings.S3_BUCKET_NAME
        self.s3 = boto3.client(
            's3',
            region_name=settings.AWS_REGION or 'us-west-2',
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            config=Config(signature_version='s3v4')
        )

    def is_allowed_file(self, filename: str) -> bool:
        """
        Validate file extension.
        Allowed: images, PDFs, documents, videos.
        Blocked: defined in config.constants.BLOCKED_EXTENSIONS
        """
        _, ext = os.path.splitext(filename.lower())
        if ext in BLOCKED_EXTENSIONS:
            return False
        return True

    def generate_presigned_url(self, object_key: str, expiration: int = 3600) -> Optional[str]:
        """Generate a presigned URL for a single file upload"""
        try:
            url = self.s3.generate_presigned_url(
                'put_object',
                Params={'Bucket': self.bucket_name, 'Key': object_key},
                ExpiresIn=expiration
            )
            return url
        except ClientError as e:
            logger.error(f"Error generating URL: {e}")
            return None

    def initiate_multipart_upload(self, object_key: str, content_type: str) -> Optional[str]:
        """Start a multipart upload and return the UploadId"""
        try:
            response = self.s3.create_multipart_upload(
                Bucket=self.bucket_name,
                Key=object_key,
                ContentType=content_type
            )
            return response['UploadId']
        except ClientError as e:
            logger.error(f"Error initiating upload: {e}")
            return None

    def generate_presigned_part_url(
        self, object_key: str, upload_id: str, part_number: int, expiration: int = 3600
    ) -> Optional[str]:
        """Generate a presigned URL for a specific part of a multipart upload"""
        try:
            url = self.s3.generate_presigned_url(
                'upload_part',
                Params={
                    'Bucket': self.bucket_name,
                    'Key': object_key,
                    'UploadId': upload_id,
                    'PartNumber': part_number
                },
                ExpiresIn=expiration
            )
            return url
        except ClientError as e:
            logger.error(f"Error generating URL: {e}")
            return None

    def complete_multipart_upload(
        self, object_key: str, upload_id: str, parts: List[Dict[str, Any]]
    ) -> bool:
        """Finalize the multipart upload"""
        try:
            # Parts should be a list of {'ETag': '...', 'PartNumber': ...}
            self.s3.complete_multipart_upload(
                Bucket=self.bucket_name,
                Key=object_key,
                UploadId=upload_id,
                MultipartUpload={'Parts': parts}
            )
            return True
        except ClientError as e:
            logger.error(f"Error completing upload: {e}")
            return False

    def abort_multipart_upload(self, object_key: str, upload_id: str):
        """Abort a failed multipart upload to clean up storage"""
        try:
            self.s3.abort_multipart_upload(
                Bucket=self.bucket_name,
                Key=object_key,
                UploadId=upload_id
            )
        except ClientError as e:
            logger.error(f"Error aborting upload: {e}")

    def generate_download_url(self, object_key: str, expiration: int = 604800) -> Optional[str]:
        """Generate a long-lived presigned URL for downloading the file (default 7 days)"""
        try:
            params = {'Bucket': self.bucket_name, 'Key': object_key}
            
            # Extract filename from key to force direct browser download
            filename = object_key.split('/')[-1]
            if filename:
                from urllib.parse import quote
                safe_filename = quote(filename)
                params['ResponseContentDisposition'] = f"attachment; filename*=UTF-8''{safe_filename}"
            url = self.s3.generate_presigned_url(
                'get_object',
                Params=params,
                ExpiresIn=expiration
            )
            return url
        except ClientError as e:
            logger.error(f"Error generating download URL: {e}")
            return None

    def upload_bytes(
        self, data: bytes, object_key: str, content_type: str = "text/csv"
    ) -> bool:
        """Upload raw bytes to S3 bucket"""
        try:
            self.s3.put_object(
                Bucket=self.bucket_name,
                Key=object_key,
                Body=data,
                ContentType=content_type
            )
            return True
        except ClientError as e:
            logger.error(f"Error uploading bytes to S3 object key {object_key}: {e}")
            raise

    def copy_object(self, source_key: str, destination_key: str) -> bool:
        """Server-side copy within the bucket."""
        try:
            self.s3.copy_object(
                Bucket=self.bucket_name,
                Key=destination_key,
                CopySource={"Bucket": self.bucket_name, "Key": source_key},
            )
            return True
        except ClientError as e:
            logger.error(f"Error copying S3 object {source_key} to {destination_key}: {e}")
            return False

    def download_to_path(self, object_key: str, file_path: str) -> bool:
        """Download an object to a local file (streamed, not held in memory)."""
        try:
            self.s3.download_file(self.bucket_name, object_key, file_path)
            return True
        except ClientError as e:
            logger.error(f"Error downloading S3 object {object_key}: {e}")
            return False

    def delete_file(self, object_key: str) -> bool:
        """
        Delete an object from the S3 bucket.

        Args:
            object_key (str): S3 object key path to delete.

        Returns:
            bool: True if deleted successfully, False on error.
        """
        try:
            self.s3.delete_object(Bucket=self.bucket_name, Key=object_key)
            logger.info(f"Successfully deleted {object_key} from S3 bucket {self.bucket_name}")
            return True
        except ClientError as e:
            logger.error(f"Error deleting object {object_key} from S3: {e}")
            return False

s3_client = S3Client()


