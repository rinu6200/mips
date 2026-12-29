import asyncio
import json
import traceback
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
from fastapi.responses import JSONResponse

from config.constants import (
    ONLINE_TRAINING_APPROVED,
    ORGANIZATIONS_CUSTOM_FIELD,
    PENDING_ONLINE_TRAINING_APPROVAL,
    TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.adf_helper import _resolve_description_adf_field
from features.jira.helpers.helper import (
    _add_user_to_entra_group,
    _ensure_requester_account_id,
)
from features.jira.schemas import CreateTrainingRequest, OnlineTrainingApprovedRequest
from features.jira.services.eval_service import _check_eval_license_request_eligibility
from services.activity_logger import ActivityLogger
from services.training_nda_repo import (
    DEFAULT_TRAINING_NDA_HTML,
    get_training_nda_repo,
)
from utils.jira_client import get_jira_client
from utils.logger import logger

activity_logger = ActivityLogger()


def get_online_bu_approval_users() -> List[str]:
    """Return normalized list of authorized Online Training BU approval emails."""
    raw = getattr(settings, "JIRA_ONLINE_BU_APPROVAL_USERS", None) or ""
    return [u.strip().lower() for u in raw.split(",") if u.strip()]


def _is_training_issue(issue: Dict[str, Any]) -> bool:
    """Identify whether a Jira issue dict represents an On-Line Training Request."""
    req_type_id = str(issue.get("requestTypeId") or "").strip()
    configured_id = str(getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None) or "").strip()
    if configured_id:
        return req_type_id == configured_id
    req_type = str(issue.get("requestType") or "").strip().lower()
    return "training" in req_type


def online_training_transition_block_reason(
    session_data: Dict[str, Any],
    issue: Dict[str, Any],
    from_status: str,
    to_status: str,
) -> Optional[str]:
    """
    Return a rejection message when an On-Line Training Request status change is not allowed.

    - Only full-access Jira agents (accountType == 'atlassian') may transition Training Requests.
    - Only users in JIRA_ONLINE_BU_APPROVAL_USERS may:
      - change status out of 'Pending Online-Training Approval', or
      - transition a Training Request into 'Online-Training Approved'.
    """
    if not _is_training_issue(issue):
        return None

    account_type = str(session_data.get("accountType") or "").strip().lower()
    if account_type != "atlassian":
        logger.warning(
            f"[training_service] [online_training_transition_block_reason][{issue.get('key')}] "
            f"blocked non-agent user={session_data.get('email') or 'unknown'} "
            f"accountType='{account_type or 'unknown'}' from='{from_status}' to='{to_status}'"
        )
        return "Only authorized support agents can change the status of this request"

    source = (from_status or "").strip().lower()
    target = (to_status or "").strip().lower()

    if source == PENDING_ONLINE_TRAINING_APPROVAL or target == ONLINE_TRAINING_APPROVED:
        allowed_users = get_online_bu_approval_users()
        user_email = (session_data.get("email") or "").strip().lower()
        if not allowed_users or user_email not in allowed_users:
            logger.warning(
                f"[training_service] [online_training_transition_block_reason][{issue.get('key')}] "
                f"blocked user={user_email or 'unknown'} from='{from_status}' to='{to_status}'"
            )
            return "Only authorized Online Training BU approval users can change the status of this request"

    return None


