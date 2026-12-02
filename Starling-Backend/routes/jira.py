"""
JIRA API Routes

Provides endpoints for:
- Getting user's JIRA project based on Entra ID groups
- Viewing tickets from user's project
- Creating tickets in user's project
"""

from config.constants import (
    EMAIL_LIST_CUSTOM_FIELD,
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    ORGANIZATIONS_CUSTOM_FIELD,
    SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    EVAL_DURATION_CUSTOM_FIELD,
    EVAL_LICENSE_TYPE_CUSTOM_FIELD,
    REQUEST_PARTICIPANTS_CUSTOM_FIELD,
    INTERNAL_CC_CUSTOM_FIELD,
    RESTRICTED_ORG_AGENT_GROUP,
    RESTRICTED_LABEL,
    SITEID_CUSTOM_FIELD,
    TRACKING_NUMBER_CUSTOM_FIELD,
    BLOCKED_EXTENSIONS,
    EVAL_LICENSE_PARENT_ACCOUNT_ID,
    CUSTOMER_LOGO_CUSTOM_FIELD,
    SUPPORT_CASE_CUSTOM_FIELD,
    OCCURRED_AT_CUSTOM_FIELD,
    LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD,
    RESUBMITTED_FOR_REVIEW,
)
from fastapi import APIRouter, HTTPException, Cookie, Request, Form, File, UploadFile, Body, Response, Header, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional, List, Dict, Any, Tuple
import json
import copy
import traceback
from services.activity_logger import ActivityLogger

import re
import html
import os
import tempfile
import uuid
import asyncio
import hmac
import hashlib
import time
import base64
import secrets
from collections import OrderedDict

from services.dynamo_db_service import DynamoDbService
from features.jira.helpers.helper import (
    _enrich_ticket_reporter_emails,
    _ensure_requester_account_id,
    _get_site_ids_and_user_existence_from_entra,
    _get_site_ids_from_entra,
    _get_user_account_type_with_retry,
    _provision_readonly_agent_for_email_list,
    _comment_is_internal_from_jira,
    _is_agent_user,
    _is_gtc_user,
    _is_jira_comment_author,
    _normalize_and_validate_email_list,
    _normalize_workflow_status,
    _product_service,
    _resolve_account_info,
    _resolve_eval_labels_matching_eccn_search,
    _resolve_legacy_comment_emails,
    _ticket_candidate_records,
)
from features.jira.schemas import TicketSearchRequest
from utils.logger import logger
from utils.session import get_user_session_data, validate_user_session
from utils.jira_client import (
    get_field_changes,
    get_jira_client,
    get_jira_priorty_options,
    is_relates_link,
    is_portal_or_un_ticket,
    is_portal_support_request,
)
from config.jira_mapping import get_jira_orgs_for_groups, get_jira_org_for_groups, is_jira_enabled
from config.settings import settings
from features.jira.routes import get_tickets
from features.jira.services.eval_service import (
    _enrich_eval_status_duration,
    assert_customer_eval_ticket_access,
    trade_compliance_transition_block_reason,
    try_update_eval_duration_only,
)
from typing import Union, Optional, List, Dict, Any
import asyncio
from urllib.parse import quote

router = APIRouter()




