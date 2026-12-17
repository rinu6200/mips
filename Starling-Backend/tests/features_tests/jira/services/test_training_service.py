"""
Unit tests for features/jira/services/training_service.py,
admin /training-nda/upload endpoint, and training ticket access enforcement.
"""
import io
import json
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi import HTTPException, UploadFile

from features.jira.schemas import CreateTrainingRequest
from features.jira.services.training_service import (
    fetch_training_request_products,
    fetch_training_nda_agreement,
    create_training_request,
)
from features.jira.services.eval_service import assert_customer_eval_ticket_access
from routes.admin import save_training_nda_upload


# ---------------------------------------------------------------------------
# fetch_training_request_products
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_fetch_training_request_products_success():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {"fieldId": "summary", "name": "Summary", "validValues": []},
            {
                "fieldId": "customfield_99999",
                "name": "Training Request Product",
                "validValues": [
                    {"value": "99901", "label": "ASIP Designer Training"},
                ],
            },
        ]
    })

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD = "customfield_99999"

        result = await fetch_training_request_products("999")
        assert result == [{"value": "99901", "label": "ASIP Designer Training"}]
        mock_jira.get_service_desk_request_type_fields.assert_awaited_once_with("900", "999")


@pytest.mark.asyncio
async def test_fetch_training_request_products_missing_config_returns_empty():
    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD", None):
        mock_settings.JIRA_SERVICE_DESK_ID = None
        mock_settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD = None

        result = await fetch_training_request_products("474")
        assert result == []


@pytest.mark.asyncio
async def test_fetch_training_request_products_jira_error_returns_500():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={"error": "Jira unavailable"})

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD = "customfield_99999"

        resp = await fetch_training_request_products("999")
        assert resp.status_code == 500


# ---------------------------------------------------------------------------
# fetch_training_nda_agreement
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_fetch_training_nda_agreement_latest_and_versioned():
    mock_repo = MagicMock()
    mock_repo.get_latest_agreement.return_value = {"version": "Dec 7, 2026", "content": "<p>Latest</p>"}
    mock_repo.get_agreement_by_version.return_value = {"version": "Nov 3, 2026", "content": "<p>V1</p>"}

    with patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo):
        resp_latest = await fetch_training_nda_agreement()
        assert resp_latest.status_code == 200
        assert json.loads(resp_latest.body)["version"] == "Dec 7, 2026"
        mock_repo.get_latest_agreement.assert_called_once()

        resp_ver = await fetch_training_nda_agreement("Nov 3, 2026")
        assert resp_ver.status_code == 200
        assert json.loads(resp_ver.body)["version"] == "Nov 3, 2026"
        mock_repo.get_agreement_by_version.assert_called_once_with("Nov 3, 2026")

        mock_repo.get_agreement_by_version.return_value = None
        with pytest.raises(HTTPException) as exc:
            await fetch_training_nda_agreement("Missing Version")
        assert exc.value.status_code == 404


# ---------------------------------------------------------------------------
# create_training_request
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_create_training_request_success():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "TEST-1001"})
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"id": "12", "name": "Acme Corp"}]})
    mock_jira._make_request = AsyncMock(return_value={})
    mock_jira.submit_jsm_form = AsyncMock(return_value={"success": True})
    mock_jira.get_issue_created = AsyncMock(return_value="2026-12-09T10:00:00.000+0000")

    mock_audit = MagicMock()
    mock_activity_logger = MagicMock()
    mock_activity_logger.log = AsyncMock()

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={
            "summary": "Training Request Test",
            "training_product": {"id": "99901"},
            "organizations": [12],
        },
        form={"answers": {"34": {"text": "Acme Corp"}}},
        agreementVersion="November 3, 2026",
    )
    session_data = {
        "email": "user@example.com",
        "displayName": "Test User",
        "accountId": "acc-123",
    }

    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True

    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service._check_eval_license_request_eligibility", AsyncMock(return_value={"canCreateEval": True})), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service._ensure_requester_account_id", AsyncMock(return_value="acc-123")), \
         patch("features.jira.services.training_service.activity_logger", mock_activity_logger), \
         patch("services.agreement_acceptance_audit_service.get_training_nda_audit_service", return_value=mock_audit):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.JIRA_TRAINING_FORM_ID = "mock-form-id"

        resp = await create_training_request(req, session_data)
        assert resp.status_code == 201
        body = json.loads(resp.body)
        assert body["success"] is True
        assert body["issueKey"] == "TEST-1001"

        mock_jira.create_service_desk_ticket.assert_awaited_once()
        mock_jira.submit_jsm_form.assert_awaited_once()
        mock_activity_logger.log.assert_awaited_once()
        assert mock_activity_logger.log.call_args.kwargs["action"] == "TRAINING_REQUEST_CREATED"
        mock_audit.record_acceptance.assert_called_once()


@pytest.mark.asyncio
async def test_create_training_request_jira_disabled_returns_503():
    req = CreateTrainingRequest(
        serviceDeskId="100",
        requestTypeId="474",
        requestFieldValues={"summary": "Test"},
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=False):
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 503


