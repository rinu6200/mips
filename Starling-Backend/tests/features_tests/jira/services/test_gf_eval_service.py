"""
Unit tests for features/jira/services/gf_eval_service.py
"""
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from features.jira.services.gf_eval_service import (
    fetch_gf_eval_product_options,
    create_gf_eval_ticket,
    _update_gf_eval,
)
from features.jira.schemas import CreateGFEvalTicketRequest


@pytest.mark.asyncio
async def test_fetch_gf_eval_product_options_no_jira_client():
    with patch("features.jira.services.gf_eval_service.get_jira_client", return_value=None):
        resp = await fetch_gf_eval_product_options("100")
        assert resp.status_code == 500
        assert "unavailable" in resp.body.decode("utf-8")


@pytest.mark.asyncio
async def test_fetch_gf_eval_product_options_jira_error():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={"error": "Jira API Error"})

    with patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira):
        resp = await fetch_gf_eval_product_options("100")
        assert resp.status_code == 500
        assert "Jira API Error" in resp.body.decode("utf-8")


@pytest.mark.asyncio
async def test_fetch_gf_eval_product_options_field_not_found():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {"fieldId": "summary", "name": "Summary"}
        ]
    })

    with patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira):
        res = await fetch_gf_eval_product_options("100")
        assert res == []


@pytest.mark.asyncio
async def test_fetch_gf_eval_product_options_success():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_10355",
                "name": "GF Eval Products",
                "validValues": [
                    {"id": "1", "value": "GF Prod 1", "label": "GF Prod 1"},
                    {"id": "2", "value": "GF Prod 2", "label": "GF Prod 2"}
                ]
            }
        ]
    })

    with patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD = "customfield_10355"

        res = await fetch_gf_eval_product_options("100")
        assert len(res) == 2
        assert res[0]["value"] == "GF Prod 1"
        assert res[1]["value"] == "GF Prod 2"


@pytest.mark.asyncio
async def test_fetch_gf_eval_product_options_fallback_name_match():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_99999",
                "name": "Some GF Eval Option",
                "validValues": [
                    {"value": "Alpha"}
                ]
            }
        ]
    })

    with patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD = "customfield_10355"

        res = await fetch_gf_eval_product_options("100")
        assert len(res) == 1
        assert res[0]["value"] == "Alpha"


@pytest.mark.asyncio
async def test_update_gf_eval_success_and_site_id_updated():
    mock_jira = MagicMock()
    mock_jira.update_issue = AsyncMock(return_value={"success": True})

    with patch("features.jira.services.gf_eval_service.run", new_callable=AsyncMock) as mock_run, \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_10001"
        mock_run.return_value = {
            "site_id": "SITE-1234",
            "steps": {"step1": {"status": "success"}}
        }

        await _update_gf_eval("ATLPORTAL-1", "user@gf.com", mock_jira)
        mock_jira.update_issue.assert_called_once_with("ATLPORTAL-1", {"customfield_10001": "SITE-1234"})


@pytest.mark.asyncio
async def test_update_gf_eval_with_failed_step_skips_site_id():
    mock_jira = MagicMock()
    mock_jira.update_issue = AsyncMock()

    with patch("features.jira.services.gf_eval_service.run", new_callable=AsyncMock) as mock_run, \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_10001"
        mock_run.return_value = {
            "site_id": "SITE-1234",
            "steps": {"step1": {"status": "error"}}
        }

        await _update_gf_eval("ATLPORTAL-1", "user@gf.com", mock_jira)
        mock_jira.update_issue.assert_not_called()


@pytest.mark.asyncio
async def test_update_gf_eval_exception_logged():
    mock_jira = MagicMock()
    with patch("features.jira.services.gf_eval_service.run", new_callable=AsyncMock, side_effect=RuntimeError("Auto failed")):
        # Should not raise
        await _update_gf_eval("ATLPORTAL-1", "user@gf.com", mock_jira)


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_unauthorized_user():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="200",
        summary="Test Ticket"
    )
    resp = await create_gf_eval_ticket(req, {"email": "user@mips.com", "userCategory": "external"})
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_jira_disabled():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="200",
        summary="Test Ticket"
    )
    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=False):
        resp = await create_gf_eval_ticket(req, {"email": "user@mips.com", "userCategory": "agent"})
        assert resp.status_code == 503


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_no_jira_client():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="200",
        summary="Test Ticket"
    )
    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.gf_eval_service.get_jira_client", return_value=None):
        resp = await create_gf_eval_ticket(req, {"email": "user@mips.com", "userCategory": "agent"})
        assert resp.status_code == 500


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_success():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="200",
        summary="Test Ticket",
        customerEmail="gfuser@globalfoundries.com",
        customerName="GF User",
        gfEvalProducts=["Prod A"],
        duration=30,
        hostId="00:11:22",
        licenseType="Node-Locked",
        siteId="SITE-1",
        d365Opportunity="OPP-123",
        description="Ticket details",
    )
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={"requestTypeFields": []})
    mock_jira.create_gf_eval_ticket = AsyncMock(return_value={
        "issueKey": "ATLPORTAL-500",
        "issueId": "10500"
    })

    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-123"), \
         patch("features.jira.services.gf_eval_service.activity_logger") as mock_logger:
        mock_logger.log = AsyncMock()

        resp = await create_gf_eval_ticket(req, {"email": "creator@mips.com", "displayName": "Creator", "userCategory": "agent"})
        assert resp.get("success") is True or resp.get("issueKey") == "ATLPORTAL-500"


