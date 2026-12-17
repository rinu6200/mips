import pytest
from unittest.mock import MagicMock, AsyncMock, patch
from services.activity_logger import ActivityLogger

@pytest.fixture
def mock_logger():
    with patch("services.activity_logger.boto3.resource") as mock_boto:
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table
        logger_inst = ActivityLogger()
        logger_inst.table = mock_table
        yield logger_inst, mock_table


# ============================================================================
# determine_activity_title Unit Tests
# ============================================================================

def test_determine_activity_title_direct_actions(mock_logger):
    logger_inst, _ = mock_logger
    assert logger_inst.determine_activity_title("CREATED_TICKET", []) == "Ticket Created"
    assert logger_inst.determine_activity_title("EVAL_REQUEST_CREATED", []) == "Ticket Created"
    assert logger_inst.determine_activity_title("FILE_UPLOAD", []) == "Attachment Uploaded"
    assert logger_inst.determine_activity_title("GTC_FILE_UPLOAD", []) == "GTC Attachment Uploaded"
    assert logger_inst.determine_activity_title("GTC_FILE_VIEW", []) == "GTC Attachment Viewed"
    assert logger_inst.determine_activity_title("GTC_FILE_DOWNLOAD", []) == "GTC Attachment Downloaded"
    assert logger_inst.determine_activity_title("GTC_ATTACHMENTS_DOWNLOADED_ALL", []) == "GTC Attachment Downloaded"
    assert logger_inst.determine_activity_title("GTC_FILE_DELETE", []) == "GTC Attachment Deleted"
    assert logger_inst.determine_activity_title("FILE_DELETE", []) == "Attachment Deleted"
    assert logger_inst.determine_activity_title("TRANSITION_ISSUE", []) == "Status Changed"


def test_determine_activity_title_comments(mock_logger):
    logger_inst, _ = mock_logger
    # Public comment added
    assert logger_inst.determine_activity_title("ADD_COMMENT", [{"field": "comment", "public": True}]) == "Comment Added"
    # Internal comment added
    assert logger_inst.determine_activity_title("ADD_COMMENT", [{"field": "comment", "public": False}]) == "Internal Comment Added"
    # Public comment updated
    assert logger_inst.determine_activity_title("COMMENT_EDIT", [{"field": "comment", "public": True}]) == "Comment Updated"
    # Internal comment updated
    assert logger_inst.determine_activity_title("COMMENT_EDIT", [{"field": "comment", "public": False}]) == "Internal Comment Updated"


def test_determine_activity_title_fields(mock_logger):
    logger_inst, _ = mock_logger
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "status"}]) == "Status Changed"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "priority"}]) == "Priority Changed"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "assignee"}]) == "Assignee Changed"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "Watchers"}]) == "Watchers Updated"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "description"}]) == "Description Updated"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "summary"}]) == "Summary Updated"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "custom_field"}]) == "Custom Field Updated"
    # Multiple fields
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "status"}, {"field": "priority"}]) == "Status & Activity Updated"
    assert logger_inst.determine_activity_title("UPDATE", [{"field": "assignee"}, {"field": "priority"}]) == "Ticket Updated"
    # Empty
    assert logger_inst.determine_activity_title("OTHER", []) == "Activity Updated"


# ============================================================================
# get_by_ticket and _row_to_dict Unit Tests
# ============================================================================

def test_get_by_ticket(mock_logger):
    logger_inst, mock_table = mock_logger
    mock_table.query.return_value = {
        "Items": [
            {
                "ticket_id": "T-100",
                "timestamp": "2026-11-04T12:00:00Z",
                "action": "FILE_UPLOAD",
                "email": "user@mips.com",
                "metadata": [{"field": "file", "filename": "test.txt"}],
            }
        ]
    }
    items = logger_inst.get_by_ticket("T-100")
    assert len(items) == 1
    assert items[0]["ticket_id"] == "T-100"
    assert items[0]["action"] == "FILE_UPLOAD"


def test_row_to_dict(mock_logger):
    logger_inst, _ = mock_logger
    raw = {
        "ticket_id": "T-100",
        "timestamp": "2026-11-04T12:00:00Z",
        "action": "COMMENT_TICKET",
        "metadata": [{"field": "comment", "summary": "Added comment"}],
    }
    converted = logger_inst._row_to_dict(raw)
    assert converted["ticket_id"] == "T-100"


