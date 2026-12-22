"""
Tests for the "What's New" feed: dedupe, per-user isolation, visibility rules,
read/unread state, pagination, ticket mapping, graceful failure and routes.
"""

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

from application import app
from config.constants import RESTRICTED_ORG_AGENT_GROUP
from features.notifications.services import notification_service
from features.notifications.services.notification_repo import NotificationRepo
from features.notifications.services.ticket_publisher import (
    CATEGORY_APPROVED,
    CATEGORY_COMMENT,
    CATEGORY_MENTION,
    CATEGORY_REJECTED,
    CATEGORY_SENT_BACK,
    build_ticket_notification,
    publish_ticket_activity_notifications,
)
from utils.session import create_session_token


# --------------------------------------------------------------------------
# In-memory stand-in for the DynamoDB table (only what NotificationRepo uses)
# --------------------------------------------------------------------------

def _conditional_failure():
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "Op")


def _matches(condition, item) -> bool:
    expr = condition.get_expression()
    operator = expr["operator"]
    values = expr["values"]
    if operator == "AND":
        return _matches(values[0], item) and _matches(values[1], item)
    name = values[0].name
    if operator == "=":
        return item.get(name) == values[1]
    if operator == "begins_with":
        return str(item.get(name, "")).startswith(values[1])
    if operator == "attribute_not_exists":
        return name not in item
    raise NotImplementedError(operator)


KEY_SCHEMA = {"pk", "sk"}  # matches the provisioned staging/production tables


def _schema_mismatch():
    return ClientError(
        {"Error": {"Code": "ValidationException", "Message": "The provided key element does not match the schema"}},
        "Op",
    )


def _key_names(condition):
    expr = condition.get_expression()
    if expr["operator"] == "AND":
        return _key_names(expr["values"][0]) | _key_names(expr["values"][1])
    return {expr["values"][0].name}


class FakeTable:
    """Enforces the real key schema: any other key attribute raises ValidationException."""

    def __init__(self):
        self.items = {}

    def put_item(self, Item, ConditionExpression=None):
        if not KEY_SCHEMA <= set(Item):
            raise _schema_mismatch()
        key = (Item["pk"], Item["sk"])
        if ConditionExpression == "attribute_not_exists(sk)" and key in self.items:
            raise _conditional_failure()
        self.items[key] = dict(Item)

    def get_item(self, Key, ConsistentRead=False):
        if set(Key) != KEY_SCHEMA:
            raise _schema_mismatch()
        item = self.items.get((Key["pk"], Key["sk"]))
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, UpdateExpression, ConditionExpression, ExpressionAttributeValues):
        if set(Key) != KEY_SCHEMA:
            raise _schema_mismatch()
        item = self.items.get((Key["pk"], Key["sk"]))
        if UpdateExpression != "SET read_at = :read_at":
            raise NotImplementedError(UpdateExpression)
        if item is None or "read_at" in item:
            raise _conditional_failure()
        item["read_at"] = ExpressionAttributeValues[":read_at"]

    def query(self, KeyConditionExpression, ScanIndexForward=True, Limit=None,
              ExclusiveStartKey=None, FilterExpression=None, ProjectionExpression=None):
        if not _key_names(KeyConditionExpression) <= KEY_SCHEMA or "pk" not in _key_names(KeyConditionExpression):
            raise _schema_mismatch()
        if ExclusiveStartKey and set(ExclusiveStartKey) != KEY_SCHEMA:
            raise _schema_mismatch()
        rows = sorted(
            (dict(i) for i in self.items.values() if _matches(KeyConditionExpression, i)),
            key=lambda i: i["sk"],
            reverse=not ScanIndexForward,
        )
        if ExclusiveStartKey:
            sks = [r["sk"] for r in rows]
            rows = rows[sks.index(ExclusiveStartKey["sk"]) + 1:]
        page = rows[:Limit] if Limit else rows
        response = {"Items": [r for r in page if FilterExpression is None or _matches(FilterExpression, r)]}
        if Limit and len(rows) > Limit:
            response["LastEvaluatedKey"] = {"pk": page[-1]["pk"], "sk": page[-1]["sk"]}
        return response