@pytest.mark.asyncio
async def test_create_training_request_jira_failure_returns_error():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={
        "error": json.dumps({"errorMessage": "Invalid field"}),
        "status_code": 400,
    })
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Test"},
        agreementVersion="November 3, 2026",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service._check_eval_license_request_eligibility", AsyncMock(return_value={"canCreateEval": True})), \
         patch("features.jira.services.training_service._ensure_requester_account_id", AsyncMock(return_value=None)):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 400
        assert json.loads(resp.body)["error"] == "Invalid field"


@pytest.mark.asyncio
async def test_create_training_request_strips_client_raise_on_behalf_of_when_lookup_fails():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "TEST-1002"})
    mock_jira.get_issue_created = AsyncMock(return_value="2026-12-09T10:00:00.000+0000")
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True
    mock_audit = MagicMock()
    mock_activity_logger = MagicMock()
    mock_activity_logger.log = AsyncMock()

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Spoof Test"},
        raiseOnBehalfOf="spoofed-account-id",
        agreementVersion="November 3, 2026",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service._check_eval_license_request_eligibility", AsyncMock(return_value={"canCreateEval": True})), \
         patch("features.jira.services.training_service._ensure_requester_account_id", AsyncMock(return_value=None)), \
         patch("features.jira.services.training_service.activity_logger", mock_activity_logger), \
         patch("services.agreement_acceptance_audit_service.get_training_nda_audit_service", return_value=mock_audit):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 201
        sent_body = mock_jira.create_service_desk_ticket.call_args.args[0]
        assert "raiseOnBehalfOf" not in sent_body


@pytest.mark.asyncio
async def test_create_training_request_rejects_invalid_agreement_version():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock()
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = False

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Invalid Ver"},
        agreementVersion="Forged Version 999",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 400
        mock_jira.create_service_desk_ticket.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_training_request_ineligible_returns_403():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock()
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Unauthorized User"},
        agreementVersion="November 3, 2026",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch(
             "features.jira.services.training_service._check_eval_license_request_eligibility",
             AsyncMock(return_value={"canCreateEval": False, "reason": "No eligible group"}),
         ):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 403
        mock_jira.create_service_desk_ticket.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_training_request_missing_agreement_version_returns_400():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock()

    for missing_ver in (None, "", "   "):
        req = CreateTrainingRequest(
            serviceDeskId="900",
            requestTypeId="999",
            requestFieldValues={"summary": "No NDA Version"},
            agreementVersion=missing_ver,
        )
        with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
             patch("features.jira.services.training_service.settings") as mock_settings, \
             patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira):
            mock_settings.JIRA_SERVICE_DESK_ID = "900"
            mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
            resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
            assert resp.status_code == 400
            mock_jira.create_service_desk_ticket.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_training_request_mismatched_ids_returns_400():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock()

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="123",
        requestFieldValues={"summary": "Wrong Request Type"},
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 400
        mock_jira.create_service_desk_ticket.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_training_request_unconfigured_returns_503():
    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Missing Env"},
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = None
        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 503


@pytest.mark.asyncio
async def test_create_training_request_rejects_unauthorized_organization_for_customer():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock()
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"id": "12", "name": "Acme Corp"}]})
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={
            "summary": "Forged Org Request",
            "organizations": [999],
        },
        agreementVersion="November 3, 2026",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service._check_eval_license_request_eligibility", AsyncMock(return_value={"canCreateEval": True, "reason": "eligible"})), \
         patch("features.jira.services.training_service._ensure_requester_account_id", AsyncMock(return_value="acc-123")):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"

        resp = await create_training_request(req, {"email": "u@e.com", "displayName": "U"})
        assert resp.status_code == 403
        mock_jira.create_service_desk_ticket.assert_not_awaited()


@pytest.mark.asyncio
async def test_create_training_request_allows_any_organization_for_internal_user():
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "TEST-1003"})
    mock_jira._make_request = AsyncMock(return_value={})
    mock_jira.get_user_organizations = AsyncMock()
    mock_jira.get_issue_created = AsyncMock(return_value="2026-12-09T10:00:00.000+0000")
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True
    mock_audit = MagicMock()
    mock_activity_logger = MagicMock()
    mock_activity_logger.log = AsyncMock()

    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={
            "summary": "Internal User Org Request",
            "organizations": [999],
        },
        agreementVersion="November 3, 2026",
    )
    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service._check_eval_license_request_eligibility", AsyncMock(return_value={"canCreateEval": True, "reason": "internal_user"})), \
         patch("features.jira.services.training_service._ensure_requester_account_id", AsyncMock(return_value="acc-agent")), \
         patch("features.jira.services.training_service.activity_logger", mock_activity_logger), \
         patch("services.agreement_acceptance_audit_service.get_training_nda_audit_service", return_value=mock_audit):
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"

        resp = await create_training_request(req, {"email": "agent@example.com", "displayName": "Agent"})
        assert resp.status_code == 201
        mock_jira.get_user_organizations.assert_not_awaited()


