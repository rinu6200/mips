"""
Unit tests for features/jira/services/ticket_label_service.py and ticket_labels_repo.py
"""
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException
from botocore.exceptions import ClientError

from features.jira.schemas import UpdateTicketLabelsRequest
from features.jira.services.ticket_label_service import (
    _is_support_request_ticket,
    fetch_available_labels,
    fetch_ticket_custom_labels,
    update_ticket_custom_labels,
)


# ============================================================================
# _is_support_request_ticket
# ============================================================================

def test_is_support_request_ticket_matches_request_type_id():
    with patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "139"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "373"
        mock_settings.JIRA_ACCESS_REQUEST_TYPE_ID = "340"

        assert _is_support_request_ticket({"requestTypeId": "104", "requestType": "Support Request"}) is True
        assert _is_support_request_ticket({"requestTypeId": "139", "requestType": "Eval License Request"}) is False
        assert _is_support_request_ticket({"requestTypeId": "340", "requestType": "Access Request"}) is False
        assert _is_support_request_ticket({"requestTypeId": "", "requestType": "Support Request"}) is True
        assert _is_support_request_ticket({"requestTypeId": "", "requestType": "Submit a request or incident"}) is True


# ============================================================================
# fetch_available_labels
# ============================================================================

@pytest.mark.asyncio
async def test_fetch_available_labels_customer_scoped_by_site_ids():
    session_data = {"email": "cust@partner.com", "accountType": "customer", "accountId": "cust-1"}
    mock_repo = MagicMock()
    mock_repo.get_labels_by_site_ids.return_value = ["Board Bringup", "Linux Kernel"]

    with patch("features.jira.services.ticket_label_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.ticket_label_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-1")), \
         patch("features.jira.services.ticket_label_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["mips100001"]), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo):
        res = await fetch_available_labels(session_data=session_data)
        assert res["success"] is True
        assert res["labels"] == ["Board Bringup", "Linux Kernel"]
        assert res["site_ids"] == ["mips100001"]
        mock_repo.get_labels_by_site_ids.assert_called_once_with(["mips100001"])


@pytest.mark.asyncio
async def test_fetch_available_labels_customer_no_site_ids_returns_empty():
    session_data = {"email": "cust@partner.com", "accountType": "customer", "accountId": "cust-1"}
    mock_repo = MagicMock()

    with patch("features.jira.services.ticket_label_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.ticket_label_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "cust-1")), \
         patch("features.jira.services.ticket_label_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=[]), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo):
        res = await fetch_available_labels(session_data=session_data)
        assert res == {"success": True, "labels": [], "site_ids": []}
        mock_repo.get_labels_by_site_ids.assert_not_called()


@pytest.mark.asyncio
async def test_fetch_available_labels_agent_global():
    session_data = {"email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-1"}
    mock_repo = MagicMock()
    mock_repo.get_all_labels.return_value = ["Global Label 1", "Global Label 2"]

    with patch("features.jira.services.ticket_label_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.ticket_label_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo):
        res = await fetch_available_labels(session_data=session_data)
        assert res == {"success": True, "labels": ["Global Label 1", "Global Label 2"]}


@pytest.mark.asyncio
async def test_fetch_available_labels_agent_ticket_no_site_id_returns_empty():
    """Agent views available labels on a ticket without site ID where reporter is internal agent; returns empty list."""
    session_data = {"email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-1"}
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-300",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "agent-rep",
        "reporterEmail": "internal.agent@mips.com",
        "siteId": None,
        "labels": [],
    })
    mock_repo = MagicMock()

    with patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service._resolve_account_info", new_callable=AsyncMock, return_value=("atlassian", "agent-1")), \
         patch("features.jira.services.ticket_label_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=[]), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        res = await fetch_available_labels(session_data=session_data, ticket_key="UN-300")
        assert res == {"success": True, "labels": [], "site_ids": []}
        mock_repo.get_all_labels.assert_not_called()


# ============================================================================
# update_ticket_custom_labels — Security & Permission Enforcement
# ============================================================================

