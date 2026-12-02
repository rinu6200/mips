"""
Unit tests for services/access_permission_notifications.py
"""
import pytest
from unittest.mock import patch, MagicMock, AsyncMock
from services.access_permission_notifications import (
    fire_and_forget,
    _redirect_recipients,
    emails_enabled,
    _graph_user_email,
    get_group_member_emails,
    group_recipients,
    render_approver_email,
    render_requester_email,
    _send,
    notify_approvers,
    notify_requester,
)


@pytest.mark.asyncio
async def test_fire_and_forget():
    executed = False

    async def sample_coro():
        nonlocal executed
        executed = True

    fire_and_forget(sample_coro())
    import asyncio
    await asyncio.sleep(0.01)
    assert executed is True


def test_emails_enabled_and_redirects():
    # 1. No verified email
    with patch.dict("os.environ", {"SES_VERIFIED_EMAIL": ""}, clear=True):
        assert emails_enabled() is False

    # 2. Redirect configured
    with patch.dict("os.environ", {
        "SES_VERIFIED_EMAIL": "verified@mips.com",
        "ACCESS_PERMISSION_EMAIL_REDIRECT_TO": "test1@mips.com, test2@mips.com "
    }):
        assert emails_enabled() is True
        assert _redirect_recipients() == ["test1@mips.com", "test2@mips.com"]

    # 3. Activity email flag
    with patch.dict("os.environ", {
        "SES_VERIFIED_EMAIL": "verified@mips.com",
        "ACCESS_PERMISSION_EMAIL_REDIRECT_TO": "",
        "SES_SEND_ACTIVITY_EMAIL": "1"
    }):
        assert emails_enabled() is True


def test_graph_user_email():
    # mail
    assert _graph_user_email({"mail": "User@mips.com"}) == "user@mips.com"

    # identities
    u_ident = {"identities": [{"issuerAssignedId": "Ident@test.com"}]}
    assert _graph_user_email(u_ident) == "ident@test.com"

    # otherMails
    u_other = {"otherMails": ["other@test.com"]}
    assert _graph_user_email(u_other) == "other@test.com"

    # userPrincipalName
    u_upn = {"userPrincipalName": "upn@mips.com"}
    assert _graph_user_email(u_upn) == "upn@mips.com"

    # external UPN ignored
    u_ext = {"userPrincipalName": "user_ext#ext#@mips.com"}
    assert _graph_user_email(u_ext) == ""


@pytest.mark.asyncio
async def test_get_group_member_emails():
    # 1. Graph client is None
    with patch("services.access_permission_notifications.external_graph_client", None):
        assert await get_group_member_emails("grp-1") == []

    # 2. Success with pagination and non-200 break
    mock_graph = MagicMock()
    mock_graph.base_url = "https://graph.microsoft.com/v1.0"
    mock_graph.get_app_token = AsyncMock(return_value="token")

    resp1 = {
        "value": [{"mail": "user1@mips.com"}],
        "@odata.nextLink": "https://graph.microsoft.com/v1.0/next",
    }
    resp2 = {
        "value": [{"mail": "user2@mips.com"}],
    }

    with patch("services.access_permission_notifications.external_graph_client", mock_graph), \
         patch("httpx.AsyncClient.get", new_callable=AsyncMock, side_effect=[
             MagicMock(status_code=200, json=lambda: resp1),
             MagicMock(status_code=200, json=lambda: resp2),
         ]):
        emails = await get_group_member_emails("grp-1")
        assert len(emails) == 2
        assert "user1@mips.com" in emails
        assert "user2@mips.com" in emails


def test_group_recipients():
    pending = [
        {"currentApproverGroupId": "grp-1", "permissionKey": "jira_agent"},
        {"currentApproverGroupId": "grp-2", "permissionKey": "jira_agent"},
    ]
    members = {
        "grp-1": ["approver1@mips.com", "requester@mips.com"],
        "grp-2": ["approver1@mips.com", "approver2@mips.com"],
    }
    grouped = group_recipients(pending, members, "requester@mips.com")
    # requester must be excluded
    assert "requester@mips.com" not in grouped
    # approver1 in both groups gets deduplicated label list
    assert "approver1@mips.com" in grouped
    assert len(grouped["approver1@mips.com"]) == 1
    assert "approver2@mips.com" in grouped


def test_render_emails():
    # Approver email
    html_app = render_approver_email("Alice", "alice@mips.com", ["Jira Agent Access"])
    assert "Alice" in html_app
    assert "Jira Agent Access" in html_app

    # Requester email: approved, declined with reason, and pending
    items = [
        {"permissionKey": "jira_agent", "status": "executed"},
        {"permissionKey": "confluence", "status": "declined", "approvals": [{"decision": "declined", "reason": "Not needed"}]},
        {"permissionKey": "other", "status": "pending"},
    ]
    html_req = render_requester_email(items)
    assert "Approved" in html_req
    assert "Declined" in html_req
    assert "Not needed" in html_req


@pytest.mark.asyncio
async def test_send_and_notifications():
    # 1. _send with redirect
    with patch("services.access_permission_notifications._redirect_recipients", return_value=["test@mips.com"]), \
         patch("services.access_permission_notifications.send_email_async", new_callable=AsyncMock) as mock_send:
        await _send("real@mips.com", "Subject", "Body")
        mock_send.assert_called_once_with(["test@mips.com"], "[TEST to real@mips.com] Subject", "Body")

    # 2. notify_approvers: pending empty
    await notify_approvers([])

    # 3. notify_approvers: emails disabled
    with patch("services.access_permission_notifications.emails_enabled", return_value=False):
        await notify_approvers([{"status": "pending", "currentApproverGroupId": "grp-1"}])

    # 4. notify_approvers: success
    with patch("services.access_permission_notifications.emails_enabled", return_value=True), \
         patch("services.access_permission_notifications.get_group_member_emails", new_callable=AsyncMock, return_value=["approver@mips.com"]), \
         patch("services.access_permission_notifications._send", new_callable=AsyncMock) as mock_send_fn:
        await notify_approvers([{
            "status": "pending",
            "currentApproverGroupId": "grp-1",
            "permissionKey": "jira_agent",
            "requesterEmail": "req@mips.com",
            "requesterName": "Requester",
        }])
        mock_send_fn.assert_called_once()

    # 5. notify_requester
    with patch("services.access_permission_notifications.emails_enabled", return_value=True), \
         patch("services.access_permission_notifications._send", new_callable=AsyncMock) as mock_send_req:
        await notify_requester([{"status": "executed", "requesterEmail": "req@mips.com"}])
        mock_send_req.assert_called_once()