def test_close(mock_logger):
    logger_inst, _ = mock_logger
    logger_inst.close()  # Should execute cleanly without error


# ============================================================================
# extract_user_emails Unit Tests
# ============================================================================

@pytest.mark.asyncio
async def test_extract_user_emails_empty(mock_logger):
    logger_inst, _ = mock_logger
    res = await logger_inst.extract_user_emails(None, [], [], None)
    assert res == ([], [], [], [], [], [], [])


@pytest.mark.asyncio
async def test_extract_user_emails_populated(mock_logger):
    logger_inst, _ = mock_logger

    jira_ticket = {
        "reporterAccountId": "acc-rep-1",
        "assigneeAccountId": "acc-ass-1",
        "watchers": [{"accountId": "acc-watch-1", "emailAddress": "watcher@mips.com"}],
    }

    metadata = [
        {"field": "Watchers", "to": "new_watcher@mips.com", "start_vl": "acc-watch-1"},
        {"field": "comment", "mentions": ["acc-1"]},
    ]

    internal_cc = [{"accountId": "acc-int-1"}]
    email_list = "external@client.com, extra@client.com"

    with patch.object(logger_inst, "get_user_by_account_id") as mock_get_user, \
         patch("services.activity_logger.get_jira_client") as mock_jira_getter:
        
        users_by_id = {
            "acc-rep-1": {"email": "reporter@mips.com", "displayName": "Reporter"},
            "acc-ass-1": {"email": "assignee@mips.com", "displayName": "Assignee"},
            "acc-watch-1": {"email": "watcher@mips.com", "displayName": "Watcher"},
            "acc-int-1": {"email": "internal_cc@mips.com", "displayName": "Int CC"},
            "acc-1": {"email": "mentioned@mips.com", "displayName": "Mentioned"},
        }
        mock_get_user.side_effect = lambda acc_id: users_by_id.get(acc_id)
        
        mock_jira = MagicMock()
        mock_jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "jira_user@mips.com"})
        mock_jira_getter.return_value = mock_jira

        reporter, assignee, watchers, updated_watchers, mentions, internal_ccs, email_recips = await logger_inst.extract_user_emails(
            jira_ticket, metadata, internal_cc, email_list
        )

        assert "reporter@mips.com" in reporter
        assert "assignee@mips.com" in assignee
        assert "watcher@mips.com" in watchers
        assert "new_watcher@mips.com" in updated_watchers
        assert any(m.get("email") == "mentioned@mips.com" for m in mentions)
        assert "internal_cc@mips.com" in internal_ccs
        assert "external@client.com" in email_recips



# ============================================================================
# format_changes & send_email_notification Tests
# ============================================================================

def test_format_changes(mock_logger):
    logger_inst, _ = mock_logger

    changes = [
        {"field": "Watchers", "from_lbl": ["OldWatcher"], "to_lbl": ["NewWatcher"]},
        {"field": "Watchers", "from_lbl": ["OldWatcher"], "to_lbl": []},
        {"field": "Watchers", "from_lbl": [], "to_lbl": ["NewWatcher"]},
        {"field": "assignee", "from_lbl": "Unassigned", "to_lbl": "Alice"},
        {"field": "assignee", "from_lbl": "Bob", "to_lbl": "Charlie"},
        {"field": "status", "from_lbl": "Open", "to_lbl": "Closed"},
    ]

    formatted = logger_inst.format_changes(changes)
    assert len(formatted) == 6
    assert any("added NewWatcher, removed OldWatcher" in item["summary"] for item in formatted)
    assert any("Watchers removed: OldWatcher" in item["summary"] for item in formatted)
    assert any("Watchers added: NewWatcher" in item["summary"] for item in formatted)
    assert any("Request Assigned to 'Alice'" in item["summary"] for item in formatted)
    assert any("Request Assigned from 'Bob' to 'Charlie'" in item["summary"] for item in formatted)
    assert any("Status changed from 'Open' to 'Closed'" in item["summary"] for item in formatted)