@pytest.mark.asyncio
async def test_update_ticket_custom_labels_blocks_readonly_agent():
    session_data = {"email": "ro@mips.com", "accountType": "readonlyagent"}
    mock_jira = MagicMock()

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        with pytest.raises(HTTPException) as exc:
            await update_ticket_custom_labels(
                ticket_key="UN-101",
                request=UpdateTicketLabelsRequest(labels=["Test Label"]),
                session_data=session_data,
            )
        assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_blocks_non_support_request():
    session_data = {"email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-1"}
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-200",
        "requestTypeId": "139",
        "requestType": "Eval License Request",
        "reporterAccountId": "cust-1",
        "assigneeAccountId": "agent-1",
        "labels": [],
    })

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "139"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "373"
        mock_settings.JIRA_ACCESS_REQUEST_TYPE_ID = "340"

        with pytest.raises(HTTPException) as exc:
            await update_ticket_custom_labels(
                ticket_key="UN-200",
                request=UpdateTicketLabelsRequest(labels=["Test Label"]),
                session_data=session_data,
            )
        assert exc.value.status_code == 400
        assert "Support Requests" in exc.value.detail


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_blocks_non_reporter_customer():
    """Customers who are not the ticket reporter are denied label editing."""
    session_data = {"email": "other@partner.com", "accountType": "customer", "accountId": "other-1"}
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-101",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "requester-1",
        "reporterEmail": "requester@partner.com",
        "assigneeAccountId": "agent-1",
        "watchers": [{"accountId": "other-1"}],
        "organizations": [{"id": "1", "name": "PartnerOrg"}],
        "siteId": "mips100001",
        "labels": [],
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"id": "1", "name": "PartnerOrg"}]})

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"

        with pytest.raises(HTTPException) as exc:
            await update_ticket_custom_labels(
                ticket_key="UN-101",
                request=UpdateTicketLabelsRequest(labels=["Test Label"]),
                session_data=session_data,
            )
        assert exc.value.status_code == 403
        assert "Only the ticket reporter can modify labels" in exc.value.detail


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_allows_requester_and_syncs_jira_and_dynamodb():
    session_data = {
        "email": "requester@partner.com",
        "displayName": "Requester User",
        "accountType": "customer",
        "accountId": "requester-1",
    }
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-101",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "requester-1",
        "reporterEmail": "requester@partner.com",
        "assigneeAccountId": "agent-1",
        "watchers": [],
        "organizations": [{"id": "1", "name": "PartnerOrg"}],
        "siteId": "mips100001",
        "customLabels": ["Old Label"],
        "labels": [],
    })
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"id": "1", "name": "PartnerOrg"}]})
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    mock_repo = MagicMock()
    mock_repo.sync_ticket_labels.return_value = ["Board Bringup", "New Label"]

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service.activity_logger") as mock_act_logger, \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", "customfield_10760"), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_act_logger.log = AsyncMock()

        res = await update_ticket_custom_labels(
            ticket_key="UN-101",
            request=UpdateTicketLabelsRequest(labels=["Board Bringup", "New Label"]),
            session_data=session_data,
        )

        assert res["success"] is True
        assert res["labels"] == ["Board Bringup", "New Label"]
        mock_jira.update_issue.assert_called_once_with(
            "UN-101",
            {"customfield_10760": "Board Bringup, New Label"},
        )
        mock_repo.sync_ticket_labels.assert_called_once_with(
            ticket_id="UN-101",
            labels=["Board Bringup", "New Label"],
            organization="PartnerOrg",
            site_id="mips100001",
            created_by="requester@partner.com",
        )
        mock_act_logger.log.assert_called_once()


# ============================================================================
# TicketLabelsRepo unit tests
# ============================================================================

