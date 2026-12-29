"""
Unit tests for features/jira/services/eval_service.py
"""
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from features.jira.services.eval_service import (
    _enrich_eval_status_duration,
    _provision_eval_license_access_request_user,
    _find_transition_to_status,
    _close_eval_license_ticket,
    _finalize_eval_license_access_request,
    _check_eval_license_request_eligibility,
    fetch_eval_license_products,
    get_eval_request_eligibility_result,
    fetch_evaluation_agreement,
    create_eval_license_request,
)
from features.jira.schemas import CreateEvalRequest, RequestFieldValuesModel


@pytest.mark.asyncio
async def test_enrich_eval_status_duration_non_agent_skipped():
    mock_jira = MagicMock()
    tickets = [{"issueKey": "UN-1", "requestTypeId": "100", "status": "In Progress"}]
    # Customer account type -> early return without doing changelog queries
    await _enrich_eval_status_duration(mock_jira, tickets, "customer")
    mock_jira.get_issue_activities.assert_not_called()


@pytest.mark.asyncio
async def test_enrich_eval_status_duration_agent_success():
    mock_jira = MagicMock()
    mock_jira.get_issue_activities = AsyncMock(return_value={
        "success": True,
        "data": []
    })

    tickets = [
        {"issueKey": "UN-10", "requestTypeId": "100", "status": "In Progress", "createdDate": "2026-11-01T00:00:00Z"},
        {"issueKey": "UN-11", "requestTypeId": "100", "status": "Resolved"}  # Terminal status skipped
    ]

    with patch("features.jira.services.eval_service.settings") as mock_settings, \
         patch("features.jira.services.eval_service.compute_days_in_status", return_value=3):
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "100"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "101"

        await _enrich_eval_status_duration(mock_jira, tickets, "atlassian")
        assert tickets[0].get("daysInStatus") == 3
        assert "daysInStatus" not in tickets[1]


@pytest.mark.asyncio
async def test_provision_eval_license_access_request_user():
    mock_jira = MagicMock()
    with patch("features.jira.services.eval_service._provision_jsm_customer_on_service_desk", new_callable=AsyncMock) as mock_jsm, \
         patch("features.jira.services.eval_service._add_user_to_entra_group", new_callable=AsyncMock) as mock_entra, \
         patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.EVAL_LICENSE_REQUESTER_GROUP_ID = "entra-grp-123"
        mock_jsm.return_value = {"customerCreated": True}
        mock_entra.return_value = {"added": True}

        res = await _provision_eval_license_access_request_user(jira_client=mock_jira, user_email="req@mips.com")
        assert res["customerCreated"] is True
        assert res["evalLicenseRequesterGroup"]["added"] is True


@pytest.mark.asyncio
async def test_find_transition_to_status_found():
    mock_jira = MagicMock()
    mock_jira.get_ticket_transitions = AsyncMock(return_value={
        "success": True,
        "transitions": [
            {"id": "11", "to": {"name": "In Progress"}},
            {"id": "22", "to": {"name": "Closed"}}
        ]
    })

    trans_id, _ = await _find_transition_to_status(mock_jira, "UN-1", frozenset({"closed"}))
    assert trans_id == "22"


@pytest.mark.asyncio
async def test_find_transition_to_status_not_found():
    mock_jira = MagicMock()
    mock_jira.get_ticket_transitions = AsyncMock(return_value={
        "success": True,
        "transitions": [{"id": "11", "to": {"name": "In Progress"}}]
    })

    trans_id, _ = await _find_transition_to_status(mock_jira, "UN-1", frozenset({"done", "closed"}))
    assert trans_id is None


