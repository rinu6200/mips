import hmac
from typing import List, Optional

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Cookie,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.responses import JSONResponse

from features.jira.schemas import (
    CreateEvalRequest,
    CreateTrainingRequest,
    CreateGFEvalTicketRequest,
    EvalLicenseApprovedRequest,
    ResolveJiraQuestionnaireRequest,
    ResubmitEvalIntakeRequest,
    RouteEvalQuestionnaireRequest,
    SaveEvalDraftRequest,
    OnlineTrainingApprovedRequest,
    SetArtifactoryPermissionsRequest,
    CreateAccessRequestTicketRequest,
    CreateServiceDeskTicketRequest,
    CreateSavedFilterRequest,
    UpdateSavedFilterRequest,
    UpdateEvalFormRequest,
    UpdateTicketLabelsRequest,
    TicketSearchRequest,
    UpdateTicketRequest,
    IssueTransitionRequest,
    CreateLinkedRequest,
    LinkExistingIssuesRequest,
)
from features.jira.services.ticket_query_service import (
    count_search_tickets,
    fetch_dashboard_counts,
    fetch_ticket_detail,
    search_tickets,
)
from features.jira.services.approval_service import build_approval_links, process_approval_action
from features.jira.services.training_service import (
    create_training_request,
    fetch_training_nda_agreement,
    fetch_training_request_products,
    run_asip_designer_training_approved,
)
from features.jira.services.eval_service import (
    create_eval_license_request,
    fetch_eval_license_products,
    fetch_evaluation_agreement,
    get_eval_request_eligibility_result,
    run_trade_compliance_approved,
    set_eval_artifactory_permissions,
    list_eval_submissions,
    update_eval_form_answers,
)
from features.jira.services.gf_eval_service import (
    _update_gf_eval,
    create_gf_eval_ticket,
    fetch_gf_eval_product_options,
)
from features.jira.services.evaluation import intake_service
from features.jira.helpers.submission import IDEMPOTENCY_KEY_RE, run_idempotent
from config.settings import settings
from utils.logger import logger
from utils.session import get_user_session_data, validate_user_session
from features.jira.services.access_request_service import create_access_request
from features.jira.services.support_request_service import (
    create_support_request,
    fetch_support_request_type_options,
)
from features.jira.services.comment_service import (
    add_ticket_comment as add_ticket_comment_service,
    update_ticket_comment as update_ticket_comment_service,
)
from services.saved_filters_repo import get_saved_filters_repo
from features.jira.services.ticket_label_service import (
    fetch_available_labels,
    fetch_ticket_custom_labels,
    update_ticket_custom_labels,
)
from features.jira.services.ticket_update_service import (
    get_ticket_transitions as get_ticket_transitions_service,
    transition_ticket_status as transition_ticket_status_service,
    update_ticket as update_ticket_service,
)
from features.jira.services.linked_issue_service import (
    create_linked_request as create_linked_request_service,
    get_all_linked_requests as get_all_linked_requests_service,
    get_linked_requests as get_linked_requests_service,
    jira_webhook as jira_webhook_service,
    link_existing_issues as link_existing_issues_service,
    reconcile_issue_fields as reconcile_issue_fields_service,
    search_linkable_issues as search_linkable_issues_service,
    unlink_request as unlink_request_service,
)
from config.jira_mapping import is_jira_enabled
from utils.jira_client import get_jira_client

router = APIRouter()


