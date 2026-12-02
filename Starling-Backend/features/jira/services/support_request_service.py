import asyncio
import json
import traceback
from typing import Any, Dict

from fastapi import HTTPException
from fastapi.responses import JSONResponse

from config.constants import (
    INTERNAL_CC_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    SITEID_CUSTOM_FIELD,
    SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.adf_helper import _resolve_description_adf_field
from features.jira.helpers.helper import (
    _ensure_requester_account_id,
    _get_site_ids_from_entra,
    _provision_readonly_agent_for_email_list,
    _resolve_account_info,
)
from features.jira.schemas import CreateServiceDeskTicketRequest
from services.activity_logger import ActivityLogger
from utils.jira_client import get_jira_client, get_jira_priorty_options
from utils.logger import logger

activity_logger = ActivityLogger()


async def fetch_support_request_type_options(request_type_id: str):
    """
    Fetch Jira Service Desk request field metadata for Support Request Type
    and transform it without sequence numbering.
    """
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(
                status_code=500,
                content={"error": "JIRA client not available"},
            )

        fields_resp = await jira_client.get_service_desk_request_type_fields(
            service_desk_id,
            request_type_id,
        )

        fields = fields_resp.get("requestTypeFields", [])

        target_field = next(
            (
                field
                for field in fields
                if field.get("fieldId") == SUPPORT_REQUEST_TYPE_CUSTOM_FIELD
            ),
            None,
        )

        if not target_field:
            return []

        valid_values = target_field.get("validValues", [])

        transformed = [
            {
                "value": str(value.get("value") or value.get("id")),
                "label": value.get("label") or value.get("name"),
            }
            for value in valid_values
        ]

        transformed.sort(key=lambda item: (item.get("label") or "").lower())

        return transformed

    except Exception as e:
        logger.error(
            f"[support_request_service] [fetch_support_request_type_options][{request_type_id}] ✗ {e}"
        )
        return JSONResponse(
            status_code=500,
            content={"error": "Internal server error"},
        )


async def create_support_request(
    request: CreateServiceDeskTicketRequest,
    session_data: Dict[str, Any],
):
    """
    Create a new Service Desk (support) ticket in JIRA.
    """
    try:
        user_email = session_data.get("email", "unknown")
        user_display_name = session_data.get("displayName", "unknown")
        logger.info(
            f"[support_request_service] [create_support_request] started "
            f"user={user_display_name} email={user_email}"
        )

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"error": "Service Unavailable", "details": "JIRA is not configured"},
            )

        try:
            body = request.model_dump(exclude_none=True, by_alias=True)
        except Exception:
            return JSONResponse(
                status_code=400,
                content={"error": "Validation Error", "details": ["Invalid JSON payload format"]},
            )

        if not isinstance(body, dict):
            return JSONResponse(
                status_code=400,
                content={"error": "Validation Error", "details": ["Payload must be a JSON object"]},
            )

        errors = []

        service_desk_id = body.get("serviceDeskId")
        if not service_desk_id or not str(service_desk_id).strip():
            errors.append("serviceDeskId is required")

        request_type_id = body.get("requestTypeId")
        if not request_type_id or not str(request_type_id).strip():
            errors.append("requestTypeId is required")

        request_field_values = body.get("requestFieldValues")
        if not request_field_values or not isinstance(request_field_values, dict):
            errors.append("requestFieldValues must be a valid complete object")
        else:
            summary = request_field_values.get("summary")
            if not summary or not str(summary).strip():
                errors.append("summary is required")

            description = request_field_values.get("description")
            if not description or not str(description).strip():
                errors.append("description is required")

            priority = request_field_values.get("priority")
            if not priority or not str(priority).strip():
                errors.append("priority is required")

        if errors:
            return JSONResponse(
                status_code=400,
                content={
                    "error": "Validation Error",
                    "details": errors,
                },
            )

        # Jira Service Desk API expects 'priority' as an object containing 'id' or 'name'
        priority_val = body["requestFieldValues"]["priority"]
        if isinstance(priority_val, str):
            body["requestFieldValues"]["priority"] = (
                {"id": priority_val} if priority_val.isdigit() else {"name": priority_val}
            )

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(
                status_code=500,
                content={"error": "Internal Server Error", "details": "JIRA client not available"},
            )

        # Resolve numeric media IDs in description ADF to UUIDs if it is ADF
        if isinstance(body, dict) and "requestFieldValues" in body:
            desc = body["requestFieldValues"].get("description")
            if isinstance(desc, dict) and desc.get("type") == "doc":
                body["isAdfRequest"] = True
                body["requestFieldValues"]["description"] = await _resolve_description_adf_field(
                    desc, jira_client
                )

        # Move internal_cc to secondary update to prevent JSM portal endpoint from treating non-space agents as customer invitations
        internal_cc_to_update = None
        if isinstance(body, dict) and "requestFieldValues" in body:
            internal_cc_to_update = body["requestFieldValues"].pop(INTERNAL_CC_CUSTOM_FIELD, None)
            if not internal_cc_to_update:
                internal_cc_to_update = body["requestFieldValues"].pop("internal_cc", None)
        raw_raise_on_behalf_of = body.get("raiseOnBehalfOf")
        raise_on_behalf_of = str(raw_raise_on_behalf_of).strip() if raw_raise_on_behalf_of is not None else None

        target_account_id = None
        target_email = None
        caller_is_target = True

        if raise_on_behalf_of:
            # Single canonical resolution for raiseOnBehalfOf
            if "@" in raise_on_behalf_of:
                logger.info(f"[support_request_service] [create_support_request] Resolving raiseOnBehalfOf email '{raise_on_behalf_of}' to accountId...")
                target_account_id = await _ensure_requester_account_id(jira_client, raise_on_behalf_of)
                target_email = raise_on_behalf_of.lower()
            else:
                logger.info(f"[support_request_service] [create_support_request] Validating raiseOnBehalfOf accountId '{raise_on_behalf_of}'...")
                user_info = await jira_client.get_user_account_type(raise_on_behalf_of)
                if isinstance(user_info, dict) and not user_info.get("error") and user_info.get("active", True):
                    target_account_id = user_info.get("accountId")
                    target_email = (
                        user_info.get("emailAddress")
                        or user_info.get("email")
                        or (user_info.get("displayName") if user_info.get("displayName") and "@" in str(user_info.get("displayName")) else None)
                        or (user_info.get("name") if user_info.get("name") and "@" in str(user_info.get("name")) else None)
                        or ""
                    ).strip().lower() or None
                else:
                    target_account_id = None

            if not target_account_id:
                logger.error(f"Could not resolve or validate accountId for requester '{raise_on_behalf_of}'")
                return JSONResponse(
                    status_code=400,
                    content={
                        "error": "Could not find or create a valid account. The ticket cannot be created on your behalf.",
                        "status_code": 400,
                        "details": f"Could not find a valid account for {raise_on_behalf_of}. The ticket cannot be created on their behalf."
                    }
                )

            # Enforce authorization: customers cannot create tickets on behalf of others
            caller_account_type, caller_account_id = await _resolve_account_info(
                session_data, jira_client, user_email
            )
            is_agent = caller_account_type in ("atlassian", "readonlyagent")
            caller_is_target = bool(caller_account_id and target_account_id == caller_account_id) if is_agent else True

            if not is_agent:
                caller_email = str(user_email or session_data.get("email") or "").strip().lower()
                caller_username = str(session_data.get("username") or "").strip().lower()
                target_identifier = raise_on_behalf_of.lower()

                is_self = (
                    (caller_account_id and target_account_id == caller_account_id)
                    or (caller_email and target_email and target_email == caller_email)
                    or (caller_email and target_identifier == caller_email)
                    or (caller_username and target_identifier == caller_username)
                )

                if not is_self:
                    logger.warning(
                        f"[support_request_service] [create_support_request] Forbidden: Customer '{user_email}' "
                        f"(accountId={caller_account_id}) attempted to create ticket on behalf of '{raise_on_behalf_of}' (target_account_id={target_account_id})"
                    )
                    return JSONResponse(
                        status_code=403,
                        content={
                            "error": "Customers are not authorized to create tickets on behalf of other users.",
                            "status_code": 403,
                            "details": "Customers are not authorized to create tickets on behalf of other users.",
                        },
                    )

            body["raiseOnBehalfOf"] = target_account_id
            logger.info(f"[support_request_service] [create_support_request] Successfully resolved/validated raiseOnBehalfOf to accountId: {target_account_id}, email={target_email}")
        else:
            caller_email = str(user_email or session_data.get("email") or "").strip().lower()
            if caller_email and caller_email != "unknown":
                target_account_id = await _ensure_requester_account_id(jira_client, caller_email)
                target_email = caller_email
                if target_account_id:
                    body["raiseOnBehalfOf"] = target_account_id
                    logger.info(f"[support_request_service] [create_support_request] Auto-populated raiseOnBehalfOf with logged-in user accountId: {target_account_id}")
                else:
                    logger.error(f"[support_request_service] [create_support_request] Could not resolve accountId for logged-in user '{caller_email}'")
                    return JSONResponse(
                        status_code=400,
                        content={
                            "error": "Could not find or create a valid account. The ticket cannot be created on your behalf.",
                            "status_code": 400,
                            "details": f"Could not find or create a valid account for {caller_email}. The ticket cannot be created on your behalf."
                        }
                    )
            else:
                logger.error("[support_request_service] [create_support_request] Cannot create ticket: no raiseOnBehalfOf provided and logged-in user email is unknown")
                return JSONResponse(
                    status_code=400,
                    content={
                        "error": "Could not determine requester identity. Please log in with a valid user account.",
                        "status_code": 400,
                        "details": "Could not determine requester identity. Please log in with a valid user account."
                    }
                )
        created_ticket = await jira_client.create_service_desk_ticket(body)
        logger.info(
            f"[support_request_service] [create_support_request] payload "
            f"serviceDeskId={body.get('serviceDeskId')}, "
            f"requestTypeId={body.get('requestTypeId')}, "
            f"raiseOnBehalfOf={body.get('raiseOnBehalfOf')}, "
            f"organizations={body.get('requestFieldValues', {}).get(ORGANIZATIONS_CUSTOM_FIELD)}"
        )

        if not created_ticket or "error" in created_ticket:
            logger.info(
                f"[support_request_service] [create_support_request] ✗ create failed "
                f"user={user_display_name} email={user_email} response={created_ticket}"
            )
            status_code = created_ticket.get("status_code", 500) if created_ticket else 500
            raw_error = (
                created_ticket.get("error", "Unknown Jira API error")
                if created_ticket
                else "Failed to create ticket"
            )

            details = raw_error
            try:
                parsed_err = json.loads(raw_error)
                if "errorMessage" in parsed_err:
                    details = parsed_err["errorMessage"]
                elif "errorMessages" in parsed_err and parsed_err["errorMessages"]:
                    details = parsed_err["errorMessages"][0]
            except Exception:
                pass

            if (status_code == 400) or (details and "INVALID_INPUT" in str(details)):
                logger.error(
                    f"[support_request_service] [create_support_request] ✗ "
                    f"status_code={status_code} error={details}"
                )
                details = (
                    "Your request could not be created. Please verify that all required fields "
                    "are filled out correctly and the description contains valid formatting."
                )

            return JSONResponse(
                status_code=status_code if status_code >= 400 else 500,
                content={
                    "error": "Jira API Error",
                    "status_code": status_code,
                    "details": details,
                },
            )

        issue_key = created_ticket.get("issueKey")
        logger.info(
            f"[support_request_service] [create_support_request][{issue_key}] ✓ created "
            f"by={user_display_name} email={user_email}"
        )
        if not issue_key:
            return JSONResponse(
                status_code=500,
                content={
                    "error": "Jira API Error",
                    "status_code": 500,
                    "details": "Ticket created but no issueKey returned",
                },
            )

        # --- Secondary Organization & SiteID Update (Option B: Partial Success Contract) ---
        warnings = []
        applied_internal_cc = None
        try:
            org_ids = body.get("requestFieldValues", {}).get(ORGANIZATIONS_CUSTOM_FIELD)
            logger.info(
                f"[support_request_service] [create_support_request][{issue_key}] "
                f"initial organizations={org_ids}"
            )

            if not org_ids:
                logger.warning(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"organization missing from payload"
                )
                user_email = session_data.get("email") or session_data.get("username")
                logger.info(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"org fallback lookup user={user_email}"
                )
                if user_email:
                    account_type, account_id = await _resolve_account_info(
                        session_data, jira_client, user_email
                    )

                    # We only auto-resolve organization for customers (since agents must explicitly select target org)
                    if account_id and account_type not in ("atlassian", "readonlyagent"):
                        orgs_resp = await jira_client.get_user_organizations(account_id)
                        if orgs_resp and "values" in orgs_resp:
                            org_ids = [
                                int(org.get("id"))
                                for org in orgs_resp.get("values", [])
                                if org.get("id") and str(org.get("id")).isdigit()
                            ]
                            logger.info(
                                f"[support_request_service] [create_support_request][{issue_key}] "
                                f"auto-resolved orgs={org_ids} user={user_email}"
                            )
                    else:
                        logger.info(
                            f"[support_request_service] [create_support_request][{issue_key}] "
                            f"skip org auto-resolve category={account_type} accountId={account_id}"
                        )

            # Entra Site ID resolution using target_email
            # Security: Only fall back to session email if the caller IS the target requester.
            # Avoid substituting the acting agent's email when raiseOnBehalfOf names another user.
            if not target_email and caller_is_target:
                fallback_email = user_email if user_email != "unknown" else session_data.get("email")
                if fallback_email and "@" in str(fallback_email):
                    target_email = str(fallback_email).strip().lower()

            site_ids_str = None
            if target_email:
                site_ids = await _get_site_ids_from_entra(target_email)
                if site_ids:
                    site_ids_str = ", ".join(site_ids)
                    logger.info(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"siteIds={site_ids_str} email={target_email}"
                    )
                else:
                    logger.info(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"no siteIds for email={target_email}"
                    )
            else:
                logger.warning(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"Could not resolve target requester email for accountId={target_account_id}; "
                    f"skipping Site ID resolution to avoid associating acting agent's Site IDs."
                )

            # 1. Core Identity Fields (Organization & Site ID)
            core_fields = {}
            if org_ids:
                core_fields[ORGANIZATIONS_CUSTOM_FIELD] = org_ids
            if SITEID_CUSTOM_FIELD and site_ids_str:
                core_fields[SITEID_CUSTOM_FIELD] = site_ids_str

            if core_fields:
                logger.info(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"updating core fields={core_fields}"
                )
                core_res = await jira_client._make_request(
                    "PUT",
                    f"/rest/api/3/issue/{issue_key}",
                    json_data={"fields": core_fields},
                    force_basic=False,
                )
                if isinstance(core_res, dict) and "error" in core_res:
                    error_msg = core_res.get("error") or "Unknown error updating organization/site ID"
                    logger.error(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"✗ Core fields update failed: {error_msg}"
                    )
                    warnings.append(f"Failed to link Organization or Site ID: {error_msg}")
                else:
                    logger.info(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"Core fields update succeeded"
                    )
            else:
                logger.warning(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"no org/siteId fields to update"
                )
        except Exception as core_err:
            logger.error(
                f"[support_request_service] [create_support_request][{issue_key}] "
                f"✗ Core fields enrichment error: {core_err}",
                exc_info=True,
            )
            warnings.append(f"Failed to link Organization or Site ID: {str(core_err)}")

        # 2. Internal CC (Fault-Isolated Notification Field)
        if internal_cc_to_update and INTERNAL_CC_CUSTOM_FIELD:
            try:
                logger.info(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"updating internal_cc={internal_cc_to_update}"
                )
                cc_res = await jira_client._make_request(
                    "PUT",
                    f"/rest/api/3/issue/{issue_key}",
                    json_data={"fields": {INTERNAL_CC_CUSTOM_FIELD: internal_cc_to_update}},
                    force_basic=False,
                )
                if isinstance(cc_res, dict) and "error" in cc_res:
                    error_msg = cc_res.get("error") or "Failed to attach internal CC"
                    logger.error(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"✗ internal_cc update failed: {error_msg}"
                    )
                    warnings.append(f"Failed to attach internal CC recipients: {error_msg}")
                    applied_internal_cc = None
                else:
                    logger.info(
                        f"[support_request_service] [create_support_request][{issue_key}] "
                        f"internal_cc update succeeded"
                    )
                    applied_internal_cc = internal_cc_to_update
            except Exception as cc_err:
                logger.error(
                    f"[support_request_service] [create_support_request][{issue_key}] "
                    f"✗ internal_cc update error: {cc_err}",
                    exc_info=True,
                )
                warnings.append(f"Failed to attach internal CC recipients: {str(cc_err)}")
                applied_internal_cc = None

        # Resolve priority label for activity logging (best-effort: non-critical metadata)
        p_id = priority.get("id") if isinstance(priority, dict) else priority
        priority_lbl = str(p_id) if p_id is not None else "Unknown"
        try:
            (
                priority_options_dct,
                internal_priority_options_dct,
                priority_options_lbl_dct,
                internal_priority_options_lbl_dct,
                product_l1_options_dct,
                product_l1_options_lbl_dct,
            ) = await get_jira_priorty_options(jira_client)
            if priority_options_dct:
                priority_lbl = priority_options_dct.get(p_id, priority_lbl)
        except Exception as prio_err:
            logger.warning(
                f"[support_request_service] [create_support_request][{issue_key}] "
                f"Failed to fetch priority options for logging: {prio_err}"
            )

        emailList = request_field_values.get("email_list") or None

        if emailList:
            email_list_for_provisioning = [
                e.strip().lower() for e in emailList.split(",") if e and e.strip()
            ]
            asyncio.create_task(
                _provision_readonly_agent_for_email_list(email_list_for_provisioning, jira_client)
            )

        # Activity logging (best-effort: ticket already created in Jira)
        try:
            await activity_logger.log(
                ticket_id=issue_key,
                session_data=session_data,
                action="CREATED_TICKET",
                metadata=[
                    {
                        "field": "Ticket",
                        "ticketId": issue_key,
                        "summary": f"Ticket created Priority: {priority_lbl}",
                    }
                ],
                internal_cc_recipients=applied_internal_cc,
                email_list_recipients=emailList,
            )
        except Exception as log_err:
            logger.error(
                f"[support_request_service] [create_support_request][{issue_key}] "
                f"Failed to log activity to DynamoDB: {log_err}"
            )

        response_content = {
            "message": "Ticket created successfully",
            "issue_key": issue_key,
        }
        if warnings:
            response_content["warning"] = " | ".join(warnings)

        return JSONResponse(
            status_code=201,
            content=response_content,
        )
    except HTTPException:
        raise
    except Exception as e:
        tb = traceback.format_exc()
        logger.error(f"[support_request_service] [create_support_request] ✗ {e}")
        logger.error(tb)

        return JSONResponse(
            status_code=500,
            content={
                "error": "Internal Server Error",
                "details": str(e),
            },
        )