@pytest.mark.asyncio
async def test_close_eval_license_ticket_success_with_hop():
    mock_jira = MagicMock()
    # Transition hops
    transitions_map = {
        "UN-1": {
            "success": True,
            "transitions": [
                {"id": "10", "to": {"name": "In Progress"}},
                {"id": "20", "to": {"name": "Closed"}}
            ]
        }
    }
    mock_jira.get_ticket_transitions = AsyncMock(side_effect=lambda k: transitions_map[k])
    mock_jira.transition_issue = AsyncMock(return_value={"success": True})

    res = await _close_eval_license_ticket(mock_jira, "UN-1")
    assert res["status"] == "closed"


@pytest.mark.asyncio
async def test_finalize_eval_license_access_request():
    mock_jira = MagicMock()
    mock_jira.add_jsm_comment = AsyncMock(return_value={"success": True})

    with patch("features.jira.services.eval_service._close_eval_license_ticket", new_callable=AsyncMock) as mock_close:
        mock_close.return_value = {"status": "closed"}

        res = await _finalize_eval_license_access_request(jira_client=mock_jira, issue_key="UN-1")
        assert res["comment"]["status"] == "added"
        assert res["close"]["status"] == "closed"


@pytest.mark.asyncio
async def test_check_eval_license_request_eligibility_missing_email():
    res = await _check_eval_license_request_eligibility(jira_client=MagicMock(), session_data={})
    assert res["canCreateEval"] is False
    assert res["reason"] == "missing_email"


@pytest.mark.asyncio
async def test_check_eval_license_request_eligibility_internal():
    res = await _check_eval_license_request_eligibility(
        jira_client=MagicMock(),
        session_data={"email": "emp@mips.com", "accountType": "readonlyagent"}
    )
    assert res["canCreateEval"] is True
    assert res["reason"] == "internal_user"


@pytest.mark.asyncio
async def test_check_eval_license_request_eligibility_customer_in_eval_group():
    mock_jira = MagicMock()
    with patch("features.jira.services.eval_service._resolve_account_info", new_callable=AsyncMock, return_value=("customer", "acc-1")), \
         patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.EVAL_LICENSE_REQUESTER_GROUP_ID = "eval-group-id"
        mock_jira.get_user_organizations = AsyncMock(return_value={"values": []})

        res = await _check_eval_license_request_eligibility(
            jira_client=mock_jira,
            session_data={"email": "cust@acme.com", "groups": ["eval-group-id"]}
        )
        assert res["canCreateEval"] is True
        assert res["inEvalLicenseRequesterGroup"] is True


@pytest.mark.asyncio
async def test_fetch_eval_license_products_success():
    mock_jira = MagicMock()
    mock_jira.get_service_desk_request_type_fields = AsyncMock(return_value={
        "requestTypeFields": [
            {
                "fieldId": "customfield_10354",
                "validValues": [{"id": "1", "value": "Eval Prod A", "label": "Eval Prod A"}]
            }
        ]
    })

    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.EVAL_PRODUCT_CUSTOM_FIELD", "customfield_10354"):
        res = await fetch_eval_license_products("100")
        assert len(res) == 1
        assert res[0]["value"] == "Eval Prod A"


@pytest.mark.asyncio
async def test_fetch_eval_license_products_no_client():
    with patch("features.jira.services.eval_service.get_jira_client", return_value=None):
        resp = await fetch_eval_license_products("100")
        assert resp.status_code == 500


@pytest.mark.asyncio
async def test_get_eval_request_eligibility_result():
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=False):
        resp = await get_eval_request_eligibility_result({"email": "a@b.com"})
        assert resp.status_code == 503

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=None):
        resp = await get_eval_request_eligibility_result({"email": "a@b.com"})
        assert resp.status_code == 500

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock) as mock_chk:
        mock_chk.return_value = {"canCreateEval": True}
        res = await get_eval_request_eligibility_result({"email": "a@b.com"})
        assert res["success"] is True
        assert res["canCreateEval"] is True


