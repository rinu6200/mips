"""
JIRA API Routes

Provides endpoints for:
- Getting user's JIRA project based on Entra ID groups
- Viewing tickets from user's project
- Creating tickets in user's project
"""

from config.constants import (
    INTERNAL_PRIORITY_CUSTOM_FIELD,
    PRODUCT_L1_CUSTOM_FIELD,
    SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    EVAL_LICENSE_TYPE_CUSTOM_FIELD,
    RESTRICTED_ORG_AGENT_GROUP,
    RESTRICTED_LABEL,
    BLOCKED_EXTENSIONS,
    EVAL_LICENSE_PARENT_ACCOUNT_ID,
    OCCURRED_AT_CUSTOM_FIELD,
    LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD,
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
    _filter_linked_issues_for_customer,
    _parse_field_values,
    _populate_linked_issue_custom_fields,
    reconcile_linked_issue_custom_fields,
    _sync_linked_issue_custom_fields_on_unlink,
    _enrich_ticket_reporter_emails,
    _ensure_requester_account_id,
    _get_site_ids_and_user_existence_from_entra,
    _get_site_ids_from_entra,
    _get_user_account_type_with_retry,
    _provision_readonly_agent_for_email_list,
    _comment_is_internal_from_jira,
    _is_gtc_user,
    _is_jira_comment_author,
    _normalize_and_validate_email_list,  # noqa: F401  re-export for tests
    _product_service,
    _resolve_account_info,
    _resolve_eval_labels_matching_eccn_search,
    _resolve_legacy_comment_emails,
    _ticket_candidate_records,
)
from features.jira.schemas import (
    CreateLinkedRequest,  # noqa: F401  re-export for existing route tests
    LinkExistingIssuesRequest,  # noqa: F401  re-export for existing route tests
    TicketSearchRequest,
)
from utils.logger import logger
from utils.session import get_user_session_data, validate_user_session
from utils.jira_client import (
    get_jira_client,
    get_jira_priorty_options,  # noqa: F401  re-export for existing route tests
)
from config.jira_mapping import get_jira_orgs_for_groups, get_jira_org_for_groups, is_jira_enabled
from config.settings import settings
from features.jira.routes import get_tickets
from features.jira.services.eval_service import (
    _enrich_eval_status_duration,
    assert_customer_eval_ticket_access,
)
from typing import Union, Optional, List, Dict, Any
import asyncio
from datetime import date, timedelta
from urllib.parse import quote
from services.product_repo import ProductMasterRepo
from utils.fno_client import get_fno_client, extract_part_ids_from_entitlement_orders
from utils.token_verification import get_account_ids_from_groups

router = APIRouter()




