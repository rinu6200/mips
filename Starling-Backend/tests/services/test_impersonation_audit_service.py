"""
Unit tests for services/impersonation_audit_service.py
"""

import pytest
from unittest.mock import MagicMock, patch
from services.impersonation_audit_service import (
    _normalize_email,
    _now_iso,
    _ttl_epoch,
    should_skip_path,
    ImpersonationAuditService,
    get_impersonation_audit_service,
    EVENT_SESSION_START,
    EVENT_SESSION_END,
    EVENT_PAGE_VIEW,
    EVENT_WRITE_BLOCKED,
    EVENT_ACCESS_DENIED,
    EVENT_CONTEXT_SWITCH,
)


def test_normalize_email():
    assert _normalize_email("  Test.User@Mips.COM ") == "test.user@mips.com"
    assert _normalize_email("") == ""
    assert _normalize_email(None) == ""


def test_now_iso():
    iso = _now_iso()
    assert isinstance(iso, str)
    assert iso.endswith("Z")
    assert "T" in iso


def test_ttl_epoch():
    ttl = _ttl_epoch()
    assert isinstance(ttl, int)
    # Should be roughly 2 years in the future (around 63 million seconds)
    import time
    assert ttl > int(time.time()) + 60000000


def test_should_skip_path():
    assert should_skip_path("/api/health") is True
    assert should_skip_path("/api/health/live") is True
    assert should_skip_path("/api/auth/session") is True
    assert should_skip_path("/api/session/verify") is True
    assert should_skip_path("/api/impersonation/status") is True
    assert should_skip_path("/api/jira/tickets") is False
    assert should_skip_path("/dashboard") is False


@patch("boto3.resource")
def test_impersonation_audit_service_init(mock_boto_resource):
    mock_table = MagicMock()
    mock_dynamo = MagicMock()
    mock_dynamo.Table.return_value = mock_table
    mock_boto_resource.return_value = mock_dynamo

    service = ImpersonationAuditService()
    assert service.table == mock_table


@pytest.mark.asyncio
async def test_log_event_success():
    mock_table = MagicMock()
    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        await service.log_event(
            event_type=EVENT_SESSION_START,
            session_id="test-session-123",
            cae_email="admin@mips.com",
            cae_name="Admin Name",
            customer_email="customer@example.com",
            customer_name="Customer Name",
            ip_address="127.0.0.1",
            url_path="/dashboard",
            http_method="GET",
            http_status=200,
            metadata={"source": "test"},
        )

        assert mock_table.put_item.called
        call_args = mock_table.put_item.call_args[1]
        item = call_args["Item"]

        assert item["pk"] == "SESSION#test-session-123"
        assert item["sessionId"] == "test-session-123"
        assert item["eventType"] == EVENT_SESSION_START
        assert item["caeEmail"] == "admin@mips.com"
        assert item["caeName"] == "Admin Name"
        assert item["customerEmail"] == "customer@example.com"
        assert item["customerName"] == "Customer Name"
        assert item["ipAddress"] == "127.0.0.1"
        assert item["urlPath"] == "/dashboard"
        assert item["httpMethod"] == "GET"
        assert item["httpStatus"] == 200
        assert item["metadata"] == {"source": "test"}
        assert "ttl" in item
        assert "timestamp" in item


@pytest.mark.asyncio
async def test_log_event_handles_exception_gracefully():
    mock_table = MagicMock()
    mock_table.put_item.side_effect = Exception("DynamoDB error")

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        # Should never raise
        await service.log_event(
            event_type=EVENT_PAGE_VIEW,
            session_id="err-session",
            cae_email="cae@mips.com",
            customer_email="cust@test.com",
        )


def test_list_sessions_by_cae_email():
    mock_table = MagicMock()
    mock_table.query.return_value = {
        "Items": [{"sessionId": "sess-1", "eventType": EVENT_SESSION_START}],
        "LastEvaluatedKey": {"pk": "SESSION#sess-1"},
    }

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        items, next_key = service.list_sessions(
            cae_email="cae@mips.com",
            from_date="2026-01-01T00:00:00Z",
            to_date="2026-01-02T00:00:00Z",
            limit=20,
        )

        assert len(items) == 1
        assert next_key == {"pk": "SESSION#sess-1"}
        assert mock_table.query.called
        kwargs = mock_table.query.call_args[1]
        assert kwargs["IndexName"] == "cae-email-index"
        assert "FilterExpression" in kwargs
        assert "#ts >= :from_date" in kwargs["FilterExpression"]
        assert "#ts <= :to_date" in kwargs["FilterExpression"]