def _normalize_tracking_number(value: Any) -> Optional[str]:
    """Normalize Tracking Number to a plain string. Empty clears the field."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


# Re-export ADF/comment helpers for backward-compatible imports (tests + attachments).
from features.jira.helpers.adf_helper import (  # noqa: F401
    JIRA_ADF_MAX_CHARS,
    _adf_serialized_length,
    _append_unreferenced_attachment_media_group,
    _build_attachment_uuid_map,
    _cleanup_orphaned_comment_attachments,
    _collect_media_attrs_by_id,
    _dedupe_starling_author_headers,
    _empty_adf_document,
    _is_inline_attachment_name,
    _is_uuid_string,
    _merge_existing_media_attrs,
    _normalize_adf_document,
    _parse_comment_to_adf,
    _parse_comment_to_adf_with_meta,
    _parse_update_comment_request,
    _prepare_comment_adf_for_jira,
    _prepare_description_adf_for_jira,
    _resolve_attachment_filename,
    _resolve_description_adf_field,
    _spool_comment_upload_files,
    _strip_embedded_preview_media,
    _try_parse_adf_from_string,
    _upload_comment_attachment_map,
    _validate_adf_size_for_jira,
)



@router.get("/jira/user/site-ids")
async def get_user_site_ids(
    email: Optional[str] = Query(None),
    account_id: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None)
):
    """Retrieve the list of site IDs for the logged-in user, specified email, or account_id."""
    session_data = get_user_session_data(user_session)
    if not session_data and not email and not account_id:
        raise HTTPException(status_code=401, detail="Invalid or expired session")

    target_email = email.strip() if email and email.strip() else None

    if not target_email and account_id and account_id.strip():
        try:
            jira_client = get_jira_client()
            if jira_client:
                acc_info = await jira_client.get_user_account_info(account_id.strip())
                if not acc_info or not (acc_info.get("emailAddress") or acc_info.get("email")):
                    acc_info = await jira_client.get_user_account_type(account_id.strip())
                if acc_info:
                    target_email = (acc_info.get("emailAddress") or acc_info.get("email") or "").strip() or None
            if not target_email:
                dynamo_service = DynamoDbService()
                agent_item = await dynamo_service.get_agent_by_account_id(account_id.strip())
                if agent_item:
                    target_email = (agent_item.get("email") or agent_item.get("emailAddress") or "").strip() or None
        except Exception as e:
            logger.debug(f"Error resolving account_id to email: {e}")

    if not target_email and session_data:
        target_email = session_data.get("email")

    if not target_email:
        return {"success": True, "user_exists": False, "site_ids": []}

    site_ids, user_exists = await _get_site_ids_and_user_existence_from_entra(target_email)
    return {"success": True, "user_exists": user_exists, "site_ids": site_ids}


@router.get("/jira/config")
async def get_jira_config(user_session: Optional[str] = Cookie(None)):
    """Get JIRA configuration for the frontend (requires authorization)"""
    session_data = validate_user_session(user_session)
    return {
        "service_desk_id": settings.JIRA_SERVICE_DESK_ID,
        "support_request_type_id": settings.JIRA_SUPPORT_REQUEST_TYPE_ID,
        "access_request_type_id": settings.JIRA_ACCESS_REQUEST_TYPE_ID,
        "eval_request_type_id": settings.JIRA_EVAL_REQUEST_TYPE_ID,
        "gf_eval_request_type_id": settings.JIRA_GF_EVAL_REQUEST_TYPE_ID,
        "eval_license_requester_group_id": settings.EVAL_LICENSE_REQUESTER_GROUP_ID,

        "access_request_users_group_id": settings.ACCESS_REQUEST_USERS_GROUP_ID,
        "custom_fields": {
            "organizations": settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD,
            "product_hierarchy": settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD,
            "internal_priority": settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD,
            "support_request_type": settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
            "eval_product": settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD,
            "eval_duration": settings.JIRA_EVAL_DURATION_CUSTOM_FIELD,
            "license_type": settings.JIRA_EVAL_LICENSE_TYPE_CUSTOM_FIELD or settings.JIRA_GF_EVAL_LICENSE_TYPE_CUSTOM_FIELD,
            "gf_eval_product": settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD,
            "host_id": settings.JIRA_GF_EVAL_HOST_ID_CUSTOM_FIELD,
            "duration": settings.JIRA_GF_EVAL_DURATION_CUSTOM_FIELD,
            "request_participants": settings.JIRA_REQUEST_PARTICIPANTS_CUSTOM_FIELD,
            "internal_cc": settings.JIRA_INTERNAL_CC_CUSTOM_FIELD,
            "email_list": settings.JIRA_EMAIL_LIST_CUSTOM_FIELD,
            "case_number": settings.JIRA_CASE_NUMBER_CUSTOM_FIELD,
            "case_closed_date": settings.JIRA_CASE_CLOSED_DATE_CUSTOM_FIELD,
            "site_id": settings.JIRA_SITEID_CUSTOM_FIELD,
            "tracking_number": settings.JIRA_TRACKING_NUMBER_CUSTOM_FIELD,
            "custom_labels": settings.JIRA_CUSTOM_LABELS_CUSTOM_FIELD,
            "occurred_at": OCCURRED_AT_CUSTOM_FIELD,
        }
    }


@router.get("/jira/metadata")
async def get_jira_metadata(user_session: Optional[str] = Cookie(None)):
    """Fetch global metadata (statuses, priorities) from JIRA"""
    try:
        session_data = validate_user_session(user_session)
        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")
            
        return await jira_client.get_jira_metadata(project_key=settings.JIRA_PROJECT_KEY)
    except Exception as e:
        logger.error(f"Error in get_jira_metadata: {str(e)}")
        return {"success": False, "error": str(e)}

activityLogger = ActivityLogger()  # create instance once

class ParticipantManagement(BaseModel):
    add: Optional[List[str]] = None
    remove: Optional[List[str]] = None

class UpdateTicketRequest(BaseModel):
    fields: Optional[Dict[str, Any]] = None
    participants: Optional[ParticipantManagement] = None
    watchers: Optional[ParticipantManagement] = None # Legacy alias for backward compatibility

class UpdateCommentRequest(BaseModel):
    comment: str

class IssueTransitionRequest(BaseModel):
    transition_id: str


class CreateLinkedRequest(BaseModel):
    projectId: str
    issueTypeId: str
    priorityId: str
    summary: str
    description: str
    occurredAt: Optional[str] = None
    projectName: Optional[str] = None
    projectKey: Optional[str] = None
    productL1: Optional[str] = None
    productL2: Optional[str] = None

class LinkExistingIssuesRequest(BaseModel):
    issueKeys: List[str]
    linkType: Optional[str] = "Relates"
    organization: Optional[str] = None


@router.get("/jira/organization")
async def get_jira_organization(user_session: Optional[str] = Cookie(None)):
    """
    Get the current user's JIRA project based on their JIRA organization membership.
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")
        display_name = session_data.get("displayName", "")

        logger.info(f"[ORG] Request from: {user_email} ('{display_name}')")

        if not is_jira_enabled():
            logger.warning("[ORG] JIRA not configured")
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        # Get JIRA client
        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

        final_organizations = []

        if account_type in ("atlassian", "readonlyagent"):
            # Agents can view all organizations
            logger.info(f"[ORG] Agent access: fetching all organizations")
            # We can either fetch all or a subset. For now, let's fetch from SD 100
            desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
            resp = await jira_client.get_service_desk_organizations(desk_id)
            for jira_org in resp.get("values", []):
                final_organizations.append({
                    "id": str(jira_org.get("id")),
                    "name": jira_org.get("name"),
                    "key": settings.JIRA_PROJECT_KEY, # Default project key
                    "description": jira_org.get("description", ""),
                    "url": jira_org.get("_links", {}).get("self", ""),
                    "isAgent": True
                })
        else:
            # Customers: fetch their organizations from Jira directly
            if account_id:
                logger.info(f"[ORG] Customer access: fetching organizations for account_id={account_id}")
                user_orgs = await jira_client.get_user_organizations(account_id)
                for jira_org in user_orgs.get("values", []):
                    final_organizations.append({
                        "id": str(jira_org.get("id")),
                        "name": jira_org.get("name"),
                        "key": settings.JIRA_PROJECT_KEY, # Default project key
                        "description": jira_org.get("description", ""),
                        "url": jira_org.get("_links", {}).get("self", ""),
                        "isFallback": False
                    })
            else:
                logger.warning(f"[ORG] No account_id found for customer {user_email}")

        if not final_organizations:
            logger.warning(f"[ORG] No organizations found for {user_email} (Type: {account_type})")
            # We still return success: True but with an empty list so the frontend can handle the message
            return {
                "success": True,
                "organizations": [],
                "message": "No active JIRA organizations found for your account."
            }

        # Sort organizations alphabetically
        final_organizations.sort(key=lambda x: (x.get("name") or "").lower())

        logger.info(f"[ORG] Success — user {user_email} → {len(final_organizations)} organizations")

        return {
            "success": True,
            "organizations": final_organizations
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Unexpected error: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")

async def _filter_linked_issues_for_customer(
    linked_issues: List[Dict[str, Any]],
    account_id: Optional[str],
    jira_client
) -> List[Dict[str, Any]]:
    if not account_id or not linked_issues:
        return linked_issues
    try:
        org_res = await jira_client.get_user_organizations(account_id)
        cust_org_names = set()
        if org_res.get("success") and org_res.get("organizations"):
            for o in org_res["organizations"]:
                name = o.get("name") if isinstance(o, dict) else str(o)
                if name:
                    cust_org_names.add(name.strip().lower())
        if not cust_org_names:
            return linked_issues

        filtered = []
        for it in linked_issues:
            key = it.get("jiraId") or it.get("id") or ""
            if not is_portal_or_un_ticket(key):
                filtered.append(it)
                continue
            item_org = (it.get("organization") or "").strip().lower()
            if not item_org or any(co in item_org for co in cust_org_names):
                filtered.append(it)
        return filtered
    except Exception as ex:
        logger.warning(f"Error filtering linked issues for customer: {ex}")
        return linked_issues


@router.get("/jira/linked-requests")
async def get_all_linked_requests(
    ticket_key: Optional[str] = None,
    site_id: Optional[str] = None,
    filter: Optional[str] = None,
    user_session: Optional[str] = Cookie(None)
):
    """
    Get all linked issues for the current user context.
    - If ticket_key is provided, gets linked issues for that specific ticket.
    - If customer account or filter is 'My Site Id Requests', restricts by allowed site IDs.
    - If agent account, gets linked requests across projects.
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type = session_data.get("accountType")
        user_email = session_data.get("email")
        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        # If specific ticket_key provided, return its linked issues
        if ticket_key and ticket_key.strip() and ticket_key.strip().lower() != "all":
            result = await jira_client.get_linked_issues(ticket_key.strip(), exclude_restricted=exclude_restricted)
            if not result.get("success"):
                if result.get("status_code") == 404:
                    raise HTTPException(status_code=404, detail="Ticket not found")
                return JSONResponse(
                    status_code=result.get("status_code", 500),
                    content={"success": False, "error": result.get("error", "Failed to fetch linked issues")}
                )
            linked_issues = result.get("linked_issues", [])
            if account_type == "customer":
                account_id = session_data.get("jiraAccountId") or session_data.get("accountId")
                linked_issues = await _filter_linked_issues_for_customer(linked_issues, account_id, jira_client)
            return {
                "success": True,
                "linked_issues": linked_issues,
                "total": len(linked_issues)
            }

        site_ids = None
        if account_type == "customer" or filter == "My Site Id Requests":
            allowed_site_ids = await _get_site_ids_from_entra(user_email) if user_email else []
            if site_id and site_id.strip() and site_id != "all":
                req_sites = [s.strip() for s in site_id.split(",") if s.strip()]
                site_ids = [s for s in req_sites if s in allowed_site_ids]
            else:
                site_ids = allowed_site_ids
        elif site_id and site_id.strip() and site_id != "all":
            site_ids = [s.strip() for s in site_id.split(",") if s.strip()]

        result = await jira_client.get_all_linked_issues(
            site_ids=site_ids,
            exclude_restricted=exclude_restricted
        )

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": result.get("error", "Failed to fetch all linked issues")}
            )

        linked_issues = result.get("linked_issues", [])
        if account_type == "customer":
            account_id = session_data.get("jiraAccountId") or session_data.get("accountId")
            linked_issues = await _filter_linked_issues_for_customer(linked_issues, account_id, jira_client)

        return {
            "success": True,
            "linked_issues": linked_issues,
            "total": len(linked_issues)
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting all linked requests: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.get("/jira/tickets/{ticket_key}/linked-requests")
async def get_linked_requests(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Get all linked issues for a given ticket key.
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type = session_data.get("accountType")
        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        result = await jira_client.get_linked_issues(ticket_key, exclude_restricted=exclude_restricted)

        if not result.get("success"):
            if result.get("status_code") == 404:
                raise HTTPException(status_code=404, detail="Ticket not found")
            return JSONResponse(
                status_code=result.get("status_code", 500),
                content={"success": False, "error": result.get("error", "Failed to fetch linked issues")}
            )

        linked_issues = result.get("linked_issues", [])
        if account_type == "customer":
            account_id = session_data.get("jiraAccountId") or session_data.get("accountId")
            linked_issues = await _filter_linked_issues_for_customer(linked_issues, account_id, jira_client)

        # Self-healing: trigger background reconciliation for linked R&D issues to repair any out-of-sync fields
        for item in linked_issues:
            lkey = item.get("jiraId")
            if lkey and not is_portal_or_un_ticket(lkey):
                asyncio.create_task(reconcile_linked_issue_custom_fields(jira_client, lkey))

        return {
            "success": True,
            "linked_issues": linked_issues,
            "total": result.get("total", len(linked_issues))
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting linked requests: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.post("/jira/tickets/{ticket_key}/linked-requests")
async def create_linked_request(
    ticket_key: str,
    request_data: CreateLinkedRequest,
    user_session: Optional[str] = Cookie(None)
):
    """
    Create a new issue and link it to an existing ticket
    """
    try:
        session_data = validate_user_session(user_session)
        
        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, _ = await _resolve_account_info(session_data, jira_client)
        if account_type == "readonlyagent":
            return JSONResponse(status_code=403, content={"success": False, "error": "Read-only agents cannot create linked requests"})

        # Resolve reporter from logged-in user session
        account_id = session_data.get("accountId")
        if not account_id:
            user_email = session_data.get("email")
            if user_email:
                try:
                    account_info = await jira_client.get_user_account_type(user_email)
                    if isinstance(account_info, dict) and account_info.get("accountId"):
                        account_id = account_info.get("accountId")
                except Exception as e:
                    logger.warning(f"Failed to lookup Jira account ID for {user_email}: {e}")

        # 1. Create the new issue
        issue_payload = {
            "fields": {
                "project": {"id": request_data.projectId},
                "issuetype": {"id": request_data.issueTypeId},
                "priority": {"id": request_data.priorityId},
                "summary": request_data.summary,
                "description": {
                    "type": "doc",
                    "version": 1,
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [
                                {
                                    "type": "text",
                                    "text": request_data.description
                                }
                            ]
                        }
                    ]
                }
            }
        }

        if account_id:
            issue_payload["fields"]["reporter"] = {"id": account_id}
            logger.info(f"Setting reporter on linked issue to accountId: {account_id}")

        # Some Jira instances accept "name" instead of "id" for project/issuetype/priority if passed as strings instead of digits
        # but the frontend usually passes IDs from the new endpoints.
        # Fallback handling just in case:
        if not request_data.projectId.isdigit():
            issue_payload["fields"]["project"] = {"key": request_data.projectId}
            
        if not request_data.priorityId.isdigit():
            issue_payload["fields"]["priority"] = {"name": request_data.priorityId}

        if request_data.occurredAt and OCCURRED_AT_CUSTOM_FIELD:
            val = request_data.occurredAt.strip()
            if val:
                issue_payload["fields"][OCCURRED_AT_CUSTOM_FIELD] = {"id": val} if val.isdigit() else {"value": val}

        # Check if project has Product Hierarchy in DynamoDB
        dynamo_service = DynamoDbService()
        candidates = []
        if request_data.projectName and request_data.projectName.strip():
            candidates.append(request_data.projectName.strip())
        if request_data.projectKey and request_data.projectKey.strip():
            candidates.append(request_data.projectKey.strip())
        if request_data.projectId and not request_data.projectId.isdigit():
            candidates.append(request_data.projectId.strip())

        try:
            all_projs_res = await jira_client.get_all_projects()
            if all_projs_res.get("success"):
                for p in all_projs_res.get("data", []):
                    pid_match = str(p.get("id")) == str(request_data.projectId)
                    pkey_match = str(p.get("key", "")).upper() == str(request_data.projectId).upper()
                    pname_match = str(p.get("name", "")).upper() == str(request_data.projectId).upper()
                    if pid_match or pkey_match or pname_match:
                        if p.get("name") and p["name"] not in candidates:
                            candidates.append(p["name"])
                        if p.get("key") and p["key"] not in candidates:
                            candidates.append(p["key"])
                        break
        except Exception as e:
            logger.warning(f"Failed to lookup project in Jira for {request_data.projectId}: {e}")

        matched_dynamo_project = None
        hierarchy_items = []
        for cand in candidates:
            items = await dynamo_service.get_product_hierarchy_for_project(cand)
            if items:
                matched_dynamo_project = cand
                hierarchy_items = items
                break

        if matched_dynamo_project and hierarchy_items:
            expected_l1 = hierarchy_items[0].get("l1", "").strip()
            l1_input = (request_data.productL1 or "").strip()
            l2_input = (request_data.productL2 or "").strip()

            if not l1_input or l1_input != expected_l1:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Invalid Product L1 for project {matched_dynamo_project}. Expected: {expected_l1}"}
                )
            if not l2_input:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Product L2 is required for project {matched_dynamo_project}"}
                )

            product_id = await dynamo_service.get_product_id_for_l2(matched_dynamo_project, expected_l1, l2_input)
            if not product_id:
                return JSONResponse(
                    status_code=400,
                    content={"success": False, "error": f"Invalid Product L2 '{l2_input}' selected for project {matched_dynamo_project}"}
                )

            custom_field_key = LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD
            if not custom_field_key:
                logger.error("JIRA_LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD is not configured in settings")
                return JSONResponse(
                    status_code=500,
                    content={"success": False, "error": "Product Hierarchy custom field is not configured on the server"}
                )
            issue_payload["fields"][custom_field_key] = {
                "L1": expected_l1,
                "L2": l2_input,
                "L3": "",
                "L4": "",
                "productId": str(product_id)
            }
            logger.info(f"Product Hierarchy payload for {matched_dynamo_project} on {custom_field_key}: {issue_payload['fields'][custom_field_key]}")

        create_result = await jira_client.create_core_issue(issue_payload)

        if not create_result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": create_result.get("error", "Failed to create issue")}
            )

        new_issue_key = create_result["data"].get("key")

        if not new_issue_key:
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": "Issue created but no key returned"}
            )

        project_key = settings.JIRA_PROJECT_KEY or "UN"
        clean_ticket_key = ticket_key.strip()
        if clean_ticket_key.isdigit():
            clean_ticket_key = f"{project_key}-{clean_ticket_key}"

        # 2. Link the new issue to the existing ticket
        link_result = await jira_client.link_issues(
            inward_issue_key=clean_ticket_key,
            outward_issue_key=new_issue_key,
            link_type_name="Relates"
        )

        if link_result.get("success"):
            # Populate Customer Logo and Support Case custom fields on newly created linked issue
            await _populate_linked_issue_custom_fields(
                jira_client=jira_client,
                parent_ticket_key=clean_ticket_key,
                linked_issue_key=new_issue_key
            )

        if not link_result.get("success"):
            # We created the issue but failed to link it
            return {
                "success": True,
                "message": f"Issue {new_issue_key} created, but failed to link to {ticket_key}.",
                "issue_key": new_issue_key,
                "link_error": link_result.get("error")
            }

        return {
            "success": True,
            "message": f"Successfully created and linked {new_issue_key} to {ticket_key}.",
            "issue_key": new_issue_key
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating linked request: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.get("/jira/tickets/{ticket_key}/search-linkable-issues")
async def search_linkable_issues(
    ticket_key: str,
    query: Optional[str] = "",
    project: Optional[str] = None,
    organization: Optional[str] = None,
    limit: Optional[int] = 20,
    user_session: Optional[str] = Cookie(None)
):
    """
    Search for Jira issues that can be linked to the current ticket,
    restricted strictly to allowed projects (matching projectOptions).
    Support Requests are scoped to the same organization.
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type = session_data.get("accountType")
        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        resolved_org = (organization or "").strip()
        if resolved_org in ("—", "None", "undefined"):
            resolved_org = ""

        if not resolved_org and ticket_key:
            clean_ticket_key = ticket_key.strip()
            if clean_ticket_key.isdigit():
                prefix = getattr(settings, "JIRA_PROJECT_KEY", None) or "UN"
                clean_ticket_key = f"{prefix}-{clean_ticket_key}"
            try:
                parent_ticket = await jira_client.get_ticket_by_key(clean_ticket_key)
                if parent_ticket and parent_ticket.get("organizations"):
                    orgs = parent_ticket["organizations"]
                    if isinstance(orgs, list) and orgs:
                        first_org = orgs[0]
                        resolved_org = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                    elif isinstance(orgs, str):
                        resolved_org = orgs
            except Exception as ex:
                logger.warning(f"Could not resolve parent ticket {clean_ticket_key} organization: {ex}")

        result = await jira_client.search_linkable_issues(
            query=query or "",
            current_issue_key=ticket_key,
            project_key=project,
            limit=limit or 20,
            exclude_restricted=exclude_restricted,
            organization=resolved_org
        )

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": result.get("error", "Failed to search linkable issues")}
            )

        return {
            "success": True,
            "issues": result.get("issues", []),
            "total": result.get("total", 0)
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error searching linkable issues for {ticket_key}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


def _parse_field_values(raw_value: Any) -> List[str]:
    """Parse a Jira custom field value (string, list, or dict) into a list of non-empty strings."""
    if not raw_value:
        return []
    if isinstance(raw_value, str):
        return [v.strip() for v in raw_value.split(",") if v.strip()]
    if isinstance(raw_value, list):
        items = []
        for item in raw_value:
            if isinstance(item, str):
                items.extend([v.strip() for v in item.split(",") if v.strip()])
            elif isinstance(item, dict):
                val = item.get("name") or item.get("value") or ""
                if val:
                    items.append(str(val).strip())
        return items
    if isinstance(raw_value, dict):
        val = raw_value.get("name") or raw_value.get("value") or ""
        if val:
            return [str(val).strip()]
    return [str(raw_value).strip()]


async def _populate_linked_issue_custom_fields(
    jira_client,
    parent_ticket_key: str,
    linked_issue_key: str,
    org_name: Optional[str] = None
) -> Dict[str, Any]:
    """
    Populate Customer Logo and Support Case custom fields on a linked Jira issue.
    - Customer Logo: Organization name of the parent ATLPORTAL ticket.
      If the field already has value(s), appends the new organization with a comma.
    - Support Case: Ticket number/key of the parent ATLPORTAL ticket.
      If the field already has value(s), appends the new ticket key with a comma.
    """
    try:
        clean_linked = linked_issue_key.strip().upper()
        if is_portal_or_un_ticket(clean_linked):
            return {"success": True, "message": "Portal tickets do not have R&D custom fields"}

        resolved_org = (org_name or "").strip()
        if not resolved_org:
            try:
                parent_ticket = await jira_client.get_ticket_by_key(parent_ticket_key)
                if parent_ticket and parent_ticket.get("organizations"):
                    orgs = parent_ticket["organizations"]
                    if isinstance(orgs, list) and orgs:
                        first_org = orgs[0]
                        resolved_org = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                    elif isinstance(orgs, str):
                        resolved_org = orgs
            except Exception as ex:
                logger.warning(f"Could not fetch parent ticket {parent_ticket_key} for organization name: {ex}")

        # Fetch existing values of Customer Logo and Support Case on linked issue
        current_fields = {}
        try:
            fields_to_fetch = [f for f in [CUSTOMER_LOGO_CUSTOM_FIELD, SUPPORT_CASE_CUSTOM_FIELD] if f]
            if hasattr(jira_client, "get_issue_fields"):
                res = await jira_client.get_issue_fields(linked_issue_key, fields_to_fetch)
                if isinstance(res, dict):
                    current_fields = res
            elif hasattr(jira_client, "_make_request"):
                res = await jira_client._make_request(
                    "GET",
                    f"/rest/api/3/issue/{linked_issue_key}",
                    params={"fields": ",".join(fields_to_fetch)},
                    force_basic=True
                )
                if isinstance(res, dict) and "fields" in res:
                    current_fields = res.get("fields") or {}
        except Exception as ex:
            logger.warning(f"Could not fetch existing custom fields for {linked_issue_key}: {ex}")

        fields_to_update = {}

        if SUPPORT_CASE_CUSTOM_FIELD and parent_ticket_key:
            existing_cases = _parse_field_values(current_fields.get(SUPPORT_CASE_CUSTOM_FIELD))
            clean_parent = parent_ticket_key.strip()
            parent_digits = clean_parent.split("-")[-1] if "-" in clean_parent else clean_parent

            def _is_case_present(c_val: str) -> bool:
                c_clean = c_val.strip().upper()
                if c_clean == clean_parent.upper():
                    return True
                if "-" in c_clean and c_clean.split("-")[-1] == parent_digits:
                    return True
                return False

            if clean_parent and not any(_is_case_present(c) for c in existing_cases):
                existing_cases.append(clean_parent)
            fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = ", ".join(existing_cases) if existing_cases else clean_parent

        if CUSTOMER_LOGO_CUSTOM_FIELD and resolved_org:
            existing_logos = _parse_field_values(current_fields.get(CUSTOMER_LOGO_CUSTOM_FIELD))
            clean_org = resolved_org.strip()
            if clean_org and not any(l.strip().lower() == clean_org.lower() for l in existing_logos):
                existing_logos.append(clean_org)
            fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = ", ".join(existing_logos) if existing_logos else clean_org

        if not fields_to_update:
            return {"success": True, "data": {}}

        logger.info(f"Populating custom fields on {linked_issue_key} from {parent_ticket_key}: {fields_to_update}")
        update_res = await jira_client.update_issue(linked_issue_key, fields_to_update)
        return update_res
    except Exception as e:
        logger.error(f"Error populating custom fields on linked issue {linked_issue_key}: {e}")
        return {"success": False, "error": str(e)}


async def reconcile_linked_issue_custom_fields(
    jira_client,
    linked_issue_key: str,
    unlinked_support_ticket_key: Optional[str] = None
) -> Dict[str, Any]:
    """
    Reconcile Customer Logo and Support Case custom fields on a linked R&D Jira issue
    so they accurately reflect the active relates links in Jira.
    """
    try:
        clean_linked = linked_issue_key.strip().upper()
        if is_portal_or_un_ticket(clean_linked):
            return {"success": True, "message": "Portal tickets do not have R&D custom fields"}

        needed_fields = ["issuelinks"]
        if CUSTOMER_LOGO_CUSTOM_FIELD:
            needed_fields.append(CUSTOMER_LOGO_CUSTOM_FIELD)
        if SUPPORT_CASE_CUSTOM_FIELD:
            needed_fields.append(SUPPORT_CASE_CUSTOM_FIELD)

        fields_res = {}
        if hasattr(jira_client, "get_issue_fields"):
            res = await jira_client.get_issue_fields(clean_linked, needed_fields)
            if isinstance(res, dict):
                fields_res = res
        elif hasattr(jira_client, "_make_request"):
            res = await jira_client._make_request(
                "GET",
                f"/rest/api/3/issue/{clean_linked}",
                params={"fields": ",".join(needed_fields)},
                force_basic=True
            )
            if isinstance(res, dict) and "fields" in res:
                fields_res = res.get("fields") or {}

        # 1. Determine remaining linked support tickets from issuelinks
        raw_links = fields_res.get("issuelinks", [])
        clean_unlinked = unlinked_support_ticket_key.strip().upper() if unlinked_support_ticket_key else ""
        unlinked_digits = clean_unlinked.split("-")[-1] if "-" in clean_unlinked else clean_unlinked

        def _is_unlinked_match(rel_k: str) -> bool:
            if not clean_unlinked:
                return False
            k = rel_k.strip().upper()
            if k == clean_unlinked:
                return True
            if "-" in k and k.split("-")[-1] == unlinked_digits:
                return True
            return False

        remaining_linked_support_keys = []
        for link in raw_links:
            if not is_relates_link(link):
                continue
            for direction in ("inwardIssue", "outwardIssue"):
                related = link.get(direction)
                if not related:
                    continue
                rel_key = (related.get("key") or "").strip().upper()
                if not rel_key or rel_key == clean_linked or _is_unlinked_match(rel_key):
                    continue
                if is_portal_or_un_ticket(rel_key):
                    if rel_key not in remaining_linked_support_keys:
                        remaining_linked_support_keys.append(rel_key)

        logger.info(
            f"Active linked support tickets on {clean_linked}: {remaining_linked_support_keys}"
        )

        fields_to_update = {}

        def _normalize_csv(val: Any) -> Optional[str]:
            parsed = _parse_field_values(val)
            return ", ".join(parsed) if parsed else None

        if not remaining_linked_support_keys:
            # All support requests are unlinked -> clear both fields if currently populated
            if SUPPORT_CASE_CUSTOM_FIELD and _normalize_csv(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD)) is not None:
                fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = None
            if CUSTOMER_LOGO_CUSTOM_FIELD and _normalize_csv(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD)) is not None:
                fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = None
        else:
            # Some support tickets remain linked
            existing_cases = _parse_field_values(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD))
            existing_logos = _parse_field_values(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD))

            # New cases: keep existing that are still active, plus any active remaining support keys
            new_cases = [c for c in existing_cases if not _is_unlinked_match(c) and c.strip().upper() in remaining_linked_support_keys]
            for rk in remaining_linked_support_keys:
                if rk not in [c.strip().upper() for c in new_cases]:
                    new_cases.append(rk)

            # Resolve organizations for active remaining support tickets
            remaining_ticket_orgs = {}
            for rk in remaining_linked_support_keys:
                try:
                    t_info = await jira_client.get_ticket_by_key(rk)
                    if t_info:
                        ret_key = str(t_info.get("key") or "").strip().upper()
                        # Guard against static mocks returning mismatched keys
                        if not ret_key or ret_key == rk or ret_key.split("-")[-1] == rk.split("-")[-1]:
                            orgs = t_info.get("organizations")
                            if isinstance(orgs, list) and orgs:
                                first_org = orgs[0]
                                org_val = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                                if org_val:
                                    remaining_ticket_orgs[rk] = org_val.strip()
                            elif isinstance(orgs, str):
                                remaining_ticket_orgs[rk] = orgs.strip()
                except Exception as ex:
                    logger.warning(f"Could not fetch remaining ticket {rk} for org: {ex}")

            remaining_orgs_clean = {o.lower() for o in remaining_ticket_orgs.values() if o}

            # Detect any support tickets that were removed (either explicitly unlinked or unlinked in Jira UI)
            removed_tickets = []
            if clean_unlinked:
                removed_tickets.append(clean_unlinked)
            for c in existing_cases:
                c_clean = c.strip().upper()
                if c_clean not in remaining_linked_support_keys and c_clean not in removed_tickets:
                    removed_tickets.append(c_clean)

            # Resolve organizations for the removed tickets
            unlinked_orgs = set()
            for ut in removed_tickets:
                try:
                    ut_info = await jira_client.get_ticket_by_key(ut)
                    if ut_info:
                        ret_key = str(ut_info.get("key") or "").strip().upper()
                        if not ret_key or ret_key == ut or ret_key.split("-")[-1] == ut.split("-")[-1]:
                            orgs = ut_info.get("organizations")
                            if isinstance(orgs, list) and orgs:
                                first_org = orgs[0]
                                org_val = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                                if org_val:
                                    unlinked_orgs.add(org_val.strip().lower())
                            elif isinstance(orgs, str) and orgs:
                                unlinked_orgs.add(orgs.strip().lower())
                except Exception as ex:
                    logger.warning(f"Could not fetch unlinked ticket {ut} for org: {ex}")

            # Reconcile new logos:
            # 1. Start from existing logos
            # 2. Only remove a logo if it belonged to an unlinked ticket AND no remaining ticket belongs to that same institution
            new_logos = []
            for logo in existing_logos:
                logo_clean = logo.strip().lower()
                if logo_clean in unlinked_orgs and logo_clean not in remaining_orgs_clean:
                    continue
                if logo not in new_logos:
                    new_logos.append(logo)

            # Fallback for 1:1 case if ticket orgs could not be fetched
            if not unlinked_orgs and len(existing_logos) == len(existing_cases):
                new_logos = [
                    logo for idx, logo in enumerate(existing_logos)
                    if existing_cases[idx].strip().upper() in remaining_linked_support_keys
                ]

            # Ensure all resolved remaining ticket organizations are present
            for org in remaining_ticket_orgs.values():
                if org and not any(l.strip().lower() == org.lower() for l in new_logos):
                    new_logos.append(org)

            # Point 2: Only populate fields_to_update if the value ACTUALLY changed
            desired_cases_str = ", ".join(new_cases) if new_cases else None
            current_cases_str = _normalize_csv(fields_res.get(SUPPORT_CASE_CUSTOM_FIELD))
            if SUPPORT_CASE_CUSTOM_FIELD and desired_cases_str != current_cases_str:
                fields_to_update[SUPPORT_CASE_CUSTOM_FIELD] = desired_cases_str

            desired_logos_str = ", ".join(new_logos) if new_logos else None
            current_logos_str = _normalize_csv(fields_res.get(CUSTOMER_LOGO_CUSTOM_FIELD))
            if CUSTOMER_LOGO_CUSTOM_FIELD and desired_logos_str != current_logos_str:
                fields_to_update[CUSTOMER_LOGO_CUSTOM_FIELD] = desired_logos_str

        if fields_to_update:
            logger.info(f"Reconciling custom fields on {clean_linked}: {fields_to_update}")
            return await jira_client.update_issue(clean_linked, fields_to_update)

        logger.debug(f"Custom fields on {clean_linked} are already up to date, skipping write.")
        return {"success": True, "data": {}, "updated": False}
    except Exception as e:
        logger.error(f"Error reconciling custom fields for {linked_issue_key}: {e}")
        return {"success": False, "error": str(e)}