@pytest.fixture
def table():
    fake = FakeTable()
    repo = NotificationRepo(table=fake)
    with patch("features.notifications.services.notification_service.get_notification_repo", return_value=repo):
        yield fake


CUSTOMER_A = {"email": "alice@customer-a.com", "accountType": "customer", "groups": []}
CUSTOMER_B = {"email": "bob@customer-b.com", "accountType": "customer", "groups": []}
AGENT = {"email": "agent@mips.com", "accountType": "atlassian", "groups": []}
RESTRICTED_AGENT = {**AGENT, "groups": [RESTRICTED_ORG_AGENT_GROUP]}


def _notification(n=1, **overrides):
    return {
        "source": "tickets",
        "category": "ticket_status",
        "title": f"UN-{n} moved to Done",
        "message": "Status: Done",
        "url": f"/tickets/UN-{n}",
        "resource_type": "ticket",
        "resource_id": f"UN-{n}",
        "created_at": f"2026-12-0{n}T10:00:00+00:00",
        "dedupe_key": f"activity-{n}",
        **overrides,
    }


# ------------------------------------------------------------------- service

@pytest.mark.asyncio
async def test_publish_deduplicates_same_event_per_user(table):
    assert await notification_service.publish_notification(["Alice@Customer-A.com", "alice@customer-a.com"], _notification()) == 1
    assert await notification_service.publish_notification(["alice@customer-a.com"], _notification()) == 0

    feed = await notification_service.list_feed(CUSTOMER_A)
    assert len(feed["items"]) == 1
    assert feed["unreadCount"] == 1


@pytest.mark.asyncio
async def test_publish_rejects_absolute_or_protocol_relative_urls(table):
    for url in ("https://evil.example.com", "//evil.example.com"):
        with pytest.raises(ValueError):
            await notification_service.publish_notification([CUSTOMER_A["email"]], _notification(url=url))


@pytest.mark.asyncio
async def test_users_cannot_read_or_mark_other_users_notifications(table):
    await notification_service.publish_notification([CUSTOMER_A["email"]], _notification())
    feed_a = await notification_service.list_feed(CUSTOMER_A)
    foreign_id = feed_a["items"][0]["id"]

    feed_b = await notification_service.list_feed(CUSTOMER_B)
    assert feed_b["items"] == [] and feed_b["unreadCount"] == 0

    assert await notification_service.mark_read(CUSTOMER_B, [foreign_id]) == 0
    assert (await notification_service.list_feed(CUSTOMER_A))["items"][0]["read"] is False


@pytest.mark.asyncio
async def test_internal_and_restricted_items_hidden_from_items_and_counts(table):
    recipients = [CUSTOMER_A["email"], AGENT["email"], RESTRICTED_AGENT["email"]]
    await notification_service.publish_notification(recipients, _notification(1))
    await notification_service.publish_notification(recipients, _notification(2, visibility="internal"))
    await notification_service.publish_notification(recipients, _notification(3, restricted=True))

    # Customers never see internal items but keep their own restricted_org tickets
    customer_feed = await notification_service.list_feed(CUSTOMER_A)
    assert [i["resourceId"] for i in customer_feed["items"]] == ["UN-3", "UN-1"]
    assert customer_feed["unreadCount"] == 2

    # Agents outside the restricted-org group never see restricted tickets
    agent_feed = await notification_service.list_feed(AGENT)
    assert [i["resourceId"] for i in agent_feed["items"]] == ["UN-2", "UN-1"]
    assert agent_feed["unreadCount"] == 2

    restricted_feed = await notification_service.list_feed(RESTRICTED_AGENT)
    assert [i["resourceId"] for i in restricted_feed["items"]] == ["UN-3", "UN-2", "UN-1"]
    assert restricted_feed["unreadCount"] == 3