def test_list_sessions_by_customer_email():
    mock_table = MagicMock()
    mock_table.query.return_value = {
        "Items": [{"sessionId": "sess-2", "customerEmail": "cust@test.com"}],
    }

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        items, _ = service.list_sessions(customer_email="cust@test.com")
        assert len(items) == 1
        kwargs = mock_table.query.call_args[1]
        assert kwargs["IndexName"] == "customer-email-index"


@patch("boto3.resource")
def test_list_sessions_combines_exact_email_filters(mock_boto):
    table = mock_boto.return_value.Table.return_value
    table.query.return_value = {"Items": [{"sessionId": "matching-session"}]}
    service = ImpersonationAuditService()

    items, _ = service.list_sessions(
        cae_email=" CAE@MIPS.COM ", customer_email=" CUSTOMER@EXAMPLE.COM ",
    )

    assert items == [{"sessionId": "matching-session"}]
    kwargs = table.query.call_args.kwargs
    assert kwargs["IndexName"] == "cae-email-index"
    assert kwargs["FilterExpression"] == "#customer = :customer"
    assert kwargs["ExpressionAttributeNames"]["#customer"] == "customerEmail"
    assert kwargs["ExpressionAttributeValues"][":customer"] == "customer@example.com"


@patch("boto3.resource")
def test_partial_email_search_is_combined_and_bounded(mock_boto):
    table = mock_boto.return_value.Table.return_value
    cursor = {"pk": "SESSION#next", "sk": "next-event"}
    table.scan.return_value = {"Items": [], "LastEvaluatedKey": cursor}
    service = ImpersonationAuditService()

    items, next_key = service.list_sessions(
        cae_email_search=" CAE1 ", customer_email_search=" @ACME.COM ",
        limit=100, next_key={"pk": "SESSION#previous", "sk": "previous-event"},
    )

    assert items == []
    assert next_key == cursor
    table.scan.assert_called_once()
    table.query.assert_not_called()
    kwargs = table.scan.call_args.kwargs
    assert kwargs["Limit"] == 100
    assert kwargs["ExclusiveStartKey"] == {"pk": "SESSION#previous", "sk": "previous-event"}
    assert kwargs["FilterExpression"] == (
        "contains(#cae_search, :cae_search) AND contains(#customer_search, :customer_search)"
    )
    assert kwargs["ExpressionAttributeNames"] == {
        "#cae_search": "caeEmail", "#customer_search": "customerEmail",
    }
    assert kwargs["ExpressionAttributeValues"] == {
        ":cae_search": "cae1", ":customer_search": "@acme.com",
    }


@patch("boto3.resource")
def test_partial_customer_search_keeps_exact_caller_scoping(mock_boto):
    table = mock_boto.return_value.Table.return_value
    table.query.return_value = {"Items": []}
    service = ImpersonationAuditService()

    service.list_sessions(cae_email=" CAE@MIPS.COM ", customer_email_search=" @ACME.COM ")

    table.scan.assert_not_called()
    kwargs = table.query.call_args.kwargs
    condition = kwargs["KeyConditionExpression"].get_expression()
    assert condition["operator"] == "="
    assert condition["values"][0].name == "caeEmail"
    assert condition["values"][1] == "cae@mips.com"
    assert kwargs["FilterExpression"] == "contains(#customer_search, :customer_search)"
    assert kwargs["ExpressionAttributeValues"][":customer_search"] == "@acme.com"


def test_list_sessions_by_event_type():
    mock_table = MagicMock()
    mock_table.query.return_value = {
        "Items": [{"sessionId": "sess-3", "eventType": EVENT_WRITE_BLOCKED}],
    }

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        items, _ = service.list_sessions(event_type=EVENT_WRITE_BLOCKED)
        assert len(items) == 1
        kwargs = mock_table.query.call_args[1]
        assert kwargs["IndexName"] == "event-type-index"


def test_list_sessions_scan_fallback_and_pagination():
    mock_table = MagicMock()
    mock_table.scan.return_value = {
        "Items": [{"sessionId": "sess-scan"}],
        "LastEvaluatedKey": {"pk": "SESSION#sess-scan"},
    }

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        items, next_key = service.list_sessions(next_key={"pk": "prev"})
        assert len(items) == 1
        assert mock_table.scan.called
        kwargs = mock_table.scan.call_args[1]
        assert kwargs["ExclusiveStartKey"] == {"pk": "prev"}