async def _sync_linked_issue_custom_fields_on_unlink(
    jira_client,
    support_ticket_key: str,
    linked_issue_key: str
) -> Dict[str, Any]:
    """
    Update or clear Customer Logo and Support Case custom fields when a support ticket is unlinked.
    - If no remaining support tickets are linked to the R&D issue, clear both fields (set to None).
    - If other support tickets remain linked, remove the unlinked support ticket and its customer logo.
    """
    return await reconcile_linked_issue_custom_fields(
        jira_client=jira_client,
        linked_issue_key=linked_issue_key,
        unlinked_support_ticket_key=support_ticket_key
    )

@router.post("/jira/tickets/{ticket_key}/link-existing")
async def link_existing_issues(
    ticket_key: str,
    request_data: LinkExistingIssuesRequest,
    user_session: Optional[str] = Cookie(None)
):
    """
    Link one or multiple existing Jira issues to the given ticket key,
    ensuring they belong to allowed projectOptions.
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, _ = await _resolve_account_info(session_data, jira_client)
        if account_type == "readonlyagent":
            return JSONResponse(status_code=403, content={"success": False, "error": "Read-only agents cannot link issues"})

        if not request_data.issueKeys:
            return JSONResponse(status_code=400, content={"success": False, "error": "No issue keys provided"})

        # Get allowed project keys
        all_proj_res = await jira_client.get_all_projects()
        allowed_keys = []
        if all_proj_res.get("success") and all_proj_res.get("data"):
            allowed_keys = [str(p.get("key")).upper() for p in all_proj_res["data"] if p.get("key")]

        project_key = settings.JIRA_PROJECT_KEY or "UN"
        portal_projects = {project_key.upper(), "UN", "ATLPORTAL"}
        for pk in portal_projects:
            if pk and pk not in allowed_keys:
                allowed_keys.append(pk)

        clean_ticket_key = ticket_key.strip()
        if clean_ticket_key.isdigit():
            clean_ticket_key = f"{project_key}-{clean_ticket_key}"

        linked = []
        errors = []
        link_type = request_data.linkType or "Relates"

        # Resolve organization name if provided in request or fetch once
        org_name = (request_data.organization or "").strip()
        if not org_name:
            try:
                parent_ticket = await jira_client.get_ticket_by_key(clean_ticket_key)
                if parent_ticket and parent_ticket.get("organizations"):
                    orgs = parent_ticket["organizations"]
                    if isinstance(orgs, list) and orgs:
                        first_org = orgs[0]
                        org_name = first_org.get("name", "") if isinstance(first_org, dict) else str(first_org)
                    elif isinstance(orgs, str):
                        org_name = orgs
            except Exception as ex:
                logger.warning(f"Could not fetch parent ticket {clean_ticket_key} for organization: {ex}")

        for issue_key in request_data.issueKeys:
            clean_key = str(issue_key or "").strip().upper()
            if clean_key.isdigit():
                clean_key = f"{project_key}-{clean_key}"
            if not clean_key or clean_key == clean_ticket_key.upper():
                continue

            # Validate that issue prefix belongs to allowed projects
            prefix = clean_key.split('-')[0] if '-' in clean_key else ""
            if allowed_keys and prefix not in allowed_keys:
                errors.append({
                    "key": clean_key,
                    "error": f"Tickets can only be linked from allowed projects: {', '.join(allowed_keys)}"
                })
                continue

            # Organization validation: portal tickets can only be linked if from the same organization
            if is_portal_or_un_ticket(clean_key):
                target_orgs = []
                target_ticket = None
                try:
                    target_ticket = await jira_client.get_ticket_by_key(clean_key)
                    if target_ticket and target_ticket.get("organizations"):
                        raw_to = target_ticket["organizations"]
                        if isinstance(raw_to, list):
                            for o in raw_to:
                                name = o.get("name") if isinstance(o, dict) else str(o)
                                if name:
                                    target_orgs.append(name.strip().lower())
                        elif isinstance(raw_to, str) and raw_to.strip():
                            target_orgs.append(raw_to.strip().lower())
                except Exception as ex:
                    logger.warning(f"Could not fetch target ticket {clean_key} for organization validation: {ex}")

                if not target_ticket:
                    errors.append({
                        "key": clean_key,
                        "error": f"Could not retrieve ticket details for {clean_key} to validate linking permissions."
                    })
                    continue

                target_parent_org = (org_name or "").strip().lower()
                parent_org_display = (org_name or "").strip() or "same organization"
                if target_parent_org and (not target_orgs or target_parent_org not in target_orgs):
                    errors.append({
                        "key": clean_key,
                        "error": f"Cannot link {clean_key}: only Support Requests from the same organization ({parent_org_display}) can be linked."
                    })
                    continue

                target_fields = (target_ticket.get("fields") if isinstance(target_ticket, dict) and "fields" in target_ticket else target_ticket) or {}
                if not is_portal_support_request(target_fields):
                    errors.append({
                        "key": clean_key,
                        "error": f"Cannot link {clean_key}: only tickets of type Support Request can be linked (Eval, Access, and GF Eval tickets cannot be linked)."
                    })
                    continue

            res = await jira_client.link_issues(
                inward_issue_key=clean_ticket_key,
                outward_issue_key=clean_key,
                link_type_name=link_type
            )
            if res.get("success"):
                linked.append(clean_key)
                # Automatically populate Customer Logo and Support Case custom fields on R&D issues
                if not is_portal_or_un_ticket(clean_key):
                    update_res = await _populate_linked_issue_custom_fields(
                        jira_client=jira_client,
                        parent_ticket_key=clean_ticket_key,
                        linked_issue_key=clean_key,
                        org_name=org_name
                    )
                    if not update_res.get("success"):
                        err_detail = update_res.get("error", "Failed to update custom fields")
                        logger.warning(
                            f"Linked {clean_key} to {clean_ticket_key}, but failed to update custom fields: {err_detail}"
                        )
                        errors.append({
                            "key": clean_key,
                            "warning": f"Linked to {clean_key}, but custom fields update failed: {err_detail}"
                        })
            else:
                errors.append({"key": clean_key, "error": res.get("error")})

        first_error = errors[0]["error"] if (errors and "error" in errors[0]) else None
        return {
            "success": len(linked) > 0,
            "linked": linked,
            "errors": errors,
            "error": first_error if len(linked) == 0 else None,
            "total_linked": len(linked)
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error linking existing issues to {ticket_key}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.delete("/jira/tickets/{ticket_key}/unlink/{target_key}")
async def unlink_request(
    ticket_key: str,
    target_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Unlink a linked request from a ticket.
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, _ = await _resolve_account_info(session_data, jira_client)
        if account_type == "readonlyagent":
            return JSONResponse(status_code=403, content={"success": False, "error": "Read-only agents cannot unlink requests"})

        project_key = settings.JIRA_PROJECT_KEY or "UN"
        clean_ticket_key = ticket_key.strip()
        if clean_ticket_key.isdigit():
            clean_ticket_key = f"{project_key}-{clean_ticket_key}"

        clean_target_key = target_key.strip()
        if "_" in clean_target_key:
            clean_target_key = clean_target_key.split("_")[-1]
        if clean_target_key.isdigit():
            clean_target_key = f"{project_key}-{clean_target_key}"

        result = await jira_client.unlink_issue_by_keys(clean_ticket_key, clean_target_key)

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": result.get("error", "Failed to unlink issue")}
            )

        # Identify which ticket is the support case and which is the linked R&D issue
        if is_portal_or_un_ticket(clean_ticket_key) and not is_portal_or_un_ticket(clean_target_key):
            support_key = clean_ticket_key
            linked_key = clean_target_key
        elif is_portal_or_un_ticket(clean_target_key) and not is_portal_or_un_ticket(clean_ticket_key):
            support_key = clean_target_key
            linked_key = clean_ticket_key
        else:
            support_key = clean_ticket_key
            linked_key = clean_target_key

        # Sync/clear Customer Logo and Support Case fields on the linked issue
        await _sync_linked_issue_custom_fields_on_unlink(
            jira_client=jira_client,
            support_ticket_key=support_key,
            linked_issue_key=linked_key
        )

        return {
            "success": True,
            "message": f"Successfully unlinked {target_key} from {ticket_key}"
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error unlinking {target_key} from {ticket_key}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.post("/jira/webhook")
async def jira_webhook(
    request: Request,
    x_internal_secret: Optional[str] = Header(None, alias="X-Internal-Secret"),
):
    """
    Handle incoming webhooks from Jira Cloud (e.g. issuelink_deleted, issuelink_created,
    or Jira Automation web requests). Reconciles Customer Logo and Support Case custom fields.

    Authentication: X-Internal-Secret header must match INTERNAL_API_SECRET.
    """
    try:
        # Validate caller identity using the shared internal secret (same pattern as
        # features/jira/routes.py Jira Automation endpoints).
        if not settings.INTERNAL_API_SECRET or x_internal_secret != settings.INTERNAL_API_SECRET:
            logger.warning("[jira_webhook] Unauthorized webhook request: missing or invalid X-Internal-Secret")
            raise HTTPException(status_code=403, detail="Forbidden: Invalid or missing secret")

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        body_bytes = await request.body()
        if not body_bytes:
            return {"success": True, "message": "Empty webhook payload"}

        try:
            payload = json.loads(body_bytes)
        except Exception:
            return JSONResponse(status_code=400, content={"success": False, "error": "Invalid JSON body"})

        logger.info(f"Received Jira webhook event: {payload.get('webhookEvent', 'custom')}")

        issues_to_reconcile = set()

        # 1. Direct issue keys from payload
        for key_field in ("issueKey", "linkedIssueKey", "destinationIssueKey", "sourceIssueKey", "key", "linkedKey"):
            k = payload.get(key_field)
            if isinstance(k, str) and k.strip():
                issues_to_reconcile.add(k.strip().upper())

        # 2. Issue objects or string keys in payload
        for obj_field in ("issue", "destinationIssue", "sourceIssue", "linkedIssue"):
            obj = payload.get(obj_field)
            if isinstance(obj, dict) and obj.get("key"):
                issues_to_reconcile.add(str(obj["key"]).strip().upper())
            elif isinstance(obj, str) and obj.strip():
                issues_to_reconcile.add(obj.strip().upper())

        # 3. Handle Jira Cloud standard issueLink structure: { sourceIssueId, destinationIssueId, ... }
        issue_link = payload.get("issueLink")
        if isinstance(issue_link, dict):
            for id_field in ("sourceIssueId", "destinationIssueId"):
                issue_id = issue_link.get(id_field)
                if issue_id:
                    try:
                        issue_info = await jira_client._make_request(
                            "GET",
                            f"/rest/api/3/issue/{issue_id}",
                            params={"fields": "key"},
                            force_basic=True
                        )
                        if isinstance(issue_info, dict) and issue_info.get("key"):
                            issues_to_reconcile.add(issue_info["key"].strip().upper())
                    except Exception as ex:
                        logger.warning(f"Could not resolve issue ID {issue_id}: {ex}")

        # Filter to only R&D Jira issues (not portal / UN tickets)
        rd_issues = [k for k in issues_to_reconcile if not is_portal_or_un_ticket(k)]

        logger.info(f"R&D issues to reconcile from webhook: {rd_issues}")

        reconciled = []
        for rd_key in rd_issues:
            res = await reconcile_linked_issue_custom_fields(jira_client, rd_key)
            if res.get("success"):
                reconciled.append(rd_key)

        return {
            "success": True,
            "reconciled": reconciled,
            "message": f"Successfully processed webhook. Reconciled {len(reconciled)} issues."
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error handling Jira webhook: {e}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


@router.post("/jira/issues/{issue_key}/reconcile-linked-fields")
async def reconcile_issue_fields(
    issue_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Manually reconcile Customer Logo and Support Case custom fields on an R&D Jira issue
    with its active issue links.
    """
    try:
        session_data = validate_user_session(user_session)
        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        result = await reconcile_linked_issue_custom_fields(jira_client, issue_key)
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error reconciling issue fields for {issue_key}: {e}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