# Re-export tracking-number helper for backward-compatible imports (tests).
from features.jira.helpers.helper import _normalize_tracking_number  # noqa: F401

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
    from features.jira.services.training_service import get_online_bu_approval_users
    user_email = (session_data.get("email") or "").strip().lower()
    account_type = str(session_data.get("accountType") or "").strip().lower()
    bu_approvers = get_online_bu_approval_users()
    if user_email and user_email in bu_approvers and not account_type and is_jira_enabled():
        jira_client = get_jira_client()
        if jira_client:
            account_type, _ = await _resolve_account_info(session_data, jira_client, user_email)
    can_approve_online_training = bool(
        account_type == "atlassian" and user_email and user_email in bu_approvers
    )
    return {
        "service_desk_id": settings.JIRA_SERVICE_DESK_ID,
        "support_request_type_id": settings.JIRA_SUPPORT_REQUEST_TYPE_ID,
        "access_request_type_id": settings.JIRA_ACCESS_REQUEST_TYPE_ID,
        "eval_request_type_id": settings.JIRA_EVAL_REQUEST_TYPE_ID,
        "training_request_type_id": settings.JIRA_TRAINING_REQUEST_TYPE_ID,
        "training_product_name": settings.TRAINING_PRODUCT_NAME,
        "can_approve_online_training": can_approve_online_training,
        "gf_eval_request_type_id": settings.JIRA_GF_EVAL_REQUEST_TYPE_ID,
        "eval_license_requester_group_id": settings.EVAL_LICENSE_REQUESTER_GROUP_ID,

        "access_request_users_group_id": settings.ACCESS_REQUEST_USERS_GROUP_ID,
        "training_video_access_group_id": settings.ACCESS_ONLINE_ASIP_DESIGNER_TRAINING_GROUP_ID,
        "custom_fields": {
            "organizations": settings.JIRA_ORGANIZATIONS_CUSTOM_FIELD,
            "product_hierarchy": settings.JIRA_PRODUCT_HIERARCHY_CUSTOM_FIELD,
            "internal_priority": settings.JIRA_INTERNAL_PRIORITY_CUSTOM_FIELD,
            "support_request_type": settings.JIRA_SUPPORT_REQUEST_TYPE_CUSTOM_FIELD,
            "eval_product": settings.JIRA_EVAL_PRODUCT_CUSTOM_FIELD,
            "training_product": settings.JIRA_TRAINING_REQUEST_PRODUCT_CUSTOM_FIELD,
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

class UpdateCommentRequest(BaseModel):
    comment: str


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

@router.get("/jira/projects")
async def get_projects(
    linkedOnly: bool = Query(False),
    user_session: Optional[str] = Cookie(None)
):
    """
    Get all projects excluding service_desk projects.
    When linkedOnly=true, filters to projects configured in DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE.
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

        logger.info(f"Fetching projects (linkedOnly={linkedOnly}) for user {user_email}")
        if linkedOnly:
            dynamo_service = DynamoDbService()
            result, allowed_keys = await asyncio.gather(
                jira_client.get_all_projects(),
                dynamo_service.get_linked_product_hierarchy_project_keys(),
            )
        else:
            result = await jira_client.get_all_projects()
            allowed_keys = None

        if not result.get("success"):
            return JSONResponse(
                status_code=500,
                content={"success": False, "message": result.get("error", "Failed to fetch projects")}
            )

        projects = result.get("data", [])

        if linkedOnly and allowed_keys is not None:
            normalized_allowed = {
                k.strip().upper()
                for k in allowed_keys
                if isinstance(k, str) and k.strip()
            }
            projects = [
                p for p in projects
                if (
                    str(p.get("name") or "").strip().upper() in normalized_allowed
                    or str(p.get("key") or "").strip().upper() in normalized_allowed
                    or str(p.get("id") or "").strip().upper() in normalized_allowed
                )
            ]

        return {
            "success": True,
            "projects": projects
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
async def get_priorities(
    project_id: str,
    issueTypeId: Optional[str] = Query(None),
    user_session: Optional[str] = Cookie(None)
):
    """
    Get allowed priorities for a specific project (and optionally a specific issue type)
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

        logger.info(
            f"Fetching priorities for project {project_id} (issueTypeId={issueTypeId}) requested by user {user_email}"
        )
        if issueTypeId:
            result = await jira_client.get_priorities(project_id, issue_type_id=issueTypeId)
        else:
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


def _is_agent(session_data: dict) -> bool:
    if not session_data:
        return False
    account_type = (session_data.get("accountType") or "").strip().lower()
    if account_type in ("atlassian", "readonlyagent"):
        return True
    return (session_data.get("email") or "").strip().lower().endswith("@mips.com")


def _categorize_fno_items(data: dict) -> dict:
    items = data.get("activatableItem", [])
    if not isinstance(items, list):
        return {"active": [], "disabled": []}
    today = date.today()
    cutoff = today - timedelta(days=30)
    today_str = today.isoformat()
    cutoff_str = cutoff.isoformat()
    active, disabled = [], []
    for item in items:
        if not isinstance(item, dict):
            continue
        data_obj = item.get("activatableItemData") if isinstance(item.get("activatableItemData"), dict) else {}
        exp = data_obj.get("expirationDate") or item.get("expirationDate")
        if not exp:
            active.append(item)
        else:
            exp_str = str(exp).split("T")[0].strip()
            if exp_str >= today_str:
                active.append(item)
            elif exp_str >= cutoff_str:
                disabled.append(item)
    return {"active": active, "disabled": disabled}


async def _get_product_lines_for_site(site_id: str) -> dict:
    empty: dict[str, list] = {"active": [], "disabled": []}
    try:
        fno_client = get_fno_client()
        if not fno_client:
            return empty
        raw_data = await fno_client.fetch_entitlement_orders(site_id)
        categorized = _categorize_fno_items(raw_data)
        master_repo = ProductMasterRepo()
        result: dict[str, list] = {"active": [], "disabled": []}
        for bucket in ("active", "disabled"):
            bucket_data = {**raw_data, "activatableItem": categorized[bucket]}
            part_ids = extract_part_ids_from_entitlement_orders(bucket_data)
            if not part_ids:
                continue
            keys = [{"ProductId": pid} for pid in part_ids]
            products = master_repo.batch_get_items(keys)
            result[bucket] = [p.get("Support_Product L1") for p in products if p and p.get("Support_Product L1")]
        return result
    except Exception as err:
        logger.warning(f"[product-hierarchy] Failed to fetch product lines for site {site_id}: {err}")
        return empty


@router.get("/jira/requesttype/{request_type_id}/field/product-hierarchy/options")
async def get_product_hierarchy_options(
    request_type_id: str,
    user_session: Optional[str] = Cookie(None)
):
    """
    Fetch Jira Service Desk request field metadata for Product Hierarchy.
    Users see only their FNO-entitled L1 options; recently expired entitlements (≤30 days)
    are returned with disabled=True. Users with no resolved site IDs see only always-included labels.
    """
    session_data = validate_user_session(user_session)

    # Build full Jira L1 option list
    try:
        service_desk_id = settings.JIRA_SERVICE_DESK_ID or "100"
        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        fields_resp = await jira_client.get_service_desk_request_type_fields(service_desk_id, request_type_id)
        if "error" in fields_resp:
            return JSONResponse(status_code=500, content={"error": fields_resp["error"]})

        fields = fields_resp.get("requestTypeFields", [])
        target_field = next((f for f in fields if f.get("fieldId") == PRODUCT_L1_CUSTOM_FIELD), None)
        if not target_field:
            return []

        valid_values = target_field.get("validValues", [])
        transformed = []
        for val in valid_values:
            children = []
            if val.get("children"):
                children = [
                    {"value": str(child.get("value") or child.get("id")), "label": child.get("label") or child.get("name")}
                    for child in val.get("children", [])
                ]
                children.sort(key=lambda x: (x.get("label") or "").lower())
            transformed.append({
                "value": str(val.get("value") or val.get("id")),
                "label": val.get("label") or val.get("name"),
                "children": children,
            })
        transformed.sort(key=lambda x: (x.get("label") or "").lower())
    except Exception as e:
        logger.error(f"[product-hierarchy] Error fetching Jira options: {str(e)}")
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

    # # Agents get the full unfiltered list
    # if _is_agent(session_data):
    #     logger.info(f"[product-hierarchy] Agent {session_data.get('email')} — returning all {len(transformed)} L1 options")
    #     return transformed

    # Fetch FNO entitlements per site in parallel
    try:
        site_ids = await get_account_ids_from_groups(session_data)
    except Exception as err:
        logger.warning(f"[product-hierarchy] Could not fetch site IDs for {session_data.get('email')}: {err}")
        site_ids = []

    always_included = {"atlas portal", "mips atlas explorer", "mips ip"}

    if not site_ids:
        return [opt for opt in transformed if (opt.get("label") or "").strip().lower() in always_included]

    try:
        results = await asyncio.gather(
            *[_get_product_lines_for_site(sid) for sid in site_ids],
            return_exceptions=True,
        )
        active_lines: set = set()
        disabled_lines: set = set()
        for r in results:
            if isinstance(r, dict):
                for pl in r.get("active", []):
                    if pl:
                        active_lines.add(pl.strip().lower())
                for pl in r.get("disabled", []):
                    if pl:
                        disabled_lines.add(pl.strip().lower())
        disabled_lines -= active_lines
    except Exception as err:
        logger.error(f"[product-hierarchy] Parallel site fetch failed: {err}\n{traceback.format_exc()}")
        return [opt for opt in transformed if (opt.get("label") or "").strip().lower() in always_included]

    if not active_lines and not disabled_lines:
        return [opt for opt in transformed if (opt.get("label") or "").strip().lower() in always_included]

    filtered = []
    for opt in transformed:
        label_lower = (opt.get("label") or "").strip().lower()
        if label_lower in always_included:
            filtered.append(opt)
        elif label_lower in active_lines:
            filtered.append(opt)
        elif label_lower in disabled_lines:
            filtered.append({**opt, "disabled": True})

    logger.info(
        f"[product-hierarchy] User {session_data.get('email')}: "
        f"{len(filtered)}/{len(transformed)} L1 options after entitlement filter "
        f"(active={len(active_lines)}, disabled={len(disabled_lines)})"
    )
    return filtered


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