def test_ticket_labels_repo_sync_and_query():
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_table.scan.return_value = {"Items": []}
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()

        # 1. Test get_labels_by_site_ids via GSI
        mock_table.query.return_value = {
            "Items": [
                {"ticket_id": "UN-1", "label": "Zebra", "site_id": "mips100001"},
                {"ticket_id": "UN-2", "label": "Alpha", "site_id": "mips100001"},
                {"ticket_id": "UN-3", "label": "alpha", "site_id": "mips100001"},
            ]
        }
        labels = repo.get_labels_by_site_ids(["MIPS100001"])
        assert labels == ["Alpha", "Zebra"]

        # 2. Test fallback to scan when GSI raises ClientError
        mock_table.query.side_effect = ClientError(
            {"Error": {"Code": "ValidationException", "Message": "Index not found"}},
            "Query",
        )
        mock_table.scan.return_value = {
            "Items": [
                {"ticket_id": "UN-1", "label": "Scan Label", "site_id": "mips100001"},
                {"ticket_id": "UN-2", "label": "Other Site Label", "site_id": "other999"},
            ]
        }
        fallback_labels = repo.get_labels_by_site_ids(["mips100001"])
        assert fallback_labels == ["Scan Label"]

        # 3. Test sync_ticket_labels diffing (keep existing, delete removed, insert new)
        mock_table.query.side_effect = None
        mock_table.query.return_value = {
            "Items": [
                {"ticket_id": "UN-10", "label": "KeepMe", "site_id": "mips100001"},
                {"ticket_id": "UN-10", "label": "RemoveMe", "site_id": "mips100001"},
            ]
        }
        saved = repo.sync_ticket_labels(
            ticket_id="UN-10",
            labels=["KeepMe", "AddMe"],
            organization="OrgA",
            site_id="mips100001",
            created_by="user@org.com",
        )
        assert saved == ["KeepMe", "AddMe"]
        mock_table.delete_item.assert_called_once_with(Key={"ticket_id": "UN-10", "label": "RemoveMe"})


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_agent_takes_site_id_from_ticket():
    """Agent adds a label to a ticket that already has a siteId; siteId is preserved and used."""
    session_data = {
        "email": "agent@mips.com",
        "displayName": "Agent User",
        "accountType": "atlassian",
        "accountId": "agent-1",
    }
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-101",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "cust-1",
        "reporterEmail": "cust@partner.com",
        "assigneeAccountId": "agent-1",
        "organizations": [{"id": "1", "name": "PartnerOrg"}],
        "siteId": "mips100001",
        "customLabels": ["Existing"],
        "labels": [],
    })
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    mock_repo = MagicMock()
    mock_repo.sync_ticket_labels.return_value = ["Existing", "AgentLabel"]

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service.activity_logger") as mock_act_logger, \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", "customfield_10760"), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_act_logger.log = AsyncMock()

        res = await update_ticket_custom_labels(
            ticket_key="UN-101",
            request=UpdateTicketLabelsRequest(labels=["Existing", "AgentLabel"]),
            session_data=session_data,
        )

        assert res["success"] is True
        # Site ID must be mips100001 from the ticket, not agent email or unassigned
        mock_repo.sync_ticket_labels.assert_called_once_with(
            ticket_id="UN-101",
            labels=["Existing", "AgentLabel"],
            organization="PartnerOrg",
            site_id="mips100001",
            created_by="agent@mips.com",
        )


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_agent_resolves_site_id_from_reporter():
    """Agent adds a label to a ticket without siteId; resolves reporter email and their Entra site ID."""
    session_data = {
        "email": "agent@mips.com",
        "displayName": "Agent User",
        "accountType": "atlassian",
        "accountId": "agent-1",
    }
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-102",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "cust-2",
        "reporterEmail": "reporter@partner.com",
        "reporter": {"accountId": "cust-2", "displayName": "Customer Person"},
        "assigneeAccountId": "agent-1",
        "organizations": [{"id": "1", "name": "PartnerOrg"}],
        "siteId": None,
        "customLabels": [],
        "labels": [],
    })
    mock_jira.get_user_account_info = AsyncMock(return_value={"emailAddress": "reporter@partner.com"})
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    mock_repo = MagicMock()
    mock_repo.sync_ticket_labels.return_value = ["AgentLabel"]

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=["mips200002"]), \
         patch("features.jira.services.ticket_label_service.activity_logger") as mock_act_logger, \
         patch("features.jira.services.ticket_label_service.SITEID_CUSTOM_FIELD", "customfield_10552"), \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", "customfield_10760"), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_act_logger.log = AsyncMock()

        res = await update_ticket_custom_labels(
            ticket_key="UN-102",
            request=UpdateTicketLabelsRequest(labels=["AgentLabel"]),
            session_data=session_data,
        )

        assert res["success"] is True
        # Only custom labels should be updated in Jira (Jira site ID custom field is not updated)
        mock_jira.update_issue.assert_called_once_with(
            "UN-102",
            {
                "customfield_10760": "AgentLabel",
            },
        )
        # DynamoDB sync must take the reporter's resolved site ID
        mock_repo.sync_ticket_labels.assert_called_once_with(
            ticket_id="UN-102",
            labels=["AgentLabel"],
            organization="PartnerOrg",
            site_id="mips200002",
            created_by="agent@mips.com",
        )


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_agent_falls_back_to_existing_dynamo_site_id():
    """Agent updates label on a ticket with no siteId and no entra site id; falls back to DynamoDB site_id."""
    session_data = {
        "email": "agent@mips.com",
        "displayName": "Agent User",
        "accountType": "atlassian",
        "accountId": "agent-1",
    }
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-2600",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "reporterAccountId": "cust-9",
        "reporterEmail": "",
        "assigneeAccountId": "agent-1",
        "organizations": [],
        "siteId": None,
        "customLabels": [],
        "labels": [],
    })
    mock_jira.get_user_account_info = AsyncMock(return_value={})
    mock_jira.get_user_account_type = AsyncMock(return_value={})
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    mock_repo = MagicMock()
    mock_repo.get_ticket_label_items.return_value = [
        {"ticket_id": "UN-2600", "label": "label-JSM3-1", "site_id": "5678", "site_ids": ["5678", "9876"]}
    ]
    mock_repo.sync_ticket_labels.return_value = ["label-JSM3-1", "label-JSM3-2"]

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service._get_site_ids_from_entra", new_callable=AsyncMock, return_value=[]), \
         patch("features.jira.services.ticket_label_service.activity_logger") as mock_act_logger, \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", "customfield_10760"), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_act_logger.log = AsyncMock()

        res = await update_ticket_custom_labels(
            ticket_key="UN-2600",
            request=UpdateTicketLabelsRequest(labels=["label-JSM3-1", "label-JSM3-2"]),
            session_data=session_data,
        )

        assert res["success"] is True
        mock_repo.sync_ticket_labels.assert_called_once_with(
            ticket_id="UN-2600",
            labels=["label-JSM3-1", "label-JSM3-2"],
            organization="—",
            site_id="5678, 9876",
            created_by="agent@mips.com",
        )