@router.get("/jira/projects")
async def get_projects(user_session: Optional[str] = Cookie(None)):
    """
    Get all projects excluding service_desk projects
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        logger.info(f"Fetching all projects for user {user_email}")
        result = await jira_client.get_all_projects()

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "message": result.get("error", "Failed to fetch projects")}
            )

        return {
            "success": True,
            "projects": result.get("data", [])
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching projects: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")

@router.get("/jira/projects/{project_id}/issuetypes")
async def get_project_issue_types(project_id: str, user_session: Optional[str] = Cookie(None)):
    """
    Get all issue types for a specific project
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        logger.info(f"Fetching issue types for project {project_id} requested by user {user_email}")
        result = await jira_client.get_project_issue_types(project_id)

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "message": result.get("error", "Failed to fetch issue types")}
            )

        return {
            "success": True,
            "issue_types": result.get("data", [])
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching issue types: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")

@router.get("/jira/projects/{project_id}/priorities")
async def get_priorities(project_id: str, user_session: Optional[str] = Cookie(None)):
    """
    Get all priorities for a specific project
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        logger.info(f"Fetching priorities for project {project_id} requested by user {user_email}")
        result = await jira_client.get_priorities(project_id)

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "message": result.get("error", "Failed to fetch priorities")}
            )

        return {
            "success": True,
            "priorities": result.get("data", [])
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching priorities: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/jira/projects/{project_id}/product-hierarchy")
async def get_project_product_hierarchy(
    project_id: str,
    project_name: Optional[str] = Query(None),
    project_key: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None)
):
    """
    Get Product Hierarchy configuration (L1 and L2 options) for a project dynamically from DynamoDB.
    Matches project name / key against DynamoDB table 'projectKey' column.
    """
    try:
        session_data = validate_user_session(user_session)
        dynamo_service = DynamoDbService()

        # 1. Collect candidate names to check in DynamoDB (project name takes priority)
        candidates = []
        if project_name and project_name.strip():
            candidates.append(project_name.strip())
        if project_key and project_key.strip() and project_key.strip() not in candidates:
            candidates.append(project_key.strip())
        if project_id and not project_id.isdigit() and project_id.strip() not in candidates:
            candidates.append(project_id.strip())

        # If needed, resolve project name and key from Jira
        jira_client = get_jira_client()
        if jira_client:
            try:
                all_projs_res = await jira_client.get_all_projects()
                if all_projs_res.get("success"):
                    for p in all_projs_res.get("data", []):
                        pid_match = str(p.get("id")) == str(project_id)
                        pkey_match = str(p.get("key", "")).upper() == str(project_id).upper()
                        pname_match = str(p.get("name", "")).upper() == str(project_id).upper()
                        if pid_match or pkey_match or pname_match:
                            p_name = p.get("name")
                            p_key = p.get("key")
                            if p_name and p_name not in candidates:
                                candidates.append(p_name)
                            if p_key and p_key not in candidates:
                                candidates.append(p_key)
                            break
            except Exception as e:
                logger.warning(f"Failed to lookup project in Jira: {e}")

        # 2. Query DynamoDB for candidates
        matched_project = None
        items = []
        for cand in candidates:
            cand_items = await dynamo_service.get_product_hierarchy_for_project(cand)
            if cand_items:
                matched_project = cand
                items = cand_items
                break

        if not matched_project or not items:
            return {
                "success": True,
                "hasProductHierarchy": False,
                "projectName": project_name or project_id,
                "l1": None,
                "l2Options": []
            }

        # 3. Extract L1 dynamically from the first DynamoDB record
        l1 = items[0].get("l1", "").strip()

        # 4. Extract L2 options
        l2_options_set = set()
        for item in items:
            val = item.get("l2")
            if val and isinstance(val, str) and val.strip():
                l2_options_set.add(val.strip())

        # Always include 'None'
        l2_options_set.add("None")

        # Sort with "None" first, and other options alphabetically
        other_options = sorted([v for v in l2_options_set if v != "None"], key=lambda s: s.lower())
        sorted_l2 = ["None"] + other_options

        formatted_options = [{"value": opt, "label": opt} for opt in sorted_l2]

        return {
            "success": True,
            "hasProductHierarchy": True,
            "projectName": matched_project,
            "l1": l1,
            "l2Options": formatted_options
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching product hierarchy for project {project_id}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


@router.get("/jira/occurred-at/options")
async def get_occurred_at_options(
    projectId: Optional[str] = Query(None),
    issueTypeId: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None)
):
    """
    Get allowed options for Occurred At custom field.
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        logger.info(f"Fetching Occurred At options for field {OCCURRED_AT_CUSTOM_FIELD} (projectId={projectId}, issueTypeId={issueTypeId}) requested by {user_email}")
        result = await jira_client.get_custom_field_options(
            OCCURRED_AT_CUSTOM_FIELD,
            project_id=projectId,
            issue_type_id=issueTypeId
        )

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "message": result.get("error", "Failed to fetch occurred at options")}
            )

        return {
            "success": True,
            "options": result.get("options", [])
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching occurred at options: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Internal server error")







@router.get("/jira/requesttype/{request_type_id}/forms/design")
@router.get("/jira/form/{form_id}/design")
async def get_request_type_form_design(
    request_type_id: Optional[str] = None,
    form_id: Optional[str] = None,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch the dynamic JSM form design for a specific request type or form ID.
    """
    try:
        session_data = validate_user_session(user_session)
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "Ticketing service is unavailable for now."})

        target_req_id = request_type_id or ""

        design = await jira_client.get_jsm_request_type_form_design(target_req_id, form_id=form_id)
        if not design:
            return JSONResponse(status_code=404, content={"error": "No form design found for this request type or form ID"})

        return design

    except Exception as e:
        logger.error(f"Error fetching form design: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})







@router.get("/jira/tickets/{ticket_key}/comments")
async def get_ticket_comments(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")
        
        comments = await jira_client.get_issue_comments(ticket_key)

        # Backfill authorEmail on legacy comments, same as get_ticket_detail. The ticket
        # context (org ids + participants) is only fetched when something needs resolving.
        if any(not c.get("authorEmail") for c in comments if isinstance(c, dict)):
            try:
                context = await jira_client.get_ticket_resolution_context(ticket_key)
            except Exception as ctx_err:
                logger.error(f"[legacy-author-email] {ticket_key}: context fetch failed: {ctx_err}")
                context = {"organizationIds": [], "records": []}
            await _resolve_legacy_comment_emails(
                ticket_key,
                comments,
                context.get("records") or [],
                context.get("organizationIds") or [],
                jira_client,
            )

        # FILTER COMMENTS: Customers should not see internal comments
        try:
            account_type, _ = await _resolve_account_info(session_data, jira_client, user_email)
            
            if account_type not in ("atlassian", "readonlyagent"):
                filtered_comments = [c for c in comments if not c.get("isInternal")]
                logger.info(f"Filtered {len(comments) - len(filtered_comments)} internal comments for customer: {user_email}")
                comments = filtered_comments
        except Exception as filter_err:
            logger.error(f"Error filtering comments list for {ticket_key}: {filter_err}")
            if account_type not in ("atlassian", "readonlyagent"):
                comments = [c for c in comments if not c.get("isInternal")] # Safety fallback

        return {"success": True, "comments": comments}
    except Exception as e:
        logger.error(f"Error in get_ticket_comments: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch comments")




@router.get("/jira/tickets/{ticket_key}/local-activities")
async def get_issue_local_activities(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Get all activities for a ticket from local SQLite (ActivityLogger)
    """
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        
        # 🔹 Fetch from SQLite
        activities = activityLogger.get_by_ticket(ticket_key)
        
        if not activities:
            return {
                "success": True,
                "ticket_id": ticket_key,
                "count": 0,
                "activities": []
            }

        return {
            "success": True,
            "ticket_id": ticket_key,
            "count": len(activities),
            "activities": activities
        }

    except Exception as e:
        logger.error(f"Error in get_issue_activities: {str(e)}")
        logger.error(traceback.format_exc())

        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": "Internal server error"
            }
        )
    