# ---------------------------------------------------------------------------
# POST /training-nda/upload (routes/admin.py)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_save_training_nda_upload_rejects_non_super_admin():
    upload = UploadFile(filename="nda.docx", file=io.BytesIO(b"fake"))
    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "group_admin"})):
        with pytest.raises(HTTPException) as exc:
            await save_training_nda_upload(req_raw=MagicMock(), file=upload, version="Dec 7, 2026", _={})
        assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_save_training_nda_upload_rejects_non_docx():
    upload = UploadFile(filename="nda.pdf", file=io.BytesIO(b"pdf-bytes"))
    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "super_admin"})):
        with pytest.raises(HTTPException) as exc:
            await save_training_nda_upload(req_raw=MagicMock(), file=upload, version="Dec 7, 2026", _={})
        assert exc.value.status_code == 400
        assert ".docx" in exc.value.detail


@pytest.mark.asyncio
async def test_save_training_nda_upload_rejects_empty_file():
    upload = UploadFile(filename="nda.docx", file=io.BytesIO(b""))
    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "super_admin"})):
        with pytest.raises(HTTPException) as exc:
            await save_training_nda_upload(req_raw=MagicMock(), file=upload, version="Dec 7, 2026", _={})
        assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_save_training_nda_upload_success():
    upload = UploadFile(filename="training-nda.docx", file=io.BytesIO(b"fake-docx-bytes"))
    mock_repo = MagicMock()
    mock_mammoth_result = MagicMock(value="<p>1. PURPOSE.</p>", messages=[])

    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "super_admin"})), \
         patch("mammoth.convert_to_html", return_value=mock_mammoth_result), \
         patch("services.training_nda_repo.get_training_nda_repo", return_value=mock_repo):
        res = await save_training_nda_upload(req_raw=MagicMock(), file=upload, version="Dec 7, 2026", _={})
        assert res == {"success": True, "version": "Dec 7, 2026"}
        mock_repo.save_agreement.assert_called_once_with("<p>1. PURPOSE.</p>", "Dec 7, 2026")


@pytest.mark.asyncio
async def test_save_training_nda_upload_rejects_duplicate_version_and_oversized_file():
    from services.training_nda_repo import NDAVersionExistsError

    upload = UploadFile(filename="training-nda.docx", file=io.BytesIO(b"fake-docx-bytes"))
    mock_repo = MagicMock()
    mock_repo.save_agreement.side_effect = NDAVersionExistsError("already exists")
    mock_mammoth_result = MagicMock(value="<p>1. PURPOSE.</p>", messages=[])

    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "super_admin", "mail": "admin@example.com"})), \
         patch("mammoth.convert_to_html", return_value=mock_mammoth_result), \
         patch("services.training_nda_repo.get_training_nda_repo", return_value=mock_repo):
        with pytest.raises(HTTPException) as exc:
            await save_training_nda_upload(req_raw=MagicMock(), file=upload, version="Dec 7, 2026", _={})
        assert exc.value.status_code == 409

    oversized = UploadFile(filename="huge.docx", file=io.BytesIO(b"x" * (10 * 1024 * 1024 + 2)))
    with patch("routes.admin.get_admin_context", AsyncMock(return_value={"role": "super_admin", "mail": "admin@example.com"})):
        with pytest.raises(HTTPException) as exc:
            await save_training_nda_upload(req_raw=MagicMock(), file=oversized, version="Dec 8, 2026", _={})
        assert exc.value.status_code == 413


@pytest.mark.asyncio
async def test_create_training_request_blocks_readonlyagent():
    req = CreateTrainingRequest(
        serviceDeskId="900",
        requestTypeId="999",
        requestFieldValues={"summary": "Readonly attempt"},
        agreementVersion="Dec 7, 2026",
    )
    mock_repo = MagicMock()
    mock_repo.version_exists.return_value = True
    mock_jira = MagicMock()

    with patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.get_training_nda_repo", return_value=mock_repo), \
         patch("features.jira.services.training_service.settings") as mock_settings:
        mock_settings.JIRA_SERVICE_DESK_ID = "900"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"

        resp = await create_training_request(
            request=req,
            session_data={"email": "ro@example.com", "displayName": "RO Agent", "accountType": "readonlyagent"},
        )
        assert resp.status_code == 403
        assert "Read-only agents" in json.loads(resp.body)["error"]


# ---------------------------------------------------------------------------
# assert_customer_eval_ticket_access (training ticket reporter-only access)
# ---------------------------------------------------------------------------

def test_assert_customer_eval_ticket_access_enforces_reporter_on_training_ticket():
    with patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "888"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"

        ticket = {"requestTypeId": "999", "reporterAccountId": "rep-1"}

        # Reporter is allowed
        assert_customer_eval_ticket_access(
            ticket=ticket, ticket_key="TEST-1001", account_id="rep-1", user_email="rep@example.com"
        )

        # Non-reporter is blocked with 404
        with pytest.raises(HTTPException) as exc:
            assert_customer_eval_ticket_access(
                ticket=ticket, ticket_key="TEST-1001", account_id="other-2", user_email="other@example.com"
            )
        assert exc.value.status_code == 404


# ---------------------------------------------------------------------------
# ActivityLogger title & jira_client FIELDS / trainingProduct mapping
# ---------------------------------------------------------------------------

