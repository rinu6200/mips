import pytest
from unittest.mock import MagicMock, patch
from botocore.exceptions import ClientError
from utils.s3_client import S3Client, s3_client

def test_s3_client_is_allowed_file():
    client = S3Client()
    assert client.is_allowed_file("document.pdf") is True
    assert client.is_allowed_file("image.png") is True
    assert client.is_allowed_file("script.exe") is False
    assert client.is_allowed_file("library.dll") is False

def test_s3_client_generate_presigned_url():
    client = S3Client()
    client.s3 = MagicMock()

    # Success
    client.s3.generate_presigned_url.return_value = "https://s3.amazonaws.com/presigned-url"
    url = client.generate_presigned_url("uploads/file.png")
    assert url == "https://s3.amazonaws.com/presigned-url"

    # ClientError
    client.s3.generate_presigned_url.side_effect = ClientError(
        {"Error": {"Code": "403", "Message": "Forbidden"}}, "generate_presigned_url"
    )
    assert client.generate_presigned_url("uploads/file.png") is None

def test_s3_client_multipart_upload_lifecycle():
    client = S3Client()
    client.s3 = MagicMock()

    # initiate_multipart_upload success and error
    client.s3.create_multipart_upload.return_value = {"UploadId": "UP-123"}
    upload_id = client.initiate_multipart_upload("file.bin", "application/octet-stream")
    assert upload_id == "UP-123"

    client.s3.create_multipart_upload.side_effect = ClientError(
        {"Error": {"Code": "500", "Message": "Error"}}, "create_multipart_upload"
    )
    assert client.initiate_multipart_upload("file.bin", "application/octet-stream") is None

    # generate_presigned_part_url success and error
    client.s3.generate_presigned_url.return_value = "https://s3.amazonaws.com/part-url"
    part_url = client.generate_presigned_part_url("file.bin", "UP-123", 1)
    assert part_url == "https://s3.amazonaws.com/part-url"

    client.s3.generate_presigned_url.side_effect = ClientError(
        {"Error": {"Code": "400", "Message": "Bad Request"}}, "generate_presigned_url"
    )
    assert client.generate_presigned_part_url("file.bin", "UP-123", 1) is None

    # complete_multipart_upload success and error
    client.s3.complete_multipart_upload.side_effect = None
    res = client.complete_multipart_upload("file.bin", "UP-123", [{"ETag": "e1", "PartNumber": 1}])
    assert res is True

    client.s3.complete_multipart_upload.side_effect = ClientError(
        {"Error": {"Code": "400", "Message": "Bad Request"}}, "complete_multipart_upload"
    )
    assert client.complete_multipart_upload("file.bin", "UP-123", []) is False

    # abort_multipart_upload success and error
    client.s3.abort_multipart_upload.side_effect = None
    client.abort_multipart_upload("file.bin", "UP-123") # should not raise

    client.s3.abort_multipart_upload.side_effect = ClientError(
        {"Error": {"Code": "400", "Message": "Bad Request"}}, "abort_multipart_upload"
    )
    client.abort_multipart_upload("file.bin", "UP-123") # should log error and not raise

def test_s3_client_generate_download_url():
    client = S3Client()
    client.s3 = MagicMock()

    client.s3.generate_presigned_url.return_value = "https://s3.amazonaws.com/download-url"
    url = client.generate_download_url("path/to/my_report.pdf")
    assert url == "https://s3.amazonaws.com/download-url"

    # ClientError
    client.s3.generate_presigned_url.side_effect = ClientError(
        {"Error": {"Code": "404", "Message": "Not Found"}}, "generate_presigned_url"
    )
    assert client.generate_download_url("path/to/my_report.pdf") is None

def test_s3_client_upload_bytes():
    client = S3Client()
    client.s3 = MagicMock()

    res = client.upload_bytes(b"data", "test.csv")
    assert res is True
    client.s3.put_object.assert_called_once_with(
        Bucket=client.bucket_name,
        Key="test.csv",
        Body=b"data",
        ContentType="text/csv"
    )

    client.s3.put_object.side_effect = ClientError(
        {"Error": {"Code": "500", "Message": "Server Error"}}, "put_object"
    )
    with pytest.raises(ClientError):
        client.upload_bytes(b"data", "test.csv")
