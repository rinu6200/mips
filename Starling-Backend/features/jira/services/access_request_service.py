from typing import Any, Dict, Optional
from fastapi.responses import JSONResponse

from config.settings import settings
from config.jira_mapping import is_jira_enabled
from utils.logger import logger
from utils.session import get_user_session_data, create_session_token
from utils.jira_client import get_jira_client

from routes.session import get_account_profile, _set_cookie_on_response

from features.jira.helpers.helper import (
    _ensure_requester_account_id,
    _provision_access_request_user,
)

from features.jira.services.eval_service import (
    _finalize_eval_license_access_request,
    _provision_eval_license_access_request_user,
)

from features.jira.schemas import CreateAccessRequestTicketRequest

async def create_access_request(
    request: CreateAccessRequestTicketRequest,
    user_session: Optional[str],
):
    account_profile = await get_account_profile(user_session)
    profile_data = account_profile["profile"]

    session_data = get_user_session_data(user_session)
    session_display_name = session_data.get("displayName") or ""
    session_email = session_data.get("email") or ""
    requester_name = (f"{profile_data.get('firstName', '')} {profile_data.get('lastName', '')}").strip()
    city = profile_data.get('city', '').strip()
    state = profile_data.get('stateOrProvince', '').strip()
    zip_code = profile_data.get('postalCode', '').strip()
    country = profile_data.get('countryOrRegion', '').strip()
    requester_email = (request.requester.email if request.requester and request.requester.email else session_email) or ""
    requester_first_name = (request.requester.name if request.requester and request.requester.name else session_display_name) or ""
    requester_company = ((request.requester.companyInstitutionName if request.requester and request.requester.companyInstitutionName else None) or request.companyInstitutionName or "")
    project_id = ((request.requester.projectId if request.requester and request.requester.projectId else None) or request.projectId or "")
    requester_company_website = ((request.requester.companyInstitutionWebsite if request.requester and request.requester.companyInstitutionWebsite else None) or request.companyInstitutionWebsite or "")
    requester_title = profile_data.get('jobRole', '')
    product_name = (request.product if request.product else "")

    if not request.hasSiteId and request.noSiteIdOption == "evaluate" and not (request.evaluateDescription and request.evaluateDescription.strip()):
        return JSONResponse(
            status_code=400,
            content={"error": "Validation Error", "details": ["evaluateDescription is required for no-site-id evaluate flow"]},
        )

    if not request.hasSiteId and request.noSiteIdOption != "evaluate" and not (request.otherDescription and request.otherDescription.strip()):
        return JSONResponse(
            status_code=400,
            content={"error": "Validation Error", "details": ["otherDescription is required for no-site-id other flow"]},
        )

    configured_request_type = request.requestTypeId or settings.JIRA_ACCESS_REQUEST_TYPE_ID
    if not configured_request_type:
        return JSONResponse(
            status_code=400,
            content={
                "error": "Validation Error",
                "details": ["Access request type is not configured. Set JIRA_ACCESS_REQUEST_TYPE_ID or pass requestTypeId."],
            },
        )

    if not is_jira_enabled():
        return JSONResponse(
            status_code=503,
            content={"error": "Service Unavailable", "details": "JIRA is not configured"}
        )

    jira_client = get_jira_client()
    if not jira_client:
        return JSONResponse(
            status_code=500,
            content={"error": "Internal Server Error", "details": "JIRA client not available"}
        )

    service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
    fields_meta = await jira_client.get_service_desk_request_type_fields(service_desk_id, str(configured_request_type))
    allowed_field_ids = {
        f.get("fieldId")
        for f in (fields_meta.get("values", []) if isinstance(fields_meta, dict) else [])
        if isinstance(f, dict) and f.get("fieldId")
    }

    site_id_known = bool(request.siteId and request.siteId.strip())

    if request.hasSiteId:
        request_type_label = "Site ID Access Request" if site_id_known else "Site ID (Unknown) Access Request"
    elif request.noSiteIdOption == "evaluate":
        request_type_label = "Eval License Access Request"
    else:
        request_type_label = "Prospect Access Request"

    summary = f"{request_type_label} - {requester_first_name or requester_email or 'User'}"
    description_lines = [
        f"User First & Last Name: {requester_name or 'Unknown'}",
        f"Email: {requester_email or 'Unknown'}",
        f"Job Title: {requester_title or 'Unknown'}",
        f"City: {city or 'Unknown'}",
        f"State: {state or 'Unknown'}",
        f"Zip Code: {zip_code or 'Unknown'}",
    ]
    if not request.hasSiteId:
        description_lines.insert(
            2, f"Company/Institution Name: {requester_company or 'Unknown'}"
        )
        description_lines.insert(
            3, f"Company/Institution Website: {requester_company_website or 'Unknown'}"
        )

    if request.hasSiteId:
        if request.siteId and request.siteId.strip():
            description_lines.insert(2, f"Site ID: {request.siteId.strip()}")

        if request.accessDescription:
            description_lines.append(f"Access Description: {request.accessDescription}")
    else:
        if request.noSiteIdOption == "evaluate":
            description_lines.append(f"Product Name: {product_name or 'Unknown'}")

        if request.evaluateDescription and request.evaluateDescription.strip():
            description_lines.append(
                f"Evaluation Description: {request.evaluateDescription}"
            )

        else:
            if request.otherDescription and request.otherDescription.strip():
                description_lines.append(
                    f"Other Description: {request.otherDescription}"
                )
        
    if request.justification:
        description_lines.append(f"Justification: {request.justification}")
    if request.additionalContext:
        description_lines.append(f"Additional Context: {request.additionalContext}")
    if request.accountProfile:
        profile_keys = [
            "displayName",
            "email",
            "jobRole",
            "company",
            "department",
            "countryOrRegion",
            "city",
        ]
        for key in profile_keys:
            val = request.accountProfile.get(key)
            if val:
                description_lines.append(f"Profile {key}: {val}")

    request_field_values: Dict[str, Any] = {"summary": summary}
    description_text = "\n".join(description_lines)


    if "priority" in allowed_field_ids and request.priority:
        request_field_values["priority"] = request.priority

    requester_account_id = await _ensure_requester_account_id(
        jira_client,
        requester_email,
    )

    payload = {
        "serviceDeskId": service_desk_id,
        "requestTypeId": configured_request_type,
        "requestFieldValues": request_field_values,
    }
    if requester_account_id:
        payload["raiseOnBehalfOf"] = requester_account_id
        logger.info(
        f"[access_request_service] [create_access_request][{requester_email}] "
        f"raising access request on behalf of accountId={requester_account_id}")
    else:
        logger.warning(
        f"[access_request_service] [create_access_request][{requester_email}] "
        f"no Jira accountId resolved; ticket will be attributed to the service account"
    )

    created_ticket = await jira_client.create_service_desk_ticket(payload)
    if not created_ticket or "error" in created_ticket:
        status_code = created_ticket.get("status_code", 500) if created_ticket else 500
        details = created_ticket.get("error", "Failed to create access request") if created_ticket else "Failed to create access request"
        if (status_code == 400) or (details and "INVALID_INPUT" in str(details)):
            logger.error( f"[access_request_service] [create_access_request][{requester_email}] "f"Jira create failed: status_code={status_code}, error={details}")           
            details = "Your request could not be created. Please verify that all required fields are filled out correctly and the description contains valid formatting."
        return JSONResponse(
            status_code=status_code if status_code >= 400 else 500,
            content={"error": "Jira API Error", "status_code": status_code, "details": details},
        )

    issue_key = created_ticket.get("issueKey")
    if not issue_key:
        return JSONResponse(
            status_code=500,
            content={"error": "Jira API Error", "status_code": 500, "details": "Ticket created but no issueKey returned"},
        )

    update_description: Dict[str, Any] ={
        "description": {
                "type": "doc",
                "version": 1,
                "content": [
                    {
                        "type": "paragraph",
                        "content": [
                            {
                                "type": "text",
                                "text": description_text
                            }
                        ]
                    }
                ]
            }
        }
    await jira_client.update_issue(issue_key=issue_key, update_data=update_description)

    is_eval_license_path = (not request.hasSiteId and request.noSiteIdOption == "evaluate")
    ticket_actions: Optional[Dict[str, Any]] = None
    new_session_token: Optional[str] = None

    if is_eval_license_path:
        provisioning = await _provision_eval_license_access_request_user(
            jira_client=jira_client,
            user_email=requester_email,
        )
        ticket_actions = await _finalize_eval_license_access_request(
            jira_client=jira_client,
            issue_key=issue_key,
        )

        resolved_account_id = (
            provisioning.get("jsmServiceDesk", {}).get("accountId")
            if isinstance(provisioning, dict) else None
        )

        existing_groups = session_data.get("groups") or []
        eval_group_id = (settings.EVAL_LICENSE_REQUESTER_GROUP_ID or "").strip()
        new_groups = (
            existing_groups + [eval_group_id]
            if eval_group_id and eval_group_id not in existing_groups
            else existing_groups
        )

        if new_groups != existing_groups or (
            resolved_account_id and resolved_account_id != session_data.get("accountId")
        ):
            new_session_token = create_session_token(
                session_email,
                new_groups,
                session_display_name,
                session_data.get("companyName"),
                session_data.get("jobTitle"),
                "customer" if resolved_account_id else session_data.get("accountType"),
                resolved_account_id or session_data.get("accountId"),
            )
    else:
        provisioning = await _provision_access_request_user(
            jira_client=jira_client,
            user_email=requester_email,
        )

        existing_groups = session_data.get("groups") or []
        access_request_group_id = (settings.ACCESS_REQUEST_USERS_GROUP_ID or "").strip()
        if access_request_group_id and access_request_group_id not in existing_groups:
            new_session_token = create_session_token(
                session_email,
                existing_groups + [access_request_group_id],
                session_display_name,
                session_data.get("companyName"),
                session_data.get("jobTitle"),
                session_data.get("accountType"),
                session_data.get("accountId"),
            )

    response_content: Dict[str, Any] = {
        "message": "Access request created successfully",
        "issue_key": issue_key,
        "provisioning": provisioning,
    }
    if ticket_actions is not None:
        response_content["ticketActions"] = ticket_actions

    json_response = JSONResponse(
        status_code=201,
        content=response_content,
    )
    if new_session_token:
        _set_cookie_on_response(json_response, "user_session", new_session_token)
    return json_response