@router.get("/jira/tickets/{ticket_key}/activities")
async def get_issue_activities(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    """
    Get the activities (changelog) for a specific JIRA ticket.
    """
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        user_email = session_data.get("email")

        data = activityLogger.get_by_ticket(ticket_key)

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={
                    "success": False,
                    "message": "JIRA is not configured"
                }
            )

        # Access check: ticket key must start with the configured project key
        project_key = settings.JIRA_PROJECT_KEY
        if not ticket_key.startswith(project_key + "-"):
            logger.warning(
                f"User {user_email} attempted to access activities for ticket {ticket_key} "
                f"outside their project {project_key}"
            )
            raise HTTPException(status_code=404, detail="Ticket not found")

        # Get JIRA client
        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        # Fetch activities
        activities_res = await jira_client.get_issue_activities(ticket_key)
                
        if not activities_res.get("success"):
             return JSONResponse(
                status_code=500,
                content={
                    "success": False,
                    "message": activities_res.get("error", "Failed to fetch activities")
                }
            )

        changelog_data = activities_res.get("data", {}) 
        status_history = activities_res.get("statusHistory")
        if status_history is None:
            status_history = jira_client.extract_status_transitions(changelog_data)

        return {
            "success": True,
            "activities": changelog_data,
            "statusHistory": status_history
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in get_issue_activities endpoint: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})


@router.put("/jira/tickets/{ticket_key}")
async def update_ticket(
    ticket_key: str,
    request: UpdateTicketRequest,
    raw_request: Request, # Inject the raw request to see the body
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    """
    Update an existing JIRA ticket and manage participants.
    """
    try:
        dynamoDbService = DynamoDbService()
        session_data = get_user_session_data(user_session, authorization)
        if not session_data:
            return JSONResponse(
                status_code=401,
                content={"status": "error", "message": "Not authenticated or session expired"}
            )
        
        displayName  = session_data.get("displayName")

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
                logger.error(f"Error occurred while normalizing email list for ticket {ticket_key}: {str(exc)}")
                return JSONResponse(
                    status_code=400,
                    content={"status": "error", "message": str(exc)}
                )

            request.fields[EMAIL_LIST_CUSTOM_FIELD] = normalized_email_list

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
        new_fields = request.fields

        
        # Log raw and parsed request for debugging
        try:
            body_json = await raw_request.json()
            logger.info(f"Raw Request Body for {ticket_key}: {body_json}")
        except Exception as e:
            logger.error(f"Could not read raw body: {str(e)}")

        logger.info(f"Parsed Model for {ticket_key}: {request.model_dump(exclude_none=True)}")

        updated = False
        errors = []

        # 1. Unified Extraction & Pre-processing
        # Look for participants/watchers in root or nested in fields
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

        # if assignee has changed then get new assignee name 
        newAssigneedisplayName = ''

        # 2. Assignee Email Resolution
        if request.fields and "assignee" in request.fields:
            assignee = request.fields["assignee"]
            if isinstance(assignee, dict):
                acc_id_or_email = assignee.get("accountId")
                resolution = await jira_client.get_user_account_type(acc_id_or_email)
                newAssigneedisplayName = resolution.get('displayName', None)
                if newAssigneedisplayName == None:
                    agentItem = await dynamoDbService.get_agent_by_account_id(acc_id_or_email)
                    if agentItem:
                        newAssigneedisplayName =  agentItem.get("displayName")
                
                new_fields["assignee"]["displayName"] = newAssigneedisplayName;

                if acc_id_or_email and "@" in acc_id_or_email:
                    logger.info(f"Detected email in assignee field: {acc_id_or_email}. Resolving...")
                    resolution = await jira_client.get_user_account_type(acc_id_or_email)
                    if resolution.get("status_code") == 200 and resolution.get("accountId"):
                        logger.info(f"Resolved assignee email {acc_id_or_email} to {resolution['accountId']}")
                        request.fields["assignee"]["accountId"] = resolution["accountId"]
                    else:
                        logger.warning(f"Failed to resolve assignee email {acc_id_or_email}: {resolution.get('error')}")

        # 3. Standard Field Update
        changes = []

        # 2.5 Reporter field interception, validation, and update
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
                    logger.error(f"Error fetching user account info for {new_reporter_account_id}: {e}")
                
                if not isinstance(user_info, dict) or "error" in user_info or not user_info.get("accountId"):
                    try:
                        # Fallback to get_user_account_type
                        user_info = await jira_client.get_user_account_type(new_reporter_account_id)
                    except Exception as e:
                        logger.error(f"Error fetching user account type for {new_reporter_account_id}: {e}")
                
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
                    logger.error(f"Error fetching user organizations for {new_reporter_account_id}: {e}")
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
                    logger.info(f"Auto-adding old reporter {old_reporter_account_id} to participants for {ticket_key}")
                    add_res = await jira_client.add_participants(ticket_key, [old_reporter_account_id])
                    if not add_res.get("success"):
                        logger.warning(f"Failed to auto-add old reporter to participants: {add_res.get('error')}")
                
                # Auto-resolve and update Site ID for the new reporter
                if new_reporter_email and SITEID_CUSTOM_FIELD:
                    logger.info(f"Resolving Site IDs from Entra ID for new reporter {new_reporter_email}")
                    new_site_ids = await _get_site_ids_from_entra(new_reporter_email)
                    if new_site_ids:
                        new_site_ids_str = ", ".join(new_site_ids)
                        request.fields[SITEID_CUSTOM_FIELD] = new_site_ids_str
                        logger.info(f"Auto-updating Site ID for new reporter {new_reporter_email} to: {new_site_ids_str}")
                    else:
                        request.fields[SITEID_CUSTOM_FIELD] = ""
                        logger.info(f"Clearing Site ID for new reporter {new_reporter_email} (no sites found)")
                
            # Re-inject the formatted reporter into request.fields for standard PUT update (with full details for change tracking)
            request.fields["reporter"] = {
                "accountId": new_reporter_account_id,
                "displayName": new_reporter_display_name,
                "emailAddress": new_reporter_email
            }
        # 3. Field Mapping and Transformation
        if request.fields:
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

        # 4. Standard Field Update
        if request.fields or request.watchers:
            priority_options_dct, internal_priority_options_dct, priority_options_lbl_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct = await get_jira_priorty_options(jira_client)

            changes = await get_field_changes(old_fields, request, priority_options_dct, priority_options_lbl_dct, internal_priority_options_dct, internal_priority_options_lbl_dct, product_l1_options_dct,  product_l1_options_lbl_dct)
            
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
                logger.error(f"Jira update failed: status_code={status_code}, error={details}")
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
                )
            updated = True

        # 4. Handle Participants (Option B - JSM API) with Email Resolution
        debug_info = {"add_count": 0, "remove_count": 0, "resolved_emails": []}
        if raw_participants:
            # Resolve emails in 'add' list
            if raw_participants.add:
                resolved_add_ids = []
                for entry in raw_participants.add:
                    if "@" in entry:
                        logger.info(f"Detected email in add list: {entry}. Resolving...")
                        resolution = await jira_client.get_user_account_type(entry)
                        if resolution.get("status_code") == 200 and resolution.get("accountId"):
                            resolved_add_ids.append(resolution["accountId"])
                            debug_info["resolved_emails"].append(entry)
                        else:
                            logger.warning(f"Failed to resolve participant email {entry}: {resolution.get('error')}")
                            # If resolution fails, we keep the original string (maybe it's a weird ID)
                            resolved_add_ids.append(entry)
                    else:
                        resolved_add_ids.append(entry)
                
                debug_info["add_count"] = len(resolved_add_ids)
                logger.info(f"Syncing participants for {ticket_key}: {resolved_add_ids}")
                add_res = await jira_client.add_participants(ticket_key, resolved_add_ids)
                if not add_res.get("success"):
                    err_msg = f"Failed to add participants: {add_res.get('error')}"
                    logger.error(err_msg)
                    errors.append(err_msg)
            
            # Remove participants (Bulk)
            if raw_participants.remove:
                debug_info["remove_count"] = len(raw_participants.remove)
                logger.info(f"Removing participants for {ticket_key}: {raw_participants.remove}")
                rem_res = await jira_client.remove_participants(ticket_key, raw_participants.remove)
                if not rem_res.get("success"):
                    err_msg = f"Failed to remove participants: {rem_res.get('error')}"
                    logger.error(err_msg)
                    errors.append(err_msg)
            
            if raw_participants.add or raw_participants.remove:
                updated = True

        
        if changes:
            desc_field = request.fields.get("description") if request.fields else None
            for ch in changes:
                if ch.get("field") == "description" and desc_field:
                    ch["description_adf"] = desc_field
            formatted_changes = activityLogger.format_changes(changes)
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
            logger.info(f"Newly added Email List recipients for {ticket_key}: {newly_added_emails}")
            if newly_added_emails:
                asyncio.create_task(_provision_readonly_agent_for_email_list(newly_added_emails, jira_client))

            await activityLogger.log(
                ticket_id=ticket_key,
                session_data=session_data,
                action="UPDATE_TICKET",
                metadata=formatted_changes,
                internal_cc_recipients=internal_cc_recipients,
                email_list_recipients=email_list_recipients
            )
        
        return {
            "status": "success",
            "updated": updated,
            "errors": errors,
            "debug": debug_info
        }

    except HTTPException:
        logger.error(f"HTTPException in update_ticket: {traceback.format_exc()}")
        raise
    except Exception as e:
        logger.error(f"Error in update_ticket: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(
            status_code=500, 
            content={
                "status": "error",
                "updated": False,
                "message": "Internal server error", 
                "details": str(e)
            }
        )