async def provision_online_training_entra_group(
    jira_client: Any,
    issue: Dict[str, Any],
    ticket_key: str,
    reporter_email: Optional[str] = None,
) -> Dict[str, Any]:
    """
    When an On-Line Training Request for 'ASIP Designer Training' is approved,
    add the ticket requester to the configured Entra group
    (ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID) and post an internal Jira comment.
    """
    if not _is_training_issue(issue):
        logger.info(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            f"skipped: not a training issue (requestTypeId={issue.get('requestTypeId')}, requestType={issue.get('requestType')})"
        )
        return {"status": "skipped", "reason": "not_training_issue"}

    current_status = " ".join(str(issue.get("status") or "").strip().lower().split())
    if current_status != ONLINE_TRAINING_APPROVED:
        logger.warning(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            f"skipped: status='{issue.get('status')}' != '{ONLINE_TRAINING_APPROVED}'"
        )
        return {"status": "skipped", "reason": "not_approved", "ticketStatus": issue.get("status")}

    training_product = str(issue.get("trainingProduct") or "").strip()
    expected_product = str(getattr(settings, "TRAINING_PRODUCT_NAME", None) or "").strip()
    if not expected_product or training_product.lower() != expected_product.lower():
        logger.info(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            f"skipped: product='{training_product}' != '{expected_product}'"
        )
        return {"status": "skipped", "reason": "unmapped_product", "product": training_product}

    group_id = str(getattr(settings, "ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID", None) or "").strip()
    if not group_id:
        logger.warning(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            "skipped: ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID is not configured"
        )
        return {"status": "skipped", "reason": "group_id_not_configured"}

    # Resolve authoritative requester email from Jira first; fall back to payload only if Jira omits it
    jira_reporter_email = str(issue.get("reporterEmail") or "").strip()
    if not jira_reporter_email:
        reporter = issue.get("reporter")
        if isinstance(reporter, dict):
            jira_reporter_email = str(reporter.get("emailAddress") or "").strip()
        elif isinstance(reporter, str) and "@" in reporter:
            jira_reporter_email = reporter.strip()

    if not jira_reporter_email:
        reporter_account_id = str(issue.get("reporterAccountId") or "").strip()
        if reporter_account_id and jira_client:
            account_info = await jira_client.get_user_account_type(reporter_account_id)
            if isinstance(account_info, dict):
                jira_reporter_email = str(account_info.get("emailAddress") or "").strip()

    payload_email = str(reporter_email or "").strip()
    if jira_reporter_email and payload_email and jira_reporter_email.lower() != payload_email.lower():
        logger.warning(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            f"rejected: payload reporter_email='{payload_email}' != Jira reporter='{jira_reporter_email}'"
        )
        return {"status": "failed", "reason": "precondition", "error": "Reporter email mismatch"}

    requester_email = jira_reporter_email or payload_email

    if not requester_email:
        logger.warning(
            f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
            "failed: could not resolve requester email"
        )
        return {"status": "failed", "reason": "precondition", "error": "Requester email not found"}

    result = await _add_user_to_entra_group(requester_email, group_id)
    logger.info(
        f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
        f"email={requester_email} groupId={group_id} result={result}"
    )

    if result.get("status") == "added" and jira_client:
        comment_text = f"User ({requester_email}) mapped to the group ({expected_product})"
        try:
            await jira_client.add_jsm_comment(ticket_key, comment_text, public=False)
            logger.info(
                f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
                f"✓ internal comment posted for email={requester_email}"
            )
        except Exception as comment_err:
            logger.error(
                f"[training_service] [provision_online_training_entra_group][{ticket_key}] "
                f"✗ internal comment failed: {comment_err}"
            )

    return result