@pytest.mark.asyncio
async def test_send_email_notification_created_ticket(mock_logger):
    logger_inst, _ = mock_logger

    jira_ticket = {
        "key": "PROJ-101",
        "summary": "Need hardware assistance",
        "productL1Id": "l1-hw",
        "productL2Id": "l2-board",
        "reporterAccountId": "acc-rep",
        "assigneeAccountId": "acc-ass",
        "watchers": [],
    }

    item = {
        "action": "CREATED_TICKET",
        "username": "Customer User",
        "email": "customer@client.com",
        "timestamp": "2026-11-04T12:00:00Z",
        "metadata": [],
    }

    session_data = {
        "email": "customer@client.com",
        "accountType": "customer",
        "accountId": "acc-rep",
        "displayName": "Customer User"
    }

    agents = [
        {
            "email": "cae@mips.com",
            "notificationPreferences": [
                {"l1Id": "l1-hw", "l2Ids": ["l2-board"]}
            ]
        }
    ]

    with patch("services.activity_logger.get_jira_client") as mock_jira_getter, \
         patch("services.activity_logger.DynamoDbService") as mock_dynamo, \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as mock_notify, \
         patch.object(logger_inst, "extract_user_emails", new_callable=AsyncMock, return_value=(["customer@client.com"], [], [], [], [], [], [])):

        mock_jira = MagicMock()
        mock_jira.get_ticket_full_details = AsyncMock(return_value=jira_ticket)
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": "customer", "accountId": "acc-rep"})
        mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"id": "1", "name": "Client Org"}]})
        mock_jira_getter.return_value = mock_jira

        mock_dynamo_inst = MagicMock()
        mock_dynamo_inst.get_all_agents = AsyncMock(return_value=agents)
        mock_dynamo.return_value = mock_dynamo_inst

        await logger_inst.send_email_notification(
            ticket_id="PROJ-101",
            item=item,
            session_data=session_data,
            internal_cc_recipients=[]
        )


@pytest.mark.asyncio
async def test_send_email_notification_public_comment(mock_logger):
    logger_inst, _ = mock_logger

    jira_ticket = {
        "key": "PROJ-101",
        "summary": "Ticket with new comment",
        "reporterAccountId": "acc-rep",
        "assigneeAccountId": "acc-ass",
        "watchers": [],
        "attachments": [],
    }

    item = {
        "action": "ADD_COMMENT",
        "username": "Agent Alice",
        "email": "alice@mips.com",
        "timestamp": "2026-11-04T12:00:00Z",
        "metadata": [
            {"field": "comment", "public": True, "comment": {"type": "doc", "content": []}}
        ],
    }

    session_data = {
        "email": "alice@mips.com",
        "accountType": "atlassian",
        "accountId": "acc-alice",
        "displayName": "Agent Alice"
    }

    with patch("services.activity_logger.get_jira_client") as mock_jira_getter, \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as mock_notify, \
         patch.object(logger_inst, "extract_user_emails", new_callable=AsyncMock, return_value=(["reporter@client.com"], ["alice@mips.com"], [], [], [], [], [])):

        mock_jira = MagicMock()
        mock_jira.get_ticket_full_details = AsyncMock(return_value=jira_ticket)
        mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": "atlassian", "accountId": "acc-alice"})
        mock_jira.get_user_organizations = AsyncMock(return_value={"values": []})
        mock_jira_getter.return_value = mock_jira

        await logger_inst.send_email_notification(
            ticket_id="PROJ-101",
            item=item,
            session_data=session_data,
            internal_cc_recipients=[]
        )