@pytest.mark.asyncio
async def test_fetch_evaluation_agreement():
    mock_repo = MagicMock()
    mock_repo.get_latest_agreement.return_value = {"version": "1.0", "content": "Agreement text"}
    mock_repo.get_agreement_by_version.return_value = {"version": "0.9", "content": "Old agreement"}

    with patch("features.jira.services.eval_service.get_evaluation_agreement_repo", return_value=mock_repo):
        resp_latest = await fetch_evaluation_agreement()
        assert resp_latest.status_code == 200

        resp_v = await fetch_evaluation_agreement("0.9")
        assert resp_v.status_code == 200


@pytest.mark.asyncio
async def test_create_eval_license_request_not_eligible():
    req = CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request")
    )

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock) as mock_chk:
        mock_chk.return_value = {"canCreateEval": False}

        resp = await create_eval_license_request(req, {"email": "cust@other.com"})
        assert resp.status_code == 403


@pytest.mark.asyncio
async def test_create_eval_license_request_success():
    req = CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request")
    )
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={
        "issueKey": "ATLPORTAL-777",
        "issueId": "10777"
    })

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock) as mock_chk, \
         patch("features.jira.services.eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-99"), \
         patch("features.jira.services.eval_service.activity_logger") as mock_logger:
        mock_chk.return_value = {"canCreateEval": True}
        mock_logger.log = AsyncMock()

        res = await create_eval_license_request(req, {"email": "user@mips.com", "displayName": "User"})
        assert isinstance(res, dict)
        assert res.get("issueKey") == "ATLPORTAL-777" or res.get("success") is True


# ============================================================================
# run_trade_compliance_approved
# ============================================================================

from features.jira.services.eval_service import (
    run_trade_compliance_approved,
    set_eval_artifactory_permissions,
    update_eval_form_answers,
)
from features.jira.schemas import (
    EvalLicenseApprovedRequest,
    SetArtifactoryPermissionsRequest,
    UpdateEvalFormRequest,
    EvalForm,
    EvalFormAnswer,
)
from fastapi import HTTPException


@pytest.mark.asyncio
async def test_run_trade_compliance_approved_success():
    payload = EvalLicenseApprovedRequest(issue_key="STAR-101", reporter_email="rep@example.com")
    with patch("features.jira.services.eval_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.eval_service.run", new_callable=AsyncMock) as mock_run:
        mock_run.return_value = {"provisioned": True}
        res = await run_trade_compliance_approved(payload)
        assert res.status_code == 200


@pytest.mark.asyncio
async def test_run_trade_compliance_approved_value_error():
    payload = EvalLicenseApprovedRequest(issue_key="STAR-101", reporter_email="rep@example.com")
    with patch("features.jira.services.eval_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.eval_service.run", side_effect=ValueError("User not found")):
        res = await run_trade_compliance_approved(payload)
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_run_trade_compliance_approved_exception():
    payload = EvalLicenseApprovedRequest(issue_key="STAR-101", reporter_email="rep@example.com")
    with patch("features.jira.services.eval_service.get_jira_client", return_value=MagicMock()), \
         patch("features.jira.services.eval_service.run", side_effect=Exception("Database boom")):
        res = await run_trade_compliance_approved(payload)
        assert res.status_code == 500


# ============================================================================
# set_eval_artifactory_permissions
# ============================================================================

@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_unsupported_request_type():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "unsupported-999"})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "eval-1"
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "gf-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_missing_product():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "eval-1", "evalLicenseProduct": ""})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "eval-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_missing_site_id():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "eval-1", "evalLicenseProduct": "ProdA", "siteId": ""})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings:
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "eval-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_no_entra_group():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "eval-1", "evalLicenseProduct": "ProdA", "siteId": "SITE123"})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings, \
         patch("features.jira.services.eval_service._find_entra_group_by_site_id", new_callable=AsyncMock, return_value=None):
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "eval-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 400


@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_success():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "eval-1", "evalLicenseProduct": "ProdA", "siteId": "SITE123"})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings, \
         patch("features.jira.services.eval_service._find_entra_group_by_site_id", new_callable=AsyncMock, return_value={"displayName": "partner-group"}), \
         patch("features.jira.services.eval_service.set_artifactory_permissions", new_callable=AsyncMock, return_value={"status": "ok"}):
        mock_settings.JIRA_EVAL_REQUEST_TYPE_ID = "eval-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 200