async def run_asip_designer_training_approved(payload: OnlineTrainingApprovedRequest):
    """Handle Jira Automation webhook when an Online Training Request is approved."""
    logger.info(
        f"[training_service] [run_asip_designer_training_approved][{payload.issue_key}] "
        f"webhook received reporter_email={payload.reporter_email}"
    )
    raw_project_key = getattr(settings, "JIRA_PROJECT_KEY", None)
    project_key = raw_project_key.strip() if isinstance(raw_project_key, str) else ""
    if project_key and not payload.issue_key.startswith(f"{project_key}-"):
        logger.warning(
            f"[training_service] [run_asip_designer_training_approved][{payload.issue_key}] "
            f"rejected: issue_key does not match project_key={project_key}"
        )
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": f"Invalid issue_key for project {project_key}"},
        )

    if not is_jira_enabled():
        logger.warning(f"[training_service] [run_asip_designer_training_approved][{payload.issue_key}] JIRA is not configured")
        return JSONResponse(
            status_code=503,
            content={"success": False, "error": "JIRA is not configured"},
        )

    jira_client = get_jira_client()
    if not jira_client:
        logger.error(f"[training_service] [run_asip_designer_training_approved][{payload.issue_key}] JIRA client not available")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "JIRA client not available"},
        )

    issue = await jira_client.get_ticket_by_key(payload.issue_key)
    if not issue:
        logger.warning(f"[training_service] [run_asip_designer_training_approved][{payload.issue_key}] ticket not found in Jira")
        raise HTTPException(status_code=404, detail=f"Ticket {payload.issue_key} not found")

    result = await provision_online_training_entra_group(
        jira_client=jira_client,
        issue=issue,
        ticket_key=payload.issue_key,
        reporter_email=payload.reporter_email,
    )
    if result.get("status") == "failed":
        status_code = 400 if result.get("reason") == "precondition" else 500
        return JSONResponse(
            status_code=status_code,
            content={
                "success": False,
                "issueKey": payload.issue_key,
                "error": result.get("error") or "Failed to provision Online Training Entra group",
                "result": result,
            },
        )

    return {
        "success": True,
        "issueKey": payload.issue_key,
        "result": result,
    }