@router.post("/jira/tickets/search")
async def get_tickets(
    body: TicketSearchRequest,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch tickets from Jira using POST + JSON body.
    Accepts an optional nextPageToken for cursor-based pagination.
    Using POST avoids all URL-encoding issues with the opaque Jira token.
    """
    return await search_tickets(body, user_session)


@router.post("/jira/tickets/search/count")
async def get_tickets_search_count(
    body: TicketSearchRequest,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch ONLY the total count of tickets matching a search.
    """
    return await count_search_tickets(body, user_session)


@router.get("/jira/tickets/counts")
async def get_dashboard_counts(user_session: Optional[str] = Cookie(None)):
    """
    Fetch counts for dashboard tiles: Unassigned, Urgent (Critical), and In Progress.
    """
    return await fetch_dashboard_counts(user_session)


@router.get("/jira/tickets/{ticket_key}")
async def get_ticket_detail(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    """
    Get detailed information about a specific ticket
    """
    return await fetch_ticket_detail(ticket_key, user_session)


ENABLE_GF_EVAL = False  # Set to True to re-enable anytime


@router.get("/jira/requesttype/{request_type_id}/field/eval-license-products/options")
async def get_eval_license_products(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch the list of available Eval License Products from the
    Jira custom field 'customfield_10354' for a specific request type.
    """
    validate_user_session(user_session)
    return await fetch_eval_license_products(request_type_id)


@router.get("/jira/requesttype/{request_type_id}/field/training-request-products/options")
async def get_training_request_products(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch the list of available Training Request Products from the
    Jira custom field configured in JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD.
    """
    validate_user_session(user_session)
    return await fetch_training_request_products(request_type_id)


@router.get("/jira/requesttype/{request_type_id}/field/gf-eval-license-products/options")
async def get_gf_eval_product_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch options for a specific custom field or alias for a given request type.
    """
    validate_user_session(user_session)
    return await fetch_gf_eval_product_options(request_type_id)


@router.get("/jira/eval-request/eligibility")
async def get_eval_request_eligibility(user_session: Optional[str] = Cookie(None)):
    """Return whether the logged-in user may create an Eval License Request."""

    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await get_eval_request_eligibility_result(session_data)


@router.get("/jira/evaluation-agreement")
async def get_evaluation_agreement(
    version: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None),
):
    """
    Get Software Evaluation Agreement content (latest or specific version)
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await fetch_evaluation_agreement(version)


@router.get("/jira/training-nda-agreement")
async def get_training_nda_agreement(
    version: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None),
):
    """
    Get Non-Disclosure Agreement content (latest or specific version)
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await fetch_training_nda_agreement(version)


@router.post("/jira/training-request")
async def create_training_ticket(
    request: CreateTrainingRequest,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """
    Create a new Training Request in JIRA
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await run_idempotent(
        "training-request", idempotency_key, session_data,
        lambda: create_training_request(request=request, session_data=session_data),
    )


@router.post("/jira/eval-request")
async def create_eval_request(
    request: CreateEvalRequest,
    http_request: Request,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """
    Create a new Evaluation Request in JIRA
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    if not request.submissionId and isinstance(idempotency_key, str) and idempotency_key:
        if not IDEMPOTENCY_KEY_RE.match(idempotency_key):
            return JSONResponse(status_code=400, content={"success": False, "error": "Invalid Idempotency-Key header"})
        request.submissionId = idempotency_key
    return await create_eval_license_request(request=request, session_data=session_data, http_request=http_request)


@router.put("/jira/tickets/{ticket_key}/eval-form")
async def update_eval_form(
    ticket_key: str,
    form: UpdateEvalFormRequest,
    user_session: Optional[str] = Cookie(None),
):
    """Update the existing evaluation form while it is sent back for rework."""
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await update_eval_form_answers(ticket_key, form, session_data)


@router.get("/jira/tickets/{ticket_key}/eval-submissions")
async def get_eval_submissions(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None),
):
    """Previous evaluation-license submissions for a trade-compliance reviewer."""
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")

    project_key = settings.JIRA_PROJECT_KEY or ""
    if not ticket_key.startswith(project_key + "-"):
        raise HTTPException(status_code=404, detail="Ticket not found")

    return await list_eval_submissions(ticket_key, session_data)


def _require_session(user_session: Optional[str]) -> dict:
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return session_data


@router.get("/jira/eval-request/questionnaires/{template_id}")
async def get_eval_questionnaire(template_id: str, user_session: Optional[str] = Cookie(None)):
    """Versioned APINTAKE-49 questionnaire definition (U.S.-person v0.0 or full v4.0)."""
    _require_session(user_session)
    return await intake_service.get_questionnaire_template(template_id)


@router.post("/jira/eval-request/questionnaire-route")
async def route_eval_questionnaire(body: RouteEvalQuestionnaireRequest, user_session: Optional[str] = Cookie(None)):
    """Apply the EAR routing rules to the organization country, IP country and U.S.-person answer."""
    _require_session(user_session)
    return await intake_service.route_questionnaire(body)


@router.get("/jira/eval-request/questionnaire-mode")
async def get_eval_questionnaire_mode(user_session: Optional[str] = Cookie(None)):
    """Whether the wizard uses the JSON templates or the Jira Forms (EVAL_JIRA_QUESTIONNAIRE)."""
    _require_session(user_session)
    return await intake_service.get_questionnaire_mode()


@router.post("/jira/eval-request/jira-questionnaire")
async def resolve_eval_jira_questionnaire(
    body: ResolveJiraQuestionnaireRequest,
    http_request: Request,
    user_session: Optional[str] = Cookie(None),
):
    """Route with the server-verified IP country and return the normalized Jira Form questionnaire."""
    _require_session(user_session)
    return await intake_service.resolve_jira_questionnaire(body, http_request)


@router.post("/jira/tickets/{ticket_key}/eval-intake/jira-form")
async def retry_eval_jira_form(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    """Retry saving the stored questionnaire answers to the ticket's Jira Form after a failure."""
    return await intake_service.retry_jira_form(ticket_key, _require_session(user_session))


@router.get("/jira/eval-request/secondary-template")
async def get_eval_secondary_template(user_session: Optional[str] = Cookie(None)):
    """Download link for the questionnaire a secondary customer completes outside Atlas."""
    _require_session(user_session)
    return await intake_service.get_secondary_template_url()


@router.get("/jira/eval-request/drafts/{draft_key}")
async def get_eval_draft(draft_key: str, user_session: Optional[str] = Cookie(None)):
    return await intake_service.get_draft(_require_session(user_session), draft_key)


@router.put("/jira/eval-request/drafts/{draft_key}")
async def save_eval_draft(draft_key: str, body: SaveEvalDraftRequest, user_session: Optional[str] = Cookie(None)):
    return await intake_service.save_draft(_require_session(user_session), draft_key, body.draft)


@router.delete("/jira/eval-request/drafts/{draft_key}")
async def delete_eval_draft(draft_key: str, user_session: Optional[str] = Cookie(None)):
    return await intake_service.delete_draft(_require_session(user_session), draft_key)


@router.post("/jira/eval-request/drafts/{draft_key}/document")
async def upload_eval_draft_document(
    draft_key: str,
    file: UploadFile = File(...),
    user_session: Optional[str] = Cookie(None),
):
    """Stage the receiving organization's completed questionnaire PDF with the draft."""
    return await intake_service.upload_draft_document(_require_session(user_session), draft_key, file)


@router.get("/jira/eval-request/draft-document")
async def get_eval_draft_document(objectKey: str = Query(...), user_session: Optional[str] = Cookie(None)):
    return await intake_service.get_draft_document_url(_require_session(user_session), objectKey)


@router.delete("/jira/eval-request/draft-document")
async def delete_eval_draft_document(objectKey: str = Query(...), user_session: Optional[str] = Cookie(None)):
    return await intake_service.delete_draft_document(_require_session(user_session), objectKey)


@router.get("/jira/tickets/{ticket_key}/eval-intake")
async def get_eval_intake(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    """Customer, end-user, questionnaire and document details for Eval Details."""
    return await intake_service.get_ticket_intake(ticket_key, _require_session(user_session))


@router.put("/jira/tickets/{ticket_key}/eval-intake")
async def resubmit_eval_intake(
    ticket_key: str,
    body: ResubmitEvalIntakeRequest,
    http_request: Request,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """Amend the intake while the request is sent back to the requestor for rework."""
    if not body.submissionId and isinstance(idempotency_key, str) and idempotency_key:
        if not IDEMPOTENCY_KEY_RE.match(idempotency_key):
            return JSONResponse(status_code=400, content={"success": False, "error": "Invalid Idempotency-Key header"})
        body.submissionId = idempotency_key
    return await intake_service.resubmit_ticket_intake(ticket_key, body, _require_session(user_session), http_request=http_request)


@router.post("/jira/gf-eval-request")
async def create_gf_eval_request(
    request: CreateGFEvalTicketRequest,
    background_tasks: BackgroundTasks,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """
    Create a new GF Evaluation Request in JIRA (Agent/Atlassian staff only)
    """
    global ENABLE_GF_EVAL
    if not ENABLE_GF_EVAL:
        raise HTTPException(
            status_code=403,
            detail="GF-initiated Evaluation Requests are temporarily disabled.",
        )

    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")

    async def _create():
        result = await create_gf_eval_ticket(request=request, session_data=session_data)
        if isinstance(result, dict):
            schedule = result.pop("_schedule_gf_eval", None)
            if schedule:
                issue_key, target_customer_email, jira_client = schedule
                background_tasks.add_task(_update_gf_eval, issue_key, target_customer_email, jira_client)
        return result

    return await run_idempotent("gf-eval-request", idempotency_key, session_data, _create)


@router.get("/jira/eval-approval/generate-links")
async def generate_approval_links(
    issue_key: str = Query(..., description="JSM issue key e.g. STAR-123"),
    approver_email: str = Query(..., description="Email address of the external approver"),
    x_internal_secret: str = Header(None, alias="X-Internal-Secret"),
):
    """
    Generate tokenized approve/decline URLs for Jira Automation.
    Requires X-Internal-Secret header validation.
    """
    if not settings.INTERNAL_API_SECRET or x_internal_secret != settings.INTERNAL_API_SECRET:
        logger.warning(
            f"[routes] [generate_approval_links][{issue_key}] unauthorized approver={approver_email}"
        )
        raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")
    return await build_approval_links(issue_key, approver_email)


@router.get("/jira/eval-approval/action")
async def approval_action(token: str = Query(..., description="Tokenized approval data")):
    """
    Handle the approval or decline action from a tokenized link sent to external approvers.
    Validates signature and expiration (7 days).
    """
    return await process_approval_action(token)

@router.post("/jira/eval-license/trade-compliance-approved")
async def eval_license_trade_compliance_approved(
    payload: EvalLicenseApprovedRequest,
    x_internal_secret: str = Header(None, alias="X-Internal-Secret"),
):
    """
    Called by a JIRA Automation Rule when an Eval License Request transitions
    to 'Trade Compliance Approved'.

    Determines whether the reporter already belongs to a partner-*-pyrenees-*
    group (Scenario 2) or not (Scenario 1) and delegates provisioning
    accordingly.

    Authentication: X-Internal-Secret header must match INTERNAL_API_SECRET.
    """
    if not settings.INTERNAL_API_SECRET or x_internal_secret != settings.INTERNAL_API_SECRET:
        logger.warning(
            f"[routes] [eval_license_trade_compliance_approved][{payload.issue_key}] unauthorized trade-compliance request"
        )
        raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")
    return await run_trade_compliance_approved(payload)


@router.post("/jira/online-training/asip-designer-training-approved")
async def online_training_asip_designer_approved(
    payload: OnlineTrainingApprovedRequest,
    x_internal_secret: str = Header(None, alias="X-Internal-Secret"),
):
    """
    Called by a JIRA Automation Rule when an Online Training Request transitions
    from 'Pending Online-Training Approval' to 'Online-Training Approved'.

    Authentication: X-Internal-Secret header must match INTERNAL_API_SECRET.
    """
    if not settings.INTERNAL_API_SECRET or not hmac.compare_digest(
        x_internal_secret or "", settings.INTERNAL_API_SECRET
    ):
        logger.warning(
            f"[routes] [online_training_asip_designer_approved][{payload.issue_key}] unauthorized request"
        )
        raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")
    return await run_asip_designer_training_approved(payload)


@router.post("/jira/eval-license/set-artifactory-permissions")
async def eval_license_set_artifactory_permissions(
    payload: SetArtifactoryPermissionsRequest,
    x_internal_secret: str = Header(None, alias="X-Internal-Secret"),
):
    """
    Set Artifactory material code permissions for an eval license group.

    Reads the SiteID from the ticket's SiteID custom field (set during trade-compliance
    provisioning), searches Entra for the corresponding partner-*-pyrenees-{siteId} group,
    and PUTs the Artifactory permission target via the JFrog REST API.

    Authentication: X-Internal-Secret header must match INTERNAL_API_SECRET.
    """
    if not settings.INTERNAL_API_SECRET or x_internal_secret != settings.INTERNAL_API_SECRET:
        logger.warning(
            f"[routes] [eval_license_set_artifactory_permissions][{payload.issue_key}] unauthorized set-artifactory-permissions"
        )
        raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")
    return await set_eval_artifactory_permissions(payload)

@router.post("/jira/access-request")
async def create_access_request_ticket(
    request: CreateAccessRequestTicketRequest,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """
    Create an access-request ticket.
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")

    return await run_idempotent(
        "access-request", idempotency_key, session_data,
        lambda: create_access_request(request=request, user_session=user_session),
    )


@router.post("/jira/tickets")
async def create_ticket(
    request: CreateServiceDeskTicketRequest,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """
    Create a new Service Desk (support) ticket in JIRA.
    """
    session_data = get_user_session_data(user_session)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await run_idempotent(
        "support-request", idempotency_key, session_data,
        lambda: create_support_request(request=request, session_data=session_data),
    )


@router.get("/jira/requesttype/{request_type_id}/field/support-request-type/options")
async def get_support_request_type_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch Support Request Type options.
    """
    validate_user_session(user_session)
    return await fetch_support_request_type_options(request_type_id)


@router.get("/jira/labels")
async def get_available_ticket_labels(
    ticket_key: Optional[str] = Query(None, description="Optional ticket key to scope SiteID labels"),
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """
    Fetch existing labels scoped to the SiteIDs assigned to the logged-in user (or ticket).
    """
    session_data = get_user_session_data(user_session, authorization)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await fetch_available_labels(session_data=session_data, ticket_key=ticket_key)


@router.get("/jira/tickets/{ticket_key}/labels")
async def get_ticket_labels(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """
    Fetch custom labels attached to a specific ticket (with ticket permission enforcement).
    """
    session_data = get_user_session_data(user_session, authorization)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await fetch_ticket_custom_labels(ticket_key=ticket_key, session_data=session_data)


@router.put("/jira/tickets/{ticket_key}/labels")
async def update_ticket_labels(
    ticket_key: str,
    request: UpdateTicketLabelsRequest,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """
    Attach existing labels, create new labels, or remove labels on a Support Request.
    Restricted to Requester, Assignee, and Full-Access Agents.
    """
    session_data = get_user_session_data(user_session, authorization)
    if not session_data:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return await update_ticket_custom_labels(
        ticket_key=ticket_key,
        request=request,
        session_data=session_data,
    )


@router.put("/jira/tickets/{ticket_key}")
async def update_ticket(
    ticket_key: str,
    request: UpdateTicketRequest,
    raw_request: Request,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    """Update an existing JIRA ticket and manage participants."""
    session_data = get_user_session_data(user_session, authorization)
    if not session_data:
        return JSONResponse(
            status_code=401,
            content={"status": "error", "message": "Not authenticated or session expired"}
        )

    if not is_jira_enabled():
        return JSONResponse(
            status_code=503,
            content={"status": "error", "message": "JIRA is not configured"}
        )

    jira_client = get_jira_client()
    if not jira_client:
        return JSONResponse(
            status_code=500,
            content={"status": "error", "message": "JIRA client not available"}
        )

    return await update_ticket_service(ticket_key, request, raw_request, session_data, jira_client)


@router.post("/jira/tickets/{ticket_key}/transitions")
async def transition_ticket_status(
    ticket_key: str,
    request: IssueTransitionRequest,
    user_session: Optional[str] = Cookie(None),
):
    """Update the status of a JIRA ticket."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(
            status_code=503,
            content={"success": False, "message": "JIRA is not configured"}
        )

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await transition_ticket_status_service(ticket_key, request, session_data, jira_client)


@router.get("/jira/tickets/{ticket_key}/transitions")
async def get_ticket_transitions(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None),
):
    """Get available transitions for a JIRA ticket."""
    validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(
            status_code=503,
            content={"success": False, "message": "JIRA is not configured"}
        )

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await get_ticket_transitions_service(ticket_key, jira_client)


@router.get("/jira/linked-requests")
async def get_all_linked_requests(
    ticket_key: Optional[str] = None,
    site_id: Optional[str] = None,
    filter: Optional[str] = None,
    user_session: Optional[str] = Cookie(None)
):
    """Get all linked issues for the current user context."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await get_all_linked_requests_service(ticket_key, site_id, filter, session_data, jira_client)


@router.get("/jira/tickets/{ticket_key}/linked-requests")
async def get_linked_requests(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """Get all linked issues for a given ticket key."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await get_linked_requests_service(ticket_key, session_data, jira_client)


@router.post("/jira/tickets/{ticket_key}/linked-requests")
async def create_linked_request(
    ticket_key: str,
    request_data: CreateLinkedRequest,
    user_session: Optional[str] = Cookie(None),
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
):
    """Create a new issue and link it to an existing ticket."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await run_idempotent(
        f"linked-request:{ticket_key}", idempotency_key, session_data,
        lambda: create_linked_request_service(ticket_key, request_data, session_data, jira_client),
    )


@router.get("/jira/tickets/{ticket_key}/search-linkable-issues")
async def search_linkable_issues(
    ticket_key: str,
    query: Optional[str] = "",
    project: Optional[str] = None,
    organization: Optional[str] = None,
    limit: Optional[int] = 20,
    user_session: Optional[str] = Cookie(None)
):
    """Search for Jira issues that can be linked to the current ticket."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await search_linkable_issues_service(
        ticket_key, query, project, organization, limit, session_data, jira_client
    )


@router.post("/jira/tickets/{ticket_key}/link-existing")
async def link_existing_issues(
    ticket_key: str,
    request_data: LinkExistingIssuesRequest,
    user_session: Optional[str] = Cookie(None)
):
    """Link one or multiple existing Jira issues to the given ticket key."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await link_existing_issues_service(ticket_key, request_data, session_data, jira_client)


@router.delete("/jira/tickets/{ticket_key}/unlink/{target_key}")
async def unlink_request(
    ticket_key: str,
    target_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """Unlink a linked request from a ticket."""
    session_data = validate_user_session(user_session)

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await unlink_request_service(ticket_key, target_key, session_data, jira_client)


@router.post("/jira/webhook")
async def jira_webhook(
    request: Request,
    x_internal_secret: Optional[str] = Header(None, alias="X-Internal-Secret"),
):
    """Reconcile Customer Logo and Support Case fields after a Jira issue link change."""
    if not settings.INTERNAL_API_SECRET or x_internal_secret != settings.INTERNAL_API_SECRET:
        logger.warning("[routes] [jira_webhook] Unauthorized webhook request: missing or invalid X-Internal-Secret")
        raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")

    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await jira_webhook_service(request, jira_client)


@router.post("/jira/issues/{issue_key}/reconcile-linked-fields")
async def reconcile_issue_fields(
    issue_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """Manually reconcile Customer Logo and Support Case custom fields on an R&D Jira issue."""
    validate_user_session(user_session)
    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    return await reconcile_issue_fields_service(issue_key, jira_client)


@router.post("/jira/tickets/{ticket_key}/comment")
async def add_ticket_comment(
    ticket_key: str,
    comment: Optional[str] = Form(None),
    public: bool = Form(True),
    attachment_ids: Optional[str] = Form(None),
    files: List[UploadFile] = File(default=[]),
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    return await add_ticket_comment_service(
        ticket_key=ticket_key,
        comment=comment,
        public=public,
        attachment_ids=attachment_ids,
        files=files,
        user_session=user_session,
        authorization=authorization,
    )


@router.put("/jira/tickets/{ticket_key}/comments/{comment_id}")
async def update_ticket_comment(
    ticket_key: str,
    comment_id: str,
    request: Request,
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    return await update_ticket_comment_service(
        ticket_key=ticket_key,
        comment_id=comment_id,
        request=request,
        user_session=user_session,
        authorization=authorization,
    )


@router.get("/jira/saved-filters")
async def get_saved_filters(user_session: Optional[str] = Cookie(None)):
    session_data = validate_user_session(user_session)
    email = session_data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="No email in session")

    repo = get_saved_filters_repo()
    filters = repo.get_saved_filters(email)
    return {"filters": filters}


@router.post("/jira/saved-filters")
async def create_saved_filter(
    request: CreateSavedFilterRequest,
    user_session: Optional[str] = Cookie(None),
):
    session_data = validate_user_session(user_session)
    email = session_data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="No email in session")

    repo = get_saved_filters_repo()
    saved = repo.create_saved_filter(email, request.name, request.tab, request.filters)
    return {"filter": saved}


@router.put("/jira/saved-filters/{filter_id}")
async def update_saved_filter(
    filter_id: str,
    request: UpdateSavedFilterRequest,
    user_session: Optional[str] = Cookie(None),
):
    session_data = validate_user_session(user_session)
    email = session_data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="No email in session")

    repo = get_saved_filters_repo()
    updated = repo.update_saved_filter(email, filter_id, request.name, request.filters)
    if not updated:
        raise HTTPException(status_code=404, detail="Saved filter not found")
    return {"filter": updated}


@router.delete("/jira/saved-filters/{filter_id}")
async def delete_saved_filter(
    filter_id: str,
    user_session: Optional[str] = Cookie(None),
):
    session_data = validate_user_session(user_session)
    email = session_data.get("email")
    if not email:
        raise HTTPException(status_code=400, detail="No email in session")

    repo = get_saved_filters_repo()
    success = repo.delete_saved_filter(email, filter_id)
    if not success:
        raise HTTPException(status_code=404, detail="Saved filter not found or not owned by user")
    return {"status": "success"}