@pytest.mark.asyncio
async def test_read_state_and_impersonation_is_read_only(table):
    for n in (1, 2, 3):
        await notification_service.publish_notification([CUSTOMER_A["email"]], _notification(n))
    ids = [i["id"] for i in (await notification_service.list_feed(CUSTOMER_A))["items"]]

    assert await notification_service.mark_read({**CUSTOMER_A, "isImpersonating": True}, ids) == 0
    assert await notification_service.mark_all_read({**CUSTOMER_A, "isImpersonating": True}) == 0

    assert await notification_service.mark_read(CUSTOMER_A, [ids[0], "not-a-notification-id"]) == 1
    assert await notification_service.mark_read(CUSTOMER_A, [ids[0]]) == 0
    feed = await notification_service.list_feed(CUSTOMER_A)
    assert [i["read"] for i in feed["items"]] == [True, False, False]
    assert feed["unreadCount"] == 2

    unread_only = await notification_service.list_feed(CUSTOMER_A, unread_only=True)
    assert len(unread_only["items"]) == 2

    assert await notification_service.mark_all_read(CUSTOMER_A) == 2
    assert (await notification_service.list_feed(CUSTOMER_A))["unreadCount"] == 0


@pytest.mark.asyncio
async def test_pagination_skips_hidden_items_without_duplicates(table):
    for n in range(1, 6):
        visibility = "internal" if n == 4 else "all"
        await notification_service.publish_notification([CUSTOMER_A["email"]], _notification(n, visibility=visibility))

    first = await notification_service.list_feed(CUSTOMER_A, limit=2)
    second = await notification_service.list_feed(CUSTOMER_A, limit=2, cursor=first["nextCursor"])

    assert [i["resourceId"] for i in first["items"]] == ["UN-5", "UN-3"]
    assert [i["resourceId"] for i in second["items"]] == ["UN-2", "UN-1"]
    assert second["nextCursor"] is None

    with pytest.raises(notification_service.InvalidCursorError):
        await notification_service.list_feed(CUSTOMER_A, cursor="bm90LWpzb24")


@pytest.mark.asyncio
async def test_record_visit_marks_items_new_since_previous_visit(table):
    assert await notification_service.record_visit(CUSTOMER_A) is None

    # Simulate the earlier visit ending long ago so the next call starts a new visit
    table.items[(CUSTOMER_A["email"], "STATE#visit")]["last_visit_at"] = "2026-12-02T00:00:00+00:00"
    previous = await notification_service.record_visit(CUSTOMER_A)
    assert previous == "2026-12-02T00:00:00+00:00"

    await notification_service.publish_notification([CUSTOMER_A["email"]], _notification(1))
    await notification_service.publish_notification([CUSTOMER_A["email"]], _notification(3))
    items = (await notification_service.list_feed(CUSTOMER_A))["items"]
    assert {i["resourceId"]: i["isNew"] for i in items} == {"UN-3": True, "UN-1": False}

    # Reload within the same visit keeps the same "previous visit"
    assert await notification_service.record_visit(CUSTOMER_A) == previous


# ------------------------------------------------------------ ticket mapping

@pytest.mark.parametrize(
    "to_status, category",
    [
        ("Approved", CATEGORY_APPROVED),
        ("Online-Training Approved", CATEGORY_APPROVED),
        ("Declined", CATEGORY_REJECTED),
        ("Sent back to requestor for rework", CATEGORY_SENT_BACK),
        ("In Progress", "ticket_status"),
    ],
)
def test_status_changes_are_classified(to_status, category):
    result = build_ticket_notification(
        action="TRANSITION_ISSUE",
        metadata=[{"field": "status", "from": "Open", "to": to_status}],
        jira_ticket={"summary": "Eval for X", "evalLicenseProduct": "X"},
        ticket_key="UN-7",
        actor_name="Agent",
    )
    assert result["category"] == category


def test_non_meaningful_changes_are_ignored():
    for metadata in (
        [{"field": "description", "summary": "Description changed"}],
        [{"field": "Watchers", "to": "x"}],
        [{"field": "file", "is_gtc": True, "filename": "secret.pdf"}],
    ):
        assert build_ticket_notification(
            action="UPDATE_TICKET", metadata=metadata, jira_ticket={}, ticket_key="UN-1", actor_name="A"
        ) is None