@pytest.mark.asyncio
async def test_set_eval_artifactory_permissions_artifactory_fail():
    payload = SetArtifactoryPermissionsRequest(issue_key="STAR-102")
    mock_jira = MagicMock()
    mock_jira.get_ticket_full_details = AsyncMock(return_value={"requestTypeId": "gf-1", "gfEvalProduct": ["ProdA"], "siteId": "SITE123"})
    with patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service.settings") as mock_settings, \
         patch("features.jira.services.eval_service._find_entra_group_by_site_id", new_callable=AsyncMock, return_value={"displayName": "partner-group"}), \
         patch("features.jira.services.eval_service.set_artifactory_permissions", new_callable=AsyncMock, return_value={"status": "error"}):
        mock_settings.JIRA_GF_EVAL_REQUEST_TYPE_ID = "gf-1"
        res = await set_eval_artifactory_permissions(payload)
        assert res.status_code == 500


# ============================================================================
# update_eval_form_answers
# ============================================================================

@pytest.mark.asyncio
async def test_update_eval_form_answers_jira_disabled():
    form = UpdateEvalFormRequest(answers={}, summary="Summary", evalProductId="p1", licenseType="lic", evalDuration=30)
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=False):
        res = await update_eval_form_answers("STAR-103", form, {})
        assert res.status_code == 503


@pytest.mark.asyncio
async def test_update_eval_form_answers_no_client():
    form = UpdateEvalFormRequest(answers={}, summary="Summary", evalProductId="p1", licenseType="lic", evalDuration=30)
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=None):
        with pytest.raises(HTTPException) as exc:
            await update_eval_form_answers("STAR-103", form, {})
        assert exc.value.status_code == 500


@pytest.mark.asyncio
async def test_update_eval_form_answers_ticket_not_found():
    form = UpdateEvalFormRequest(answers={}, summary="Summary", evalProductId="p1", licenseType="lic", evalDuration=30)
    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value=None)
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira):
        with pytest.raises(HTTPException) as exc:
            await update_eval_form_answers("STAR-103", form, {})
        assert exc.value.status_code == 404


@pytest.mark.asyncio
async def test_update_eval_form_answers_status_not_rework():
    form = UpdateEvalFormRequest(answers={}, summary="Summary", evalProductId="p1", licenseType="lic", evalDuration=30)
    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value={"status": "In Progress"})
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira):
        res = await update_eval_form_answers("STAR-103", form, {})
        assert res.status_code == 409


@pytest.mark.asyncio
async def test_update_eval_form_answers_unauthorized_user():
    form = UpdateEvalFormRequest(answers={}, summary="Summary", evalProductId="p1", licenseType="lic", evalDuration=30)
    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value={
        "status": "sent back to requestor for rework",
        "reporter": {"emailAddress": "orig@example.com", "accountId": "acc-1"}
    })
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira):
        with pytest.raises(HTTPException) as exc:
            await update_eval_form_answers("STAR-103", form, {"email": "different@example.com", "accountId": "acc-2"})
        assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_update_eval_form_answers_success():
    form = UpdateEvalFormRequest(
        answers={"q1": EvalFormAnswer(text="answer 1")},
        summary="Summary",
        evalProductId="p1",
        licenseType="lic",
        evalDuration=30
    )
    mock_jira = MagicMock()
    mock_jira.get_ticket_by_key = AsyncMock(return_value={
        "status": "sent back to requestor for rework",
        "reporter": {"emailAddress": "orig@example.com"},
        "requestTypeId": "rt-10"
    })
    mock_jira.update_issue = AsyncMock(return_value={"success": True})
    mock_jira.submit_jsm_form = AsyncMock(return_value=True)

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira):
        res = await update_eval_form_answers("STAR-103", form, {"email": "orig@example.com"})
        assert res == {"success": True}


