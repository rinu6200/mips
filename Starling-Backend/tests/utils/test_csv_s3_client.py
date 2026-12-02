"""
Unit tests for utils/csv_s3_client.py

Coverage targets:
  - CsvS3Client.__init__ (bucket resolution, credentials, region settings)
  - upload_bytes (successful upload, ContentDisposition attachment header, ClientError handling)
  - generate_download_url (presigned URL generation, expiration parameter, ClientError exception handling)
"""

import pytest
from unittest.mock import patch, MagicMock
from botocore.exceptions import ClientError
from utils.csv_s3_client import CsvS3Client


class TestCsvS3Client:
    @patch("boto3.client")
    def test_init_with_explicit_credentials(self, mock_boto_client, monkeypatch):
        """Verify client initialization when credentials are present in settings/env."""
        with patch("utils.csv_s3_client.settings") as mock_settings:
            mock_settings.S3_CSV_EXPORT_BUCKET_NAME = "custom-bucket"
            mock_settings.AWS_REGION = "us-east-1"
            mock_settings.AWS_ACCESS_KEY_ID = "AKIA123"
            mock_settings.AWS_SECRET_ACCESS_KEY = "SECRET123"

            client = CsvS3Client()
            assert client.bucket_name == "custom-bucket"
            mock_boto_client.assert_called_once()
            _, kwargs = mock_boto_client.call_args
            assert kwargs["region_name"] == "us-east-1"
            assert kwargs["aws_access_key_id"] == "AKIA123"
            assert kwargs["aws_secret_access_key"] == "SECRET123"

    @patch("boto3.client")
    def test_init_default_fallback_bucket(self, mock_boto_client, monkeypatch):
        """Verify client fallback bucket name and default region when settings are empty."""
        with patch("utils.csv_s3_client.settings") as mock_settings:
            mock_settings.S3_CSV_EXPORT_BUCKET_NAME = None
            mock_settings.AWS_REGION = None
            mock_settings.AWS_ACCESS_KEY_ID = None
            mock_settings.AWS_SECRET_ACCESS_KEY = None
            monkeypatch.delenv("S3_CSV_EXPORT_BUCKET_NAME", raising=False)
            monkeypatch.delenv("AWS_REGION", raising=False)
            monkeypatch.delenv("AWS_ACCESS_KEY_ID", raising=False)
            monkeypatch.delenv("AWS_SECRET_ACCESS_KEY", raising=False)

            client = CsvS3Client()
            assert client.bucket_name == "starling-ticketing-csvdownload"

    @patch("boto3.client")
    def test_upload_bytes_success(self, mock_boto_client):
        """Verify successful upload of bytes to S3 with attachment header."""
        mock_s3 = MagicMock()
        mock_boto_client.return_value = mock_s3
        client = CsvS3Client()

        result = client.upload_bytes(b"data,1,2,3", "exports/report.csv")
        assert result is True
        mock_s3.put_object.assert_called_once_with(
            Bucket=client.bucket_name,
            Key="exports/report.csv",
            Body=b"data,1,2,3",
            ContentType="text/csv",
            ContentDisposition='attachment; filename="report.csv"',
        )

    @patch("boto3.client")
    def test_upload_bytes_client_error(self, mock_boto_client):
        """Verify that ClientError during upload_bytes is re-raised."""
        mock_s3 = MagicMock()
        mock_s3.put_object.side_effect = ClientError({"Error": {"Code": "500", "Message": "S3 Fail"}}, "put_object")
        mock_boto_client.return_value = mock_s3

        client = CsvS3Client()
        with pytest.raises(ClientError):
            client.upload_bytes(b"test", "exports/error.csv")

    @patch("boto3.client")
    def test_generate_download_url_success(self, mock_boto_client):
        """Verify presigned URL generation with specified expiration."""
        mock_s3 = MagicMock()
        mock_s3.generate_presigned_url.return_value = "https://s3.amazonaws.com/download.csv?sig=123"
        mock_boto_client.return_value = mock_s3

        client = CsvS3Client()
        url = client.generate_download_url("exports/report.csv", expiration=3600)
        assert url == "https://s3.amazonaws.com/download.csv?sig=123"
        mock_s3.generate_presigned_url.assert_called_once_with(
            "get_object",
            Params={"Bucket": client.bucket_name, "Key": "exports/report.csv"},
            ExpiresIn=3600,
        )

    @patch("boto3.client")
    def test_generate_download_url_failure(self, mock_boto_client):
        """Verify that ClientError during presigned URL generation returns None."""
        mock_s3 = MagicMock()
        mock_s3.generate_presigned_url.side_effect = ClientError({"Error": {"Code": "403"}}, "generate_presigned_url")
        mock_boto_client.return_value = mock_s3

        client = CsvS3Client()
        url = client.generate_download_url("exports/locked.csv")
        assert url is None