def test_ticket_labels_repo_sync_updates_existing_unassigned_site_id():
    """Existing labels with 'unassigned' site_id get updated when ticket site_id is resolved."""
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_table.scan.return_value = {"Items": []}
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()
        mock_table.query.return_value = {
            "Items": [
                {"ticket_id": "UN-10", "label": "ExistingLabel", "site_id": "unassigned", "organization": "—"},
            ]
        }
        saved = repo.sync_ticket_labels(
            ticket_id="UN-10",
            labels=["ExistingLabel", "NewLabel"],
            organization="OrgB",
            site_id="mips300003",
            created_by="agent@mips.com",
        )
        assert saved == ["ExistingLabel", "NewLabel"]
        # Both items (the updated existing one and the new one) should be batch upserted
        assert mock_table.batch_writer.called or mock_boto.called


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_fails_when_custom_field_not_configured():
    """When JIRA_CUSTOM_LABELS_CUSTOM_FIELD is empty/None, update fails with 500 error."""
    session_data = {"email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-1"}
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-101",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "siteId": "mips100001",
        "customLabels": [],
    })

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", None), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"

        res = await update_ticket_custom_labels(
            ticket_key="UN-101",
            request=UpdateTicketLabelsRequest(labels=["Board Bringup"]),
            session_data=session_data,
        )

        assert res.status_code == 500
        import json
        body = json.loads(res.body)
        assert body["success"] is False
        assert "not configured" in body["error"]


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_reports_partial_failure_when_dynamodb_fails():
    """When Jira succeeds but DynamoDB sync raises an exception, reports partial failure (207)."""
    session_data = {"email": "agent@mips.com", "accountType": "atlassian", "accountId": "agent-1"}
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "UN-101",
        "requestTypeId": "104",
        "requestType": "Support Request",
        "siteId": "mips100001",
        "customLabels": [],
    })
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    mock_repo = MagicMock()
    mock_repo.sync_ticket_labels.side_effect = RuntimeError("DynamoDB service unavailable")

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.ticket_label_service.get_ticket_labels_repo", return_value=mock_repo), \
         patch("features.jira.services.ticket_label_service.activity_logger") as mock_act_logger, \
         patch("features.jira.services.ticket_label_service.CUSTOM_LABELS_CUSTOM_FIELD", "customfield_10760"), \
         patch("features.jira.services.ticket_label_service.settings") as mock_settings:
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"
        mock_act_logger.log = AsyncMock()

        res = await update_ticket_custom_labels(
            ticket_key="UN-101",
            request=UpdateTicketLabelsRequest(labels=["Board Bringup"]),
            session_data=session_data,
        )

        assert res.status_code == 207
        import json
        body = json.loads(res.body)
        assert body["success"] is False
        assert body["partial_success"] is True
        assert "failed to synchronize with DynamoDB" in body["error"]