def test_activity_logger_training_request_created_title():
    from services.activity_logger import ActivityLogger
    logger_inst = ActivityLogger()
    assert logger_inst.determine_activity_title("TRAINING_REQUEST_CREATED", {}) == "Online Training Request Created"


@pytest.mark.asyncio
async def test_jira_client_search_guards_none_training_field_and_maps_product():
    from utils.jira_client import JiraClient

    client = JiraClient()

    captured_payloads = []

    async def fake_make_request(method, endpoint, params=None, json_data=None, **kwargs):
        captured_payloads.append(json_data)
        return {
            "issues": [
                {
                    "id": "1",
                    "key": "TEST-2001",
                    "fields": {
                        "summary": "Training Request",
                        "status": {"name": "Open"},
                        "priority": {"name": "Medium"},
                        "issuetype": {"name": "Training Request"},
                        "project": {"key": "TEST"},
                        "created": "2026-12-09T10:00:00.000+0000",
                        "updated": "2026-12-09T10:00:00.000+0000",
                        "customfield_99999": {"id": "99901", "value": "ASIP Designer Training"},
                    },
                }
            ],
            "isLast": True,
        }

    client._make_request = AsyncMock(side_effect=fake_make_request)

    # 1. When TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD is None, no None entry is sent in fields
    with patch("utils.jira_client.TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD", None):
        res_none = await client.search_tickets(projects="TEST", user_email="mock@example.com", account_type="atlassian")
        assert None not in captured_payloads[-1]["fields"]
        assert res_none["tickets"][0]["trainingProduct"] == ""

    # 2. When TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD is set, it is sent in fields and mapped
    with patch("utils.jira_client.TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD", "customfield_99999"):
        res_set = await client.search_tickets(projects="TEST", user_email="mock@example.com", account_type="atlassian")
        assert "customfield_99999" in captured_payloads[-1]["fields"]
        assert res_set["tickets"][0]["trainingProduct"] == "ASIP Designer Training"


def test_get_training_nda_audit_service_uses_dedicated_bucket_and_table():
    import services.agreement_acceptance_audit_service as audit_mod

    mock_table = MagicMock()
    mock_ddb = MagicMock()
    mock_ddb.Table.return_value = mock_table
    mock_s3 = MagicMock()

    with patch.object(audit_mod, "_training_nda_audit_service", None), \
         patch.object(audit_mod, "settings") as mock_settings, \
         patch.object(audit_mod.boto3, "client", return_value=mock_s3), \
         patch.object(audit_mod.boto3, "resource", return_value=mock_ddb):
        mock_settings.AWS_REGION = "mock-region"
        mock_settings.AWS_ACCESS_KEY_ID = None
        mock_settings.AWS_SECRET_ACCESS_KEY = None
        mock_settings.S3_TRAINING_NDA_AUDIT_BUCKET = "mock-training-nda-audit-bucket"
        mock_settings.DYNAMODB_TRAINING_NDA_AUDIT_TABLE = "mock-training-nda-audit-table"

        svc = audit_mod.get_training_nda_audit_service()
        assert svc.bucket_name == "mock-training-nda-audit-bucket"
        mock_ddb.Table.assert_called_once_with("mock-training-nda-audit-table")

    with patch.object(audit_mod, "_training_nda_audit_service", None), \
         patch.object(audit_mod, "settings") as mock_settings:
        mock_settings.S3_TRAINING_NDA_AUDIT_BUCKET = None
        mock_settings.DYNAMODB_TRAINING_NDA_AUDIT_TABLE = None
        with pytest.raises(RuntimeError):
            audit_mod.get_training_nda_audit_service()


def test_online_training_transition_block_reason():
    from features.jira.services.training_service import online_training_transition_block_reason

    training_issue = {"requestTypeId": "999", "requestType": "Training Request"}
    support_issue = {"requestTypeId": "101", "requestType": "Support Request"}

    with patch("features.jira.services.training_service.settings") as mock_settings:
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.JIRA_ONLINE_BU_APPROVAL_USERS = "approver1@example.com, approver2@example.com"

        agent_session = {"email": "agent@example.com", "accountType": "atlassian"}
        approver_session = {"email": "APPROVER1@example.com", "accountType": "atlassian"}

        # Regular full-access agent can move non-pending statuses (e.g. Waiting for Info -> Declined / Approved -> Closed)
        assert online_training_transition_block_reason(
            agent_session,
            training_issue,
            "Waiting for Info",
            "Pending Online-Training Approval",
        ) is None
        assert online_training_transition_block_reason(
            agent_session,
            training_issue,
            "Online-Training Approved",
            "Closed",
        ) is None

        # Customers, read-only agents, and sessions missing accountType CANNOT transition Training Requests at all
        for blocked_session in (
            {"email": "customer@example.com", "accountType": "customer"},
            {"email": "readonly@example.com", "accountType": "readonlyagent"},
            {"email": "unknown@example.com"},
            {"email": "approver1@example.com", "accountType": "customer"},
        ):
            assert online_training_transition_block_reason(
                blocked_session,
                training_issue,
                "Waiting for Info",
                "Declined",
            ) is not None
            assert online_training_transition_block_reason(
                blocked_session,
                training_issue,
                "Online-Training Approved",
                "Closed",
            ) is not None

        # Regular agent CANNOT move out of Pending Online-Training Approval
        assert online_training_transition_block_reason(
            agent_session,
            training_issue,
            "Pending Online-Training Approval",
            "Online-Training Approved",
        ) is not None
        assert online_training_transition_block_reason(
            agent_session,
            training_issue,
            "Pending Online-Training Approval",
            "Waiting for Info",
        ) is not None

        # Regular agent CANNOT move Waiting for Info -> Online-Training Approved
        assert online_training_transition_block_reason(
            agent_session,
            training_issue,
            "Waiting for Info",
            "Online-Training Approved",
        ) is not None

        # Authorized BU approver (atlassian agent) CAN approve and transition out of Pending Online-Training Approval
        assert online_training_transition_block_reason(
            approver_session,
            training_issue,
            "Pending Online-Training Approval",
            "Online-Training Approved",
        ) is None

        # Non-training tickets are unaffected
        assert online_training_transition_block_reason(
            agent_session,
            support_issue,
            "Pending Online-Training Approval",
            "Online-Training Approved",
        ) is None