@router.post("/jira/tickets/{issue_key}/attachments")
async def upload_ticket_attachments(
    issue_key: str,
    files: List[UploadFile] = File(...),
    skip_email: bool = False,
    is_attachments_tab: bool = Form(False),
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    """
    Upload one or more attachments to an existing JIRA ticket.

    Supports large files up to 1 GB using chunked (streaming) reads so the
    entire file is never held in memory.  Files are spooled to temporary disk
    files and then streamed directly to the Jira REST API.

    Inline images (PNG, JPEG, GIF, WebP, SVG) receive a UUID-based filename
    to avoid name collisions when multiple screenshots are uploaded; every
    other file type keeps its original name.
    """
    # Maximum allowed file size: 1 GB
    MAX_FILE_SIZE_BYTES = 1 * 1024 * 1024 * 1024
    # Read / write the upload in 1 MB chunks to keep memory usage flat
    CHUNK_SIZE = 1 * 1024 * 1024
    # MIME types that are considered inline images and get a UUID filename
    INLINE_IMAGE_TYPES = {
        "image/png", "image/jpeg", "image/gif",
        "image/webp", "image/svg+xml", "image/bmp",
    }

    # Temp file paths created during this request – always cleaned up in
    # the finally block, even on error or early return.
    temp_paths: list[str] = []

    try:
        session_data = validate_user_session(user_session, authorization=authorization)
        displayName = session_data.get("displayName")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        if not files:
            return JSONResponse(status_code=400, content={"success": False, "error": "No files provided"})

        # ------------------------------------------------------------------ #
        # Phase 1: Stream each UploadFile to a temp file on disk              #
        # ------------------------------------------------------------------ #
        files_meta: list[dict] = []

        for upload in files:
            if not upload.filename:
                # Skip file slots without a name (e.g. empty browser inputs)
                continue

            original_name = upload.filename
            content_type = upload.content_type or "application/octet-stream"

            # Use the actual filename provided by the user/browser.
            safe_filename = original_name
            ext = os.path.splitext(original_name)[1]  # e.g. ".png"
            
            if ext.lower() in BLOCKED_EXTENSIONS:
                raise HTTPException(
                    status_code=400,
                    detail=f"File '{original_name}' is not allowed for security reasons."
                )

            # Create a named temp file (deleted=False so we can pass its path
            # to the upload method and reopen it for reading later).
            tmp_fd, tmp_path = tempfile.mkstemp(suffix=ext)
            temp_paths.append(tmp_path)      # register for cleanup

            try:
                total_bytes = 0
                # Write the upload to disk in chunks without loading it all
                # into memory at once.
                with os.fdopen(tmp_fd, "wb") as tmp_file:
                    while True:
                        chunk = await upload.read(CHUNK_SIZE)
                        if not chunk:
                            break
                        total_bytes += len(chunk)
                        # Enforce the 1 GB cap during streaming so we fail
                        # fast without writing the whole file first.
                        if total_bytes > MAX_FILE_SIZE_BYTES:
                            raise HTTPException(
                                status_code=413,
                                detail=(
                                    f"File '{original_name}' exceeds the 1 GB"
                                    " size limit and cannot be uploaded."
                                )
                            )
                        tmp_file.write(chunk)
                # tmp_fd is now closed via os.fdopen context manager
            except HTTPException:
                raise   # propagate 413 to outer handler
            except Exception as write_err:
                logger.error(
                    f"Failed to spool '{original_name}' to disk: {write_err}"
                )
                raise

            files_meta.append({
                "filename": safe_filename,
                "tmp_path": tmp_path,
                "content_type": content_type,
                "size_bytes": total_bytes,
            })
            logger.info(
                f"Spooled '{original_name}' → '{safe_filename}' "
                f"({total_bytes:,} bytes) to {tmp_path}"
            )

        if not files_meta:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "No valid files provided"}
            )

        # ------------------------------------------------------------------ #
        # Phase 2: Stream temp files to Jira (file handles, not bytes)       #
        # ------------------------------------------------------------------ #
        upload_result = await jira_client.upload_attachments_streamed(
            issue_key, files_meta
        )

        if not upload_result.get("success"):
            error_msg = upload_result.get("error", "Upload failed")
            # Use the status code from the client result (e.g. 413 for oversized files)
            error_status = upload_result.get("status_code", 500)
            logger.error(f"Failed to upload attachments for {issue_key} ({error_status}): {error_msg}")
            return JSONResponse(status_code=error_status, content={"success": False, "error": error_msg})

        await activityLogger.log(
            ticket_id=issue_key,
            session_data=session_data,
            action="FILE_UPLOAD",
            metadata=[{
                "field":"file",
                "issue_key": issue_key,
                "filename": safe_filename,
                "source": "attachments_tab" if is_attachments_tab else "creation_or_comment",
                "summary": f"File(s) {', '.join([f.filename for f in files if f.filename])} uploaded by {displayName}"
            }],
            skip_email=bool(skip_email or not is_attachments_tab)
        )

        return {
            "success": True,
            "message": f"{len(files_meta)} file(s) uploaded successfully",
            "data": upload_result.get("data"),
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in upload_ticket_attachments: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Internal server error"}
        )
    finally:
        # Always delete temp files – regardless of success, failure, or early
        # return – to avoid disk leaks on the server.
        for tmp_path in temp_paths:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except Exception as cleanup_err:
                logger.warning(f"Could not delete temp file {tmp_path}: {cleanup_err}")



@router.get("/jira/request-types")
async def get_request_types(user_session: Optional[str] = Cookie(None)):
    """
    Get available issue types for the user's project
    """
    try:
        session_data = validate_user_session(user_session)
      
        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={
                    "success": False,
                    "message": "JIRA is not configured"
                }
            )

        # Get JIRA client
        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        # Get service desk ID (default to 100 as per common Atlassian setup)
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"

        # Get request types for the service desk
        all_request_types = []
        response = await jira_client.get_service_desk_request_types(service_desk_id)
        
        if response.get("success"):
            for rt in response.get("data", []):
                all_request_types.append({
                    "id": rt.get("id"),
                    "name": rt.get("name"),
                    "description": rt.get("description", ""),
                })
        else:
            logger.error(f"Failed to fetch request types: {response.get('error')}")

        return {
            "success": True,
            "requestTypes": all_request_types
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching request types: {str(e)}")
        logger.error(traceback.format_exc())
        raise HTTPException(status_code=500, detail="Failed to fetch request types")


@router.get("/jira/account-type")
async def get_user_account_type_endpoint(
    email: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Identify the account type of a Jira user using Jira Cloud API.
    """
    try:
        session_data = validate_user_session(user_session)

        email_clean = email.strip() if email else ""
        if not email_clean:
            return JSONResponse(status_code=400, content={"error": "email query parameter is required"})

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"error": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        result = await _get_user_account_type_with_retry(jira_client, email_clean)

        if "error" in result:
            status_code = result.get("status_code", 500)
            return JSONResponse(
                status_code=status_code,
                content={"error": result["error"]}
            )

        account_id = result.get("accountId")
        account_type = result.get("accountType")
        
        # Map accountType to userCategory
        user_category = "unknown"
        if account_type == "customer":
            user_category = "external"
        elif account_type == "atlassian":
            user_category = "internal"
        elif account_type == "app":
            user_category = "system"

        return {
            "accountId": account_id,
            "accountType": account_type,
            "userCategory": user_category
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error checking user account type for {email}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "Internal server error"})



@router.get("/jira/all-organizations")
async def list_service_desk_organizations(
    user_session: Optional[str] = Cookie(None)
):
    """
    List all organizations associated with the default Service Desk.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        result = await jira_client.get_service_desk_organizations(service_desk_id)
        
        if "error" in result:
            return JSONResponse(
                status_code=500,
                content={"error": result["error"]}
            )

        # Return the 'values' list directly or the whole object
        # Based on previous patterns, user likely wants a simplified array of orgs
        from config.jira_mapping import get_all_jira_orgs
        all_configs = get_all_jira_orgs()

        organizations = []
        for org in result.get("values", []):
            org_name = org.get("name")
            
            # Find matching local config if any to get the 'key' (jiraOrgName)
            matched_config = next((c for c in all_configs if c.get("orgName") == org_name and c.get("serviceDeskId") == service_desk_id), None)
            
            organizations.append({
                "id": str(org.get("id")),
                "name": org_name,
                "key": matched_config.get("jiraOrgName") if matched_config else None,
                "description": org.get("description", matched_config.get("description", "") if matched_config else ""),
                "url": org.get("_links", {}).get("self", ""),
                "isFallback": matched_config.get("fallback", False) if matched_config else False
            })
            
        # Sort organizations alphabetically
        organizations.sort(key=lambda x: (x.get("name") or "").lower())

        return {
            "success": True,
            "organizations": organizations
        }

    except Exception as e:
        logger.error(f"Error listing organizations: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/organization/{organization_id}/users")
async def list_organization_users(
    organization_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    List all users associated with a specific organization.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        result = await jira_client.get_organization_users(organization_id)
        
        if "error" in result:
            return JSONResponse(
                status_code=500,
                content={"error": result["error"]}
            )

        users = []
        for user in result.get("values", []):
            users.append({
                "value": user.get("accountId"),
                "label": user.get("displayName"),
                "emailAddress": user.get("emailAddress")
            })
            
        # Sort users alphabetically
        users.sort(key=lambda x: (x.get("label") or "").lower())

        return users

    except Exception as e:
        logger.error(f"Error listing users for organization {organization_id}: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})



@router.get("/jira/requesttype/{request_type_id}/field/priority/options")
async def get_priority_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch Jira Service Desk request field metadata for priority and transform it 
    into frontend-ready dropdown format WITH sequence numbering.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        priority_field = next((f for f in fields if f.get("fieldId") == "priority"), None)
        
        if not priority_field:
            return []

        # Transform WITH sequence: label: "1-Highest"
        valid_values = priority_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id")),
                "label": f"{i+1}-{val.get('label') or val.get('name')}"
            }
            for i, val in enumerate(valid_values)
        ]

    except Exception as e:
        logger.error(f"Error fetching priority options: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/requesttype/{request_type_id}/field/internal-priority/options")
async def get_internal_priority_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch internal priority options for a specific request type.
    Patterned after get_priority_options.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        
        # Internal Priority is mapped to customfield_10387 as per user request
        priority_field = next((f for f in fields if f.get("fieldId") == INTERNAL_PRIORITY_CUSTOM_FIELD), None)
        
        if not priority_field:
            logger.warning(f"Internal Priority field ({INTERNAL_PRIORITY_CUSTOM_FIELD}) not found for Request Type {request_type_id}")
            return []

        # Transform WITH sequence: label: "1-Highest"
        valid_values = priority_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id")),
                "label": f"{i+1}-{val.get('label') or val.get('name')}"
            }
            for i, val in enumerate(valid_values)
        ]

    except Exception as e:
        logger.error(f"Error fetching internal priority options for {request_type_id}: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/requesttype/{request_type_id}/field/product-hierarchy/options")
async def get_product_hierarchy_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch Jira Service Desk request field metadata for Product Hierarchy 
    and transform it WITHOUT sequence numbering.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        # {PRODUCT_L1_CUSTOM_FIELD} is the ID for "Product Hierarchy"
        target_field = next((f for f in fields if f.get("fieldId") == PRODUCT_L1_CUSTOM_FIELD), None)
        
        if not target_field:
            return []

        # Transform WITHOUT sequence: label: "DesignWare Cores"
        valid_values = target_field.get("validValues", [])
        transformed = []
        for val in valid_values:
            children = []
            if val.get("children"):
                children = [
                    {
                        "value": str(child.get("value") or child.get("id")),
                        "label": child.get("label") or child.get("name")
                    }
                    for child in val.get("children", [])
                ]
                children.sort(key=lambda x: (x.get("label") or "").lower())
            
            transformed.append({
                "value": str(val.get("value") or val.get("id")),
                "label": val.get("label") or val.get("name"),
                "children": children
            })
            
        transformed.sort(key=lambda x: (x.get("label") or "").lower())
        return transformed

    except Exception as e:
        logger.error(f"Error fetching product hierarchy options: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/requesttype/{request_type_id}/field/{field_id}/options")