@pytest.mark.asyncio
async def test_send_email_notification_routes_update_fields_for_agents_and_customers(mock_logger):
    import asyncio

    logger_inst, _ = mock_logger
    jira_ticket = {
        "key": "PROJ-200",
        "summary": "Routing test",
        "reporterAccountId": "reporter-1",
        "assigneeAccountId": "assignee-1",
        "watchers": [],
        "attachments": [],
        "organizations": [{"id": "org-1"}],
    }
    metadata = [
        {"field": "file", "source": "manual_upload"},
        {"field": "priority"},
        {"field": "internal_priority"},
        {"field": "Product L1"},
        {"field": "status"},
        {"field": "description"},
        {"field": "summary"},
        {"field": "assignee"},
        {"field": "Watchers"},
        {"field": "comment", "public": True},
        {"field": "comment", "public": False},
        {"field": "custom_field"},
        {"field": "Ticket"},
    ]
    item = {
        "action": "UPDATE",
        "username": "Agent User",
        "timestamp": "2026-11-04T12:00:00Z",
        "metadata": metadata,
    }
    recipient_data = (
        ["reporter@client.com"],
        ["assignee@mips.com"],
        ["watcher@mips.com"],
        ["new-watcher@mips.com"],
        [],
        ["internal@mips.com"],
        ["external@client.com"],
    )

    with patch("services.activity_logger.get_jira_client") as jira_getter, \
         patch("services.activity_logger.DynamoDbService"), \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as notify, \
         patch.object(logger_inst, "extract_user_emails", new_callable=AsyncMock, return_value=recipient_data):
        jira = MagicMock()
        jira.get_ticket_full_details = AsyncMock(return_value=jira_ticket)
        jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Client Org"}]})
        jira_getter.return_value = jira

        for account_type, email, account_id in [
            ("atlassian", "assignee@mips.com", "assignee-1"),
            ("customer", "customer@client.com", "customer-1"),
        ]:
            await logger_inst.send_email_notification(
                ticket_id="PROJ-200",
                item=item,
                session_data={
                    "email": email,
                    "accountType": account_type,
                    "accountId": account_id,
                },
                internal_cc_recipients=[],
            )
            await asyncio.sleep(0)

    assert notify.await_count == 2
    agent_recipients = notify.await_args_list[0].args[0]
    customer_recipients = notify.await_args_list[1].args[0]
    assert "reporter@client.com" in agent_recipients
    assert "assignee@mips.com" in customer_recipients
    assert notify.await_args_list[0].kwargs["org_id"] == "org-1"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "old_emails,new_emails,updater_email,expected",
    [
        (["existing@example.com", "removed@example.com"],
         ["EXISTING@example.com", " new@example.com ", "NEW@example.com"],
         "agent@mips.com", ["existing@example.com", "new@example.com", "assignee@mips.com"]),
        (["existing@example.com", "removed@example.com"], ["existing@example.com"],
         "agent@mips.com", ["existing@example.com", "assignee@mips.com"]),
        (["removed@example.com"], [], "agent@mips.com", ["assignee@mips.com"]),
        (["assignee@mips.com"], ["new@example.com"],
         "agent@mips.com", ["new@example.com", "assignee@mips.com"]),
        ([], ["reporter@client.com", "assignee@mips.com"],
         "agent@mips.com", ["reporter@client.com", "assignee@mips.com"]),
        (["existing@example.com"], ["existing@example.com", "new@example.com"],
         "ASSIGNEE@MIPS.COM", ["existing@example.com", "new@example.com"]),
        (["assignee@mips.com", "removed@example.com"], ["assignee@mips.com"],
         "assignee@mips.com", []),
        ([], ["assignee@mips.com"], "assignee@mips.com", []),
    ],
)
async def test_email_list_update_recipient_routing(
    mock_logger, old_emails, new_emails, updater_email, expected
):
    import asyncio

    logger_inst, _ = mock_logger
    jira_ticket = {
        "key": "PROJ-201",
        "summary": "Email list update",
        "reporterAccountId": "reporter-1",
        "attachments": [],
        "organizations": [],
    }
    recipient_data = (
        ["reporter@client.com"],
        ["assignee@mips.com"],
        ["watcher@client.com"],
        [],
        [],
        ["internal@mips.com"],
        old_emails + new_emails,
    )

    with patch("services.activity_logger.get_jira_client") as jira_getter, \
         patch("services.activity_logger.DynamoDbService"), \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as notify, \
         patch.object(logger_inst, "extract_user_emails", new_callable=AsyncMock, return_value=recipient_data):
        jira = MagicMock()
        jira.get_ticket_full_details = AsyncMock(return_value=jira_ticket)
        jira.get_user_organizations = AsyncMock(return_value={"values": []})
        jira_getter.return_value = jira

        changes = [{
            "field": "Email List",
            "from": old_emails or None,
            "to": new_emails or None,
            "from_lbl": ", ".join(old_emails) or None,
            "to_lbl": ", ".join(new_emails) or None,
        }]
        await logger_inst.send_email_notification(
            ticket_id="PROJ-201",
            item={
                "action": "UPDATE_TICKET",
                "username": "Agent User",
                "timestamp": "2026-11-04T12:00:00Z",
                "metadata": logger_inst.format_changes(changes),
            },
            session_data={
                "email": updater_email,
                "accountType": "atlassian",
                "accountId": "agent-1",
            },
            internal_cc_recipients=[],
            email_list_recipients=["list@external.com"],
        )
        await asyncio.sleep(0)

    if expected:
        assert notify.await_count == 1
        assert notify.await_args.args[0] == expected
        assert notify.await_args.args[8] == []
        assert notify.await_args.args[9] == []
    else:
        notify.assert_not_awaited()


