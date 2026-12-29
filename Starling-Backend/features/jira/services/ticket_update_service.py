"""Ticket field update and status transition logic."""
import asyncio
import traceback
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

from config.constants import (
    EMAIL_LIST_CUSTOM_FIELD,
    EVAL_DURATION_CUSTOM_FIELD,
    INTERNAL_CC_CUSTOM_FIELD,
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    REQUEST_PARTICIPANTS_CUSTOM_FIELD,
    RESUBMITTED_FOR_REVIEW,
    SITEID_CUSTOM_FIELD,
    TRACKING_NUMBER_CUSTOM_FIELD,
)
from config.settings import settings
from features.jira.helpers.adf_helper import _resolve_description_adf_field
from features.jira.helpers.helper import (
    _get_site_ids_from_entra,
    _is_agent_user,
    _normalize_and_validate_email_list,
    _normalize_tracking_number,
    _normalize_workflow_status,
    _provision_readonly_agent_for_email_list,
    _resolve_account_info,
)
from features.jira.schemas import ParticipantManagement, UpdateTicketRequest, IssueTransitionRequest
from features.jira.services.eval_service import (
    commit_eval_submission_on_resubmit,
    trade_compliance_transition_block_reason,
    try_update_eval_duration_only,
)
from services.activity_logger import ActivityLogger
from services.dynamo_db_service import DynamoDbService
from utils.jira_client import get_field_changes, get_jira_priorty_options
from utils.logger import logger

activity_logger = ActivityLogger()


async def _apply_email_list_update(
    ticket_key: str,
    request: UpdateTicketRequest,
    jira_client: Any,
    session_data: Dict[str, Any],
) -> Optional[JSONResponse]:
    """Agent check and email-list validation. Returns an error response, or None."""
    if request.fields and (EMAIL_LIST_CUSTOM_FIELD in request.fields or "email_list" in request.fields):
        if not await _is_agent_user(jira_client, session_data):
            return JSONResponse(
                status_code=403,
                content={"status": "error", "message": "Only agents can modify Email List"}
            )

        raw_email_list = request.fields.get(EMAIL_LIST_CUSTOM_FIELD)
        if raw_email_list is None and "email_list" in request.fields:
            raw_email_list = request.fields.pop("email_list")

        try:
            normalized_email_list = _normalize_and_validate_email_list(raw_email_list)
        except ValueError as exc:
            logger.error(f"[ticket_update_service] [_apply_email_list_update][{ticket_key}] Error occurred while normalizing email list: {str(exc)}")
            return JSONResponse(
                status_code=400,
                content={"status": "error", "message": str(exc)}
            )

        request.fields[EMAIL_LIST_CUSTOM_FIELD] = normalized_email_list
    return None


async def _resolve_assignee(
    ticket_key: str,
    request: UpdateTicketRequest,
    jira_client: Any,
    dynamo_db_service: DynamoDbService,
) -> None:
    """Resolve an assignee email to an account id and display name."""
    if request.fields and "assignee" in request.fields:
        assignee = request.fields["assignee"]
        if isinstance(assignee, dict):
            acc_id_or_email = assignee.get("accountId")
            resolution = await jira_client.get_user_account_type(acc_id_or_email)
            new_assignee_display_name = resolution.get('displayName', None)
            if new_assignee_display_name == None:
                agent_item = await dynamo_db_service.get_agent_by_account_id(acc_id_or_email)
                if agent_item:
                    new_assignee_display_name = agent_item.get("displayName")

            request.fields["assignee"]["displayName"] = new_assignee_display_name

            if acc_id_or_email and "@" in acc_id_or_email:
                logger.info(f"[ticket_update_service] [_resolve_assignee][{ticket_key}] Detected email in assignee field: {acc_id_or_email}. Resolving...")
                resolution = await jira_client.get_user_account_type(acc_id_or_email)
                if resolution.get("status_code") == 200 and resolution.get("accountId"):
                    logger.info(f"[ticket_update_service] [_resolve_assignee][{ticket_key}] Resolved assignee email {acc_id_or_email} to {resolution['accountId']}")
                    request.fields["assignee"]["accountId"] = resolution["accountId"]
                else:
                    logger.warning(f"[ticket_update_service] [_resolve_assignee][{ticket_key}] Failed to resolve assignee email {acc_id_or_email}: {resolution.get('error')}")