@pytest.mark.asyncio
async def test_activity_logger_notifies_online_bu_approvers_on_pending_training_approval():
    import asyncio
    from services.activity_logger import ActivityLogger

    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "TEST-4001",
        "summary": "ASIP Training Access",
        "reporterAccountId": "acc-cust",
        "watchers": [],
        "internalCc": [],
        "emailList": [],
        "organizations": [{"id": "12", "name": "Acme Corp"}],
    })
    mock_jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "customer@example.com"})
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Acme Corp"}]})
    mock_notify = AsyncMock()

    item = {
        "ticket_id": "TEST-4001",
        "action": "TRANSITION_ISSUE",
        "username": "Agent User",
        "timestamp": "2026-12-11T08:00:00+00:00",
        "metadata": [{
            "field": "status",
            "from": "Open",
            "to": "Pending Online-Training Approval",
            "summary": "Status changed from 'Open' to 'Pending Online-Training Approval'",
        }],
    }
    session_data = {
        "email": "agent@example.com",
        "accountType": "atlassian",
        "accountId": "acc-agent",
    }

    with patch("services.activity_logger.get_jira_client", return_value=mock_jira), \
         patch("services.activity_logger.notify_activity_change_async", mock_notify), \
         patch("features.jira.services.training_service.settings") as mock_settings:
        mock_settings.JIRA_ONLINE_BU_APPROVAL_USERS = "approver1@example.com, approver2@example.com"

        logger_inst = ActivityLogger()
        logger_inst.get_user_by_account_id = MagicMock(return_value=None)
        await logger_inst.send_email_notification("TEST-4001", item, session_data)
        await asyncio.sleep(0)

        mock_notify.assert_called_once()
        to_recipients = mock_notify.call_args.args[0]
        bcc_recipients = mock_notify.call_args.args[8]
        assert "customer@example.com" in to_recipients
        assert "approver1@example.com" not in to_recipients
        assert "approver2@example.com" not in to_recipients
        assert "approver1@example.com" in bcc_recipients
        assert "approver2@example.com" in bcc_recipients


@pytest.mark.asyncio
async def test_provision_online_training_entra_group_adds_customer_for_asip_product():
    from features.jira.services.training_service import provision_online_training_entra_group

    mock_jira = MagicMock()
    mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "c-1"})
    mock_add_group = AsyncMock(return_value={"status": "added", "groupId": "mock-entra-group-id"})
    issue = {
        "requestTypeId": "999",
        "requestType": "Training Request",
        "status": "Online-Training Approved",
        "trainingProduct": "ASIP Designer Training",
        "reporterEmail": "customer@example.com",
    }

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service._add_user_to_entra_group", mock_add_group):
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.TRAINING_PRODUCT_NAME = "ASIP Designer Training"
        mock_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = "mock-entra-group-id"

        res = await provision_online_training_entra_group(mock_jira, issue, "TEST-5001")
        assert res == {"status": "added", "groupId": "mock-entra-group-id"}
        mock_add_group.assert_awaited_once_with("customer@example.com", "mock-entra-group-id")
        mock_jira.add_jsm_comment.assert_awaited_once_with(
            "TEST-5001",
            "User (customer@example.com) mapped to the group (ASIP Designer Training)",
            public=False,
        )