@pytest.mark.asyncio
async def test_send_email_notification_renders_realtime_inline_attachments(mock_logger):
    import asyncio

    logger_inst, _ = mock_logger
    comment_adf = {
        "type": "doc",
        "content": [{
            "type": "mediaSingle",
            "content": [{"type": "media", "attrs": {"id": "media-1"}}],
        }],
    }
    jira_ticket = {
        "key": "PROJ-201",
        "summary": "Inline image",
        "attachments": [],
        "organizations": [],
    }
    item = {
        "action": "ADD_COMMENT",
        "username": "Agent User",
        "timestamp": "2026-11-04T12:00:00Z",
        "metadata": [{"field": "comment", "public": True, "comment": comment_adf}],
    }

    with patch("services.activity_logger.get_jira_client") as jira_getter, \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as notify, \
         patch.object(logger_inst, "extract_user_emails", new_callable=AsyncMock, return_value=(
             ["reporter@client.com"], [], [], [], [], [], []
         )), \
         patch("services.activity_logger.convert_adf_to_html", return_value="<img src='cid:inline_img_att-1'>") as convert:
        jira = MagicMock()
        jira.get_ticket_full_details = AsyncMock(return_value=jira_ticket)
        jira._make_request = AsyncMock(return_value={"fields": {
            "attachment": [{
                "id": "att-1",
                "filename": "inline.png",
                "content": "https://jira.example/att-1",
                "size": 20,
                "mimeType": "application/octet-stream",
            }],
        }})
        jira.get_media_id_from_attachment = AsyncMock(return_value="media-1")
        jira.get_attachment_content = AsyncMock(return_value=(b"png-data", "application/octet-stream"))
        jira.get_user_organizations = AsyncMock(return_value={"values": []})
        jira_getter.return_value = jira

        await logger_inst.send_email_notification(
            ticket_id="PROJ-201",
            item=item,
            session_data={
                "email": "agent@mips.com",
                "accountType": "atlassian",
                "accountId": "agent-1",
            },
            internal_cc_recipients=[],
        )
        await asyncio.sleep(0)

    jira._make_request.assert_awaited_once()
    jira.get_attachment_content.assert_awaited_once_with("att-1")
    assert convert.call_args.args[1][0]["mediaId"] == "media-1"
    assert convert.call_args.args[2]["inline_img_att-1"][1] == "image/png"
    assert item["metadata"][0]["summary"] == "<img src='cid:inline_img_att-1'>"
    assert notify.await_count == 1


# ============================================================================
# Additional Activity Logger Utility & Title / Changes Formatter Tests
# ============================================================================

from services.activity_logger import exclude_user_email, check_is_assignee


def test_exclude_user_email_and_check_is_assignee():
    # 1. exclude_user_email
    assert exclude_user_email(["alice@mips.com", "bob@mips.com"], "alice@mips.com") == ["bob@mips.com"]
    assert exclude_user_email(["alice@mips.com"], None) == ["alice@mips.com"]
    assert exclude_user_email([], "alice@mips.com") == []

    # 2. check_is_assignee
    assert check_is_assignee("alice@mips.com", ["alice@mips.com", "bob@mips.com"]) is True
    assert check_is_assignee("charlie@mips.com", ["alice@mips.com"]) is False
    assert check_is_assignee(None, ["alice@mips.com"]) is False