# ============================================================================
# create_eval_license_request extended branches
# ============================================================================

@pytest.mark.asyncio
async def test_create_eval_license_request_with_audit_and_license():
    req = CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        licenseType="Evaluation",
        agreementVersion="2.0",
        form=EvalForm(answers={"q1": EvalFormAnswer(text="Test")}),
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request", organizations=[1])
    )
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"issueKey": "ATLPORTAL-888"})
    mock_jira._make_request = AsyncMock(return_value={})
    mock_jira.submit_jsm_form = AsyncMock(return_value=True)
    mock_jira.get_issue_created = AsyncMock(return_value="2026-11-01T12:00:00.000+0000")
    mock_jira.add_platform_comment = AsyncMock(return_value={"success": True})

    mock_audit = MagicMock()

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock, return_value={"canCreateEval": True}), \
         patch("features.jira.services.eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-88"), \
         patch("features.jira.services.eval_service.activity_logger") as mock_logger, \
         patch("features.jira.services.eval_service.ORGANIZATIONS_CUSTOM_FIELD", "organizations"), \
         patch("features.jira.services.eval_service.EVAL_LICENSE_TYPE_CUSTOM_FIELD", "customfield_license"), \
         patch("services.activity_logger.log_comment_activity", new_callable=AsyncMock), \
         patch("features.jira.services.eval_service.get_agreement_acceptance_audit_service", return_value=mock_audit):
        mock_logger.log = AsyncMock()

        res = await create_eval_license_request(req, {"email": "user@mips.com", "displayName": "User", "id": "acc-88"})
        assert res["success"] is True
        assert res["data"]["issueKey"] == "ATLPORTAL-888"
        mock_audit.record_acceptance.assert_called_once()
        assert res["agreementCommentPosted"] is True
        comment = str(mock_jira.add_platform_comment.call_args.kwargs["body_adf"])
        assert "user@mips.com accepted the Software Evaluation Agreement on Nov 1, 2026, 12:00:00 PM UTC (Agreement Version: 2.0)" in comment


@pytest.mark.asyncio
async def test_create_eval_license_request_ticket_creation_error():
    req = CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request")
    )
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value={"error": "INVALID_INPUT", "status_code": 400})

    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock, return_value={"canCreateEval": True}), \
         patch("features.jira.services.eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-88"):
        res = await create_eval_license_request(req, {"email": "user@mips.com", "displayName": "User"})
        assert res.status_code == 400


def _submission_request():
    return CreateEvalRequest(
        serviceDeskId="100",
        requestTypeId="200",
        requestFieldValues=RequestFieldValuesModel(summary="Eval Request"),
        submissionId="4f1c2b3a-9d8e-4c7b-a6f5-0e1d2c3b4a59",
    )


async def _create_with_store(store, create_result):
    mock_jira = MagicMock()
    mock_jira.create_service_desk_ticket = AsyncMock(return_value=create_result)
    mock_jira._make_request = AsyncMock(return_value={})
    mock_jira.get_issue_created = AsyncMock(return_value="2026-12-21T08:00:00.000+0000")
    with patch("features.jira.services.eval_service.is_jira_enabled", return_value=True), \
         patch("features.jira.services.eval_service.get_jira_client", return_value=mock_jira), \
         patch("features.jira.services.eval_service._check_eval_license_request_eligibility", new_callable=AsyncMock, return_value={"canCreateEval": True}), \
         patch("features.jira.services.eval_service._ensure_requester_account_id", new_callable=AsyncMock, return_value="acc-88"), \
         patch("features.jira.services.eval_service.get_draft_store", return_value=store), \
         patch("features.jira.services.eval_service.activity_logger") as mock_logger:
        mock_logger.log = AsyncMock()
        res = await create_eval_license_request(_submission_request(), {"email": "User@mips.com", "displayName": "User"})
    return res, mock_jira