@pytest.mark.asyncio
async def test_provision_online_training_entra_group_skips_other_products_and_missing_group():
    from features.jira.services.training_service import provision_online_training_entra_group

    mock_jira = MagicMock()
    mock_add_group = AsyncMock()

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service._add_user_to_entra_group", mock_add_group):
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.TRAINING_PRODUCT_NAME = "ASIP Designer Training"
        mock_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = "mock-entra-group-id"

        # Different product -> skipped
        res_other = await provision_online_training_entra_group(
            mock_jira,
            {
                "requestTypeId": "999",
                "status": "Online-Training Approved",
                "trainingProduct": "Other Course",
                "reporterEmail": "c@example.com",
            },
            "TEST-5002",
        )
        assert res_other["status"] == "skipped"
        assert res_other["reason"] == "unmapped_product"

        # Missing group ID -> skipped
        mock_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = None
        res_missing = await provision_online_training_entra_group(
            mock_jira,
            {
                "requestTypeId": "999",
                "status": "Online-Training Approved",
                "trainingProduct": "ASIP Designer Training",
                "reporterEmail": "c@example.com",
            },
            "TEST-5003",
        )
        assert res_missing["status"] == "skipped"
        assert res_missing["reason"] == "group_id_not_configured"
        mock_add_group.assert_not_awaited()


@pytest.mark.asyncio
async def test_provision_online_training_entra_group_blocks_unapproved_and_email_mismatch():
    from features.jira.services.training_service import provision_online_training_entra_group

    mock_jira = MagicMock()
    mock_add_group = AsyncMock()

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service._add_user_to_entra_group", mock_add_group):
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.TRAINING_PRODUCT_NAME = "ASIP Designer Training"
        mock_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = "mock-entra-group-id"

        # Not approved yet -> skipped
        res_pending = await provision_online_training_entra_group(
            mock_jira,
            {
                "requestTypeId": "999",
                "status": "Pending Online-Training Approval",
                "trainingProduct": "ASIP Designer Training",
                "reporterEmail": "customer@example.com",
            },
            "TEST-5007",
        )
        assert res_pending["status"] == "skipped"
        assert res_pending["reason"] == "not_approved"

        # Spoofed reporter_email that doesn't match Jira reporter -> rejected
        res_mismatch = await provision_online_training_entra_group(
            mock_jira,
            {
                "requestTypeId": "999",
                "status": "Online-Training Approved",
                "trainingProduct": "ASIP Designer Training",
                "reporterEmail": "real.customer@example.com",
            },
            "TEST-5008",
            reporter_email="spoofed@example.com",
        )
        assert res_mismatch["status"] == "failed"
        assert res_mismatch["error"] == "Reporter email mismatch"
        mock_add_group.assert_not_awaited()


@pytest.mark.asyncio
async def test_provision_online_training_entra_group_resolves_email_from_account_id():
    from features.jira.services.training_service import provision_online_training_entra_group

    mock_jira = MagicMock()
    mock_jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "resolved@example.com"})
    mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "c-2"})
    mock_add_group = AsyncMock(return_value={"status": "already_member", "groupId": "mock-entra-group-id"})

    with patch("features.jira.services.training_service.settings") as mock_settings, \
         patch("features.jira.services.training_service._add_user_to_entra_group", mock_add_group):
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_settings.TRAINING_PRODUCT_NAME = "ASIP Designer Training"
        mock_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = "mock-entra-group-id"

        res = await provision_online_training_entra_group(
            mock_jira,
            {
                "requestTypeId": "999",
                "status": "Online-Training Approved",
                "trainingProduct": "ASIP Designer Training",
                "reporterAccountId": "acc-42",
            },
            "TEST-5004",
        )
        assert res == {"status": "already_member", "groupId": "mock-entra-group-id"}
        mock_add_group.assert_awaited_once_with("resolved@example.com", "mock-entra-group-id")
        # Already a member -> do not spam duplicate internal comment on retries
        mock_jira.add_jsm_comment.assert_not_awaited()


@pytest.mark.asyncio
async def test_online_training_approved_webhook_auth_and_execution():
    from features.jira.routes import online_training_asip_designer_approved
    from features.jira.schemas import OnlineTrainingApprovedRequest

    payload = OnlineTrainingApprovedRequest(
        issue_key="TEST-5005",
        reporter_email="customer@example.com",
    )

    with patch("features.jira.routes.settings") as mock_settings:
        mock_settings.INTERNAL_API_SECRET = "mock-secret"

        with pytest.raises(HTTPException) as exc:
            await online_training_asip_designer_approved(payload=payload, x_internal_secret="wrong")
        assert exc.value.status_code == 403

    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value={
        "key": "TEST-5005",
        "requestTypeId": "999",
        "status": "Online-Training Approved",
        "trainingProduct": "ASIP Designer Training",
        "reporterEmail": "customer@example.com",
    })
    mock_jira.add_jsm_comment = AsyncMock(return_value={"id": "c-3"})
    mock_add_group = AsyncMock(return_value={"status": "added", "groupId": "mock-entra-group-id"})

    with patch("features.jira.routes.settings") as mock_route_settings, \
         patch("features.jira.services.training_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.training_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.training_service.settings") as mock_svc_settings, \
         patch("features.jira.services.training_service._add_user_to_entra_group", mock_add_group):
        mock_route_settings.INTERNAL_API_SECRET = "mock-secret"
        mock_svc_settings.JIRA_PROJECT_KEY = "TEST"
        mock_svc_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "999"
        mock_svc_settings.TRAINING_PRODUCT_NAME = "ASIP Designer Training"
        mock_svc_settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID = "mock-entra-group-id"

        res = await online_training_asip_designer_approved(payload=payload, x_internal_secret="mock-secret")
        assert res["success"] is True
        assert res["issueKey"] == "TEST-5005"
        assert res["result"] == {"status": "added", "groupId": "mock-entra-group-id"}
        mock_add_group.assert_awaited_once_with("customer@example.com", "mock-entra-group-id")
        mock_jira.add_jsm_comment.assert_awaited_once_with(
            "TEST-5005",
            "User (customer@example.com) mapped to the group (ASIP Designer Training)",
            public=False,
        )

        # Invalid project key -> 400
        bad_proj_res = await online_training_asip_designer_approved(
            payload=OnlineTrainingApprovedRequest(issue_key="OTHER-1", reporter_email="customer@example.com"),
            x_internal_secret="mock-secret",
        )
        assert bad_proj_res.status_code == 400

        # Pre-condition failure (email mismatch) -> 400
        mismatch_res = await online_training_asip_designer_approved(
            payload=OnlineTrainingApprovedRequest(issue_key="TEST-5005", reporter_email="wrong@example.com"),
            x_internal_secret="mock-secret",
        )
        assert mismatch_res.status_code == 400

        # Entra provisioning failure -> 500
        mock_add_group.return_value = {"status": "failed", "error": "Graph API error"}
        entra_err_res = await online_training_asip_designer_approved(payload=payload, x_internal_secret="mock-secret")
        assert entra_err_res.status_code == 500