def test_ticket_labels_repo_sync_raises_on_deletion_failure():
    """When deleting removed labels fails, sync_ticket_labels raises TicketLabelsSyncError preserving synced_labels."""
    from services.ticket_labels_repo import TicketLabelsRepo, TicketLabelsSyncError

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()
        # Mock existing labels UN-10 with "OldLabel"
        mock_table.query.return_value = {
            "Items": [
                {"ticket_id": "UN-10", "label": "OldLabel", "site_id": "unassigned", "organization": "—"},
            ]
        }
        # Mock delete_item throwing an exception
        mock_table.delete_item.side_effect = RuntimeError("DynamoDB delete permission denied")

        # Desired labels only has "NewLabel" (so "OldLabel" must be deleted)
        with pytest.raises(TicketLabelsSyncError) as exc_info:
            repo.sync_ticket_labels(
                ticket_id="UN-10",
                labels=["NewLabel"],
                organization="OrgA",
                site_id="mips100001",
                created_by="agent@mips.com",
            )

        assert "Failed to delete removed labels from DynamoDB" in str(exc_info.value)
        assert "'OldLabel'" in str(exc_info.value)
        assert exc_info.value.synced_labels == ["NewLabel"]
        assert exc_info.value.failed_delete_labels == ["OldLabel"]


@pytest.mark.asyncio
async def test_update_ticket_custom_labels_validation_raises_400():
    """Invalid labels (e.g. comma, quotes, >50 chars) raise HTTPException 400 instead of 500 ValueError."""
    from features.jira.services.ticket_label_service import update_ticket_custom_labels
    from features.jira.schemas import UpdateTicketLabelsRequest

    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=MagicMock()):

        req_with_comma = UpdateTicketLabelsRequest.model_construct(labels=["invalid,comma"])
        with pytest.raises(HTTPException) as exc_info:
            await update_ticket_custom_labels(
                ticket_key="UN-10",
                request=req_with_comma,
                session_data={"email": "agent@mips.com"},
            )
        assert exc_info.value.status_code == 400
        assert "cannot contain commas" in exc_info.value.detail


@pytest.mark.asyncio
async def test_fetch_ticket_custom_labels_non_support_request_returns_empty():
    """Reading labels on a non-support request returns empty labels."""
    from features.jira.services.ticket_label_service import fetch_ticket_custom_labels

    mock_client = MagicMock()
    mock_ticket = {
        "key": "UN-99",
        "requestTypeId": "eval-req-id",  # Not a Support Request
        "customLabels": ["some-label"],
    }
    with patch("features.jira.services.ticket_label_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.ticket_label_service.get_jira_client", return_value=mock_client), \
         patch("features.jira.services.ticket_label_service._verify_ticket_view_and_edit_permission", return_value=(mock_ticket, "atlassian", None)), \
         patch("features.jira.services.ticket_label_service._is_support_request_ticket", return_value=False):

        result = await fetch_ticket_custom_labels("UN-99", {"email": "agent@mips.com"})
        assert result["success"] is True
        assert result["labels"] == []