def test_internal_comment_is_internal_only():
    result = build_ticket_notification(
        action="COMMENT_TICKET",
        metadata=[{"field": "comment", "public": False, "summary": "<p>internal &amp; private</p>"}],
        jira_ticket={},
        ticket_key="UN-1",
        actor_name="Agent",
    )
    assert result["category"] == CATEGORY_COMMENT
    assert result["visibility"] == "internal"
    assert result["message"] == "internal & private"


@pytest.mark.asyncio
async def test_ticket_activity_skips_actor_and_gives_mentions_one_item(table):
    item = {
        "activity_id": "act-1",
        "timestamp": "2026-12-05T10:00:00+00:00",
        "username": "Agent Smith",
        "action": "COMMENT_TICKET",
        "metadata": [{"field": "comment", "public": True, "summary": "<p>Fixed</p>"}],
    }
    created = await publish_ticket_activity_notifications(
        item=item,
        jira_ticket={"summary": "Crash", "labels": []},
        ticket_key="UN-9",
        recipients=["alice@customer-a.com", "agent@mips.com", "watcher@customer-a.com"],
        mention_emails=["watcher@customer-a.com"],
        actor_email="agent@mips.com",
    )
    assert created == 2
    assert ("agent@mips.com", "N#2026-12-05T10:00:00+00:00#act-1") not in table.items
    assert all(pk == pk.lower() for pk, _sk in table.items)

    alice = (await notification_service.list_feed(CUSTOMER_A))["items"]
    watcher = (await notification_service.list_feed({**CUSTOMER_A, "email": "watcher@customer-a.com"}))["items"]
    assert alice[0]["category"] == CATEGORY_COMMENT and alice[0]["url"] == "/tickets/UN-9"
    assert [i["category"] for i in watcher] == [CATEGORY_MENTION]

    # Re-processing the same activity creates nothing new
    assert await publish_ticket_activity_notifications(
        item=item, jira_ticket={"summary": "Crash"}, ticket_key="UN-9",
        recipients=["alice@customer-a.com"], mention_emails=[], actor_email="agent@mips.com",
    ) == 0


@pytest.mark.asyncio
async def test_activity_logger_publishes_to_email_recipients():
    from services.activity_logger import ActivityLogger

    with patch("services.activity_logger.boto3.resource"):
        activity_logger = ActivityLogger()
    jira = MagicMock()
    jira.get_ticket_full_details = AsyncMock(return_value={"key": "UN-3", "summary": "S", "attachments": []})
    jira.get_user_organizations = AsyncMock(return_value={"values": []})

    with patch("services.activity_logger.get_jira_client", return_value=jira), \
         patch("services.activity_logger.DynamoDbService"), \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock), \
         patch("services.activity_logger.publish_ticket_activity_notifications", new_callable=AsyncMock) as publish, \
         patch.object(activity_logger, "extract_user_emails", new_callable=AsyncMock,
                      return_value=(["reporter@customer.com"], ["assignee@mips.com"], ["watcher@customer.com"], [], [], [], [])):
        await activity_logger.send_email_notification(
            ticket_id="UN-3",
            item={"activity_id": "a1", "timestamp": "2026-12-05T10:00:00+00:00", "username": "Agent",
                  "action": "TRANSITION_ISSUE", "metadata": [{"field": "status", "from": "Open", "to": "Done"}]},
            session_data={"email": "assignee@mips.com", "accountType": "atlassian", "accountId": "acc"},
        )

    kwargs = publish.await_args.kwargs
    assert kwargs["item"]["activity_id"] == "a1"
    assert kwargs["ticket_key"] == "UN-3"
    assert kwargs["actor_email"] == "assignee@mips.com"
    assert "reporter@customer.com" in kwargs["recipients"] and "watcher@customer.com" in kwargs["recipients"]


# --------------------------------------------------------- graceful failure