async def _resolve_reporter(
    ticket_key: str,
    request: UpdateTicketRequest,
    jira_client: Any,
    old_ticket: Dict[str, Any],
    changes: List[Dict[str, Any]],
) -> Optional[JSONResponse]:
    """Validate the reporter, check the organization, add the old reporter as a participant, and set the Site ID."""
    new_reporter_field = request.fields.get("reporter", None) if request.fields else None
    new_reporter_display_name = None
    new_reporter_email = None
    new_reporter_account_id = None

    if new_reporter_field:
        if isinstance(new_reporter_field, dict):
            new_reporter_account_id = new_reporter_field.get("accountId")
            new_reporter_email = new_reporter_field.get("email")
        elif isinstance(new_reporter_field, str):
            new_reporter_account_id = new_reporter_field

        if not new_reporter_account_id:
            return JSONResponse(
                status_code=400,
                content={"status": "error", "message": "reporter field must contain a valid accountId"}
            )

        # Fetch target reporter info from Jira if email not already provided
        if not new_reporter_email or not new_reporter_display_name:
            user_info = None
            try:
                user_info = await jira_client.get_user_account_info(new_reporter_account_id)
            except Exception as e:
                logger.error(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Error fetching user account info for {new_reporter_account_id}: {e}")

            if not isinstance(user_info, dict) or "error" in user_info or not user_info.get("accountId"):
                try:
                    # Fallback to get_user_account_type
                    user_info = await jira_client.get_user_account_type(new_reporter_account_id)
                except Exception as e:
                    logger.error(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Error fetching user account type for {new_reporter_account_id}: {e}")

            if isinstance(user_info, dict) and "error" not in user_info and user_info.get("accountId"):
                new_reporter_account_id = user_info["accountId"]
                new_reporter_display_name = user_info.get("displayName") or "Unknown"
                if not new_reporter_email:
                    new_reporter_email = user_info.get("emailAddress")

        if not new_reporter_display_name:
            new_reporter_display_name = "Unknown"

        # Validate organization membership: new reporter must belong to the same Org
        ticket_orgs = old_ticket.get("organizations", [])
        ticket_org_ids = {str(org.get("id")) for org in ticket_orgs if org.get("id")}

        is_internal_agent = isinstance(user_info, dict) and user_info.get("accountType") == "atlassian"

        if ticket_org_ids and not is_internal_agent:
            try:
                target_orgs_resp = await jira_client.get_user_organizations(new_reporter_account_id)
                if not isinstance(target_orgs_resp, dict) or "error" in target_orgs_resp or "values" not in target_orgs_resp:
                    return JSONResponse(
                        status_code=502,
                        content={
                            "status": "error",
                            "message": "Failed to determine the organization membership for the new reporter.",
                            "details": "Jira API Error"
                        }
                    )
                target_org_ids = {str(org.get("id")) for org in target_orgs_resp.get("values", []) if org.get("id")}
            except Exception as e:
                logger.error(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Error fetching user organizations for {new_reporter_account_id}: {e}")
                return JSONResponse(
                    status_code=502,
                    content={
                        "status": "error",
                        "message": "Failed to determine the organization membership for the new reporter.",
                        "details": "Jira API Error"
                    }
                )

            if not (ticket_org_ids & target_org_ids):
                return JSONResponse(
                    status_code=400,
                    content={
                        "status": "error",
                        "message": f"The new reporter must belong to the same organization as the ticket (Ticket Orgs: {list(ticket_org_ids)})",
                        "details": "Validation Error"
                    }
                )

        # Compare and log changes
        old_reporter_account_id = old_ticket.get("reporterAccountId")
        if old_reporter_account_id != new_reporter_account_id:
            changes.append({
                "field": "reporter",
                "from": old_reporter_account_id,
                "to": new_reporter_account_id,
                "from_lbl": old_ticket.get("reporterEmail") or old_ticket.get("reporter") or "Unknown",
                "to_lbl": new_reporter_email or new_reporter_display_name or "Unknown"
            })

            # Auto-add the old reporter to the JSM Request Participants (Watchers) list
            if old_reporter_account_id:
                logger.info(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Auto-adding old reporter {old_reporter_account_id} to participants")
                add_res = await jira_client.add_participants(ticket_key, [old_reporter_account_id])
                if not add_res.get("success"):
                    logger.warning(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Failed to auto-add old reporter to participants: {add_res.get('error')}")

            # Auto-resolve and update Site ID for the new reporter
            if new_reporter_email and SITEID_CUSTOM_FIELD:
                logger.info(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Resolving Site IDs from Entra ID for new reporter {new_reporter_email}")
                new_site_ids = await _get_site_ids_from_entra(new_reporter_email)
                if new_site_ids:
                    new_site_ids_str = ", ".join(new_site_ids)
                    request.fields[SITEID_CUSTOM_FIELD] = new_site_ids_str
                    logger.info(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Auto-updating Site ID for new reporter {new_reporter_email} to: {new_site_ids_str}")
                else:
                    request.fields[SITEID_CUSTOM_FIELD] = ""
                    logger.info(f"[ticket_update_service] [_resolve_reporter][{ticket_key}] Clearing Site ID for new reporter {new_reporter_email} (no sites found)")

        # Re-inject the formatted reporter into request.fields for standard PUT update (with full details for change tracking)
        request.fields["reporter"] = {
            "accountId": new_reporter_account_id,
            "displayName": new_reporter_display_name,
            "emailAddress": new_reporter_email
        }
    return None


def _map_ticket_fields(request: UpdateTicketRequest):
    """Map product hierarchy, internal priority, organizations, internal CC, email list, eval duration, and tracking number."""
    internal_cc = []
    email_list = []

    # --- Handle Product Hierarchy ---
    # Try to get from 'product_hierarchy' (new friendly name) or flat fields (legacy)
    hier = request.fields.pop("product_hierarchy", None)
    l1 = request.fields.pop("productL1", None)
    l2 = request.fields.pop("productL2", None)

    if isinstance(hier, dict):
        l1 = l1 or hier.get("id") or hier.get("value")
        l2 = l2 or hier.get("child", {}).get("id") or hier.get("child", {}).get("value")

    # Fallback to checking the raw custom field ID if already present
    existing_hier = request.fields.get(PRODUCT_L1_CUSTOM_FIELD)
    if isinstance(existing_hier, dict):
        l1 = l1 or existing_hier.get("id") or existing_hier.get("value")
        l2 = l2 or existing_hier.get("child", {}).get("id") or existing_hier.get("child", {}).get("value")

    if l1:
        l1_key = "id" if str(l1).isdigit() else "value"
        request.fields[PRODUCT_L1_CUSTOM_FIELD] = {l1_key: str(l1)}
        if l2:
            l2_key = "id" if str(l2).isdigit() else "value"
            request.fields[PRODUCT_L1_CUSTOM_FIELD]["child"] = {l2_key: str(l2)}

    # --- Handle Internal Priority ---
    ip_data = request.fields.pop("internal_priority", None)
    ip_id = request.fields.pop("internalPriorityId", None)

    if isinstance(ip_data, dict):
        ip_id = ip_id or ip_data.get("id") or ip_data.get("value")

    existing_ip = request.fields.get(INTERNAL_PRIORITY_CUSTOM_FIELD)
    if isinstance(existing_ip, dict):
        ip_id = ip_id or existing_ip.get("id") or existing_ip.get("value")

    if ip_id:
        ip_key = "id" if str(ip_id).isdigit() else "value"
        request.fields[INTERNAL_PRIORITY_CUSTOM_FIELD] = {ip_key: str(ip_id)}

    # --- Handle Organizations ---
    orgs = request.fields.pop("organizations", None)
    if orgs is not None:
        request.fields[ORGANIZATIONS_CUSTOM_FIELD] = orgs

    # --- Handle Internal CC ---
    internal_cc = request.fields.pop("internal_cc", None)
    if internal_cc is None:
        internal_cc = request.fields.pop("internalCc", None)
    if internal_cc is not None:
        request.fields[INTERNAL_CC_CUSTOM_FIELD] = internal_cc

     # --- Handle Email List ---
    email_list = request.fields.get(EMAIL_LIST_CUSTOM_FIELD)
    if email_list is None:
        email_list = request.fields.pop("email_list", None)
    if email_list is not None:
        request.fields[EMAIL_LIST_CUSTOM_FIELD] = email_list

    eval_duration = request.fields.pop("eval_duration", None)
    if eval_duration is not None and EVAL_DURATION_CUSTOM_FIELD:
        request.fields[EVAL_DURATION_CUSTOM_FIELD] = int(float(eval_duration))

    # --- Handle Tracking Number ---
    # FE sends "tracking_number"; remap to Jira custom field id.
    if TRACKING_NUMBER_CUSTOM_FIELD and "tracking_number" in request.fields:
        tracking = request.fields.pop("tracking_number")
        request.fields[TRACKING_NUMBER_CUSTOM_FIELD] = _normalize_tracking_number(tracking)

    return internal_cc, email_list


async def _apply_ticket_field_update(
    ticket_key: str,
    request: UpdateTicketRequest,
    jira_client: Any,
    old_fields: Dict[str, Any],
):
    """Diff fields, clean the payload, resolve the description, and call update_issue."""
    if not (request.fields or request.watchers):
        return None, False, None

    priority_options_dct, internal_priority_options_dct, priority_options_lbl_dct, internal_priority_options_lbl_dct, product_l1_options_dct, product_l1_options_lbl_dct = await get_jira_priorty_options(jira_client)

    changes = await get_field_changes(old_fields, request, priority_options_dct, priority_options_lbl_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct, product_l1_options_lbl_dct)

    # Aggressively strip non-standard fields to avoid JIRA errors
    for key in ["watchers", "participants", REQUEST_PARTICIPANTS_CUSTOM_FIELD, "serviceDeskId", "requestTypeId"]:
        request.fields.pop(key, None)

    # Resolve numeric media IDs in description ADF to UUIDs to prevent ATTACHMENT_VALIDATION_ERROR
    if request.fields:
        desc = request.fields.get("description")
        if isinstance(desc, dict) and desc.get("type") == "doc":
            request.fields["description"] = await _resolve_description_adf_field(
                desc, jira_client
            )
        # Sanitize reporter field to only have accountId to avoid Jira schema error
        rep = request.fields.get("reporter")
        if isinstance(rep, dict) and "accountId" in rep:
            request.fields["reporter"] = {"accountId": rep["accountId"]}

    res = await jira_client.update_issue(ticket_key, request.fields)
    if not res.get("success"):
        details = res.get("error")
        status_code = res.get("status_code", 500)
        is_client_error = 400 <= status_code < 500
        logger.error(f"[ticket_update_service] [_apply_ticket_field_update][{ticket_key}] Jira update failed: status_code={status_code}, error={details}")
        if request.fields and "description" in request.fields:
            message = "Your ticket description could not be updated. Please verify that your description contains valid content, formatting, and does not include unsupported characters or formatting."
        else:
            message = "Your ticket update could not be completed. Please verify that your inputs contain valid content and formatting."
        return JSONResponse(
            status_code=400 if is_client_error else 500,
            content={
                "status": "error",
                "updated": False,
                "message": message,
                "details": details
            }
        ), False, None
    return None, True, changes


async def _sync_participants(
    ticket_key: str,
    jira_client: Any,
    raw_participants: Optional[ParticipantManagement],
    updated: bool,
    errors: List[str],
):
    """Add and remove participants."""
    debug_info = {"add_count": 0, "remove_count": 0, "resolved_emails": []}
    if raw_participants:
        # Resolve emails in 'add' list
        if raw_participants.add:
            resolved_add_ids = []
            for entry in raw_participants.add:
                if "@" in entry:
                    logger.info(f"[ticket_update_service] [_sync_participants][{ticket_key}] Detected email in add list: {entry}. Resolving...")
                    resolution = await jira_client.get_user_account_type(entry)
                    if resolution.get("status_code") == 200 and resolution.get("accountId"):
                        resolved_add_ids.append(resolution["accountId"])
                        debug_info["resolved_emails"].append(entry)
                    else:
                        logger.warning(f"[ticket_update_service] [_sync_participants][{ticket_key}] Failed to resolve participant email {entry}: {resolution.get('error')}")
                        # If resolution fails, we keep the original string (maybe it's a weird ID)
                        resolved_add_ids.append(entry)
                else:
                    resolved_add_ids.append(entry)

            debug_info["add_count"] = len(resolved_add_ids)
            logger.info(f"[ticket_update_service] [_sync_participants][{ticket_key}] Syncing participants: {resolved_add_ids}")
            add_res = await jira_client.add_participants(ticket_key, resolved_add_ids)
            if not add_res.get("success"):
                err_msg = f"Failed to add participants: {add_res.get('error')}"
                logger.error(f"[ticket_update_service] [_sync_participants][{ticket_key}] {err_msg}")
                errors.append(err_msg)

        # Remove participants (Bulk)
        if raw_participants.remove:
            debug_info["remove_count"] = len(raw_participants.remove)
            logger.info(f"[ticket_update_service] [_sync_participants][{ticket_key}] Removing participants: {raw_participants.remove}")
            rem_res = await jira_client.remove_participants(ticket_key, raw_participants.remove)
            if not rem_res.get("success"):
                err_msg = f"Failed to remove participants: {rem_res.get('error')}"
                logger.error(f"[ticket_update_service] [_sync_participants][{ticket_key}] {err_msg}")
                errors.append(err_msg)

        if raw_participants.add or raw_participants.remove:
            updated = True

    return debug_info, updated, errors


async def _log_ticket_update(
    ticket_key: str,
    request: UpdateTicketRequest,
    session_data: Dict[str, Any],
    jira_client: Any,
    changes: List[Dict[str, Any]],
    internal_cc: Any,
    internal_cc_old_fields: Any,
    email_list: Any,
    email_list_old_fields: Any,
) -> None:
    """Activity log and readonly-agent provisioning."""
    if changes:
        desc_field = request.fields.get("description") if request.fields else None
        for ch in changes:
            if ch.get("field") == "description" and desc_field:
                ch["description_adf"] = desc_field
        formatted_changes = activity_logger.format_changes(changes)
        combined = (internal_cc or []) + (internal_cc_old_fields or [])

        seen = set()
        internal_cc_recipients = []

        for item in combined:
            account_id = item.get("accountId")

            if account_id not in seen:
                seen.add(account_id)
                internal_cc_recipients.append(item)

        new_email_list = []
        if email_list:
            if isinstance(email_list, list):
                new_email_list.extend(email_list)
            elif isinstance(email_list, str):
                new_email_list.extend([e.strip().lower() for e in email_list.split(",") if e and e.strip()])

        old_email_list = []
        if email_list_old_fields:
            if isinstance(email_list_old_fields, list):
                old_email_list.extend(email_list_old_fields)
            elif isinstance(email_list_old_fields, str):
                old_email_list.extend([e.strip().lower() for e in email_list_old_fields.split(",") if e and e.strip()])

        email_list_recipients = list(set(new_email_list + old_email_list))
        newly_added_emails = list(set(new_email_list) - set(old_email_list))
        logger.info(f"[ticket_update_service] [_log_ticket_update][{ticket_key}] Newly added Email List recipients: {newly_added_emails}")
        if newly_added_emails:
            asyncio.create_task(_provision_readonly_agent_for_email_list(newly_added_emails, jira_client))

        await activity_logger.log(
            ticket_id=ticket_key,
            session_data=session_data,
            action="UPDATE_TICKET",
            metadata=formatted_changes,
            internal_cc_recipients=internal_cc_recipients,
            email_list_recipients=email_list_recipients
        )


def _raw_participants(request: UpdateTicketRequest) -> Optional[ParticipantManagement]:
    raw_participants = None
    if request.participants:
        raw_participants = request.participants
    elif request.watchers:
        raw_participants = request.watchers
    elif request.fields:
        if "participants" in request.fields:
            raw_participants = ParticipantManagement(**request.fields["participants"])
        elif "watchers" in request.fields:
            raw_participants = ParticipantManagement(**request.fields["watchers"])
    return raw_participants


async def update_ticket(
    ticket_key: str,
    request: UpdateTicketRequest,
    raw_request: Request,
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Update an existing JIRA ticket and manage participants."""
    try:
        fields = request.fields or {}
        if "tracking_number" in fields or (TRACKING_NUMBER_CUSTOM_FIELD and TRACKING_NUMBER_CUSTOM_FIELD in fields):
            account_type, _ = await _resolve_account_info(session_data, jira_client)
            if account_type == "readonlyagent":
                logger.warning(f"[ticket_update_service] [update_ticket][{ticket_key}] Read-only agent denied tracking number update")
                return JSONResponse(
                    status_code=403,
                    content={"status": "error", "message": "Read-only agents cannot modify Tracking Number"},
                )

        dynamo_db_service = DynamoDbService()

        # Duration-only updates skip the full ticket pipeline (fetch + option lists + activity log).
        duration_only_result = await try_update_eval_duration_only(
            jira_client,
            ticket_key,
            request.fields,
            has_watchers=bool(request.watchers),
            has_participants=bool(request.participants),
        )
        if duration_only_result is not None:
            return duration_only_result

        email_error = await _apply_email_list_update(ticket_key, request, jira_client, session_data)
        if email_error is not None:
            return email_error

        old_ticket = await jira_client.get_ticket_full_details(ticket_key)
        if not old_ticket.get("id"):
            return JSONResponse(
                status_code=500,
                content={"status": "error", "message": "Failed to fetch existing ticket"}
            )

        old_fields = old_ticket

        internal_cc_old_fields = old_fields.get("internalCc")
        email_list_old_fields = old_fields.get("emailList")
        internal_cc = []
        email_list = []

        # Log raw and parsed request for debugging
        try:
            body_json = await raw_request.json()
            logger.info(f"[ticket_update_service] [update_ticket][{ticket_key}] Raw Request Body: {body_json}")
        except Exception as e:
            logger.error(f"[ticket_update_service] [update_ticket][{ticket_key}] Could not read raw body: {str(e)}")

        logger.info(f"[ticket_update_service] [update_ticket][{ticket_key}] Parsed Model: {request.model_dump(exclude_none=True)}")

        updated = False
        errors = []
        raw_participants = _raw_participants(request)

        await _resolve_assignee(ticket_key, request, jira_client, dynamo_db_service)

        changes: List[Dict[str, Any]] = []
        reporter_error = await _resolve_reporter(ticket_key, request, jira_client, old_ticket, changes)
        if reporter_error is not None:
            return reporter_error

        if request.fields:
            internal_cc, email_list = _map_ticket_fields(request)

        field_error, field_updated, field_changes = await _apply_ticket_field_update(
            ticket_key, request, jira_client, old_fields
        )
        if field_error is not None:
            return field_error
        if field_updated:
            updated = True
        if field_changes is not None:
            changes = field_changes

        debug_info, updated, errors = await _sync_participants(
            ticket_key, jira_client, raw_participants, updated, errors
        )

        await _log_ticket_update(
            ticket_key,
            request,
            session_data,
            jira_client,
            changes,
            internal_cc,
            internal_cc_old_fields,
            email_list,
            email_list_old_fields,
        )

        return {
            "status": "success",
            "updated": updated,
            "errors": errors,
            "debug": debug_info
        }

    except HTTPException:
        logger.error(f"[ticket_update_service] [update_ticket][{ticket_key}] HTTPException in update_ticket: {traceback.format_exc()}")
        raise
    except Exception as e:
        logger.error(f"[ticket_update_service] [update_ticket][{ticket_key}] Error in update_ticket: {str(e)}")
        logger.error(f"[ticket_update_service] [update_ticket][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(
            status_code=500,
            content={
                "status": "error",
                "updated": False,
                "message": "Internal server error",
                "details": str(e)
            }
        )


async def _resolve_transition(jira_client: Any, ticket_key: str, transition_id: str):
    """Current status plus the matching transition."""
    current_issue = await jira_client.get_ticket_by_key(ticket_key)
    if not current_issue:
        raise HTTPException(status_code=404, detail="Ticket not found")

    from_status = current_issue.get("status") or ""

    current_transition = await jira_client.get_ticket_transitions(ticket_key)
    transitions = current_transition.get("transitions") or [] if isinstance(current_transition, dict) else []
    matched = next(
        (t for t in transitions if str(t.get("id")) == str(transition_id)),
        None,
    )
    to_name = (matched.get("to") or {}).get("name") if isinstance(matched, dict) else None
    if not to_name:
        raise HTTPException(status_code=400, detail="This status change is not available")
    return current_issue, from_status, to_name


async def _apply_ticket_transition(
    ticket_key: str,
    request: IssueTransitionRequest,
    session_data: Dict[str, Any],
    jira_client: Any,
    current_issue: Dict[str, Any],
    from_status: str,
    to_status: str,
):
    """Trade-compliance and Online Training approval check, Jira transition, resubmit snapshot, and activity log."""
    block_reason = trade_compliance_transition_block_reason(
        session_data, current_issue, from_status, to_status
    )
    if not block_reason:
        from features.jira.services.training_service import (
            _is_training_issue,
            online_training_transition_block_reason,
        )
        effective_session = session_data
        if _is_training_issue(current_issue) and not session_data.get("accountType"):
            resolved_type, resolved_id = await _resolve_account_info(
                session_data, jira_client, session_data.get("email")
            )
            effective_session = {
                **session_data,
                "accountType": resolved_type,
                **({"accountId": resolved_id} if resolved_id else {}),
            }
        block_reason = online_training_transition_block_reason(
            effective_session, current_issue, from_status, to_status
        )
    if block_reason:
        logger.warning(
            f"[ticket_update_service] [_apply_ticket_transition][{ticket_key}] "
            f"User {session_data.get('email')} blocked from transitioning "
            f"from '{from_status}' to '{to_status}': {block_reason}"
        )
        raise HTTPException(status_code=403, detail=block_reason)

    result = await jira_client.transition_issue(ticket_key, request.transition_id)

    if not result.get("success"):
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": result.get("error")}
        )

    if _normalize_workflow_status(to_status) == RESUBMITTED_FOR_REVIEW:
        try:
            from features.jira.services.evaluation.intake_service import has_authoritative_eval_intake
            if has_authoritative_eval_intake(ticket_key):
                logger.info(
                    f"[ticket_update_service] [_apply_ticket_transition][{ticket_key}] "
                    f"Skipping legacy ProForma snapshot for APINTAKE-49 ticket"
                )
            else:
                await commit_eval_submission_on_resubmit(jira_client, ticket_key)
        except Exception:
            logger.error(
                f"[ticket_update_service] [_apply_ticket_transition][{ticket_key}] "
                f"Could not snapshot after it was resubmitted for review\n{traceback.format_exc()}"
            )

    await activity_logger.log(
        ticket_id=ticket_key,
        session_data=session_data,
        action="TRANSITION_ISSUE",
        metadata=[{
                    "field": "status",
                    "from": from_status,
                    "to": to_status,
                    "transition_id": request.transition_id,
                    "summary": f"Status changed from '{from_status}' to '{to_status}'"
                }
            ],
    )

    return {"success": True, "message": "Ticket status updated successfully"}


async def transition_ticket_status(
    ticket_key: str,
    request: IssueTransitionRequest,
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Update the status of a JIRA ticket."""
    try:
        project_key = settings.JIRA_PROJECT_KEY
        if not ticket_key.startswith(project_key + "-"):
            raise HTTPException(status_code=404, detail="Ticket not found")

        current_issue, from_status, to_status = await _resolve_transition(
            jira_client, ticket_key, request.transition_id
        )
        return await _apply_ticket_transition(
            ticket_key,
            request,
            session_data,
            jira_client,
            current_issue,
            from_status,
            to_status,
        )

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_update_service] [transition_ticket_status][{ticket_key}] Error transitioning ticket: {str(e)}")
        logger.error(f"[ticket_update_service] [transition_ticket_status][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})


async def _fetch_ticket_transitions(jira_client: Any, ticket_key: str):
    """The GET transitions body."""
    project_key = settings.JIRA_PROJECT_KEY
    if not ticket_key.startswith(project_key + "-"):
        raise HTTPException(status_code=404, detail="Ticket not found")

    result = await jira_client.get_ticket_transitions(ticket_key)

    if not result.get("success"):
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": result.get("error")}
        )

    return {"success": True, "transitions": result.get("transitions", [])}


async def get_ticket_transitions(ticket_key: str, jira_client: Any):
    """Get available transitions for a JIRA ticket."""
    try:
        return await _fetch_ticket_transitions(jira_client, ticket_key)
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_update_service] [get_ticket_transitions][{ticket_key}] Error fetching transitions: {str(e)}")
        logger.error(f"[ticket_update_service] [get_ticket_transitions][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})