@pytest.mark.asyncio
async def test_create_eval_license_request_records_submission_right_after_create():
    store = MagicMock()
    store.claim_submission.return_value = None

    res, jira = await _create_with_store(store, {"issueKey": "UN-8082"})

    assert res["success"] is True and res["data"]["issueKey"] == "UN-8082"
    store.claim_submission.assert_called_once_with("user@mips.com", "4f1c2b3a-9d8e-4c7b-a6f5-0e1d2c3b4a59")
    store.complete_submission.assert_called_once_with("user@mips.com", "4f1c2b3a-9d8e-4c7b-a6f5-0e1d2c3b4a59", "UN-8082")
    assert "submissionId" not in jira.create_service_desk_ticket.call_args.args[0]


@pytest.mark.asyncio
async def test_create_eval_license_request_repeated_submission_returns_existing_ticket():
    store = MagicMock()
    store.claim_submission.return_value = {"status": "created", "issueKey": "UN-8082"}

    res, jira = await _create_with_store(store, {"issueKey": "UN-8083"})

    jira.create_service_desk_ticket.assert_not_called()
    assert res["success"] is True and res["data"]["issueKey"] == "UN-8082"
    assert res["duplicateSubmission"] is True
    store.delete.assert_called_once_with("user@mips.com", "new")


@pytest.mark.asyncio
async def test_create_eval_license_request_connection_error_keeps_submission_pending():
    store = MagicMock()
    store.claim_submission.return_value = None

    res, _ = await _create_with_store(store, {"error": "ReadTimeout", "status_code": 500, "type": "CONNECTION_ERROR"})

    assert res.status_code == 500
    store.release_submission.assert_not_called()
    store.complete_submission.assert_not_called()


@pytest.mark.asyncio
async def test_create_eval_license_request_submission_in_progress_returns_409():
    store = MagicMock()
    store.claim_submission.return_value = {"status": "pending"}

    res, jira = await _create_with_store(store, {"issueKey": "UN-8083"})

    jira.create_service_desk_ticket.assert_not_called()
    assert res.status_code == 409


@pytest.mark.asyncio
async def test_create_eval_license_request_failed_create_releases_submission():
    store = MagicMock()
    store.claim_submission.return_value = None

    res, _ = await _create_with_store(store, {"error": "INVALID_INPUT", "status_code": 400})

    assert res.status_code == 400
    store.release_submission.assert_called_once_with("user@mips.com", "4f1c2b3a-9d8e-4c7b-a6f5-0e1d2c3b4a59")
    store.complete_submission.assert_not_called()


def test_claim_submission_returns_existing_record_when_already_claimed():
    from botocore.exceptions import ClientError
    from features.jira.services.evaluation.intake_repo import EvalDraftStore

    repo = MagicMock()
    repo.create_item.side_effect = ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
    repo.get_item.return_value = {"status": "created", "issueKey": "UN-8082"}
    store = EvalDraftStore(repo)

    assert store.claim_submission("user@mips.com", "sub-12345678") == {"status": "created", "issueKey": "UN-8082"}
    repo.get_item.assert_called_once_with(key={"pk": "user@mips.com", "sk": "SUBMISSION#sub-12345678"})

    repo.create_item.side_effect = None
    assert store.claim_submission("user@mips.com", "sub-87654321") is None


def test_release_submission_defines_condition_placeholders():
    from features.jira.services.evaluation.intake_repo import EvalDraftStore

    repo = MagicMock()
    EvalDraftStore(repo).release_submission("user@mips.com", "sub-12345678")

    kwargs = repo.delete_item.call_args.kwargs
    assert kwargs["key"] == {"pk": "user@mips.com", "sk": "SUBMISSION#sub-12345678"}
    assert "#status" in kwargs["condition_expression"] and ":pending" in kwargs["condition_expression"]
    assert kwargs["expression_attribute_names"] == {"#status": "status"}
    assert kwargs["expression_attribute_values"] == {":pending": "pending"}