@pytest.mark.asyncio
async def test_activity_logger_notifies_online_bu_approvers_on_training_request_created():
    import asyncio
    from services.activity_logger import ActivityLogger

    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={
        "key": "TEST-5006",
        "summary": "ASIP Training Access",
        "trainingProduct": "ASIP Designer Training",
        "status": "Pending Online-Training Approval",
        "reporterAccountId": "acc-cust",
        "watchers": [],
        "internalCc": [],
        "emailList": [],
        "organizations": [{"id": "12", "name": "Acme Corp"}],
    })
    mock_jira.get_user_account_type = AsyncMock(return_value={"emailAddress": "customer@example.com"})
    mock_jira.get_user_organizations = AsyncMock(return_value={"values": [{"name": "Acme Corp"}]})
    mock_notify = AsyncMock()

    item = {
        "ticket_id": "TEST-5006",
        "action": "TRAINING_REQUEST_CREATED",
        "username": "Customer User",
        "timestamp": "2026-12-11T08:00:00+00:00",
        "metadata": [{"field": "Ticket", "ticketId": "TEST-5006", "summary": "Training Request created"}],
    }
    session_data = {
        "email": "customer@example.com",
        "accountType": "customer",
        "accountId": "acc-cust",
    }

    with patch("services.activity_logger.get_jira_client", return_value=mock_jira), \
         patch("services.activity_logger.notify_activity_change_async", mock_notify), \
         patch("features.jira.services.training_service.settings") as mock_settings:
        mock_settings.JIRA_ONLINE_BU_APPROVAL_USERS = "approver1@example.com, approver2@example.com"

        logger_inst = ActivityLogger()
        logger_inst.get_user_by_account_id = MagicMock(return_value=None)
        await logger_inst.send_email_notification("TEST-5006", item, session_data)
        await asyncio.sleep(0)

        mock_notify.assert_called_once()
        to_recipients = mock_notify.call_args.args[0]
        bcc_recipients = mock_notify.call_args.args[8]
        assert "customer@example.com" in to_recipients
        assert "approver1@example.com" not in to_recipients
        assert "approver2@example.com" not in to_recipients
        assert "approver1@example.com" in bcc_recipients
        assert "approver2@example.com" in bcc_recipients
        summary_html = mock_notify.call_args.args[1]
        assert mock_notify.call_args.kwargs["subject_prefix"] == "Online Training Request Created"
        assert "<li>Online Training requested for ASIP Designer Training</li>" in summary_html
        assert "<li>Status: Pending Online-Training Approval</li>" in summary_html


def test_is_portal_support_request_rejects_training_requests():
    from utils.jira_client import is_portal_support_request

    with patch("utils.jira_client.settings") as mock_settings:
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "139"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_ACCESS_REQUEST_TYPE_ID = "340"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "474"
        mock_settings.JIRA_SUPPORT_REQUEST_TYPE_ID = "104"

        assert is_portal_support_request({"requestTypeId": "474", "issuetype": {"name": "Training Request"}}) is False
        assert is_portal_support_request({"trainingProduct": "ASIP Designer Training"}) is False
        assert is_portal_support_request({"requestType": {"name": "Training Request"}}) is False
        assert is_portal_support_request({"requestTypeId": "104", "requestType": {"name": "Support Request"}}) is True