def test_describe_error_never_includes_aws_messages():
    error = ClientError(
        {"Error": {"Code": "AccessDeniedException",
                   "Message": "User: arn:aws:sts::123456789012:assumed-role/aws-elasticbeanstalk-ec2-role/i-0abc "
                              "is not authorized to perform: dynamodb:UpdateItem"}},
        "UpdateItem",
    )
    assert notification_service.describe_error(error) == "ClientError(AccessDeniedException)"


@pytest.mark.asyncio
async def test_publish_stops_after_first_misconfiguration_error():
    repo = _failing_repo()
    with patch("features.notifications.services.notification_service.get_notification_repo", return_value=repo):
        created = await notification_service.publish_notification(
            ["a@customer.com", "b@customer.com", "c@customer.com"], _notification()
        )
    assert created == 0
    assert repo.put_notification.call_count == 1


@pytest.mark.asyncio
async def test_items_are_keyed_by_lowercased_session_email(table):
    await notification_service.publish_notification(["Alice@Customer-A.com"], _notification())
    [(pk, sk)] = table.items.keys()
    stored = table.items[(pk, sk)]
    assert pk == "alice@customer-a.com" and sk.startswith("N#")
    assert stored["pk"] == "alice@customer-a.com" and "user_email" not in stored


def _failing_repo():
    repo = MagicMock()
    repo.put_notification.side_effect = ClientError({"Error": {"Code": "ResourceNotFoundException"}}, "PutItem")
    return repo


@pytest.mark.asyncio
async def test_publisher_swallows_store_failures():
    with patch("features.notifications.services.notification_service.get_notification_repo", return_value=_failing_repo()):
        assert await publish_ticket_activity_notifications(
            item={"activity_id": "a1", "timestamp": "2026-12-05T10:00:00+00:00", "username": "Agent",
                  "action": "TRANSITION_ISSUE", "metadata": [{"field": "status", "to": "Done"}]},
            jira_ticket={"summary": "S"},
            ticket_key="UN-3",
            recipients=["alice@customer-a.com"],
            mention_emails=[],
            actor_email="agent@mips.com",
        ) == 0


@pytest.mark.asyncio
async def test_feed_failure_does_not_block_ticket_email():
    from features.notifications.services import ticket_publisher
    from services.activity_logger import ActivityLogger

    with patch("services.activity_logger.boto3.resource"):
        activity_logger = ActivityLogger()
    jira = MagicMock()
    jira.get_ticket_full_details = AsyncMock(return_value={"key": "UN-3", "summary": "S", "attachments": []})
    jira.get_user_organizations = AsyncMock(return_value={"values": []})

    with patch("services.activity_logger.get_jira_client", return_value=jira), \
         patch("services.activity_logger.DynamoDbService"), \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as notify, \
         patch("services.activity_logger.publish_ticket_activity_notifications",
               ticket_publisher.publish_ticket_activity_notifications), \
         patch("features.notifications.services.notification_service.get_notification_repo", return_value=_failing_repo()), \
         patch.object(activity_logger, "extract_user_emails", new_callable=AsyncMock,
                      return_value=(["reporter@customer.com"], ["assignee@mips.com"], [], [], [], [], [])):
        await activity_logger.send_email_notification(
            ticket_id="UN-3",
            item={"activity_id": "a1", "timestamp": "2026-12-05T10:00:00+00:00", "username": "Agent",
                  "action": "TRANSITION_ISSUE", "metadata": [{"field": "status", "from": "Open", "to": "Done"}]},
            session_data={"email": "assignee@mips.com", "accountType": "atlassian", "accountId": "acc"},
        )
        await asyncio.sleep(0)

    notify.assert_called_once()
    assert notify.call_args.args[0] == ["reporter@customer.com"]


# -------------------------------------------------------------------- routes

def _cookie(email="alice@customer-a.com", account_type="customer"):
    return {"user_session": create_session_token(email=email, groups=[], account_type=account_type)}


def test_routes_require_session():
    client = TestClient(app)
    assert client.get("/api/notifications").status_code == 401
    assert client.post("/api/notifications/read-all").status_code == 401


