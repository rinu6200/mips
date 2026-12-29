import asyncio

import json
import traceback
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from typing import Any, Dict, List, Optional, Tuple

from botocore.exceptions import ClientError

from config.constants import (
    EVAL_DURATION_CUSTOM_FIELD,
    EVAL_LICENSE_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    GTC_ONLY_SOURCE_STATUSES,
    GTC_ONLY_TARGET_STATUSES,
    ORGANIZATIONS_CUSTOM_FIELD,
    RESUBMITTED_FOR_REVIEW,
    SENT_BACK_FOR_REWORK,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.adf_helper import _resolve_description_adf_field
from features.jira.helpers.helper import (
    _add_user_to_entra_group,
    _ensure_requester_account_id,
    _has_original,
    _is_gtc_user,
    _is_ticket_requestor,
    _latest_snapshot,
    _next_sort_value,
    _normalize_workflow_status,
    _plain_dynamo_value,
    _provision_jsm_customer_on_service_desk,
    _public_submission,
    _resolve_account_info,
    _snapshot_from_ticket,
    _submission_differs,
    _version_sort_key,
    build_submission_versions,
    submission_label,
)
from features.jira.schemas import (
    CreateEvalRequest,
    EvalLicenseApprovedRequest,
    SetArtifactoryPermissionsRequest,
    UpdateEvalFormRequest,
)
from services.eval_license_automation import (_find_entra_group_by_site_id,set_artifactory_permissions,run)
from services.evaluation_agreement_repo import get_evaluation_agreement_repo
from services.agreement_acceptance_audit_service import (get_agreement_acceptance_audit_service,jira_timestamp_to_utc_iso)
from services.activity_logger import ActivityLogger
from services.dynamodb_crud_template import get_table_repo
from features.jira.services.evaluation.intake_repo import get_draft_store
from features.jira.helpers.submission import post_agreement_acceptance_comment
from utils.jira_client import compute_days_in_status, get_jira_client
from utils.logger import logger

activity_logger = ActivityLogger()


async def _enrich_eval_status_duration(
    jira_client: Any,
    tickets: List[Dict[str, Any]],
    account_type: Optional[str],
) -> None:
    """
    Attaches daysInStatus to eval/GF-eval tickets in the current page's results.
    Agent view only — customers get zero extra cost. Terminal statuses (Resolved,
    Declined) and non-eval rows are skipped before any changelog call is made, so
    cost scales with eval-row density on the page, not page size.
    """
    if account_type not in ("atlassian", "readonlyagent"):
        return

    TERMINAL_STATUSES = {"resolved", "declined"}
    eval_type_ids = {str(settings.JIRA_EVAL_REQUEST_TYPE_ID), str(settings.JIRA_GF_EVAL_REQUEST_TYPE_ID)}

    targets = [
        t for t in tickets
        if str(t.get("requestTypeId")) in eval_type_ids
        and (t.get("status") or "").lower() not in TERMINAL_STATUSES
    ]
    if not targets:
        return

    results = await asyncio.gather(*[
        jira_client.get_issue_activities(t["issueKey"]) for t in targets
    ], return_exceptions=True)

    for ticket, res in zip(targets, results):
        if isinstance(res, Exception):
            logger.warning(f"[eval_service] [_enrich_eval_status_duration][{ticket.get('issueKey')}] ✗ changelog {res}")
            continue
        if isinstance(res, dict) and res.get("success"):
            ticket["daysInStatus"] = compute_days_in_status(res.get("data"), ticket.get("createdDate"))


async def _provision_eval_license_access_request_user(
    *,
    jira_client: Any,
    user_email: str,
) -> Dict[str, Any]:
    """
    After an access-request ticket with No Site ID + Eval License option:
    1) Ensure JSM customer exists and is on the UN service desk (no organization).
    2) Add the user to EvalLicenseRequester Entra group (NOT AccessRequestUsers).
    """
    email = (user_email or "").strip()
    result = await _provision_jsm_customer_on_service_desk(jira_client, email)
    group_id = (settings.EVAL_LICENSE_REQUESTER_GROUP_ID or "").strip()
    result["evalLicenseRequesterGroup"] = await _add_user_to_entra_group(email, group_id)
    return result


_EVAL_LICENSE_CLOSE_STATUSES = frozenset(
    {"done", "closed", "complete", "completed", "resolved", "cancelled", "canceled"}
)
_EVAL_LICENSE_INTERMEDIATE_STATUSES = frozenset({"in progress"})


async def _find_transition_to_status(
    jira_client: Any, issue_key: str, target_statuses: frozenset,
) -> tuple[Optional[str], Optional[Dict[str, Any]]]:
    """Return (transition_id, raw_transitions_response) for a transition whose target matches target_statuses."""
    try:
        transitions_resp = await jira_client.get_ticket_transitions(issue_key)
    except Exception as exc:
        logger.warning(f"[eval_service] [_find_transition_to_status][{issue_key}] ✗ {exc}")
        return None, None

    if not transitions_resp.get("success"):
        return None, transitions_resp

    for transition in transitions_resp.get("transitions") or []:
        to_status = ((transition.get("to") or {}).get("name") or "").strip().lower()
        if to_status in target_statuses:
            transition_id = str(transition.get("id") or "").strip()
            if transition_id:
                return transition_id, transitions_resp

    return None, transitions_resp


async def _close_eval_license_ticket(jira_client: Any, issue_key: str) -> Dict[str, Any]:
    """
    Close the ticket. This project's workflow has no direct close transition
    from a freshly-created ticket's status ("New") — it must first move
    through an intermediate status (e.g. "In Progress") before a closed-like
    transition becomes available, so hop through it before checking for close.
    """
    hop_id, _ = await _find_transition_to_status(
        jira_client, issue_key, _EVAL_LICENSE_INTERMEDIATE_STATUSES,
    )
    if hop_id:
        hop_res = await jira_client.transition_issue(issue_key, hop_id)
        if not hop_res.get("success"):
            return {
                "status": "failed",
                "error": f"Failed to move to intermediate status: {hop_res.get('error')}",
                "transitionId": hop_id,
            }

    transition_id, _ = await _find_transition_to_status(
        jira_client, issue_key, _EVAL_LICENSE_CLOSE_STATUSES,
    )

    if not transition_id:
        approve_id = str(settings.JSM_TRANSITION_APPROVE_ID or "").strip()
        if not approve_id:
            return {"status": "failed", "error": "No close transition found"}
        transition_id = approve_id

    transition_res = await jira_client.transition_issue(issue_key, transition_id)
    if transition_res.get("success"):
        return {"status": "closed", "transitionId": transition_id}
    return {
        "status": "failed",
        "error": transition_res.get("error"),
        "transitionId": transition_id,
    }


async def _finalize_eval_license_access_request(
    *,
    jira_client: Any,
    issue_key: str,
) -> Dict[str, Any]:
    """
    Comment on ticket (public, customer-visible) and close it.
    """
    comment_text = (
        "Your Access Request for Eval License has been approved. Click Create New "
        "Request → Create Eval Request to submit a new Eval License Request."
    )
    actions: Dict[str, Any] = {
        "comment": {"status": "skipped"},
        "close": {"status": "skipped"},
    }

    # Public comment — visible to the customer, triggers the standard Jira notification.
    comment_res = await jira_client.add_jsm_comment(issue_key, comment_text, public=True)
    if comment_res.get("success"):
        actions["comment"] = {"status": "added"}
    else:
        actions["comment"] = {"status": "failed", "error": comment_res.get("error")}

    actions["close"] = await _close_eval_license_ticket(jira_client, issue_key)

    return actions


async def _check_eval_license_request_eligibility(
    *,
    jira_client: Any,
    session_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Eval License Request may be created when:
    - User is a JSM customer, AND
    - User belongs to a JSM organization OR the EvalLicenseRequester Entra group.
    Internal (atlassian) users are always allowed.
    """
    user_email = (session_data.get("email") or "").strip()
    user_groups = session_data.get("groups") or []
    eval_group_id = (settings.EVAL_LICENSE_REQUESTER_GROUP_ID or "").strip()

    if not user_email:
        return {
            "canCreateEval": False,
            "isJsmCustomer": False,
            "hasJsmOrganization": False,
            "inEvalLicenseRequesterGroup": False,
            "reason": "missing_email",
        }

    session_account_type = session_data.get("accountType") if session_data else None
    if session_account_type == "readonlyagent":
        return {
            "canCreateEval": True,
            "isJsmCustomer": False,
            "hasJsmOrganization": False,
            "inEvalLicenseRequesterGroup": False,
            "reason": "internal_user",
        }

    # _resolve_account_info retries internally when the session has no cached
    # account info yet, absorbing Jira search-index lag right after a
    # brand-new JSM customer account is created.
    account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

    if account_type in ("atlassian", "readonlyagent"):
        return {
            "canCreateEval": True,
            "isJsmCustomer": False,
            "hasJsmOrganization": False,
            "inEvalLicenseRequesterGroup": False,
            "reason": "internal_user",
        }

    is_jsm_customer = account_type == "customer" and bool(account_id)
    in_eval_group = bool(eval_group_id and eval_group_id in user_groups)

    has_jsm_org = False
    if is_jsm_customer:
        orgs_resp = await jira_client.get_user_organizations(account_id)
        has_jsm_org = bool((orgs_resp or {}).get("values"))

    can_create = in_eval_group or (is_jsm_customer and has_jsm_org)
    reason = "eligible"
    if not can_create:
        reason = "not_jsm_customer" if not is_jsm_customer else "no_org_and_not_in_eval_group"

    return {
        "canCreateEval": can_create,
        "isJsmCustomer": is_jsm_customer,
        "hasJsmOrganization": has_jsm_org,
        "inEvalLicenseRequesterGroup": in_eval_group,
        "reason": reason,
    }


async def fetch_eval_license_products(request_type_id: str):
    """
    Fetch the list of available Eval License Products from the
    Jira custom field 'customfield_10354' for a specific request type.
    """
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        product_field = next((f for f in fields if f.get("fieldId") == EVAL_PRODUCT_CUSTOM_FIELD), None)
        
        if not product_field:
            return []

        valid_values = product_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id")),
                "label": str(val.get("label") or val.get("name") or val.get("value"))
            }
            for val in valid_values
        ]

    except Exception as e:
        logger.error(f"[eval_service] [fetch_eval_license_products][{request_type_id}] ✗ {e}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

async def get_eval_request_eligibility_result(session_data: Dict[str, Any]):
    """Return whether the logged-in user may create an Eval License Request."""
    if not is_jira_enabled():
        return JSONResponse(
            status_code=503,
            content={"canCreateEval": False, "reason": "jira_not_configured"},
        )

    jira_client = get_jira_client()
    if not jira_client:
        return JSONResponse(
            status_code=500,
            content={"canCreateEval": False, "reason": "jira_client_unavailable"},
        )

    eligibility = await _check_eval_license_request_eligibility(
        jira_client=jira_client,
        session_data=session_data,
    )
    return {"success": True, **eligibility}

async def fetch_evaluation_agreement(version: Optional[str] = None):
    """
    Get Software Evaluation Agreement content (latest or specific version)
    """
    try:
        repo = get_evaluation_agreement_repo()
        
        if version:
            data = repo.get_agreement_by_version(version)
        else:
            data = repo.get_latest_agreement()
            
        return JSONResponse(status_code=200, content=data)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[eval_service] [fetch_evaluation_agreement] ✗ {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch evaluation agreement")

async def _existing_submission_response(jira_client: Any, existing: Dict[str, Any], submission_id: str, owner: str):
    """Answer a repeated submit: the ticket already created for it, or 409 while it is still being created."""
    issue_key = existing.get("issueKey")
    if existing.get("status") != "created" or not issue_key:
        logger.info(f"[eval_service] [create_eval_license_request] submission={submission_id} still in progress")
        return JSONResponse(
            status_code=409,
            content={
                "success": False,
                "code": "submission_in_progress",
                "error": "This evaluation request is still being submitted. Please wait a few minutes, then check My Tickets before submitting again.",
            },
        )
    logger.info(f"[eval_service] [create_eval_license_request][{issue_key}] submission={submission_id} already created; returning it")
    # The wizard may have re-saved the draft after the first response was lost; it is submitted now.
    try:
        get_draft_store().delete(owner, "new")
    except Exception as exc:
        logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] draft cleanup failed: {exc}")
    response: Dict[str, Any] = {
        "success": True,
        "message": "Evaluation request already created",
        "data": {"issueKey": issue_key},
        "ticketCreatedAt": None,
        "duplicateSubmission": True,
        # The first attempt already wrote the agreement comment.
        "agreementCommentPosted": True,
    }
    try:
        response["ticketCreatedAt"] = await jira_client.get_issue_created(issue_key)
    except Exception as exc:
        logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] created date lookup failed: {exc}")
    return response


async def create_eval_license_request(
    request: CreateEvalRequest,
    session_data: Dict[str, Any],
    http_request: Optional[Request] = None,
):
    """
    Create a new Evaluation Request in JIRA
    """
    try:
        user_email = session_data.get("email", "unknown")
        user_display_name = session_data.get("displayName", "unknown")
        logger.info(f"[eval_service] [create_eval_license_request] started user={user_display_name} email={user_email}")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"error": "Service Unavailable", "details": "JIRA is not configured"}
            )
        
        body = request.model_dump(exclude_none=True, by_alias=True)
        body.pop("licenseType", None)
        # Not a Jira field - captured for our own audit record only, strip before sending to Jira.
        agreement_version = body.pop("agreementVersion", None)
        agreement_time_zone = body.pop("agreementTimeZone", None)
        body.pop("submissionId", None)
        # APINTAKE-49 intake is stored by Atlas, not sent to Jira as-is.
        body.pop("intake", None)

        logger.info(f"[eval_service] [create_eval_license_request] payload serviceDeskId={body.get('serviceDeskId')} requestTypeId={body.get('requestTypeId')} raiseOnBehalfOf={body.get('raiseOnBehalfOf')} requestFieldValues={body.get('requestFieldValues')}")

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(
                status_code=500,
                content={"error": "Internal Server Error", "details": "JIRA client not available"}
            )

        eligibility = await _check_eval_license_request_eligibility(
            jira_client=jira_client,
            session_data=session_data,
        )
        if not eligibility.get("canCreateEval"):
            return JSONResponse(
                status_code=403,
                content={
                    "success": False,
                    "error": "You are not authorized to create an Eval License Request",
                    "details": eligibility,
                },
            )

        intake_payload = None
        intake_template = None
        jira_form_state = None
        if request.intake is not None:
            from features.jira.services.evaluation.intake_service import prepare_intake

            intake_payload, intake_template, intake_error = await prepare_intake(request.intake, session_data, http_request=http_request)
            if intake_error:
                return intake_error
            # The intake replaces the legacy ProForma questionnaire. The summary description is
            # written after creation because the Eval request type may not expose Description
            # on its portal request form, and Jira rejects the whole create in that case.
            body.pop("form", None)

        # Resolve numeric media IDs in description ADF to UUIDs if it is ADF
        if isinstance(body, dict) and "requestFieldValues" in body:
            desc = body["requestFieldValues"].get("description")
            if isinstance(desc, dict) and desc.get("type") == "doc":
                body["isAdfRequest"] = True
                body["requestFieldValues"]["description"] = await _resolve_description_adf_field(
                    desc, jira_client
                )

        requester_account_id = await _ensure_requester_account_id(jira_client, user_email)
        if requester_account_id:
            body["raiseOnBehalfOf"] = requester_account_id
            logger.info(
                f"[eval_service] [create_eval_license_request] raiseOnBehalfOf email={user_email} accountId={requester_account_id}"
            )
        else:
            logger.warning(
                f"[eval_service] [create_eval_license_request] no accountId for email={user_email}; "
                f"raiseOnBehalfOf={body.get('raiseOnBehalfOf')}"
            )

        submission_id = request.submissionId
        submission_owner = (user_email or "").strip().lower()
        submission_claimed = False
        if submission_id and submission_owner:
            try:
                existing_submission = get_draft_store().claim_submission(submission_owner, submission_id)
            except Exception as exc:
                # Never block ticket creation on the idempotency store.
                logger.error(f"[eval_service] [create_eval_license_request] ✗ submission claim submission={submission_id} {exc}")
            else:
                if existing_submission is not None:
                    return await _existing_submission_response(jira_client, existing_submission, submission_id, submission_owner)
                submission_claimed = True

        def _settle_submission(created_key: Optional[str]) -> None:
            if not submission_claimed:
                return
            try:
                if created_key:
                    get_draft_store().complete_submission(submission_owner, submission_id, created_key)
                else:
                    get_draft_store().release_submission(submission_owner, submission_id)
            except Exception as exc:
                logger.error(f"[eval_service] [create_eval_license_request] ✗ submission record submission={submission_id} issue={created_key} {exc}")

        # Create eval request
        created_request = await jira_client.create_service_desk_ticket(body)
        created_key = created_request.get("issueKey") if created_request and "error" not in created_request else None
        if created_key:
            # Record the ticket before the slow follow-up steps so a repeated submit returns it.
            _settle_submission(created_key)
        elif (created_request or {}).get("type") != "CONNECTION_ERROR":
            _settle_submission(None)
        # A timed-out/reset create may still have created the ticket in Jira: keep the claim pending
        # so repeats get 409 until its lease expires instead of creating a possible duplicate.

        if created_request and not "error" in created_request:
            issue_key = created_request.get("issueKey")
            logger.info(f"[eval_service] [create_eval_license_request][{issue_key}] ✓ created by={user_display_name} email={user_email}")
            # Extract orgId from requestFieldValues for secondary update
            org_ids = body.get("requestFieldValues", {}).get(ORGANIZATIONS_CUSTOM_FIELD)
            
            if not org_ids:
                logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] organization missing from payload")
            
            if issue_key and org_ids:
                logger.info(f"[eval_service] [create_eval_license_request][{issue_key}] organization update orgs={org_ids}")
                # We use the standard Issue Update API which we verified works with the Bearer token
                update_payload = {
                    "fields": {
                        ORGANIZATIONS_CUSTOM_FIELD: org_ids
                    }
                }
                await jira_client._make_request(
                    "PUT", 
                    f"/rest/api/3/issue/{issue_key}", 
                    json_data=update_payload,
                    force_basic=False # Use Bearer token which we verified has permissions for this
                )

            if issue_key and request.licenseType and EVAL_LICENSE_TYPE_CUSTOM_FIELD:
                license_update = {
                    EVAL_LICENSE_TYPE_CUSTOM_FIELD: {
                        "value": request.licenseType.strip()
                    }
                }
                try:
                    await jira_client._make_request(
                        "PUT",
                        f"/rest/api/3/issue/{issue_key}",
                        json_data={"fields": license_update},
                        force_basic=False,
                    )
                except Exception as exc:
                    logger.error(
                        f"[eval_service] [create_eval_license_request][{issue_key}] ✗ license type update {exc}",
                        exc_info=True,
                    )
            
            # Submit JSM Form answers if provided
            if issue_key and intake_payload is None and request.form and request.form.answers:
                logger.info(f"[eval_service] [create_eval_license_request][{issue_key}] submitting form answers")
                # Convert answers to dict for the client
                answers_dict = {k: v.model_dump(exclude_none=True) for k, v in request.form.answers.items()}
                await jira_client.submit_jsm_form(issue_key, answers_dict)
                await ensure_original_submission(jira_client, issue_key)

            if issue_key and intake_payload is not None:
                from features.jira.services.evaluation.intake_service import (
                    attach_secondary_document,
                    finalize_created_intake,
                    persist_jira_form,
                    write_description,
                )

                # Attach the secondary-customer PDF first so the description can show it,
                # keeping the draft S3 object until finalize_created_intake persists DynamoDB.
                source_to_delete = None
                try:
                    source_to_delete = await attach_secondary_document(jira_client, issue_key, intake_payload, delete_source=False)
                except Exception as exc:
                    logger.error(f"[eval_service] [create_eval_license_request][{issue_key}] ✗ secondary document {exc}")

                async def _put_description(doc: Dict[str, Any]) -> bool:
                    try:
                        desc_res = await jira_client._make_request(
                            "PUT",
                            f"/rest/api/3/issue/{issue_key}",
                            json_data={"fields": {"description": doc}},
                            force_basic=False,
                        )
                    except Exception as exc:
                        logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] description not set: {exc}")
                        return False
                    if isinstance(desc_res, dict) and desc_res.get("error"):
                        logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] description not set: {desc_res.get('error')}")
                        return False
                    return True

                await write_description(intake_payload, intake_template, _put_description)
                # The ticket exists either way; a failed form save is stored as a retryable state.
                jira_form_state = await persist_jira_form(issue_key, intake_payload, intake_template)
                await finalize_created_intake(
                    jira_client,
                    issue_key,
                    intake_payload,
                    session_data,
                    jira_form=jira_form_state,
                    source_to_delete=source_to_delete,
                )

        if not created_request or "error" in created_request:
            logger.info(f"[eval_service] [create_eval_license_request] ✗ create failed user={user_display_name} email={user_email} response={created_request}")
            status_code = created_request.get("status_code", 500) if created_request else 500
            raw_error = created_request.get("error", "Unknown Jira API error") if created_request else "Failed to create evaluation request"
            
            details = raw_error
            try:
                parsed_err = json.loads(raw_error)
                if "errorMessage" in parsed_err:
                    details = parsed_err["errorMessage"]
            except:
                pass
            
            if (status_code == 400) or (details and "INVALID_INPUT" in str(details)):
                logger.error(f"[eval_service] [create_eval_license_request] ✗ status_code={status_code} error={details}")
                details = "Your request could not be created. Please verify that all required fields are filled out correctly and the description contains valid formatting."

            return JSONResponse(
                status_code=status_code, 
                content={
                    "success": False, 
                    "error": details
                }
            )

        await activity_logger.log(
            ticket_id=issue_key,
            session_data=session_data,
            action="EVAL_REQUEST_CREATED",
            metadata=[{"field": "Ticket", "ticketId": issue_key, "summary": f"Ticket created"}]
        )

        # Fetch the ticket's own created time so the audit record and the
        # JSM acceptance comment (added by the frontend after this returns)
        # both line up with Jira's authoritative timestamp instead of drifting.
        # The ticket already exists in Jira at this point, so a failure here
        # (Jira lookup or the S3/DynamoDB audit write) must not fail the
        # response - it just falls back to the pre-audit-trail behavior.
        ticket_created_raw = None
        if agreement_version:
            try:
                ticket_created_raw = await jira_client.get_issue_created(issue_key)
                if not ticket_created_raw:
                    logger.warning(f"[eval_service] [create_eval_license_request][{issue_key}] created date missing; audit uses current time")

                accepted_at = jira_timestamp_to_utc_iso(ticket_created_raw) if ticket_created_raw else None
                get_agreement_acceptance_audit_service().record_acceptance(
                    ticket_id=issue_key,
                    user_email=user_email,
                    account_id=session_data.get("accountId") or session_data.get("id"),
                    agreement_version=agreement_version,
                    accepted_at=accepted_at,
                )
            except Exception as audit_err:
                logger.error(
                    f"[eval_service] [create_eval_license_request][{issue_key}] ✗ agreement audit "
                    f"user={user_email} agreementVersion={agreement_version} {audit_err}\n{traceback.format_exc()}"
                )
        else:
            logger.warning(
                f"[eval_service] [create_eval_license_request][{issue_key}] no agreementVersion; audit skipped"
            )

        agreement_comment_posted = False
        if agreement_version:
            # Written here, not by the browser, so it is not lost when the create response times out.
            agreement_comment_posted = await post_agreement_acceptance_comment(
                jira_client, issue_key, session_data, "Software Evaluation Agreement",
                agreement_version, ticket_created_raw, agreement_time_zone,
            )

        response = {
            "success": True,
            "message": "Evaluation request created successfully",
            "data": created_request,
            "ticketCreatedAt": ticket_created_raw,
            "agreementCommentPosted": agreement_comment_posted,
        }
        if jira_form_state:
            from features.jira.services.evaluation.jira_form_submission import public_state

            response["jiraForm"] = public_state(jira_form_state)
        return response

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[eval_service] [create_eval_license_request] ✗ {e}\n{traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})

async def run_trade_compliance_approved(payload: EvalLicenseApprovedRequest):
    """Run Eval License trade-compliance provisioning for the given ticket."""
    try:
        jira_client = get_jira_client()
        result = await run(
            issue_key=payload.issue_key,
            reporter_email=payload.reporter_email,
            jira_client=jira_client,
        )
        logger.info(f"[eval_service] [run_trade_compliance_approved][{payload.issue_key}] ✓ completed result={result}")
        return JSONResponse(status_code=200, content={"success": True, "detail": result})

    except ValueError as exc:
        # Pre-condition failure (e.g. user not found) — 400 so JIRA Automation flags it
        logger.error(f"[eval_service] [run_trade_compliance_approved][{payload.issue_key}] ✗ pre-condition {exc}")
        return JSONResponse(status_code=400, content={"success": False, "error": str(exc)})

    except Exception:
        logger.error(f"[eval_service] [run_trade_compliance_approved][{payload.issue_key}] ✗\n{traceback.format_exc()}")
        return JSONResponse(
            status_code=500, content={"success": False, "error": "Internal server error"}
        )

async def set_eval_artifactory_permissions(payload: SetArtifactoryPermissionsRequest):
    """Set Artifactory material code permissions for an eval license group."""
    try:
        jira_client = get_jira_client()

        ticket = await jira_client.get_ticket_full_details(payload.issue_key)
        ticket_data = ticket or {}
        request_type_id = str(ticket_data.get("requestTypeId", ""))

        if request_type_id == settings.JIRA_EVAL_REQUEST_TYPE_ID:
            raw_product = ticket_data.get("evalLicenseProduct", "")
        elif request_type_id == settings.JIRA_GF_EVAL_REQUEST_TYPE_ID:
            raw_product = ticket_data.get("gfEvalProduct", "")
        else:
            logger.warning(
                f"[eval_service] [set_eval_artifactory_permissions][{payload.issue_key}] set-artifactory-permissions rejected "
                f"requestTypeId='{request_type_id}'"
            )
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Unsupported requestTypeId: '{request_type_id}'"},
            )

        if not raw_product:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "evalLicenseProduct not set on ticket"},
            )
        product_labels = raw_product if isinstance(raw_product, list) else [raw_product]

        site_id = (ticket_data.get("siteId") or "").strip()
        logger.info(f"[eval_service] [set_eval_artifactory_permissions][{payload.issue_key}] set-artifactory-permissions site_id={site_id}")
        if not site_id:
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "error": "siteId not set on ticket — run trade-compliance-approved first",
                },
            )

        group = await _find_entra_group_by_site_id(site_id, issue_key=payload.issue_key)
        logger.info(f"[eval_service] [set_eval_artifactory_permissions][{payload.issue_key}] set-artifactory-permissions group={group}")
        if not group:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"No Entra group found for siteId '{site_id}'"},
            )
        group_display_name = group["displayName"]

        result = await set_artifactory_permissions(
            group_display_name=group_display_name,
            product_labels=product_labels,
            issue_key=payload.issue_key,
        )
        logger.info(
            f"[eval_service] [set_eval_artifactory_permissions][{payload.issue_key}] set-artifactory-permissions result={result}"
        )
        success = result.get("status") == "ok"
        return JSONResponse(
            status_code=200 if success else 500,
            content={"success": success, "detail": result},
        )

    except Exception:
        logger.error(f"[eval_service] [set_eval_artifactory_permissions][{payload.issue_key}] ✗\n{traceback.format_exc()}")
        return JSONResponse(
            status_code=500, content={"success": False, "error": "Internal server error"}
        )


def trade_compliance_transition_block_reason(
    session_data: Dict[str, Any],
    issue: Dict[str, Any],
    from_status: str,
    to_status: str,
) -> Optional[str]:
    """Return a rejection message when this status change is not allowed, otherwise None.

    Trade-compliance users come from settings.TRADE_COMPLIANCE_USERS (Secrets Manager).
    The requestor may leave "Sent back to requestor for rework" only for "Resubmitted for review".
    """
    source = _normalize_workflow_status(from_status)
    target = _normalize_workflow_status(to_status)
    is_gtc = _is_gtc_user(session_data.get("email"))

    if target in GTC_ONLY_TARGET_STATUSES and not is_gtc:
        return "Only trade compliance users can move a request into this status"

    if source in GTC_ONLY_SOURCE_STATUSES and not is_gtc:
        return "Only trade compliance users can change the status of this request"

    if source == SENT_BACK_FOR_REWORK:
        if target == RESUBMITTED_FOR_REVIEW:
            if not _is_ticket_requestor(session_data, issue):
                return "Only the requestor can resubmit this evaluation request"
        elif not is_gtc:
            return "Only trade compliance users can change the status of this request"

    return None


def assert_customer_eval_ticket_access(
    *,
    ticket: Dict[str, Any],
    ticket_key: str,
    account_id: Optional[str],
    user_email: Optional[str],
) -> None:
    """Customers may only open eval or training tickets they reported. Raises HTTPException(404) otherwise."""
    ticket_request_type_id = str(ticket.get("requestTypeId", ""))
    restricted_type_ids = {
        str(rt_id)
        for rt_id in (settings.JIRA_EVAL_REQUEST_TYPE_ID, getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None))
        if rt_id
    }
    if ticket_request_type_id not in restricted_type_ids:
        return
    reporter_account_id = ticket.get("reporterAccountId")
    if account_id != reporter_account_id:
        logger.warning(
            f"[eval_service] [assert_customer_eval_ticket_access][{ticket_key}] "
            f"user={user_email} account={account_id} attempted access reporter={reporter_account_id}"
        )
        raise HTTPException(status_code=404, detail="Ticket not found")


async def try_update_eval_duration_only(
    jira_client: Any,
    ticket_key: str,
    fields: Optional[Dict[str, Any]],
    *,
    has_watchers: bool,
    has_participants: bool,
):
    """
    Duration-only updates skip the full ticket pipeline.
    Returns a response when handled; otherwise None so the caller continues.
    """
    incoming_fields = fields or {}
    if not (
        EVAL_DURATION_CUSTOM_FIELD
        and incoming_fields.keys() == {"eval_duration"}
        and not has_watchers
        and not has_participants
    ):
        return None

    res = await jira_client.update_issue(
        ticket_key,
        {EVAL_DURATION_CUSTOM_FIELD: int(float(incoming_fields["eval_duration"]))},
    )
    if not res.get("success"):
        return JSONResponse(
            status_code=res.get("status_code", 500),
            content={
                "status": "error",
                "updated": False,
                "message": "Failed to update License Duration",
            },
        )
    return {"status": "success", "updated": True, "errors": []}


class _EvalVersionStore:
    """Read and write previous evaluation submissions through the shared DynamoDB client."""

    def __init__(self, repo: Any = None):
        self._repo = repo

    def _table(self):
        if self._repo is None:
            self._repo = get_table_repo(
                "DYNAMODB_EVAL_REQUEST_VERSIONS_TABLE",
                settings.DYNAMODB_EVAL_REQUEST_VERSIONS_TABLE or "starling-eval-request-versions",
            )
        return self._repo

    def list_for_ticket(self, ticket_id: str) -> List[Dict[str, Any]]:
        items = self._table().query_by_pk(pk_name="pk", pk_value=ticket_id, scan_index_forward=True)
        versions = []
        for item in items:
            plain = _plain_dynamo_value(item)
            if isinstance(plain, dict):
                versions.append(plain)
        versions = [item for item in versions if item.get("sk") != "PENDING"]
        versions.sort(key=_version_sort_key)
        return versions

    def get_pending(self, ticket_id: str) -> Optional[Dict[str, Any]]:
        item = self._table().get_item(key={"pk": ticket_id, "sk": "PENDING"})
        plain = _plain_dynamo_value(item) if item else None
        return plain if isinstance(plain, dict) else None

    def put_pending(self, ticket_id: str, snapshot: Dict[str, Any]) -> None:
        form_data = snapshot.get("formData") if isinstance(snapshot.get("formData"), dict) else {}
        self._table().upsert_item({
            "pk": ticket_id,
            "sk": "PENDING",
            "summary": snapshot.get("summary") or "",
            "evalLicenseProduct": snapshot.get("evalLicenseProduct") or "",
            "licenseType": snapshot.get("licenseType") or "",
            "duration": "" if snapshot.get("duration") is None else str(snapshot.get("duration")),
            "submittedAt": snapshot.get("submittedAt") or "",
            "formData": {str(key): "" if value is None else str(value) for key, value in form_data.items()},
        })

    def delete_pending(self, ticket_id: str) -> None:
        self._table().delete_item(key={"pk": ticket_id, "sk": "PENDING"})

    def put_version(self, ticket_id: str, snapshot: Dict[str, Any]) -> bool:
        version = int(snapshot["version"])
        form_data = snapshot.get("formData") if isinstance(snapshot.get("formData"), dict) else {}
        item = {
            "pk": ticket_id,
            "sk": str(snapshot.get("sk") or f"{version:04d}"),
            "version": version,
            "kind": snapshot.get("kind") or ("original" if version == 1 else "resubmitted"),
            "label": snapshot.get("label") or "",
            "submittedAt": snapshot.get("submittedAt") or "",
            "summary": snapshot.get("summary") or "",
            "evalLicenseProduct": snapshot.get("evalLicenseProduct") or "",
            "licenseType": snapshot.get("licenseType") or "",
            "duration": "" if snapshot.get("duration") is None else str(snapshot.get("duration")),
            "formData": {str(key): "" if value is None else str(value) for key, value in form_data.items()},
        }
        try:
            self._table().create_item(
                item,
                condition_expression="attribute_not_exists(pk) AND attribute_not_exists(sk)",
            )
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                logger.info(
                    f"[eval_service] [{ticket_id}] version {version} already stored"
                )
                return False
            raise
        return True


def get_eval_request_version_repo() -> _EvalVersionStore:
    return _EvalVersionStore()


async def _load_submission_versions(issue_key: str) -> Tuple[List[Any], bool]:
    """Return stored snapshots and whether that read is safe to append to.

    A ticket with no rows is an empty history. A failed read must not be treated
    as empty, or the next write could add a duplicate of an existing version.
    """
    try:
        versions = get_eval_request_version_repo().list_for_ticket(issue_key)
    except Exception:
        logger.error(
            f"[eval_service] [_load_submission_versions][{issue_key}] ✗\n{traceback.format_exc()}"
        )
        return [], False
    return versions if isinstance(versions, list) else [], True


async def _read_current_submission(jira_client: Any, issue_key: str) -> Optional[Dict[str, Any]]:
    """Read the live evaluation fields from the issue, not from Jira search.

    Search can still show the previous summary and product immediately after a
    resubmit. The issue endpoint and the forms endpoint reflect the save.
    """
    field_ids = ["summary", "created"]
    for field_id in (EVAL_PRODUCT_CUSTOM_FIELD, EVAL_LICENSE_TYPE_CUSTOM_FIELD, EVAL_DURATION_CUSTOM_FIELD):
        if field_id:
            field_ids.append(field_id)

    response = await jira_client._make_request(
        "GET",
        f"/rest/api/3/issue/{issue_key}",
        params={"fields": ",".join(field_ids)},
    )
    if not isinstance(response, dict) or response.get("error"):
        return None

    raw = response.get("fields") if isinstance(response.get("fields"), dict) else {}
    product = raw.get(EVAL_PRODUCT_CUSTOM_FIELD) if EVAL_PRODUCT_CUSTOM_FIELD else None
    license_type = raw.get(EVAL_LICENSE_TYPE_CUSTOM_FIELD) if EVAL_LICENSE_TYPE_CUSTOM_FIELD else None
    form_data = await jira_client.get_jsm_forms_data(issue_key)
    return {
        "summary": raw.get("summary") or "",
        "evalLicenseProduct": product.get("value", "") if isinstance(product, dict) else (product or ""),
        "licenseType": license_type.get("value", "") if isinstance(license_type, dict) else (license_type or ""),
        "duration": raw.get(EVAL_DURATION_CUSTOM_FIELD) if EVAL_DURATION_CUSTOM_FIELD else None,
        "formData": form_data if isinstance(form_data, dict) else {},
        "created": raw.get("created") or "",
    }


async def _versions_from_changelog(jira_client: Any, issue_key: str) -> List[Dict[str, Any]]:
    try:
        activities = await jira_client.get_issue_activities(issue_key)
    except Exception:
        logger.warning(
            f"[eval_service] [_versions_from_changelog][{issue_key}] changelog unavailable"
        )
        return []
    if not isinstance(activities, dict) or not activities.get("success"):
        return []
    histories = (activities.get("data") or {}).get("histories") or []
    if not isinstance(histories, list) or not histories:
        return []
    current = await _read_current_submission(jira_client, issue_key)
    if not current:
        return []
    return build_submission_versions(current, histories, current.get("created") or "")


async def record_eval_submission(jira_client: Any, issue_key: str, kind: str) -> None:
    """Append a read-only snapshot of the evaluation request as it stands now.

    Used at creation and again after a resubmission. A failure here is logged
    and does not change the request the caller just saved.
    """
    if kind not in ("original", "resubmitted"):
        kind = "resubmitted"
    try:
        versions, readable = await _load_submission_versions(issue_key)
        if not readable:
            logger.warning(
                f"[eval_service] [record_eval_submission][{issue_key}] history unreadable; snapshot skipped"
            )
            return

        ticket = await _read_current_submission(jira_client, issue_key)
        if not ticket:
            logger.warning(
                f"[eval_service] [record_eval_submission][{issue_key}] ticket unreadable; snapshot skipped"
            )
            return
        if versions and not _submission_differs(versions[-1], ticket):
            return

        stored_kind = "original" if not versions else "resubmitted"
        snapshot = _snapshot_from_ticket(ticket, len(versions) + 1, stored_kind)
        get_eval_request_version_repo().put_version(issue_key, snapshot)
    except Exception:
        logger.error(
            f"[eval_service] [record_eval_submission][{issue_key}] ✗\n{traceback.format_exc()}"
        )


async def _insert_snapshot(
    issue_key: str,
    ticket: Dict[str, Any],
    kind: str,
) -> None:
    """Insert one immutable snapshot. A lost race retries the next free key."""
    store = get_eval_request_version_repo()
    for _ in range(3):
        versions, readable = await _load_submission_versions(issue_key)
        if not readable:
            return
        if kind == "original" and _has_original(versions):
            return
        latest = _latest_snapshot(versions)
        if kind == "resubmitted" and latest and not _submission_differs(latest, ticket):
            return
        if kind == "original":
            display_version = 0
        else:
            display_version = sum(1 for item in versions if item.get("kind") == "resubmitted") + 1
        sort_value = 0 if kind == "original" and not any(str(item.get("sk")) == "0000" for item in versions) else _next_sort_value(versions)
        snapshot = _snapshot_from_ticket(ticket, display_version, kind)
        snapshot["sk"] = f"{sort_value:04d}"
        snapshot["label"] = submission_label(display_version, kind)
        if store.put_version(issue_key, snapshot):
            return
    logger.warning(f"[eval_service] [_insert_snapshot][{issue_key}] version was not stored")


async def ensure_original_submission(jira_client: Any, issue_key: str) -> None:
    """Store the initial ProForma submission once. Later edits never change it."""
    try:
        versions, readable = await _load_submission_versions(issue_key)
        if not readable or _has_original(versions):
            return
        current = await _read_current_submission(jira_client, issue_key)
        if not current:
            return
        await _insert_snapshot(issue_key, current, "original")
    except Exception:
        logger.error(
            f"[eval_service] [ensure_original_submission][{issue_key}] ✗\n{traceback.format_exc()}"
        )


async def commit_eval_submission_on_resubmit(jira_client: Any, issue_key: str) -> None:
    """Store the form the customer just resubmitted. GTC rework does not call this."""
    try:
        submitted = await _read_current_submission(jira_client, issue_key)
        if not submitted:
            return
        await _insert_snapshot(issue_key, submitted, "resubmitted")
    except Exception:
        logger.error(
            f"[eval_service] [commit_eval_submission_on_resubmit][{issue_key}] ✗\n{traceback.format_exc()}"
        )


async def list_eval_submissions(issue_key: str, session_data: Dict[str, Any]):
    """Previous evaluation submissions for a GTC reviewer. Read-only."""
    if not _is_gtc_user(session_data.get("email")):
        raise HTTPException(status_code=403, detail="Only trade compliance users can view previous submissions")

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    versions, readable = await _load_submission_versions(issue_key)
    if not readable:
        return JSONResponse(
            status_code=502,
            content={"success": False, "error": "Failed to load submission history"},
        )

    public = [item for item in (_public_submission(version) for version in versions) if item]
    public.sort(key=lambda item: (0 if item["kind"] == "original" else 1, item["version"], item["submittedAt"] or ""))
    resubmission = 0
    for item in public:
        if item["kind"] == "original":
            item["version"] = 0
            item["label"] = "Original"
            continue
        resubmission += 1
        item["version"] = resubmission
        item["label"] = f"Version {resubmission}"
    return {"success": True, "versions": public}


async def update_eval_form_answers(issue_key: str, form: UpdateEvalFormRequest, session_data: Dict[str, Any]):
    """Replace the existing ProForma answers while the request is back with the requestor."""
    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    ticket = await jira_client.get_ticket_by_key(issue_key)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    status_name = (ticket.get("status") or "").strip().lower()
    if status_name != SENT_BACK_FOR_REWORK:
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "This request is not waiting for rework"},
        )

    if not _is_ticket_requestor(session_data, ticket):
        raise HTTPException(status_code=403, detail="Only the requestor can resubmit this evaluation")

    # Keep the initial submission before this edit replaces it. The resubmitted
    # form is stored after the status becomes Resubmitted for review.
    await ensure_original_submission(jira_client, issue_key)

    fields: Dict[str, Any] = {"summary": form.summary}
    if EVAL_PRODUCT_CUSTOM_FIELD:
        fields[EVAL_PRODUCT_CUSTOM_FIELD] = {"id": form.evalProductId}
    if EVAL_LICENSE_TYPE_CUSTOM_FIELD and form.licenseType.strip():
        fields[EVAL_LICENSE_TYPE_CUSTOM_FIELD] = {"value": form.licenseType.strip()}
    if EVAL_DURATION_CUSTOM_FIELD:
        fields[EVAL_DURATION_CUSTOM_FIELD] = form.evalDuration

    updated = await jira_client.update_issue(issue_key, fields)
    if not updated.get("success"):
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Failed to update the evaluation request"},
        )

    answers = {k: v.model_dump(exclude_none=True) for k, v in form.answers.items()}
    saved = await jira_client.submit_jsm_form(issue_key, answers, request_type_id=ticket.get("requestTypeId"))
    if not saved:
        return JSONResponse(status_code=500, content={"success": False, "error": "Failed to update the evaluation form"})

    return {"success": True}