async def fetch_training_request_products(request_type_id: str):
    """
    Fetch the list of available Training Request Products from the
    Jira custom field configured in JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD.
    """
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID
        product_field_id = (
            getattr(settings, "JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD", None)
            or TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD
        )
        if not service_desk_id or not product_field_id:
            return []
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        product_field = next((f for f in fields if f.get("fieldId") == product_field_id), None)

        if not product_field:
            return []

        valid_values = product_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id")),
                "label": str(val.get("label") or val.get("name") or val.get("value")),
            }
            for val in valid_values
        ]
    except Exception as e:
        logger.error(f"[training_service] [fetch_training_request_products][{request_type_id}] ✗ {e}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


async def fetch_training_nda_agreement(version: Optional[str] = None):
    """
    Get Non-Disclosure Agreement content (latest or specific version)
    """
    try:
        repo = get_training_nda_repo()
        if version:
            data = repo.get_agreement_by_version(version)
            if not data:
                raise HTTPException(
                    status_code=404,
                    detail=f"NDA agreement version '{version}' not found",
                )
        else:
            data = repo.get_latest_agreement()

        return JSONResponse(status_code=200, content=data)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[training_service] [fetch_training_nda_agreement] ✗ {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch NDA agreement")

async def create_training_request(
    request: CreateTrainingRequest,
    session_data: Dict[str, Any],
):
    """
    Create a new On-Line Training Request in JIRA
    """
    try:
        user_email = session_data.get("email", "unknown")
        user_display_name = session_data.get("displayName", "unknown")
        logger.info(f"[training_service] [create_training_request] started user={user_display_name} email={user_email}")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"error": "Service Unavailable", "details": "JIRA is not configured"}
            )

        body = request.model_dump(exclude_none=True, by_alias=True)
        agreement_version = body.pop("agreementVersion", None)
        agreement_time_zone = body.pop("agreementTimeZone", None)
        # Never trust client-supplied raiseOnBehalfOf; always derive from authenticated session.
        body.pop("raiseOnBehalfOf", None)

        expected_service_desk_id = settings.JIRA_SERVICE_DESK_ID
        expected_request_type_id = settings.JIRA_TRAINING_REQUEST_TYPE_ID
        if not expected_service_desk_id or not expected_request_type_id:
            return JSONResponse(
                status_code=503,
                content={
                    "success": False,
                    "error": "On-Line Training Request is not configured",
                },
            )

        if (
            str(body.get("serviceDeskId") or "") != str(expected_service_desk_id)
            or str(body.get("requestTypeId") or "") != str(expected_request_type_id)
        ):
            return JSONResponse(
                status_code=400,
                content={
                    "success": False,
                    "error": "Invalid serviceDeskId or requestTypeId for On-Line Training Request",
                },
            )

        agreement_version = (agreement_version or "").strip() if isinstance(agreement_version, str) else ""
        if not agreement_version:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "NDA agreementVersion is required"},
            )

        repo = get_training_nda_repo()
        if not repo.version_exists(agreement_version):
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Invalid or unrecognized agreement version"},
            )

        logger.info(f"[training_service] [create_training_request] payload serviceDeskId={body.get('serviceDeskId')} requestTypeId={body.get('requestTypeId')}")

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(
                status_code=500,
                content={"error": "Internal Server Error", "details": "JIRA client not available"}
            )

        session_account_type = str(session_data.get("accountType") or "").strip().lower()
        if session_account_type == "readonlyagent":
            logger.warning(
                f"[training_service] [create_training_request] ✗ blocked readonlyagent email={user_email}"
            )
            return JSONResponse(
                status_code=403,
                content={
                    "success": False,
                    "error": "Read-only agents are not authorized to create an On-Line Training Request",
                },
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
                    "error": "You are not authorized to create an On-Line Training Request",
                    "details": eligibility,
                },
            )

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
                f"[training_service] [create_training_request] raiseOnBehalfOf email={user_email} accountId={requester_account_id}"
            )

        # Verify organization membership for non-internal users before creating the ticket
        requested_org_ids = body.get("requestFieldValues", {}).get(ORGANIZATIONS_CUSTOM_FIELD)
        if requested_org_ids and eligibility.get("reason") != "internal_user":
            if not requester_account_id:
                return JSONResponse(
                    status_code=403,
                    content={
                        "success": False,
                        "error": "You are not a member of the specified organization",
                    },
                )
            orgs_resp = await jira_client.get_user_organizations(requester_account_id)
            allowed_org_ids = {
                str(org.get("id"))
                for org in (orgs_resp or {}).get("values", [])
                if isinstance(org, dict) and org.get("id") is not None
            }
            if any(str(oid) not in allowed_org_ids for oid in requested_org_ids):
                logger.warning(
                    f"[training_service] [create_training_request] ✗ unauthorized orgs={requested_org_ids} allowed={allowed_org_ids} email={user_email}"
                )
                return JSONResponse(
                    status_code=403,
                    content={
                        "success": False,
                        "error": "You are not a member of the specified organization",
                    },
                )

        created_request = await jira_client.create_service_desk_ticket(body)

        if created_request and not "error" in created_request:
            issue_key = created_request.get("issueKey")
            logger.info(f"[training_service] [create_training_request][{issue_key}] ✓ created by={user_display_name} email={user_email}")

            org_ids = body.get("requestFieldValues", {}).get(ORGANIZATIONS_CUSTOM_FIELD)
            if issue_key and org_ids:
                logger.info(f"[training_service] [create_training_request][{issue_key}] organization update orgs={org_ids}")
                update_payload = {
                    "fields": {
                        ORGANIZATIONS_CUSTOM_FIELD: org_ids
                    }
                }
                org_update_resp = await jira_client._make_request(
                    "PUT",
                    f"/rest/api/3/issue/{issue_key}",
                    json_data=update_payload,
                    force_basic=False,
                )
                if isinstance(org_update_resp, dict) and "error" in org_update_resp:
                    logger.warning(
                        f"[training_service] [create_training_request][{issue_key}] "
                        f"⚠ organization update returned error: {org_update_resp.get('error')}"
                    )

            # Submit JSM Form answers if provided
            if issue_key and request.form and request.form.answers:
                logger.info(f"[training_service] [create_training_request][{issue_key}] submitting form answers")
                answers_dict = {k: v.model_dump(exclude_none=True) for k, v in request.form.answers.items()}
                form_template_id = getattr(settings, "JIRA_TRAINING_FORM_ID", None)
                form_submitted = await jira_client.submit_jsm_form(
                    issue_key,
                    answers_dict,
                    form_template_id=form_template_id,
                    request_type_id=request.requestTypeId,
                )
                if not form_submitted:
                    logger.warning(
                        f"[training_service] [create_training_request][{issue_key}] "
                        "⚠ ProForma form answers submission failed"
                    )
        else:
            logger.info(f"[training_service] [create_training_request] ✗ create failed user={user_display_name} email={user_email} response={created_request}")
            status_code = created_request.get("status_code", 500) if created_request else 500
            raw_error = created_request.get("error", "Unknown Jira API error") if created_request else "Failed to create training request"
            details = raw_error
            try:
                parsed_err = json.loads(raw_error)
                if "errorMessage" in parsed_err:
                    details = parsed_err["errorMessage"]
            except Exception:
                pass
            return JSONResponse(status_code=status_code, content={"success": False, "error": details})

        training_product_field = getattr(settings, "JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD", None)
        created_product_name = ""
        if training_product_field and isinstance(created_request.get("requestFieldValues"), list):
            for field_entry in created_request["requestFieldValues"]:
                if isinstance(field_entry, dict) and field_entry.get("fieldId") == training_product_field:
                    val = field_entry.get("value")
                    if isinstance(val, dict):
                        created_product_name = str(val.get("value") or val.get("name") or "").strip()
                    elif isinstance(val, str):
                        created_product_name = val.strip()
                    break

        created_status = ""
        current_status = created_request.get("currentStatus")
        if isinstance(current_status, dict):
            created_status = str(current_status.get("status") or "").strip()

        activity_metadata = [
            {
                "field": "Ticket",
                "ticketId": issue_key,
                "summary": (
                    f"Online Training requested for {created_product_name}"
                    if created_product_name
                    else "Online Training Request created"
                ),
            }
        ]
        if created_status:
            activity_metadata.append({"field": "status", "summary": f"Status: {created_status}"})

        await activity_logger.log(
            ticket_id=issue_key,
            session_data=session_data,
            action="TRAINING_REQUEST_CREATED",
            metadata=activity_metadata,
        )

        ticket_created_raw = None
        if agreement_version:
            try:
                ticket_created_raw = await jira_client.get_issue_created(issue_key)
                from services.agreement_acceptance_audit_service import (
                    get_training_nda_audit_service,
                    jira_timestamp_to_utc_iso,
                )
                accepted_at = jira_timestamp_to_utc_iso(ticket_created_raw) if ticket_created_raw else None
                get_training_nda_audit_service().record_acceptance(
                    ticket_id=issue_key,
                    user_email=user_email,
                    account_id=session_data.get("accountId") or session_data.get("id"),
                    agreement_version=agreement_version,
                    accepted_at=accepted_at,
                )
                logger.info(
                    f"[training_service] [create_training_request][{issue_key}] ✓ agreement audit recorded "
                    f"user={user_email} agreementVersion={agreement_version}"
                )
            except Exception as audit_err:
                logger.error(
                    f"[training_service] [create_training_request][{issue_key}] ✗ agreement audit "
                    f"user={user_email} agreementVersion={agreement_version} {audit_err}"
                )

        agreement_comment_posted = False
        if agreement_version:
            # Written here, not by the browser, so it is not lost when the create response times out.
            from features.jira.helpers.submission import post_agreement_acceptance_comment

            agreement_comment_posted = await post_agreement_acceptance_comment(
                jira_client, issue_key, session_data, "Non-Disclosure Agreement",
                agreement_version, ticket_created_raw, agreement_time_zone,
            )

        return JSONResponse(
            status_code=201,
            content={
                "success": True,
                "issueKey": issue_key,
                "ticketCreatedAt": ticket_created_raw,
                "agreementCommentPosted": agreement_comment_posted,
                "data": created_request,
            }
        )
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[training_service] [create_training_request] ✗ unexpected error: {e}\n{traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})
