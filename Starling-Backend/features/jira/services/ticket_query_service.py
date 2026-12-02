"""Read-side ticket queries: search, counts, and ticket detail.

Route handlers stay thin. These functions are the previous route bodies.
"""

import traceback
from typing import Optional

from fastapi import Cookie, HTTPException
from fastapi.responses import JSONResponse

from config.constants import (
    EMAIL_LIST_CUSTOM_FIELD,
    EVAL_PRODUCT_CUSTOM_FIELD,
    RESTRICTED_LABEL,
    RESTRICTED_ORG_AGENT_GROUP,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.helper import (
    _enrich_ticket_reporter_emails,
    _get_site_ids_from_entra,
    _is_gtc_user,
    _product_service,
    _resolve_account_info,
    _resolve_eval_labels_matching_eccn_search,
    _resolve_legacy_comment_emails,
    _ticket_candidate_records,
)
from features.jira.schemas import TicketSearchRequest
from features.jira.services.eval_service import (
    _enrich_eval_status_duration,
    assert_customer_eval_ticket_access,
)
from services.dynamo_db_service import DynamoDbService
from utils.jira_client import get_jira_client
from utils.logger import logger
from utils.session import get_user_session_data, validate_user_session

async def search_tickets(
    body: TicketSearchRequest,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch tickets from Jira using POST + JSON body.
    Accepts an optional nextPageToken for cursor-based pagination.
    Using POST avoids all URL-encoding issues with the opaque Jira token.
    """
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(
                status_code=503,
                content={"success": False, "message": "JIRA is not configured"},
            )

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

        project_key = settings.JIRA_PROJECT_KEY
        org_names = []

        if account_type in ("atlassian", "readonlyagent"):
            org_names = None
            logger.info(f"[ticket_query_service] [search_tickets][{user_email}] Agent access (type={account_type}): project={project_key}")
        else:
            if account_id:
                user_orgs = await jira_client.get_user_organizations(account_id)
                org_names = [org.get("name") for org in user_orgs.get("values", [])]
            logger.info(f"[ticket_query_service] [search_tickets][{user_email}] Customer access: project={project_key}, orgs={org_names}")

        logger.info(
            f"[ticket_query_service] [search_tickets][{user_email}] "
            f"get_tickets POST: user={user_email} type={account_type} "
            f"nextPageToken={'<token>' if body.nextPageToken else None} "
            f"maxResults={body.maxResults}"
        )

        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        site_ids = None
        if body.filter == "My Site Id Requests" and user_email:
            allowed_site_ids = await _get_site_ids_from_entra(user_email)
            if body.siteId:
                body_site_ids = [body.siteId] if isinstance(body.siteId, str) else body.siteId
                body_site_ids = [s for s in body_site_ids if s and s != "all"]
                if body_site_ids:
                    site_ids = [sid for sid in body_site_ids if sid in allowed_site_ids]
                else:
                    site_ids = allowed_site_ids
            else:
                site_ids = allowed_site_ids

        extra_search_clauses = None
        if body.search and _is_gtc_user(user_email):
            matching_labels = await _resolve_eval_labels_matching_eccn_search(jira_client, body.search)
            if matching_labels:
                labels_str = ", ".join(f'"{lbl}"' for lbl in matching_labels)
                extra_search_clauses = [f'{EVAL_PRODUCT_CUSTOM_FIELD} IN ({labels_str})']

        result = await jira_client.search_tickets(
            projects=project_key,
            user_email=user_email,
            account_type=account_type,
            organizations=org_names,
            status=body.status,
            priority=body.priority,
            filter=body.filter,
            search=body.search,
            assignee=body.assignee,
            organization=body.organization,
            request_type=body.requestType,
            product=body.product,
            product_l2=body.productL2,
            use_basic=True,
            next_page_token=body.nextPageToken,
            max_results=body.maxResults,
            account_id=account_id,
            exclude_restricted=exclude_restricted,
            extra_search_clauses=extra_search_clauses,
            order_by=body.orderBy,
            order_direction=body.orderDirection,
            site_ids=site_ids,
            custom_labels=body.customLabels,
        )

        if "error" in result:
            logger.error(f"[ticket_query_service] [search_tickets][{user_email}] search failed: {result['error']}")
            raise HTTPException(
                status_code=result.get("status_code", 500), detail=result["error"]
            )

        raw_tickets = result.get("tickets", [])
        if jira_client and raw_tickets:
            await _enrich_ticket_reporter_emails(
                jira_client,
                raw_tickets,
                session_email=user_email,
                session_account_id=account_id,
            )
            await _enrich_eval_status_duration(jira_client, raw_tickets, account_type)

        if _is_gtc_user(user_email):
            for t in raw_tickets:
                eccn_info = _product_service.get_eccn_for_eval_product(t.get("evalLicenseProduct"))
                if eccn_info:
                    t["eccn"] = eccn_info

        # Normalise ticket shape
        normalized_tickets = []
        for t in raw_tickets:
            ticket_labels = t.get("labels", [])
            assignee_val = t.get("assignee")
            assignee_name = (
                assignee_val.get("displayName", "Unassigned")
                if isinstance(assignee_val, dict)
                else (assignee_val or "Unassigned")
            )

            reporter_val = t.get("reporter")
            if isinstance(reporter_val, dict):
                reporter_obj = {
                    "displayName": reporter_val.get("displayName") or "Unknown",
                    "emailAddress": reporter_val.get("emailAddress"),
                    "accountId": reporter_val.get("accountId"),
                }
            elif isinstance(reporter_val, str) and reporter_val.strip():
                reporter_obj = {
                    "displayName": reporter_val.strip(),
                    "emailAddress": reporter_val.strip() if "@" in reporter_val else None,
                    "accountId": None,
                }
            else:
                reporter_obj = {
                    "displayName": "Unknown",
                    "emailAddress": None,
                    "accountId": None,
                }

            normalized_tickets.append({
                "issueKey": t.get("issueKey"),
                "summary": t.get("summary"),
                "description": t.get("description", ""),
                "status": t.get("status"),
                "priority": t.get("priority", "Medium"),
                "assignee": assignee_val if isinstance(assignee_val, dict) else {"displayName": assignee_name},
                "reporter": reporter_obj,
                "productL1": t.get("productL1", ""),
                "productL2": t.get("productL2", ""),
                "internalPriority": t.get("internalPriority", ""),
                "projectName": t.get("projectName", "Unknown"),
                "organizations": t.get("organizations", []),
                "createdDate": t.get("createdDate"),
                "updatedDate": t.get("updatedDate"),
                "closedDate": t.get("closedDate"),
                "requestType": t.get("requestType", ""),
                "requestTypeId": t.get("requestTypeId", ""),
                "supportRequestType": t.get("supportRequestType", ""),
                "caseNumber": t.get("caseNumber"),
                "labels": ticket_labels,
                "customLabels": t.get("customLabels", []),
                "siteId": t.get("siteId"),
                "daysInStatus": t.get("daysInStatus"),
                "eccn": t.get("eccn"),
            })

        total_count = result.get("total", len(normalized_tickets))

        return {
            "success": True,
            "tickets": normalized_tickets,
            "total": total_count,
            "nextPageToken": result.get("nextPageToken"),
            "isLast": result.get("isLast", True),
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_query_service] [search_tickets] Error fetching JIRA tickets: {str(e)}")
        logger.error(f"[ticket_query_service] [search_tickets] {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail="Internal server error")

async def count_search_tickets(
    body: TicketSearchRequest,
    user_session: Optional[str] = Cookie(None),
):
    """
    Fetch ONLY the total count of tickets matching a search.
    """
    print(f"====== COUNT ENDPOINT CALLED ======")
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "message": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            raise HTTPException(status_code=500, detail="JIRA client not available")

        account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

        project_key = settings.JIRA_PROJECT_KEY
        org_names = []

        if account_type in ("atlassian", "readonlyagent"):
            org_names = None
        else:
            if account_id:
                user_orgs = await jira_client.get_user_organizations(account_id)
                org_names = [org.get("name") for org in user_orgs.get("values", [])]

        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        site_ids = None
        if body.filter == "My Site Id Requests" and user_email:
            allowed_site_ids = await _get_site_ids_from_entra(user_email)
            if body.siteId:
                body_site_ids = [body.siteId] if isinstance(body.siteId, str) else body.siteId
                body_site_ids = [s for s in body_site_ids if s and s != "all"]
                if body_site_ids:
                    site_ids = [sid for sid in body_site_ids if sid in allowed_site_ids]
                else:
                    site_ids = allowed_site_ids
            else:
                site_ids = allowed_site_ids

        extra_search_clauses = None
        if body.search and _is_gtc_user(user_email):
            matching_labels = await _resolve_eval_labels_matching_eccn_search(jira_client, body.search)
            if matching_labels:
                labels_str = ", ".join(f'"{lbl}"' for lbl in matching_labels)
                extra_search_clauses = [f'{EVAL_PRODUCT_CUSTOM_FIELD} IN ({labels_str})']

        result = await jira_client.search_tickets(
            projects=project_key,
            user_email=user_email,
            account_type=account_type,
            organizations=org_names,
            status=body.status,
            priority=body.priority,
            filter=body.filter,
            search=body.search,
            assignee=body.assignee,
            organization=body.organization,
            request_type=body.requestType,
            product=body.product,
            product_l2=body.productL2,
            use_basic=True,
            account_id=account_id,
            count_only=True,
            exclude_restricted=exclude_restricted,
            site_ids=site_ids,
            custom_labels=body.customLabels,
            extra_search_clauses=extra_search_clauses,
        )

        if "error" in result:
            logger.error(f"[ticket_query_service] [count_search_tickets][{user_email}] COUNT ENDPOINT ERROR: {result}")
            raise HTTPException(status_code=result.get("status_code", 500), detail=result["error"])

        return {"success": True, "total": result.get("total", 0)}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_query_service] [count_search_tickets] Error fetching ticket search count: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")


async def fetch_dashboard_counts(user_session: Optional[str] = Cookie(None)):
    """
    Fetch counts for dashboard tiles: Unassigned, Urgent (Critical), and In Progress.
    """
    try:
        session_data = validate_user_session(user_session)
        user_email = session_data.get("email")
        
        if not user_email:
            return JSONResponse(status_code=401, content={"error": "Not authenticated"})

        if not is_jira_enabled():
            return JSONResponse(status_code=503, content={"success": False, "message": "JIRA is not configured"})

        jira_client = get_jira_client()
        if not jira_client:
            return JSONResponse(status_code=500, content={"error": "JIRA client not available"})

        # Get account type and ID
        account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

        project_key = settings.JIRA_PROJECT_KEY
        org_names = []

        if account_type in ("atlassian", "readonlyagent"):
            org_names = None
        else:
            if account_id:
                user_orgs = await jira_client.get_user_organizations(account_id)
                org_names = [org.get("name") for org in user_orgs.get("values", [])]

        user_groups = session_data.get("groups", [])
        exclude_restricted = (account_type in ("atlassian", "readonlyagent")) and (RESTRICTED_ORG_AGENT_GROUP not in user_groups)

        counts = await jira_client.get_ticket_counts(
            projects=project_key,
            user_email=user_email,
            account_type=account_type,
            organizations=org_names,
            account_id=account_id,
            exclude_restricted=exclude_restricted,
        )

        return JSONResponse(status_code=200, content={"success": True, "counts": counts})
    except Exception as e:
        logger.error(f"[ticket_query_service] [fetch_dashboard_counts] Error in get_dashboard_counts: {e}")
        return JSONResponse(status_code=500, content={"error": str(e)})


async def fetch_ticket_detail(ticket_key: str, user_session: Optional[str] = Cookie(None)):
    """
    Get detailed information about a specific ticket
    """
    try:
        session_data = get_user_session_data(user_session)
        if not session_data:
            raise HTTPException(status_code=401, detail="Invalid or expired session")
        user_email = session_data.get("email")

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

        account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

        # Get user's JIRA project
        project_key = settings.JIRA_PROJECT_KEY

        # Security check: ticket key must start with the user's project
        if not ticket_key.startswith(project_key + "-"):
            logger.warning(
                f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] "
                f"User {user_email} attempted to access ticket {ticket_key} "
                f"outside their project {project_key}"
            )
            # Raise 404 instead of 403 to avoid revealing existence of other tickets
            raise HTTPException(status_code=404, detail="Ticket not found")

        # Fetch ticket details
        ticket = await jira_client.get_ticket_full_details(ticket_key)

        if not ticket:
            raise HTTPException(status_code=404, detail="Ticket not found")

        # Ensure reporterEmail is populated from ticket details
        if not ticket.get("reporterEmail"):
            rep = ticket.get("reporter")
            if isinstance(rep, str) and "@" in rep:
                ticket["reporterEmail"] = rep.strip()
            elif isinstance(rep, dict) and (rep.get("emailAddress") or rep.get("email")):
                ticket["reporterEmail"] = (rep.get("emailAddress") or rep.get("email") or "").strip() or None
            elif rep_acc := ticket.get("reporterAccountId"):
                try:
                    dynamo_service = DynamoDbService()
                    agent_item = await dynamo_service.get_agent_by_account_id(rep_acc)
                    if agent_item:
                        ticket["reporterEmail"] = (agent_item.get("email") or agent_item.get("emailAddress") or "").strip() or None
                except Exception as e:
                    logger.debug(
                        f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] "
                        f"Could not resolve agent email: {e}"
                    )

        # Exclude tickets tagged with restricted_org if the user is an agent and not in the required Entra group
        ticket_labels = ticket.get("labels", [])
        if RESTRICTED_LABEL in ticket_labels and account_type in ("atlassian", "readonlyagent"):
            user_groups = session_data.get("groups", [])
            if RESTRICTED_ORG_AGENT_GROUP not in user_groups:
                logger.warning(
                    f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] "
                    f"User {user_email} attempted to access restricted ticket {ticket_key} "
                    f"without required group {RESTRICTED_ORG_AGENT_GROUP}"
                )
                raise HTTPException(status_code=404, detail="Ticket not found")

        # Org membership check for non-agent users: verify ticket belongs to one of the user's orgs.
        # Mirrors the org filtering applied to the ticket list endpoint.
        if account_type not in ("atlassian", "readonlyagent"):
            # Watcher/Reporter check: customer must be reporter or watcher
            reporter_account_id = ticket.get("reporterAccountId")
            watcher_ids = [w.get("accountId") for w in ticket.get("watchers", []) if isinstance(w, dict) and w.get("accountId")]
            
            is_reporter = (account_id and account_id == reporter_account_id)
            is_watcher = (account_id and account_id in watcher_ids)
            
            # Site ID check
            is_site_id_match = False
            ticket_site_id_str = ticket.get("siteId")
            if ticket_site_id_str:
                ticket_sids = [s.strip().lower() for s in ticket_site_id_str.split(",") if s.strip()]
                user_sids = await _get_site_ids_from_entra(user_email)
                if any(sid in user_sids for sid in ticket_sids):
                    is_site_id_match = True
            
            if not (is_reporter or is_watcher or is_site_id_match):
                logger.warning(
                    f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] "
                    f"User {user_email} (customer) attempted to access ticket {ticket_key} "
                    f"but is neither the reporter ({reporter_account_id}), a watcher ({watcher_ids}), nor matches Site ID"
                )
                raise HTTPException(status_code=404, detail="Ticket not found")

            if account_id:
                user_orgs_resp = await jira_client.get_user_organizations(account_id)
                allowed_org_names = set(org.get("name") for org in user_orgs_resp.get("values", []))
            else:
                allowed_org_names = set()

            ticket_orgs = set(
                org.get("name") for org in ticket.get("organizations", [])
                if isinstance(org, dict) and org.get("name")
            )
            if ticket_orgs and allowed_org_names and not ticket_orgs.intersection(allowed_org_names):
                logger.warning(
                    f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] "
                    f"User {user_email} attempted to access ticket {ticket_key} "
                    f"(orgs: {ticket_orgs}) outside their allowed orgs {allowed_org_names}"
                )
                raise HTTPException(status_code=404, detail="Ticket not found")

            # Eval ticket check: only the reporter may access eval tickets
            assert_customer_eval_ticket_access(
                ticket=ticket,
                ticket_key=ticket_key,
                account_id=account_id,
                user_email=user_email,
            )

        # Backfill authorEmail on legacy (pre-STARLINGEX-422) comments. Runs before the
        # internal-comment filter below so hidden comments are still dropped whole.
        ticket_comments = ticket.get("comments")
        if isinstance(ticket_comments, list) and ticket_comments:
            await _resolve_legacy_comment_emails(
                ticket_key,
                ticket_comments,
                _ticket_candidate_records(ticket),
                [o.get("id") for o in ticket.get("organizations", []) if isinstance(o, dict) and o.get("id")],
                jira_client,
            )

        # FILTER COMMENTS & ATTACHMENTS: Customers should not see internal comments or their attachments
        try:
            if account_type not in ("atlassian", "readonlyagent"):
                raw_comments = ticket.get("comments", [])
                
                # Identify media/attachments referenced in internal vs public comments
                internal_media_ids = set()
                public_media_ids = set()
                
                def extract_media_ids(node, target_set):
                    if isinstance(node, dict):
                        if node.get("type") == "media" and "attrs" in node:
                            media_id = node["attrs"].get("id")
                            if media_id:
                                target_set.add(str(media_id))
                        for key, value in node.items():
                            extract_media_ids(value, target_set)
                    elif isinstance(node, list):
                        for item in node:
                            extract_media_ids(item, target_set)

                for c in raw_comments:
                    if c.get("isInternal"):
                        extract_media_ids(c.get("body"), internal_media_ids)
                    else:
                        extract_media_ids(c.get("body"), public_media_ids)

                # Find attachment IDs that should be hidden (referenced in internal comments but not in public ones)
                ids_to_hide = internal_media_ids - public_media_ids
                
                if ids_to_hide:
                    original_attachments = ticket.get("attachments", [])
                    filtered_attachments = [a for a in original_attachments if str(a.get("id")) not in ids_to_hide]
                    ticket["attachments"] = filtered_attachments
                    logger.info(f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] Filtered {len(original_attachments) - len(filtered_attachments)} internal attachments for customer: {user_email}")

                filtered_comments = [c for c in raw_comments if not c.get("isInternal")]
                ticket["comments"] = filtered_comments
                logger.info(f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] Filtered {len(raw_comments) - len(filtered_comments)} internal comments for customer: {user_email}")
        except Exception as filter_err:
            logger.error(f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] Error filtering comments for {ticket_key}: {filter_err}")
            if account_type not in ("atlassian", "readonlyagent"):
                ticket["comments"] = [c for c in ticket.get("comments", []) if not c.get("isInternal")] # Safety fallback

        if account_type not in ("atlassian", "readonlyagent"):
            ticket.pop(EMAIL_LIST_CUSTOM_FIELD, None)
            ticket.pop("emailList", None)
            if isinstance(ticket.get("fields"), dict):
                ticket["fields"].pop(EMAIL_LIST_CUSTOM_FIELD, None)
        else:
            # For agents, normalize emailList to a consistent array format
            email_list_value = ticket.get("emailList")
            if email_list_value and isinstance(email_list_value, str):
                # Parse comma-separated string into array
                parsed_emails = [e.strip().lower() for e in email_list_value.split(",") if e and e.strip()]
                ticket["emailList"] = parsed_emails
            # Remove duplicate from fields to avoid confusion
            if isinstance(ticket.get("fields"), dict):
                ticket["fields"].pop(EMAIL_LIST_CUSTOM_FIELD, None)

        if _is_gtc_user(user_email):
            eccn_info = _product_service.get_eccn_for_eval_product(ticket.get("evalLicenseProduct"))
            if eccn_info:
                ticket["eccn"] = eccn_info

        return {
            "success": True,
            "ticket": ticket
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_query_service] [fetch_ticket_detail][{ticket_key}] Error fetching ticket {ticket_key}: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to fetch ticket")