def test_format_changes_watchers_and_fields(mock_logger):
    logger_inst, _ = mock_logger

    # 1. Watchers: added
    res_w_add = logger_inst.format_changes([
        {"field": "Watchers", "from_lbl": None, "to_lbl": ["Alice", "Bob"]}
    ])
    assert "Watchers added: Alice, Bob" in res_w_add[0]["summary"]

    # 2. Watchers: removed
    res_w_rem = logger_inst.format_changes([
        {"field": "Watchers", "from_lbl": ["Alice"], "to_lbl": None}
    ])
    assert "Watchers removed: Alice" in res_w_rem[0]["summary"]

    # 3. Watchers: updated
    res_w_upd = logger_inst.format_changes([
        {"field": "Watchers", "from_lbl": ["Alice"], "to_lbl": ["Bob"]}
    ])
    assert "Watchers updated: added Bob, removed Alice" in res_w_upd[0]["summary"]

    # 4. Standard field change
    res_status = logger_inst.format_changes([
        {"field": "status", "from_lbl": "Open", "to_lbl": "Resolved"}
    ])
    assert "Status changed from 'Open' to 'Resolved'" in res_status[0]["summary"]

    # 5. Assignee change
    res_ass = logger_inst.format_changes([
        {"field": "assignee", "from_lbl": "Alice", "to_lbl": "Bob"}
    ])
    assert "Request Assigned from 'Alice' to 'Bob'" in res_ass[0]["summary"]


def test_determine_activity_title_various_actions(mock_logger):
    logger_inst, _ = mock_logger

    assert logger_inst.determine_activity_title("CREATED_TICKET", None) == "Ticket Created"
    assert logger_inst.determine_activity_title("FILE_UPLOAD", None) == "Attachment Uploaded"
    assert logger_inst.determine_activity_title("GTC_FILE_UPLOAD", None) == "GTC Attachment Uploaded"
    assert logger_inst.determine_activity_title("GTC_FILE_VIEW", None) == "GTC Attachment Viewed"
    assert logger_inst.determine_activity_title("GTC_FILE_DOWNLOAD", None) == "GTC Attachment Downloaded"
    assert logger_inst.determine_activity_title("FILE_DELETE", None) == "Attachment Deleted"
    assert logger_inst.determine_activity_title("TRANSITION_ISSUE", None) == "Status Changed"

    # From metadata field list
    meta_assignee = [{"field": "assignee"}]
    assert logger_inst.determine_activity_title("UPDATE_TICKET", meta_assignee) == "Assignee Changed"

    meta_multi = [{"field": "summary"}, {"field": "description"}]
    title_multi = logger_inst.determine_activity_title("UPDATE_TICKET", meta_multi)
    assert title_multi == "Ticket Updated"


def test_logger_close(mock_logger):
    logger_inst, _ = mock_logger
    logger_inst.close()


# ============================================================================
# Additional Comprehensive Tests for services/activity_logger.py
# ============================================================================

from services.activity_logger import ActivityLogger


@pytest.mark.asyncio
async def test_activity_logger_log_method():
    logger_instance = ActivityLogger()
    mock_table = MagicMock()
    logger_instance.table = mock_table

    with patch.object(logger_instance, "send_email_notification", new_callable=AsyncMock) as mock_send_email:
        # 1. log with skip_email=True
        res = await logger_instance.log(
            ticket_id="STAR-100",
            session_data={"displayName": "Alice", "email": "alice@test.com"},
            action="UPDATE",
            metadata=[{"field": "comment", "comment": "<p>Hello</p>"}],
            skip_email=True
        )
        assert res["ticket_id"] == "STAR-100"
        assert res["username"] == "Alice"
        mock_table.put_item.assert_called_once()
        mock_send_email.assert_not_called()

        # 2. log with skip_email=False
        res2 = await logger_instance.log(
            ticket_id="STAR-100",
            session_data={"displayName": "Alice", "email": "alice@test.com"},
            action="UPDATE",
            metadata=[{"field": "summary", "from": "Old", "to": "New"}],
            skip_email=False
        )
        assert res2["ticket_id"] == "STAR-100"