def test_list_route_uses_session_identity_and_validates_input():
    client = TestClient(app, cookies=_cookie())
    feed = {"items": [], "nextCursor": None, "unreadCount": 0, "previousVisitAt": None}
    with patch("features.notifications.routes.list_feed", new_callable=AsyncMock, return_value=feed) as list_feed:
        response = client.get("/api/notifications", params={"limit": 5, "email": "bob@customer-b.com"})
        assert response.status_code == 200
        assert response.json()["available"] is True
        assert list_feed.await_args.args[0]["email"] == "alice@customer-a.com"

        assert client.get("/api/notifications", params={"source": "secrets"}).status_code == 400
        assert client.get("/api/notifications", params={"limit": 500}).status_code == 422


MISCONFIGURED_CODES = ["ResourceNotFoundException", "AccessDeniedException", "ValidationException"]


@pytest.mark.parametrize("code", MISCONFIGURED_CODES)
def test_list_and_visit_degrade_when_store_misconfigured(code):
    client = TestClient(app, cookies=_cookie())
    error = ClientError({"Error": {"Code": code, "Message": "arn:aws:iam::123456789012:role/secret-role"}}, "Query")
    with patch("features.notifications.routes.list_feed", new_callable=AsyncMock, side_effect=error), \
         patch("features.notifications.routes.record_visit", new_callable=AsyncMock, side_effect=error):
        response = client.get("/api/notifications")
        visit = client.post("/api/notifications/visit")
    assert response.status_code == 200
    assert response.json() == {
        "items": [], "nextCursor": None, "unreadCount": 0, "previousVisitAt": None, "available": False,
    }
    assert visit.status_code == 200 and visit.json() == {"previousVisitAt": None}


@pytest.mark.parametrize("code", MISCONFIGURED_CODES)
def test_mark_read_reports_failure_so_ui_can_roll_back(code):
    client = TestClient(app, cookies=_cookie())
    error = ClientError({"Error": {"Code": code}}, "UpdateItem")
    with patch("features.notifications.routes.mark_read", new_callable=AsyncMock, side_effect=error), \
         patch("features.notifications.routes.mark_all_read", new_callable=AsyncMock, side_effect=error):
        assert client.post("/api/notifications/read", json={"ids": ["N#x#y"]}).status_code == 503
        assert client.post("/api/notifications/read-all").status_code == 503


def test_unexpected_list_errors_still_fail():
    client = TestClient(app, cookies=_cookie())
    error = ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}}, "Query")
    with patch("features.notifications.routes.list_feed", new_callable=AsyncMock, side_effect=error):
        assert client.get("/api/notifications").status_code == 500


def test_mark_read_route_validates_body():
    client = TestClient(app, cookies=_cookie())
    with patch("features.notifications.routes.mark_read", new_callable=AsyncMock, return_value=1) as mark:
        assert client.post("/api/notifications/read", json={"ids": ["N#x#y"]}).json() == {"updated": 1}
        assert mark.await_args.args[0]["email"] == "alice@customer-a.com"
    assert client.post("/api/notifications/read", json={"ids": []}).status_code == 422
    assert client.post("/api/notifications/read", json={"ids": ["x"] * 101}).status_code == 422


def test_visit_route_records_session_user_and_degrades_when_table_missing():
    client = TestClient(app, cookies=_cookie())
    assert TestClient(app).post("/api/notifications/visit").status_code == 401

    with patch("features.notifications.routes.record_visit", new_callable=AsyncMock,
               return_value="2026-12-01T09:00:00+00:00") as record:
        assert client.post("/api/notifications/visit").json() == {"previousVisitAt": "2026-12-01T09:00:00+00:00"}
        assert record.await_args.args[0]["email"] == "alice@customer-a.com"

    missing = ClientError({"Error": {"Code": "ResourceNotFoundException"}}, "GetItem")
    with patch("features.notifications.routes.record_visit", new_callable=AsyncMock, side_effect=missing):
        assert client.post("/api/notifications/visit").json() == {"previousVisitAt": None}

    assert client.post("/api/notifications/sync").status_code in (404, 405)
