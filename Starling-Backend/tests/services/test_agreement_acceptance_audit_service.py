"""
Unit tests for services/agreement_acceptance_audit_service.py
"""
import pytest
from unittest.mock import patch, MagicMock
from services.agreement_acceptance_audit_service import (
    jira_timestamp_to_utc_iso,
    AgreementAcceptanceAuditService,
    get_agreement_acceptance_audit_service,
)


def test_jira_timestamp_to_utc_iso():
    # Valid timestamp
    ts = "2026-09-02T00:45:52.135-0700"
    converted = jira_timestamp_to_utc_iso(ts)
    assert converted is not None
    assert converted.endswith("Z")
    assert "2026-09-02T07:45:52.135000Z" == converted

    # Invalid timestamp
    assert jira_timestamp_to_utc_iso("not-a-timestamp") is None
    assert jira_timestamp_to_utc_iso(None) is None


@patch("boto3.client")
@patch("boto3.resource")
def test_audit_service_init(mock_resource, mock_client):
    with patch("services.agreement_acceptance_audit_service.settings") as mock_settings:
        mock_settings.AWS_REGION = "us-east-1"
        mock_settings.AWS_ACCESS_KEY_ID = "key"
        mock_settings.AWS_SECRET_ACCESS_KEY = "secret"
        mock_settings.S3_EVAL_AGREEMENT_AUDIT_BUCKET = "audit-bucket"
        mock_settings.DYNAMODB_EVAL_AGREEMENT_AUDIT_TABLE = "audit-table"

        service = AgreementAcceptanceAuditService()
        assert service.bucket_name == "audit-bucket"
        assert service.partition_key == "AGREEMENT_ACCEPTANCE"


@patch("boto3.client")
@patch("boto3.resource")
def test_record_acceptance(mock_resource, mock_client):
    mock_s3 = MagicMock()
    mock_s3.put_object.return_value = {"VersionId": "v-123"}
    mock_table = MagicMock()

    mock_client.return_value = mock_s3
    mock_resource.return_value.Table.return_value = mock_table

    service = AgreementAcceptanceAuditService()
    service.bucket_name = "test-bucket"
    service.s3 = mock_s3
    service.table = mock_table

    # 1. With accepted_at supplied
    item1 = service.record_acceptance(
        ticket_id="TICKET-1",
        user_email="USER@mips.com ",
        account_id="acc-1",
        agreement_version="v2.0",
        accepted_at="2026-11-01T00:00:00Z",
    )
    assert item1["ticketId"] == "TICKET-1"
    assert item1["userEmail"] == "user@mips.com"
    assert item1["createdAt"] == "2026-11-01T00:00:00Z"
    assert item1["s3VersionId"] == "v-123"
    mock_s3.put_object.assert_called_once()
    mock_table.put_item.assert_called_once()

    # 2. Without accepted_at (generated now_iso)
    mock_s3.reset_mock()
    mock_table.reset_mock()
    mock_s3.put_object.return_value = {}
    item2 = service.record_acceptance(
        ticket_id="TICKET-2",
        user_email="test@mips.com",
        account_id=None,
        agreement_version="v1.0",
    )
    assert item2["ticketId"] == "TICKET-2"
    assert item2["s3VersionId"] == ""
    assert item2["createdAt"].endswith("Z")


@patch("boto3.client")
@patch("boto3.resource")
def test_count_acceptances(mock_resource, mock_client):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    service = AgreementAcceptanceAuditService()
    service.table = mock_table

    # 1. Both ticket_id and user_email provided
    mock_table.query.side_effect = [
        {"Items": [{"userEmail": "target@mips.com"}, {"userEmail": "other@mips.com"}], "LastEvaluatedKey": "k1"},
        {"Items": [{"userEmail": "target@mips.com"}], "LastEvaluatedKey": None},
    ]
    cnt = service.count_acceptances(ticket_id="TICKET-1", user_email="target@mips.com")
    assert cnt == 2

    # 2. Only ticket_id provided
    mock_table.query.side_effect = [{"Count": 5, "LastEvaluatedKey": None}]
    assert service.count_acceptances(ticket_id="TICKET-1") == 5

    # 3. Only user_email provided
    mock_table.query.side_effect = [{"Count": 3, "LastEvaluatedKey": None}]
    assert service.count_acceptances(user_email="user@mips.com") == 3

    # 4. Neither provided
    mock_table.query.side_effect = [
        {"Count": 4, "LastEvaluatedKey": "k2"},
        {"Count": 6, "LastEvaluatedKey": None},
    ]
    assert service.count_acceptances() == 10


@patch("boto3.client")
@patch("boto3.resource")
def test_list_acceptances(mock_resource, mock_client):
    mock_table = MagicMock()
    mock_resource.return_value.Table.return_value = mock_table

    service = AgreementAcceptanceAuditService()
    service.table = mock_table

    # 1. Both ticket_id and user_email provided
    items = [
        {"acceptanceId": f"acc-{i}", "userEmail": "target@mips.com"} for i in range(10)
    ]
    mock_table.query.side_effect = [{"Items": items, "LastEvaluatedKey": None}]
    res_items, last_key = service.list_acceptances(
        limit=5, next_key={"offset": 0}, ticket_id="T-1", user_email="target@mips.com"
    )
    assert len(res_items) == 5
    assert last_key == {"offset": 5}

    # Invalid offset fallback
    mock_table.query.side_effect = [{"Items": items, "LastEvaluatedKey": None}]
    res_items2, _ = service.list_acceptances(
        limit=5, next_key={"offset": "invalid"}, ticket_id="T-1", user_email="target@mips.com"
    )
    assert len(res_items2) == 5

    # 2. Only ticket_id provided
    mock_table.query.side_effect = [{"Items": [{"id": 1}], "LastEvaluatedKey": "next-1"}]
    res2, k2 = service.list_acceptances(ticket_id="T-1")
    assert len(res2) == 1
    assert k2 == "next-1"

    # 3. Only user_email provided
    mock_table.query.side_effect = [{"Items": [{"id": 2}], "LastEvaluatedKey": None}]
    res3, k3 = service.list_acceptances(user_email="u@mips.com")
    assert len(res3) == 1
    assert k3 is None

    # 4. Neither provided
    mock_table.query.side_effect = [{"Items": [{"id": 3}], "LastEvaluatedKey": None}]
    res4, k4 = service.list_acceptances(next_key={"pk": "AGREEMENT_ACCEPTANCE", "sk": "123"})
    assert len(res4) == 1


def test_get_agreement_acceptance_audit_service_singleton():
    with patch("services.agreement_acceptance_audit_service.AgreementAcceptanceAuditService") as mock_cls:
        mock_instance = MagicMock()
        mock_cls.return_value = mock_instance
        with patch("services.agreement_acceptance_audit_service._agreement_acceptance_audit_service", None):
            s1 = get_agreement_acceptance_audit_service()
            s2 = get_agreement_acceptance_audit_service()
            assert s1 is s2