@pytest.mark.asyncio
async def test_send_email_notification_field_cases():
    logger_instance = ActivityLogger()
    logger_instance.get_user_by_account_id = MagicMock(return_value={"email": "acc@test.com", "displayName": "Acc"})

    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "STAR-200",
        "summary": "Sample Ticket",
        "reporterAccountId": "acc-1",
        "assigneeAccountId": "acc-2",
        "watchers": [{"emailAddress": "watcher@test.com"}],
        "organizations": [{"name": "Acme", "id": "1"}],
    })
    mock_jira.get_user_account_type = AsyncMock(return_value={"accountType": "agent", "accountId": "acc-1"})
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Acme"}]})

    fields_to_test = [
        {"field": "file", "filename": "log.txt"},
        {"field": "priority", "from": "Low", "to": "High"},
        {"field": "internal_priority", "from": "P3", "to": "P1"},
        {"field": "Product L1", "from": "OldProd", "to": "NewProd"},
        {"field": "status", "from": "Open", "to": "In Progress"},
        {"field": "description", "from": "Old desc", "to": "New desc"},
    ]

    with patch("services.activity_logger.get_jira_client", return_value=mock_jira), \
         patch("services.activity_logger.notify_activity_change_async") as mock_notify, \
         patch("services.activity_logger.DynamoDbService", return_value=MagicMock()):

        for field_meta in fields_to_test:
            item = {
                "ticket_id": "STAR-200",
                "timestamp": "2026-11-01T00:00:00Z",
                "activity_id": "act-1",
                "username": "Agent Bob",
                "action": "FIELD_UPDATE",
                "metadata": [field_meta],
                "internal_cc_recipients": [{"accountId": "acc-1"}],
                "email_list_recipients": ["list@test.com"]
            }
            session_data = {"email": "asg@test.com", "displayName": "Assignee", "accountType": "agent", "accountId": "acc-2"}
            await logger_instance.send_email_notification(
                ticket_id="STAR-200",
                item=item,
                session_data=session_data
            )
        assert mock_notify.called


@pytest.mark.asyncio
async def test_send_email_notification_customer_routing_matrix():
    logger_instance = ActivityLogger()
    jira = MagicMock()
    jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "PROJ-300",
        "summary": "Routing test",
        "organizations": {"id": "org-1", "name": "Acme"},
        "internalCc": ["cc@mips.com"],
        "emailList": ["list@example.com"],
    })
    jira.get_user_organizations = AsyncMock(return_value={"values": []})
    email_data = (
        ["reporter@example.com"],
        ["assignee@mips.com"],
        ["watcher@example.com"],
        ["new-watcher@example.com"],
        [{"email": "mentioned@example.com", "displayName": "Mentioned"}],
        ["cc@mips.com"],
        ["list@example.com"],
    )
    metadata = [
        {"field": "file", "source": "creation_or_comment"},
        {"field": "file"},
        {"field": "priority"},
        {"field": "internal_priority"},
        {"field": "Product L2"},
        {"field": "status"},
        {"field": "description"},
        {"field": "summary"},
        {"field": "assignee"},
        {"field": "Watchers"},
        {"field": "comment", "public": False},
        {"field": "Ticket"},
        {"field": "custom_field"},
    ]
    item = {
        "action": "FIELD_UPDATE",
        "username": "Customer",
        "timestamp": "2026-11-04T12:00:00Z",
        "metadata": metadata,
        "internal_cc_recipients": None,
        "email_list_recipients": None,
    }

    with patch("services.activity_logger.get_jira_client", return_value=jira), \
         patch("services.activity_logger.DynamoDbService"), \
         patch("services.activity_logger.notify_activity_change_async", new_callable=AsyncMock) as notify, \
         patch("services.activity_logger.notify_comment_mention_async", new_callable=AsyncMock) as notify_mention, \
         patch.object(logger_instance, "extract_user_emails", new_callable=AsyncMock, return_value=email_data):
        await logger_instance.send_email_notification(
            ticket_id="PROJ-300",
            item=item,
            session_data={
                "email": "assignee@mips.com",
                "accountType": "customer",
                "accountId": "acc-1",
                "displayName": "Customer",
            },
        )

    assert notify.called
    assert notify_mention.called


@pytest.mark.asyncio
async def test_send_email_notification_without_jira_client(mock_logger):
    logger_instance, _ = mock_logger
    with patch("services.activity_logger.get_jira_client", return_value=None), \
         patch("services.activity_logger.DynamoDbService"):
        assert await logger_instance.send_email_notification(
            ticket_id="PROJ-301",
            item={"metadata": []},
            session_data={},
        ) is None