def test_list_sessions_handles_exception():
    mock_table = MagicMock()
    mock_table.scan.side_effect = Exception("DynamoDB scan failure")

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        with pytest.raises(Exception, match="DynamoDB scan failure"):
            service.list_sessions()


def test_get_session_timeline():
    mock_table = MagicMock()
    mock_table.query.return_value = {
        "Items": [
            {"eventType": EVENT_SESSION_START, "timestamp": "2026-01-01T10:00:00Z"},
            {"eventType": EVENT_PAGE_VIEW, "timestamp": "2026-01-01T10:01:00Z"},
            {"eventType": EVENT_SESSION_END, "timestamp": "2026-01-01T10:05:00Z"},
        ],
        "LastEvaluatedKey": None,
    }

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        items, next_key = service.get_session_timeline(
            session_id="session-123",
            limit=50,
            next_key={"pk": "start"},
        )

        assert len(items) == 3
        assert next_key is None
        kwargs = mock_table.query.call_args[1]
        assert kwargs["ScanIndexForward"] is True
        assert kwargs["ConsistentRead"] is True
        assert kwargs["Limit"] == 50
        assert kwargs["ExclusiveStartKey"] == {"pk": "start"}


def test_get_session_timeline_handles_exception():
    mock_table = MagicMock()
    mock_table.query.side_effect = Exception("Query error")

    with patch("boto3.resource") as mock_boto:
        mock_boto.return_value.Table.return_value = mock_table
        service = ImpersonationAuditService()
        service.table = mock_table

        with pytest.raises(Exception, match="Query error"):
            service.get_session_timeline(session_id="err-sess")


@patch("boto3.resource")
def test_session_listing_queries_newest_starts_and_preserves_caller_scope(mock_boto):
    table = mock_boto.return_value.Table.return_value
    table.query.return_value = {"Items": []}
    service = ImpersonationAuditService()

    service.list_sessions(
        session_starts_only=True, cae_email=" CAE@MIPS.COM ",
        customer_email_search="@acme.com", limit=20,
    )

    table.scan.assert_not_called()
    kwargs = table.query.call_args.kwargs
    assert kwargs["IndexName"] == "event-type-index"
    assert kwargs["KeyConditionExpression"].get_expression()["values"][1] == EVENT_SESSION_START
    assert kwargs["ScanIndexForward"] is False
    assert kwargs["Limit"] == 20
    assert kwargs["ExpressionAttributeValues"][":cae"] == "cae@mips.com"
    assert "#cae = :cae" in kwargs["FilterExpression"]
    assert "contains(#customer_search, :customer_search)" in kwargs["FilterExpression"]


@patch("boto3.resource")
def test_session_summaries_fill_pages_and_read_complete_timelines(mock_boto):
    service = ImpersonationAuditService()
    starts = [
        {"sessionId": "new", "eventType": EVENT_SESSION_START, "timestamp": "2026-12-01T10:00:00Z"},
        {"sessionId": "old", "eventType": EVENT_SESSION_START, "timestamp": "2026-11-30T10:00:00Z"},
    ]
    service.list_sessions = MagicMock(side_effect=[
        ([], {"pk": "filtered"}),
        ([starts[0]], {"pk": "more-starts"}),
        ([starts[1]], {"pk": "next-page"}),
    ])
    service.get_session_timeline = MagicMock(side_effect=[
        ([starts[0], {"eventType": EVENT_PAGE_VIEW}], {"pk": "more-events"}),
        ([
            {"eventType": EVENT_ACCESS_DENIED, "urlPath": "/api/admin/context"},
            {"eventType": EVENT_WRITE_BLOCKED},
            {"eventType": EVENT_SESSION_END, "timestamp": "2026-12-01T10:05:00Z"},
        ], None),
        ([starts[1]], None),
    ])

    items, cursor = service.list_session_summaries(limit=2, cae_email="cae@mips.com")

    assert [item["sessionId"] for item in items] == ["new", "old"]
    assert cursor == {"pk": "next-page"}
    assert items[0]["summary"] == {
        "endedAt": "2026-12-01T10:05:00Z", "pageCount": 1, "blockedCount": 1,
    }
    assert items[1]["summary"]["endedAt"] is None
    assert service.list_sessions.call_args.kwargs["limit"] == 1
    assert service.list_sessions.call_args.kwargs["session_starts_only"] is True
    assert service.get_session_timeline.call_args_list[1].kwargs["next_key"] == {"pk": "more-events"}


def test_get_impersonation_audit_service_singleton():
    with patch("boto3.resource"):
        svc1 = get_impersonation_audit_service()
        svc2 = get_impersonation_audit_service()
        assert svc1 is svc2