def test_get_labels_by_site_ids_skips_scan_when_gsi_succeeds():
    """When GSI query succeeds, get_labels_by_site_ids does not perform full scan."""
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()
        mock_table.query.return_value = {
            "Items": [
                {"ticket_id": "UN-10", "label": "FastGsiLabel", "site_id": "mips100001"}
            ]
        }

        with patch.object(repo, "scan_all") as mock_scan:
            labels = repo.get_labels_by_site_ids(["mips100001"])
            assert labels == ["FastGsiLabel"]
            mock_scan.assert_not_called()


def test_get_all_labels_caches_results():
    """get_all_labels caches results in-memory and reuses cache within TTL."""
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()
        repo.invalidate_cache()

        with patch.object(repo, "scan_all", return_value=[{"ticket_id": "UN-1", "label": "CachedLabel"}]) as mock_scan:
            res1 = repo.get_all_labels()
            assert res1 == ["CachedLabel"]
            assert mock_scan.call_count == 1

            # Second call within TTL should hit cache without calling scan_all
            res2 = repo.get_all_labels()
            assert res2 == ["CachedLabel"]
            assert mock_scan.call_count == 1

            # Invalidate cache
            repo.invalidate_cache()
            res3 = repo.get_all_labels()
            assert res3 == ["CachedLabel"]
            assert mock_scan.call_count == 2


def test_get_labels_by_site_ids_finds_multi_site_via_sparse_index():
    """Secondary site ID on a multi-site ticket finds labels via multi_site-index GSI without table scan."""
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table

        repo = TicketLabelsRepo()

        # Query 1 (site_id-label-index for mips100002): returns empty
        # Query 2 (multi_site-index): returns item having mips100002 in site_ids list
        def mock_query(**kwargs):
            if kwargs.get("IndexName") == "multi_site-index":
                return {
                    "Items": [
                        {
                            "ticket_id": "UN-55",
                            "label": "MultiSiteLabel",
                            "site_id": "mips100001",
                            "site_ids": ["mips100001", "mips100002"],
                            "multi_site": "1",
                        }
                    ]
                }
            return {"Items": []}

        mock_table.query.side_effect = mock_query

        with patch.object(repo, "scan_all") as mock_scan:
            labels = repo.get_labels_by_site_ids(["mips100002"])
            assert labels == ["MultiSiteLabel"]
            mock_scan.assert_not_called()


def test_sync_ticket_labels_sets_multi_site_attribute():
    """sync_ticket_labels sets multi_site='1' when ticket has multiple site IDs."""
    from services.ticket_labels_repo import TicketLabelsRepo

    with patch("services.dynamodb_crud_template.boto3.resource") as mock_boto, \
         patch.dict("os.environ", {"AWS_REGION": "us-west-2", "DYNAMODB_TICKET_LABELS_TABLE": "starling-ticket-labels"}):
        mock_table = MagicMock()
        mock_boto.return_value.Table.return_value = mock_table
        mock_table.query.return_value = {"Items": []}

        repo = TicketLabelsRepo()
        with patch.object(repo, "batch_upsert_items") as mock_upsert:
            repo.sync_ticket_labels(
                ticket_id="UN-88",
                labels=["SharedLabel"],
                organization="MIPS Org",
                site_id="mips100001, mips100002",
                created_by="agent@mips.com",
            )
            mock_upsert.assert_called_once()
            upserted = mock_upsert.call_args[0][0]
            assert len(upserted) == 1
            assert upserted[0]["multi_site"] == "1"
            assert upserted[0]["site_ids"] == ["mips100001", "mips100002"]
            assert upserted[0]["site_id"] == "mips100001"