# ============================================================================
# Additional gf_eval_service tests for 100% branch and statement coverage
# ============================================================================

@pytest.mark.asyncio
async def test_update_gf_eval_success_and_site_id_update():
    mock_jira = MagicMock()
    mock_jira.update_issue = AsyncMock(return_value={"success": True})
    with patch("features.jira.services.gf_eval_service.run", new_callable=AsyncMock) as mock_run, \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_site"
        mock_run.return_value = {
            "site_id": "SITE-999",
            "steps": {"step1": {"status": "ok"}}
        }
        await _update_gf_eval("STAR-555", "cust@example.com", mock_jira)
        mock_jira.update_issue.assert_called_once_with("STAR-555", {"customfield_site": "SITE-999"})


@pytest.mark.asyncio
async def test_update_gf_eval_failed_step_skips_site_id():
    mock_jira = MagicMock()
    mock_jira.update_issue = AsyncMock()
    with patch("features.jira.services.gf_eval_service.run", new_callable=AsyncMock) as mock_run, \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_site"
        mock_run.return_value = {
            "site_id": "SITE-999",
            "steps": {"step1": {"status": "error"}}
        }
        await _update_gf_eval("STAR-555", "cust@example.com", mock_jira)
        mock_jira.update_issue.assert_not_called()


@pytest.mark.asyncio
async def test_update_gf_eval_exception_handled():
    mock_jira = MagicMock()
    with patch("features.jira.services.gf_eval_service.run", side_effect=Exception("Automation crashed")):
        await _update_gf_eval("STAR-555", "cust@example.com", mock_jira)
        # Should not raise exception


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_unauthorized_category():
    req = CreateGFEvalTicketRequest(serviceDeskId="100", requestTypeId="200", summary="Summary")
    res = await create_gf_eval_ticket(req, {"email": "user@example.com", "userCategory": "external"})
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_with_all_fields_and_formatting():
    req = CreateGFEvalTicketRequest(
        serviceDeskId="100",
        requestTypeId="200",
        summary="Summary test",
        gfEvalProducts=["Prod1", "Prod2"],
        licenseType="Node-Locked",
        duration=60,
        hostId="HOST-ABC",
        siteId="SITE-XYZ",
        description="<p>Test paragraph</p><br/>Second line",
        form={"answers": {"f1": "val1"}, "formId": "form-123"}
    )
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_gf_eval",
                "name": "GF Eval Products",
                "validValues": [{"id": "1", "label": "Prod1"}]
            },
            {
                "fieldId": "customfield_license",
                "name": "License Type",
                "validValues": [{"id": "10", "value": "Node-Locked"}]
            },
            {"fieldId": "customfield_duration", "name": "Duration"},
            {"fieldId": "customfield_host", "name": "Host ID"},
            {"fieldId": "customfield_site", "name": "Site ID"},
        ]
    })
    mock_jira.create_gf_eval_ticket = AsyncMock(return_value={"issueKey": "STAR-777"})
    mock_jira.submit_jsm_form = AsyncMock(return_value=True)

    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-999"), \
         patch("features.jira.services.gf_eval_service.activity_logger") as mock_logger, \
         patch("features.jira.services.gf_eval_service.settings") as mock_settings:
        mock_settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD = "customfield_gf_eval"
        mock_settings.JIRA_LICENSE_TYPE_CUSTOM_FIELD = "customfield_license"
        mock_settings.JIRA_DURATION_CUSTOM_FIELD = "customfield_duration"
        mock_settings.JIRA_HOSTID_CUSTOM_FIELD = "customfield_host"
        mock_settings.JIRA_SITEID_CUSTOM_FIELD = "customfield_site"
        mock_logger.log = AsyncMock()

        res = await create_gf_eval_ticket(req, {"email": "agent@mips.com", "userCategory": "agent"})
        assert res["success"] is True
        assert res["issue_key"] == "STAR-777"
        mock_jira.submit_jsm_form.assert_called_once()


@pytest.mark.asyncio
async def test_create_gf_eval_ticket_creation_errors_handling():
    req = CreateGFEvalTicketRequest(serviceDeskId="100", requestTypeId="200", summary="Summary test")
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={"requestTypeFields": []})

    # Case 1: errorMessages array
    mock_jira.create_gf_eval_ticket = AsyncMock(return_value={
        "error": '{"errorMessages": ["Field X is invalid"]}',
        "status_code": 400
    })
    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-1"):
        res = await create_gf_eval_ticket(req, {"email": "agent@mips.com", "userCategory": "agent"})
        assert res.status_code == 400

    # Case 2: errors dict
    mock_jira.create_gf_eval_ticket = AsyncMock(return_value={
        "error": '{"errors": {"fieldA": "required"}}',
        "status_code": 400
    })
    with patch("features.jira.services.gf_eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.gf_eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.gf_eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-1"):
        res = await create_gf_eval_ticket(req, {"email": "agent@mips.com", "userCategory": "agent"})
        assert res.status_code == 400