@pytest.mark.asyncio
async def test_jsm_project_fallback_selects_training_form():
    from utils.jira_client import JiraClient

    client = JiraClient()

    def make_resp(status_code, payload):
        resp = MagicMock(status_code=status_code)
        resp.json.return_value = payload
        return resp

    project_forms = [
        {"id": "eval-form-1", "name": "Eval Request Form"},
        {"id": "train-form-2", "name": "Online Training Request NDA Form"},
    ]

    with patch("utils.jira_client.settings") as mock_settings, \
         patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[
                 make_resp(404, {}),
                 make_resp(200, project_forms),
             ],
         ):
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "474"
        mock_settings.JIRA_TRAINING_FORM_ID = None
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_FORMS_API_URL = "https://api.atlassian.com/jira/forms/cloud/{cloud_id}"

        discovered_id = await client.get_jsm_request_type_form_id("474")
        assert discovered_id == "train-form-2"

    with patch("utils.jira_client.settings") as mock_settings, \
         patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[
                 make_resp(404, {}),
                 make_resp(200, project_forms),
                 make_resp(200, {"id": "train-form-2", "design": {"questions": {"q1": {}}}}),
             ],
         ):
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "474"
        mock_settings.JIRA_TRAINING_FORM_ID = None
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_FORMS_API_URL = "https://api.atlassian.com/jira/forms/cloud/{cloud_id}"

        design = await client.get_jsm_request_type_form_design("474")
        assert design == {"questions": {"q1": {}}, "_resolvedFormId": "train-form-2"}

    project_forms_with_form_id = [
        {"formId": "eval-form-1", "name": "Eval Request Form"},
        {"formId": "train-form-3", "name": "Online Training Request NDA Form"},
    ]
    with patch("utils.jira_client.settings") as mock_settings, \
         patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[
                 make_resp(404, {}),
                 make_resp(200, project_forms_with_form_id),
                 make_resp(200, {"id": "train-form-3", "design": {"questions": {"q2": {}}}}),
             ],
         ):
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "474"
        mock_settings.JIRA_TRAINING_FORM_ID = None
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_FORMS_API_URL = "https://api.atlassian.com/jira/forms/cloud/{cloud_id}"

        design = await client.get_jsm_request_type_form_design("474")
        assert design == {"questions": {"q2": {}}, "_resolvedFormId": "train-form-3"}

    unrelated_project_forms = [
        {"id": "eval-form-1", "name": "Eval Request Form"},
    ]
    with patch("utils.jira_client.settings") as mock_settings, \
         patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(
             client,
             "_execute_with_retry",
             new_callable=AsyncMock,
             side_effect=[
                 make_resp(404, {}),
                 make_resp(200, unrelated_project_forms),
                 make_resp(404, {}),
                 make_resp(200, unrelated_project_forms),
             ],
         ):
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_TRAINING_REQUEST_TYPE_ID = "474"
        mock_settings.JIRA_TRAINING_FORM_ID = None
        mock_settings.JIRA_PROJECT_KEY = "UN"
        mock_settings.JIRA_FORMS_API_URL = "https://api.atlassian.com/jira/forms/cloud/{cloud_id}"

        assert await client.get_jsm_request_type_form_id("474") is None
        assert await client.get_jsm_request_type_form_design("474") is None


@pytest.mark.asyncio
async def test_submit_jsm_form_discovers_training_form_instead_of_falling_back_to_gf_eval():
    from utils.jira_client import JiraClient

    client = JiraClient()
    http_client = MagicMock()
    http_client.__aenter__ = AsyncMock(return_value=http_client)
    http_client.__aexit__ = AsyncMock(return_value=False)

    empty_list_resp = MagicMock(status_code=200)
    empty_list_resp.json.return_value = []
    attach_resp = MagicMock(status_code=201, text="created")
    attach_resp.json.return_value = {"id": "attached-training-form"}
    submit_resp = MagicMock(status_code=204, text="")

    http_client.get = AsyncMock(return_value=empty_list_resp)
    http_client.post = AsyncMock(return_value=attach_resp)
    http_client.put = AsyncMock(return_value=submit_resp)

    with patch("utils.jira_client.settings") as mock_settings, \
         patch("utils.jira_client.httpx.AsyncClient", return_value=http_client), \
         patch.object(client, "get_cloud_id", return_value="cloud-123"), \
         patch.object(client, "get_jsm_request_type_form_id", AsyncMock(return_value="discovered-training-form")) as mock_discover:
        mock_settings.JIRA_FORMS_API_URL = "https://api.atlassian.com/jira/forms/cloud/{cloud_id}"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "200"
        mock_settings.JIRA_GF_EVAL_FORM_ID = "gf-eval-form-id"

        ok = await client.submit_jsm_form(
            "TEST-6001",
            {"q1": {"text": "Acme"}},
            form_template_id=None,
            request_type_id="474",
        )
        assert ok is True
        mock_discover.assert_awaited_once_with("474")
        assert http_client.post.call_args.kwargs["json"] == {
            "formTemplate": {"id": "discovered-training-form"}
        }

        # GF Eval request type still falls back to JIRA_GF_EVAL_FORM_ID without discovery
        mock_discover.reset_mock()
        http_client.post.reset_mock()
        ok_gf = await client.submit_jsm_form(
            "TEST-6002",
            {"q1": {"text": "Acme"}},
            form_template_id=None,
            request_type_id="200",
        )
        assert ok_gf is True
        mock_discover.assert_not_awaited()
        assert http_client.post.call_args.kwargs["json"] == {
            "formTemplate": {"id": "gf-eval-form-id"}
        }
