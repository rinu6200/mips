"""
Unit tests for features/jira/services/approval_service.py
"""
import base64
import hashlib
import hmac
import time
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException
from features.jira.services.approval_service import build_approval_links, process_approval_action


def _make_signed_token(message: str, secret: str = "testsecret") -> str:
    sig = hmac.new(secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).digest().hex()
    payload = f"{message}|{sig}"
    return base64.urlsafe_b64encode(payload.encode("utf-8")).decode("utf-8")


@pytest.mark.asyncio
async def test_build_approval_links_success():
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "formData": {
            "Full Legal Name for Company/Institution": "Acme Corp",
            "Company/Institution Website": "https://acme.com",
            "Company/Institution Street Address": "100 Tech Blvd",
            "Company/Institution City": "Austin",
            "Company/Institution State": "TX",
            "Company/Institution Zip Code": "78701",
            "Company/Institution Country": "USA",
            "Company/Institution Phone Number": "555-1234",
            "License Start Date": "2026-12-01",
            "Comments": "Evaluation test",
            "Host ID": "00:11:22:33:44:55",
            "Operating System": "Linux",
        }
    })

    with patch("features.jira.services.approval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.approval_service.activity_logger") as mock_logger:
        mock_logger.table.query.return_value = {
            "Items": [
                {
                    "action": "EVAL_REQUEST_CREATED",
                    "username": "Requester Name",
                    "email": "req@acme.com"
                }
            ]
        }

        res = await build_approval_links("ATLPORTAL-999", "approver@mips.com")
        assert "token=" in res["approve_url"]
        assert "token=" in res["decline_url"]
        assert res["company_name"] == "Acme Corp"
        assert res["company_city"] == "Austin"
        assert res["requester_name"] == "Requester Name"
        assert res["requester_email"] == "req@acme.com"
        assert "100 Tech Blvd, Austin, TX, 78701, USA" in res["company_address"]


@pytest.mark.asyncio
async def test_build_approval_links_legacy_address_and_ddb_error():
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "formData": {
            "Company/Institution Address": "Legacy Address Line 1",
        }
    })

    with patch("features.jira.services.approval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.approval_service.activity_logger") as mock_logger:
        mock_logger.table.query.side_effect = Exception("DynamoDB down")

        res = await build_approval_links("ATLPORTAL-888", "approver@mips.com")
        assert res["company_address"] == "Legacy Address Line 1"
        assert res["requester_name"] == ""


@pytest.mark.asyncio
async def test_build_approval_links_no_jira_client():
    with patch("features.jira.services.approval_service.get_jira_client", return_value=None), \
         patch("features.jira.services.approval_service.activity_logger") as mock_logger:
        mock_logger.table.query.return_value = {"Items": []}

        res = await build_approval_links("ATLPORTAL-777", "approver@mips.com")
        assert res["company_name"] == ""


@pytest.mark.asyncio
async def test_process_approval_action_malformed_base64():
    with pytest.raises(HTTPException) as exc:
        await process_approval_action("not_base64!!!")
    assert exc.value.status_code == 400
    assert "invalid base64" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_missing_pipe():
    token = base64.urlsafe_b64encode(b"nopipehere").decode("utf-8")
    with pytest.raises(HTTPException) as exc:
        await process_approval_action(token)
    assert exc.value.status_code == 400
    assert "missing signature separator" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_invalid_signature():
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        bad_token = base64.urlsafe_b64encode(b"KEY-1:a@b.com:approve:123|badsig").decode("utf-8")

        with pytest.raises(HTTPException) as exc:
            await process_approval_action(bad_token)
        assert exc.value.status_code == 403
        assert "Invalid token signature" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_invalid_message_structure():
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        token = _make_signed_token("only:two:parts", "testsecret")

        with pytest.raises(HTTPException) as exc:
            await process_approval_action(token)
        assert exc.value.status_code == 400
        assert "invalid payload structure" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_invalid_timestamp():
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        token = _make_signed_token("KEY:email@mips.com:approve:notanumber", "testsecret")

        with pytest.raises(HTTPException) as exc:
            await process_approval_action(token)
        assert exc.value.status_code == 400
        assert "invalid timestamp" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_expired():
    old_time = int(time.time()) - (8 * 86400)
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        token = _make_signed_token(f"KEY:email@mips.com:approve:{old_time}", "testsecret")

        with pytest.raises(HTTPException) as exc:
            await process_approval_action(token)
        assert exc.value.status_code == 410
        assert "Token has expired" in exc.value.detail


