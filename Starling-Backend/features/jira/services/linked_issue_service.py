"""Linked issue list, create, link, unlink, and field reconcile logic."""
import asyncio
import json
import traceback
from typing import Any, Dict, Optional

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

from config.constants import (
    LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD,
    OCCURRED_AT_CUSTOM_FIELD,
    RESTRICTED_ORG_AGENT_GROUP,
)
from config.settings import settings
from features.jira.helpers.helper import (
    _filter_linked_issues_for_customer,
    _get_site_ids_from_entra,
    _populate_linked_issue_custom_fields,
    _resolve_account_info,
    _sync_linked_issue_custom_fields_on_unlink,
    reconcile_linked_issue_custom_fields,
)
from features.jira.schemas import CreateLinkedRequest, LinkExistingIssuesRequest
from services.dynamo_db_service import DynamoDbService
from utils.jira_client import is_portal_or_un_ticket, is_portal_support_request
from utils.logger import logger


async def get_all_linked_requests(
    ticket_key: Optional[str],
    site_id: Optional[str],
    filter: Optional[str],
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Get all linked issues for the current user context."""
    try:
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
        logger.error(f"[linked_issue_service] [get_all_linked_requests][{ticket_key}] Error getting all linked requests: {str(e)}")
        logger.error(f"[linked_issue_service] [get_all_linked_requests][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def get_linked_requests(ticket_key: str, session_data: Dict[str, Any], jira_client: Any):
    """Get all linked issues for a given ticket key."""
    try:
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
        logger.error(f"[linked_issue_service] [get_linked_requests][{ticket_key}] Error getting linked requests: {str(e)}")
        logger.error(f"[linked_issue_service] [get_linked_requests][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def create_linked_request(
    ticket_key: str,
    request_data: CreateLinkedRequest,
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Create a new issue and link it to an existing ticket."""
    try:
        account_type, _ = await _resolve_account_info(session_data, jira_client)
        if account_type == "readonlyagent":
            return JSONResponse(status_code=403, content={"success": False, "error": "Read-only agents cannot create linked requests"})

        priority_val = (request_data.priorityId or "").strip()
        occurred_val = (request_data.occurredAt or "").strip()

        missing_fields = []
        checks = []
        check_names = []

        if not priority_val:
            check_names.append("Priority")
            checks.append(
                jira_client.get_priorities(
                    request_data.projectId,
                    issue_type_id=request_data.issueTypeId,
                )
            )

        if not occurred_val and OCCURRED_AT_CUSTOM_FIELD:
            check_names.append("Occurred At")
            checks.append(
                jira_client.get_custom_field_options(
                    OCCURRED_AT_CUSTOM_FIELD,
                    project_id=request_data.projectId,
                    issue_type_id=request_data.issueTypeId,
                )
            )

        if checks:
            results = await asyncio.gather(*checks, return_exceptions=True)
            for field_name, res in zip(check_names, results):
                if isinstance(res, Exception):
                    logger.warning(
                        f"[linked_issue_service] [create_linked_request][{ticket_key}] "
                        f"Failed to check {field_name} availability for project={request_data.projectId}, issueType={request_data.issueTypeId}: {res}"
                    )
                    continue
                if not isinstance(res, dict) or not res.get("success"):
                    logger.warning(
                        f"[linked_issue_service] [create_linked_request][{ticket_key}] "
                        f"Unsuccessful {field_name} availability check for project={request_data.projectId}, issueType={request_data.issueTypeId}: {res}"
                    )
                    continue
                items = res.get("data") if field_name == "Priority" else res.get("options")
                if items:
                    missing_fields.append(field_name)

        if missing_fields:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": f"Missing required fields: {', '.join(missing_fields)}"}
            )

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
                    logger.warning(f"[linked_issue_service] [create_linked_request][{ticket_key}] Failed to lookup Jira account ID for {user_email}: {e}")

        # 1. Create the new issue
        issue_payload = {
            "fields": {
                "project": {"id": request_data.projectId},
                "issuetype": {"id": request_data.issueTypeId},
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

        if priority_val:
            issue_payload["fields"]["priority"] = (
                {"id": priority_val} if priority_val.isdigit() else {"name": priority_val}
            )

        if account_id:
            issue_payload["fields"]["reporter"] = {"id": account_id}
            logger.info(f"[linked_issue_service] [create_linked_request][{ticket_key}] Setting reporter on linked issue to accountId: {account_id}")

        # Some Jira instances accept "name" instead of "id" for project/issuetype/priority if passed as strings instead of digits
        # but the frontend usually passes IDs from the new endpoints.
        # Fallback handling just in case:
        if not request_data.projectId.isdigit():
            issue_payload["fields"]["project"] = {"key": request_data.projectId}

        if occurred_val and OCCURRED_AT_CUSTOM_FIELD:
            issue_payload["fields"][OCCURRED_AT_CUSTOM_FIELD] = (
                {"id": occurred_val} if occurred_val.isdigit() else {"value": occurred_val}
            )

        # Check project allowlist and Product Hierarchy in DynamoDB
        dynamo_service = DynamoDbService()
        candidates = []
        if request_data.projectName and request_data.projectName.strip():
            candidates.append(request_data.projectName.strip())
        if request_data.projectKey and request_data.projectKey.strip():
            candidates.append(request_data.projectKey.strip())
        if request_data.projectId and not request_data.projectId.isdigit():
            candidates.append(request_data.projectId.strip())

        resolved_jira_project = None
        try:
            all_projs_res = await jira_client.get_all_projects()
            if isinstance(all_projs_res, dict) and all_projs_res.get("success"):
                for p in all_projs_res.get("data", []):
                    pid_match = str(p.get("id") or "") == str(request_data.projectId)
                    pkey_match = str(p.get("key") or "").upper() == str(request_data.projectId).upper()
                    pname_match = str(p.get("name") or "").upper() == str(request_data.projectId).upper()
                    if pid_match or pkey_match or pname_match:
                        resolved_jira_project = p
                        if p.get("name") and p["name"] not in candidates:
                            candidates.append(p["name"])
                        if p.get("key") and p["key"] not in candidates:
                            candidates.append(p["key"])
                        break
        except Exception as e:
            logger.warning(f"[linked_issue_service] [create_linked_request][{ticket_key}] Failed to lookup project in Jira for {request_data.projectId}: {e}")

        # Enforce project allowlist from DYNAMODB_JIRA_LINKED_PRODUCT_HIERARCHY_TABLE before creating issue
        try:
            allowed_keys = await dynamo_service.get_linked_product_hierarchy_project_keys()
        except Exception as e:
            logger.error(
                f"[linked_issue_service] [create_linked_request][{ticket_key}] "
                f"Failed to load allowed linked projects from DynamoDB: {e}"
            )
            return JSONResponse(
                status_code=500,
                content={"success": False, "error": "Failed to verify allowed projects for linked requests"}
            )

        normalized_allowed = {
            k.strip().upper()
            for k in allowed_keys
            if isinstance(k, str) and k.strip()
        }

        if resolved_jira_project is not None:
            project_identifiers = {
                str(resolved_jira_project.get("id") or "").strip().upper(),
                str(resolved_jira_project.get("key") or "").strip().upper(),
                str(resolved_jira_project.get("name") or "").strip().upper(),
            }
        else:
            project_identifiers = {str(request_data.projectId or "").strip().upper()}

        project_identifiers.discard("")
        if not (project_identifiers & normalized_allowed):
            return JSONResponse(
                status_code=403,
                content={
                    "success": False,
                    "error": f"Project '{request_data.projectId}' is not allowed for creating linked requests"
                }
            )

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
                logger.error(f"[linked_issue_service] [create_linked_request][{ticket_key}] JIRA_LINKED_ISSUE_PRODUCT_HIERARCHY_CUSTOM_FIELD is not configured in settings")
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
            logger.info(f"[linked_issue_service] [create_linked_request][{ticket_key}] Product Hierarchy payload for {matched_dynamo_project} on {custom_field_key}: {issue_payload['fields'][custom_field_key]}")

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
        logger.error(f"[linked_issue_service] [create_linked_request][{ticket_key}] Error creating linked request: {str(e)}")
        logger.error(f"[linked_issue_service] [create_linked_request][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def search_linkable_issues(
    ticket_key: str,
    query: Optional[str],
    project: Optional[str],
    organization: Optional[str],
    limit: Optional[int],
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Search for Jira issues that can be linked to the current ticket."""
    try:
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
                logger.warning(f"[linked_issue_service] [search_linkable_issues][{ticket_key}] Could not resolve parent ticket {clean_ticket_key} organization: {ex}")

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
        logger.error(f"[linked_issue_service] [search_linkable_issues][{ticket_key}] Error searching linkable issues for {ticket_key}: {str(e)}")
        logger.error(f"[linked_issue_service] [search_linkable_issues][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def link_existing_issues(
    ticket_key: str,
    request_data: LinkExistingIssuesRequest,
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Link one or multiple existing Jira issues to the given ticket key."""
    try:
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
                logger.warning(f"[linked_issue_service] [link_existing_issues][{ticket_key}] Could not fetch parent ticket {clean_ticket_key} for organization: {ex}")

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
                    logger.warning(f"[linked_issue_service] [link_existing_issues][{ticket_key}] Could not fetch target ticket {clean_key} for organization validation: {ex}")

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
                        "error": f"Cannot link {clean_key}: only tickets of type Support Request can be linked (Eval, Access, GF Eval, and Training tickets cannot be linked)."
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
                            f"[linked_issue_service] [link_existing_issues][{ticket_key}] Linked {clean_key} to {clean_ticket_key}, but failed to update custom fields: {err_detail}"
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
        logger.error(f"[linked_issue_service] [link_existing_issues][{ticket_key}] Error linking existing issues to {ticket_key}: {str(e)}")
        logger.error(f"[linked_issue_service] [link_existing_issues][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def unlink_request(
    ticket_key: str,
    target_key: str,
    session_data: Dict[str, Any],
    jira_client: Any,
):
    """Unlink a linked request from a ticket."""
    try:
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
        logger.error(f"[linked_issue_service] [unlink_request][{ticket_key}] Error unlinking {target_key} from {ticket_key}: {str(e)}")
        logger.error(f"[linked_issue_service] [unlink_request][{ticket_key}] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def jira_webhook(request: Request, jira_client: Any):
    """Reconcile Customer Logo and Support Case fields from a Jira link webhook."""
    try:
        body_bytes = await request.body()
        if not body_bytes:
            return {"success": True, "message": "Empty webhook payload"}

        try:
            payload = json.loads(body_bytes)
        except Exception:
            return JSONResponse(status_code=400, content={"success": False, "error": "Invalid JSON body"})

        logger.info(f"[linked_issue_service] [jira_webhook] Received Jira webhook event: {payload.get('webhookEvent', 'custom')}")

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
                        logger.warning(f"[linked_issue_service] [jira_webhook][{issue_id}] Could not resolve issue ID {issue_id}: {ex}")

        # Filter to only R&D Jira issues (not portal / UN tickets)
        rd_issues = [k for k in issues_to_reconcile if not is_portal_or_un_ticket(k)]

        logger.info(f"[linked_issue_service] [jira_webhook] R&D issues to reconcile from webhook: {rd_issues}")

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
        logger.error(f"[linked_issue_service] [jira_webhook] Error handling Jira webhook: {e}")
        logger.error(f"[linked_issue_service] [jira_webhook] {traceback.format_exc()}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})


async def reconcile_issue_fields(issue_key: str, jira_client: Any):
    """Manually reconcile Customer Logo and Support Case custom fields on an R&D Jira issue."""
    try:
        result = await reconcile_linked_issue_custom_fields(jira_client, issue_key)
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[linked_issue_service] [reconcile_issue_fields][{issue_key}] Error reconciling issue fields for {issue_key}: {e}")
        return JSONResponse(status_code=500, content={"success": False, "error": str(e)})