async def get_generic_field_options(
    request_type_id: str,
    field_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Generic fallback route to fetch valid option values for any custom field ID on a given request type.
    Defers to specific handlers for known named endpoints.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    f_clean = field_id.lower().strip()
    if f_clean == "support-request-type" or f_clean == SUPPORT_REQUEST_TYPE_CUSTOM_FIELD.lower():
        from features.jira.routes import get_support_request_type_options
        return await get_support_request_type_options(request_type_id, user_session)
    elif f_clean == "product-hierarchy" or f_clean == PRODUCT_L1_CUSTOM_FIELD.lower():
        return await get_product_hierarchy_options(request_type_id, user_session)
    elif f_clean == "priority":
        return await get_priority_options(request_type_id, user_session)
    elif f_clean == "internal-priority" or f_clean == INTERNAL_PRIORITY_CUSTOM_FIELD.lower():
        return await get_internal_priority_options(request_type_id, user_session)
    elif f_clean == "eval-license-products" or f_clean == EVAL_PRODUCT_CUSTOM_FIELD.lower():
        from features.jira.routes import get_eval_license_products
        return await get_eval_license_products(request_type_id, user_session)
    elif f_clean == "gf-eval-license-products" or f_clean == (settings.JIRA_GF_EVAL_PRODUCT_CUSTOM_FIELD or "").lower():
        from features.jira.routes import get_gf_eval_product_options
        return await get_gf_eval_product_options(request_type_id, user_session)

    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        if isinstance(fields_resp, dict) and "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = []
        if isinstance(fields_resp, dict):
            fields = fields_resp.get("requestTypeFields") or fields_resp.get("values") or []
        elif isinstance(fields_resp, list):
            fields = fields_resp

        target_clean = field_id.lower().strip().replace("customfield_", "")
        target_field = next(
            (f for f in fields if isinstance(f, dict) and (
                str(f.get("fieldId", "")).lower().strip() in [field_id.lower().strip(), f"customfield_{target_clean}", target_clean] or
                target_clean in str(f.get("fieldId", "")).lower()
            )),
            None
        )

        if not target_field:
            logger.warning(f"Field {field_id} not found in fields for request type {request_type_id}. Available fields: {[f.get('fieldId') for f in fields if isinstance(f, dict)]}")
            return []

        valid_values = target_field.get("validValues", [])
        return [
            {
                "value": str(val.get("value") or val.get("id") or val.get("label") or val),
                "label": str(val.get("label") or val.get("value") or val.get("name") or val),
                "id": str(val.get("id") or val.get("value") or "")
            }
            for val in valid_values if isinstance(val, dict)
        ]
    except Exception as e:
        logger.error(f"Error fetching options for field {field_id} on request type {request_type_id}: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/requesttype/{request_type_id}/bulk-options")
async def get_bulk_field_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch multiple field options in a single request to reduce frontend latency.
    Returns: priority, support-request-type, product-hierarchy, internal-priority.
    """
    try:
        session_data = validate_user_session(user_session)
        
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # Fetch the entire fields list once
        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        all_fields = fields_resp.get("requestTypeFields", [])
        
        def transform_values(values, sort_alphabetically=False):
            transformed = []
            for val in values:
                children = None
                if val.get("children"):
                    children = [
                        {
                            "value": str(child.get("value") or child.get("id")),
                            "label": child.get("label") or child.get("name") or child.get("value") or "Unknown"
                        }
                        for child in val.get("children", [])
                    ]
                    if sort_alphabetically:
                        children.sort(key=lambda x: (x.get("label") or "").lower())
                
                transformed.append({
                    "value": str(val.get("value") or val.get("id")),
                    "label": val.get("label") or val.get("name") or val.get("value") or "Unknown",
                    "children": children
                })
            
            if sort_alphabetically:
                transformed.sort(key=lambda x: (x.get("label") or "").lower())
            return transformed

        # Extract specific fields
        priority_field = next((f for f in all_fields if f.get("fieldId") == "priority"), None)
        support_field = next((f for f in all_fields if f.get("fieldId") == SUPPORT_REQUEST_TYPE_CUSTOM_FIELD), None)
        hierarchy_field = next((f for f in all_fields if f.get("fieldId") == PRODUCT_L1_CUSTOM_FIELD), None)
        internal_pri_field = next((f for f in all_fields if f.get("fieldId") == INTERNAL_PRIORITY_CUSTOM_FIELD), None)

        return {
            "success": True,
            "options": {
                "priority": transform_values(priority_field.get("validValues", [])) if priority_field else [],
                "support-request-type": transform_values(support_field.get("validValues", []), sort_alphabetically=True) if support_field else [],
                "product-hierarchy": transform_values(hierarchy_field.get("validValues", []), sort_alphabetically=True) if hierarchy_field else [],
                "internal-priority": transform_values(internal_pri_field.get("validValues", [])) if internal_pri_field else []
            }
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error in get_bulk_field_options: {str(e)}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})

@router.get("/jira/all-organization-users")
async def get_all_service_desk_users(
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch all users from all organizations associated with the default Service Desk.
    Optimized for performance using parallel fetching and returns formatted dropdown labels.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # 1. Fetch all organizations for the service desk
        orgs_resp = await jira_client.get_service_desk_organizations(service_desk_id)
        if "error" in orgs_resp:
            return JSONResponse(status_code=500, content={"error": orgs_resp["error"]})
        
        organizations = orgs_resp.get("values", [])
        if not organizations:
            return []

        # 2. Fetch users for each organization in parallel with concurrency limits
        sem = asyncio.Semaphore(15)

        # We define an inner async helper to call the client and enrich the result
        async def fetch_users_for_org(org):
            org_id = org.get("id")
            org_name = org.get("name")
            async with sem:
                res = await jira_client.get_organization_users(org_id)
            if "error" in res:
                return []
            
            users = res.get("values", [])
            for u in users:
                u["_orgName"] = org_name # Temporary meta-tag for label formatting
            return users

        # Execute all organisation user fetches concurrently
        tasks = [fetch_users_for_org(org) for org in organizations]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        # Flatten and filter out exceptions
        all_users = []
        for res in results:
            if isinstance(res, list):
                all_users.extend(res)

        # 3. Deduplicate by accountId and transform
        # We use a dict keyed by accountId to ensure each user is unique
        deduplicated = {}
        for user in all_users:
            acc_id = user.get("accountId")
            if not acc_id:
                continue
            
            if acc_id not in deduplicated:
                display_name = user.get("displayName", "Unknown")
                
                deduplicated[acc_id] = {
                    "value": acc_id,
                    "label": display_name,
                    "emailAddress": user.get("emailAddress")
                }

        # Return as a pure sorted array of value/label objects
        final_list = list(deduplicated.values())
        final_list.sort(key=lambda x: (x.get("label") or "").lower())
        
        return final_list

    except Exception as e:
        logger.error(f"Error in get_all_service_desk_users: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/user/{account_id}/organization-colleagues")
async def get_user_organization_colleagues(
    account_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Given a user's accountId, fetch all users who belong to the same organization(s) as that user.
    Optimized with parallel fetching.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # 1. Resolve account_id if it's an email
        actual_account_id = account_id
        if "@" in account_id:
            logger.info(f"Resolving email {account_id} to Jira accountId")
            resolution = await jira_client.get_user_account_type(account_id)
            if "error" in resolution:
                return JSONResponse(status_code=resolution.get("status_code", 404), content={"error": resolution["error"]})
            actual_account_id = resolution.get("accountId")

        # 2. Fetch organizations for the given accountId
        orgs_resp = await jira_client.get_user_organizations(actual_account_id)
        if "error" in orgs_resp:
            return JSONResponse(status_code=500, content={"error": orgs_resp["error"]})
        
        organizations = orgs_resp.get("values", [])
        if not organizations:
            return []

        # 2. For each organizationId, fetch users in parallel with concurrency limits
        sem = asyncio.Semaphore(10)
        async def fetch_org_users(org_id):
            async with sem:
                res = await jira_client.get_organization_users(org_id)
            if "error" in res:
                return []
            return res.get("values", [])

        tasks = [fetch_org_users(org.get("id")) for org in organizations]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        # 3. Aggregate results and deduplicate
        all_colleagues = {}
        for res in results:
            if isinstance(res, list):
                for colleague in res:
                    c_id = colleague.get("accountId")
                    if c_id and c_id not in all_colleagues:
                        all_colleagues[c_id] = {
                            "value": c_id,
                            "label": colleague.get("displayName", "Unknown User"),
                            "emailAddress": colleague.get("emailAddress", "")
                        }
        
        # Sorted result for frontend dropdown
        result_list = list(all_colleagues.values())
        result_list.sort(key=lambda x: (x.get("label") or "").lower())
        
        return result_list

    except Exception as e:
        logger.error(f"Error fetching organization colleagues for user {account_id}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/user/{account_id}/organizations/lookup")
async def lookup_user_organizations(
    account_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Find which organization(s) a user belongs to by calling Jira API directly.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # Step 1: Resolve account_id if it's an email
        actual_account_id = account_id
        if "@" in account_id:
            logger.info(f"Resolving email {account_id} to Jira accountId for lookup")
            resolution = await jira_client.get_user_account_type(account_id)
            if "error" in resolution:
                return JSONResponse(status_code=resolution.get("status_code", 404), content={"error": resolution["error"]})
            actual_account_id = resolution.get("accountId")

        # Step 2: Fetch user organizations directly using accountId
        orgs_resp = await jira_client.get_user_organizations(actual_account_id)
        if "error" in orgs_resp:
            logger.error(f"Error fetching user organizations for lookup: {orgs_resp['error']}")
            return JSONResponse(status_code=500, content={"error": orgs_resp["error"]})

        organizations = orgs_resp.get("values", [])
        matched_org_ids = [org.get("id") for org in organizations if org.get("id")]

        if not matched_org_ids:
            logger.info(f"No matching organizations found for user {actual_account_id}")
        else:
            logger.info(f"Found {len(matched_org_ids)} matching organizations for user {actual_account_id}: {matched_org_ids}")

        return {
            "accountId": actual_account_id,
            "organizationIds": matched_org_ids
        }

    except Exception as e:
        logger.error(f"Error in lookup_user_organizations for user {account_id}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@router.get("/jira/service-desk-agents")
async def get_service_desk_agents(
    user_session: Optional[str] = Cookie(None)
):
    """
    List all agents/internal users of the service desk.
    Uses /rest/api/3/user/assignable/search?project=UN to get assignable users.
    """
    validate_user_session(user_session)  # reject missing/invalid session (401) before touching JSM
    try:
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # Use the configured project key
        project_key = settings.JIRA_PROJECT_KEY
        
        assignable_users = await jira_client.get_assignable_users(project_key)
        
        # Transform to the requested format
        agents = []
        for user in assignable_users:
            if user.get("accountType") == "atlassian":
                agent_info = {
                    "accountId": user.get("accountId"),
                    "displayName": user.get("displayName"),
                    "emailAddress": user.get("emailAddress")
                }
                if "active" in user:
                    agent_info["active"] = user.get("active")
                agents.append(agent_info)
            
        # Sort by displayName case-insensitively
        agents.sort(key=lambda x: (x.get("displayName") or "").lower())
        
        return agents

    except Exception as e:
        logger.error(f"Error in get_service_desk_agents: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


# @router.get("/jira/attachments/{attachment_id}")
# async def get_jira_attachment(
#     attachment_id: str,
#     filename: Optional[str] = None,
#     user_session: Optional[str] = Cookie(None)
# ):
#     """
#     Proxy endpoint to fetch and serve Jira attachments securely.
#     """
#     try:
#         # Check authentication
#         session_data = validate_user_session(user_session)
        
#         jira_client = get_jira_client()
#         if not jira_client:
#             return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

#         content, content_type = await jira_client.get_attachment_content(attachment_id)
        
#         if content is None:
#             raise HTTPException(status_code=404, detail="Attachment not found")

#         # Normalize Content-Type for binary archive/download file types.
#         # Jira sometimes returns incorrect MIME types (e.g. application/x-gzip for .tar),
#         # which combined with the X-Content-Type-Options: nosniff header causes browsers
#         # in dev/prod to block the download. Forcing application/octet-stream for known
#         # binary file extensions guarantees the browser always treats them as a download.
#         if filename:
#             _ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
#             _FORCE_OCTET_STREAM_EXTS = {
#                 "tar", "gz", "tgz", "zip", "rar", "7z", "bz2", "xz",
#                 "jar", "war", "ear", "iso", "img", "dmg", "bin", "exe",
#                 "dll", "so", "deb", "rpm",
#             }
#             if _ext in _FORCE_OCTET_STREAM_EXTS:
#                 content_type = "application/octet-stream"

#         headers = {}
#         if filename:
            
#             # RFC 5987: encode the full filename as UTF-8 percent-encoded for
#             # non-ASCII characters (Chinese, Arabic, etc.).
#             # Keep an ASCII-only fallback for older clients.
#             try:
#                 filename.encode("ascii")
#                 # Pure ASCII – use simple quoted form
#                 safe_filename = filename.replace('"', '\\"')
#                 headers["Content-Disposition"] = f'attachment; filename="{safe_filename}"'
#             except UnicodeEncodeError:
#                 # Contains non-ASCII chars – use RFC 5987 encoding
#                 encoded_filename = quote(filename, safe="")
#                 # ASCII fallback: strip non-ASCII chars
#                 ascii_fallback = filename.encode("ascii", errors="ignore").decode("ascii").strip() or "download"
#                 headers["Content-Disposition"] = (
#                     f'attachment; filename="{ascii_fallback}"; '
#                     f"filename*=UTF-8''{encoded_filename}"
#                 )

#         return Response(content=content, media_type=content_type, headers=headers)

#     except HTTPException:
#         raise
#     except Exception as e:
#         logger.error(f"Error proxying Jira attachment {attachment_id}: {str(e)}")
#         return JSONResponse(status_code=500, content={"error": "Internal server error"})

_DOWNLOAD_TICKET_DOMAIN = b"jira-attachment-download-v1:"
_CONSUMED_DOWNLOAD_TICKETS: OrderedDict[str, float] = OrderedDict()
_CONSUMED_DOWNLOAD_TICKETS_MAX_SIZE = 10000
_TICKET_ATTACHMENTS_CACHE: OrderedDict[str, Tuple[float, set]] = OrderedDict()
_TICKET_ATTACHMENTS_CACHE_TTL = 60
_TICKET_ATTACHMENTS_CACHE_MAX_SIZE = 2000


def clear_consumed_download_tickets() -> None:
    """Clear consumed single-use download ticket nonces (used by test suites)."""
    _CONSUMED_DOWNLOAD_TICKETS.clear()


def clear_ticket_attachments_cache() -> None:
    """Clear cached ticket attachment ID sets (used by test suites)."""
    _TICKET_ATTACHMENTS_CACHE.clear()


def _get_attachment_ticket_secret() -> bytes:
    """Return the runtime session secret key; fail closed if unconfigured."""
    from utils.session import _get_secret
    return _get_secret().encode("utf-8")


def _generate_attachment_download_ticket(attachment_id: str, email: str, ttl_seconds: int = 60) -> str:
    """Generate a compact, PII-free, single-use (60s) HMAC-signed download ticket."""
    exp = int(time.time()) + ttl_seconds
    nonce = secrets.token_urlsafe(16)
    user_hash = hashlib.sha256((email or "").strip().lower().encode("utf-8")).hexdigest()[:16]
    payload_bytes = json.dumps(
        {"a": str(attachment_id), "u": user_hash, "x": exp, "n": nonce},
        separators=(",", ":"),
    ).encode("utf-8")
    payload_b64 = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=").decode("ascii")
    sig_bytes = hmac.new(
        _get_attachment_ticket_secret(),
        _DOWNLOAD_TICKET_DOMAIN + payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    sig_b64 = base64.urlsafe_b64encode(sig_bytes).rstrip(b"=").decode("ascii")
    return f"{payload_b64}.{sig_b64}"


def _verify_attachment_download_ticket(attachment_id: str, ticket: str) -> Tuple[bool, Optional[str]]:
    """Verify HMAC signature, expiration, attachment binding, and single-use nonce."""
    secret = _get_attachment_ticket_secret()
    try:
        if not ticket or not isinstance(ticket, str) or "." not in ticket:
            return False, None
        parts = ticket.split(".")
        if len(parts) != 2 or not parts[0] or not parts[1]:
            return False, None
        payload_b64, token_sig = parts

        expected_sig_bytes = hmac.new(
            secret,
            _DOWNLOAD_TICKET_DOMAIN + payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        expected_sig = base64.urlsafe_b64encode(expected_sig_bytes).rstrip(b"=").decode("ascii")
        if not hmac.compare_digest(expected_sig, token_sig):
            return False, None

        padded_b64 = payload_b64 + ("=" * (-len(payload_b64) % 4))
        payload = json.loads(base64.urlsafe_b64decode(padded_b64).decode("utf-8"))
        if str(payload.get("a")) != str(attachment_id):
            return False, None

        exp = int(payload["x"])
        now = time.time()
        if now > exp:
            logger.warning(f"[download_ticket] Expired ticket for attachment {attachment_id}")
            return False, None

        nonce = payload.get("n")
        if not nonce or not isinstance(nonce, str):
            return False, None

        expired_nonces = [k for k, n_exp in _CONSUMED_DOWNLOAD_TICKETS.items() if now > n_exp]
        for k in expired_nonces:
            _CONSUMED_DOWNLOAD_TICKETS.pop(k, None)

        if nonce in _CONSUMED_DOWNLOAD_TICKETS:
            logger.warning(f"[download_ticket] Replayed ticket rejected for attachment {attachment_id}")
            return False, None

        _CONSUMED_DOWNLOAD_TICKETS[nonce] = float(exp)
        _CONSUMED_DOWNLOAD_TICKETS.move_to_end(nonce)
        while len(_CONSUMED_DOWNLOAD_TICKETS) > _CONSUMED_DOWNLOAD_TICKETS_MAX_SIZE:
            _CONSUMED_DOWNLOAD_TICKETS.popitem(last=False)

        return True, payload.get("u")
    except Exception as e:
        logger.warning(f"[download_ticket] Verification error: {e}")
        return False, None


async def _verify_jira_attachment_access(
    attachment_id: str,
    ticket_key: Optional[str],
    session_data: Dict[str, Any],
    jira_client: Any,
) -> None:
    """Verify the user has access to `ticket_key` and that `attachment_id` belongs to that ticket."""
    if not ticket_key or not str(ticket_key).strip():
        raise HTTPException(status_code=400, detail="ticketKey is required to access Jira attachments")

    from routes.attachments import verify_user_ticket_access

    await verify_user_ticket_access(ticket_key, session_data)

    norm_ticket = str(ticket_key).strip().upper()
    att_id_str = str(attachment_id)
    now = time.time()
    cached = _TICKET_ATTACHMENTS_CACHE.get(norm_ticket)
    if cached and now < cached[0] and att_id_str in cached[1]:
        _TICKET_ATTACHMENTS_CACHE.move_to_end(norm_ticket)
        return

    ticket = await jira_client.get_ticket_full_details(ticket_key)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    att_ids = {
        str(a.get("id"))
        for a in (ticket.get("attachments") or [])
        if isinstance(a, dict) and a.get("id") is not None
    }
    _TICKET_ATTACHMENTS_CACHE[norm_ticket] = (now + _TICKET_ATTACHMENTS_CACHE_TTL, att_ids)
    _TICKET_ATTACHMENTS_CACHE.move_to_end(norm_ticket)
    if len(_TICKET_ATTACHMENTS_CACHE) > _TICKET_ATTACHMENTS_CACHE_MAX_SIZE:
        expired_tickets = [k for k, (exp, _) in _TICKET_ATTACHMENTS_CACHE.items() if now >= exp]
        for k in expired_tickets:
            _TICKET_ATTACHMENTS_CACHE.pop(k, None)
        while len(_TICKET_ATTACHMENTS_CACHE) > _TICKET_ATTACHMENTS_CACHE_MAX_SIZE:
            _TICKET_ATTACHMENTS_CACHE.popitem(last=False)

    if att_id_str not in att_ids:
        raise HTTPException(status_code=404, detail="Attachment not found")


@router.post("/jira/attachments/{attachment_id}/ticket")
async def create_jira_attachment_ticket(
    attachment_id: str,
    ticketKey: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    """
    Issue a 60-second single-use signed download ticket for a Jira attachment
    after verifying session auth, ticket access, and attachment ownership.
    """
    session_data = validate_user_session(user_session, authorization=authorization)
    user_email = session_data.get("email")
    if not user_email:
        raise HTTPException(status_code=401, detail="Authentication required")

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=503, detail="JIRA client not available")

    await _verify_jira_attachment_access(attachment_id, ticketKey, session_data, jira_client)

    ticket = _generate_attachment_download_ticket(attachment_id, user_email, ttl_seconds=60)
    return {"ticket": ticket, "expiresIn": 60}


@router.get("/jira/attachments/{attachment_id}")
async def get_jira_attachment(
    attachment_id: str,
    filename: Optional[str] = None,
    ticket: Optional[str] = Query(None),
    ticketKey: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None),
    user_session_query: Optional[str] = Query(None, alias="user_session"),
    authorization: Optional[str] = Header(None)
):
    """
    Proxy endpoint to fetch and serve Jira attachments securely.
    Supports either single-use signed download tickets or cookie auth with ticket ownership verification.
    """
    try:
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # Check authentication: either via signed download ticket, or standard session cookie/header
        if ticket:
            is_valid, token_user_hash = _verify_attachment_download_ticket(attachment_id, ticket)
            if not is_valid:
                raise HTTPException(status_code=403, detail="Invalid or expired download ticket")
            session_data = {"user_hash": token_user_hash, "auth_source": "ticket"}
            logger.info(f"JSM Attachment download authorized via signed ticket for ID={attachment_id}, filename={filename}")
        else:
            effective_session = user_session or user_session_query
            session_data = validate_user_session(effective_session, authorization=authorization)
            auth_source = "cookie" if user_session else ("query" if user_session_query else "header")
            logger.info(f"JSM Attachment download requested: ID={attachment_id}, ticketKey={ticketKey}, filename={filename}. Authenticated via {auth_source} for {session_data.get('email')}")
            await _verify_jira_attachment_access(attachment_id, ticketKey, session_data, jira_client)

        content, content_type = await jira_client.get_attachment_content(attachment_id)

        logger.error(f"Attachment Content type :  {content_type}")
        if content is None:
            raise HTTPException(status_code=404, detail="Attachment not found")

        # Normalize Content-Type for binary archive/download file types.
        # Jira sometimes returns incorrect MIME types (e.g. application/x-gzip for .tar),
        # which combined with the X-Content-Type-Options: nosniff header causes browsers
        # in dev/prod to block the download. Forcing application/octet-stream for known
        # binary file extensions guarantees the browser always treats them as a download.
        if filename:
            _ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
            _FORCE_OCTET_STREAM_EXTS = {
                "tar", "gz", "tgz", "zip", "rar", "7z", "bz2", "xz",
                "jar", "war", "ear", "iso", "img", "dmg", "bin", "exe",
                "dll", "so", "deb", "rpm",
            }
            if _ext in _FORCE_OCTET_STREAM_EXTS:
                content_type = "application/octet-stream"
        headers = {}
        if filename:
           
            # RFC 5987: encode the full filename as UTF-8 percent-encoded for
            # non-ASCII characters (Chinese, Arabic, etc.).
            # Keep an ASCII-only fallback for older clients.
            try:
                filename.encode("ascii")
                # Pure ASCII – use simple quoted form
                safe_filename = filename.replace('"', '\\"')
                headers["Content-Disposition"] = f'attachment; filename="{safe_filename}"'
            except UnicodeEncodeError:
                # Contains non-ASCII chars – use RFC 5987 encoding
                encoded_filename = quote(filename, safe="")
                # ASCII fallback: strip non-ASCII chars
                ascii_fallback = filename.encode("ascii", errors="ignore").decode("ascii").strip() or "download"
                headers["Content-Disposition"] = (
                    f'attachment; filename="{ascii_fallback}"; '
                    f"filename*=UTF-8''{encoded_filename}"
                )
 
        return Response(content=content, media_type=content_type, headers=headers)
 
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error proxying Jira attachment {attachment_id}: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@router.post("/jira/tickets/{ticket_key}/transitions")
async def transition_ticket_status(
    ticket_key: str,
    request: IssueTransitionRequest,
    user_session: Optional[str] = Cookie(None)
):
    """
    Update the status of a JIRA ticket
    """
    try:
        session_data = validate_user_session(user_session)
        displayName = session_data.get("displayName")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        # Basic access check
        project_key = settings.JIRA_PROJECT_KEY
        if not ticket_key.startswith(project_key + "-"):
            raise HTTPException(status_code=404, detail="Ticket not found")
        
        #fetch current issue to get previous status
        current_issue = await jira_client.get_ticket_by_key(ticket_key)
        if not current_issue:
            raise HTTPException(status_code=404, detail="Ticket not found")

        from_status = current_issue.get("status") or ""

        current_transition = await jira_client.get_ticket_transitions(ticket_key)
        transitions = current_transition.get("transitions") or [] if isinstance(current_transition, dict) else []
        matched = next(
            (t for t in transitions if str(t.get("id")) == str(request.transition_id)),
            None,
        )
        to_name = (matched.get("to") or {}).get("name") if isinstance(matched, dict) else None
        if not to_name:
            raise HTTPException(status_code=400, detail="This status change is not available")
        to_status = to_name

        block_reason = trade_compliance_transition_block_reason(
            session_data, current_issue, from_status, to_status
        )
        if block_reason:
            logger.warning(
                f"User {session_data.get('email')} blocked from transitioning {ticket_key} "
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
                from features.jira.services.eval_service import commit_eval_submission_on_resubmit
                await commit_eval_submission_on_resubmit(jira_client, ticket_key)
            except Exception:
                logger.error(
                    f"Could not snapshot {ticket_key} after it was resubmitted for review\n{traceback.format_exc()}"
                )

        await activityLogger.log(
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

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error transitioning ticket {ticket_key}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})


@router.get("/jira/tickets/{ticket_key}/transitions")
async def get_ticket_transitions(
    ticket_key: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Get available transitions for a JIRA ticket
    """
    try:
        session_data = validate_user_session(user_session)

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"}
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        # Basic access check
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

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching transitions for ticket {ticket_key}: {str(e)}")
        logger.error(traceback.format_exc())
        return JSONResponse(status_code=500, content={"success": False, "error": "Internal server error"})


# --- Evaluation Approval Endpoints (External) ---


@router.get("/jira/get-all-agents")
async def get_all_agents(
    user_session: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None)
):
    """
    Fetch all users from all organizations associated with the default Service Desk.
    Optimized for performance using parallel fetching and returns formatted dropdown labels.
    """
    try:
         
        session_data = validate_user_session(user_session)
        
        dynamoDbService = DynamoDbService()

        # 1. Fetch all agents from DynamoDB
        all_agents = await dynamoDbService.get_all_agents()

        if isinstance(all_agents, dict) and "error" in all_agents:
            return JSONResponse(status_code=500, content={"error": all_agents["error"]})

        # Filter agents using the same logic as the Assignee dropdown (accountType == "atlassian")
        filtered_agents = []
        if isinstance(all_agents, list):
            for agent in all_agents:
                # Exclude if explicitly not an Atlassian user account (excludes service accounts and apps)
                acc_type = agent.get("accountType")
                if acc_type and acc_type != "atlassian":
                    continue
                filtered_agents.append(agent)
            all_agents = filtered_agents
        
        return all_agents
    
    except Exception as e:
        logger.error(f"Error fetching agents")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