@pytest.mark.asyncio
async def test_process_approval_action_approve_success():
    now_ts = int(time.time())
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        mock_settings.JSM_TRANSITION_APPROVE_ID = "51"
        mock_settings.JSM_TRANSITION_DECLINE_ID = "61"

        token = _make_signed_token(f"KEY-100:boss@mips.com:approve:{now_ts}", "testsecret")

        mock_jira = MagicMock()
        mock_jira.get_ticket_by_key = AsyncMock(return_value={"status": "Pending Approval"})
        mock_jira.get_ticket_transitions = AsyncMock(return_value={
            "success": True,
            "transitions": [{"id": "51", "to": {"name": "Approved"}}]
        })
        mock_jira.transition_issue = AsyncMock(return_value={"success": True})
        mock_jira.add_jsm_comment = AsyncMock(return_value={"success": True})

        with patch("features.jira.services.approval_service.get_jira_client", return_value=mock_jira), \
             patch("features.jira.services.approval_service.activity_logger") as mock_logger:
            mock_logger.log = AsyncMock()

            resp = await process_approval_action(token)
            assert resp.status_code == 200
            assert "Approved" in resp.body.decode("utf-8")
            mock_jira.transition_issue.assert_called_once_with("KEY-100", "51")
            mock_jira.add_jsm_comment.assert_called_once()


@pytest.mark.asyncio
async def test_process_approval_action_decline_success():
    now_ts = int(time.time())
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        mock_settings.JSM_TRANSITION_APPROVE_ID = "51"
        mock_settings.JSM_TRANSITION_DECLINE_ID = "61"

        token = _make_signed_token(f"KEY-100:boss@mips.com:decline:{now_ts}", "testsecret")

        mock_jira = MagicMock()
        mock_jira.get_ticket_by_key = AsyncMock(return_value={"status": "Pending Approval"})
        mock_jira.get_ticket_transitions = AsyncMock(return_value={
            "success": True,
            "transitions": [{"id": "61", "to": {"name": "Declined"}}]
        })
        mock_jira.transition_issue = AsyncMock(return_value={"success": True})
        mock_jira.add_jsm_comment = AsyncMock(return_value={"success": True})

        with patch("features.jira.services.approval_service.get_jira_client", return_value=mock_jira), \
             patch("features.jira.services.approval_service.activity_logger") as mock_logger:
            mock_logger.log = AsyncMock()

            resp = await process_approval_action(token)
            assert resp.status_code == 200
            assert "Declined" in resp.body.decode("utf-8")
            mock_jira.transition_issue.assert_called_once_with("KEY-100", "61")


@pytest.mark.asyncio
async def test_process_approval_action_already_processed():
    now_ts = int(time.time())
    with patch("features.jira.services.approval_service.settings") as mock_settings:
        mock_settings.APPROVAL_SECRET = "testsecret"
        mock_settings.JSM_TRANSITION_APPROVE_ID = "51"

        token = _make_signed_token(f"KEY-100:boss@mips.com:approve:{now_ts}", "testsecret")

        mock_jira = MagicMock()
        mock_jira.get_ticket_by_key = AsyncMock(return_value={"status": "Trade Compliance Approved"})
        # No 51 in available transitions
        mock_jira.get_ticket_transitions = AsyncMock(return_value={
            "success": True,
            "transitions": [{"id": "99", "name": "Other"}]
        })

        with patch("features.jira.services.approval_service.get_jira_client", return_value=mock_jira):
            resp = await process_approval_action(token)
            assert resp.status_code == 200
            assert "Already Processed" in resp.body.decode("utf-8")
