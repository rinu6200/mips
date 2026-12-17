import asyncio
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from fastapi.responses import JSONResponse

from config.constants import (
    CUSTOM_LABELS_CUSTOM_FIELD,
    RESTRICTED_LABEL,
    RESTRICTED_ORG_AGENT_GROUP,
    SITEID_CUSTOM_FIELD,
)
from config.jira_mapping import is_jira_enabled
from config.settings import settings
from features.jira.helpers.helper import (
    _get_site_ids_from_entra,
    _is_ticket_requestor,
    _normalize_and_validate_custom_labels,
    _parse_custom_labels_field,
    _resolve_account_info,
)
from features.jira.schemas import UpdateTicketLabelsRequest
from services.ticket_labels_repo import TicketLabelsSyncError, get_ticket_labels_repo
from services.activity_logger import ActivityLogger
from utils.jira_client import get_jira_client
from utils.logger import logger

activity_logger = ActivityLogger()


def _is_support_request_ticket(ticket: Dict[str, Any]) -> bool:
    """
    Verify whether a Jira ticket is a Support Request.
    Labels feature is only applicable to Support Requests.
    """
    support_req_type_id = str(settings.JIRA_SUPPORT_REQUEST_TYPE_ID or "").strip()
    ticket_req_type_id = str(ticket.get("requestTypeId") or "").strip()

    if support_req_type_id and ticket_req_type_id and ticket_req_type_id == support_req_type_id:
        return True

    # Check explicit non-support request type IDs first
    non_support_ids = {
        str(settings.JIRA_EVAL_REQUEST_TYPE_ID or "").strip(),
        str(settings.JIRA_GF_EVAL_REQUEST_TYPE_ID or "").strip(),
        str(settings.JIRA_ACCESS_REQUEST_TYPE_ID or "").strip(),
        str(getattr(settings, "JIRA_TRAINING_REQUEST_TYPE_ID", None) or "").strip(),
    } - {""}
    if ticket_req_type_id and ticket_req_type_id in non_support_ids:
        return False

    req_type_name = str(ticket.get("requestType") or "").strip().lower()
    if req_type_name in ("support request", "submit a request or incident", "issue", "request"):
        return True

    return False



async def _verify_ticket_view_and_edit_permission(
    *,
    jira_client: Any,
    ticket_key: str,
    session_data: Dict[str, Any],
    require_edit: bool = False,
) -> tuple[Dict[str, Any], str, Optional[str]]:
    """
    Fetch ticket and enforce security & permission checks:
    1. Ticket must start with settings.JIRA_PROJECT_KEY.
    2. Restricted org check for agents.
    3. View permission check for customers (Reporter, Watcher, or Site ID match + Org membership).
    4. If require_edit=True:
       - Ticket must be a Support Request.
       - User must be a full-access agent ('atlassian') or the ticket reporter ('customer').
         Read-only agents ('readonlyagent') and non-reporter customers are denied.
    """
    user_email = (session_data.get("email") or "").strip()
    project_key = settings.JIRA_PROJECT_KEY or "UN"

    clean_key = (ticket_key or "").strip().upper()
    if not clean_key.startswith(f"{project_key.upper()}-"):
        logger.warning(
            f"[ticket_label_service] [_verify_ticket_view_and_edit_permission][{clean_key}] "
            f"user={user_email} attempted access outside project {project_key}"
        )
        raise HTTPException(status_code=404, detail="Ticket not found")

    account_type, account_id = await _resolve_account_info(session_data, jira_client, user_email)

    if require_edit and account_type == "readonlyagent":
        raise HTTPException(status_code=403, detail="Read-only agents cannot modify ticket labels")

    ticket = await jira_client.get_ticket_full_details(clean_key)
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    # Restricted org check for internal agents
    ticket_native_labels = ticket.get("labels", []) or []
    if RESTRICTED_LABEL in ticket_native_labels and account_type in ("atlassian", "readonlyagent"):
        user_groups = session_data.get("groups", []) or []
        if RESTRICTED_ORG_AGENT_GROUP not in user_groups:
            logger.warning(
                f"[ticket_label_service] [_verify_ticket_view_and_edit_permission][{clean_key}] "
                f"user={user_email} attempted access to restricted ticket without group"
            )
            raise HTTPException(status_code=404, detail="Ticket not found")

    # Customer view access check
    if account_type not in ("atlassian", "readonlyagent"):
        reporter_account_id = ticket.get("reporterAccountId")
        watcher_ids = [
            w.get("accountId")
            for w in (ticket.get("watchers") or [])
            if isinstance(w, dict) and w.get("accountId")
        ]
        is_reporter = bool(
            (account_id and account_id == reporter_account_id)
            or _is_ticket_requestor(session_data, ticket)
        )
        is_watcher = bool(account_id and account_id in watcher_ids)

        is_site_id_match = False
        ticket_site_id_str = str(ticket.get("siteId") or "").strip()
        if ticket_site_id_str.lower() in ("none", "null"):
            ticket_site_id_str = ""
        if not ticket_site_id_str and ticket.get("reporterEmail"):
            rep_sids = await _get_site_ids_from_entra(ticket["reporterEmail"])
            if rep_sids:
                ticket_site_id_str = ", ".join(rep_sids)
        if ticket_site_id_str and user_email:
            ticket_sids = [s.strip().lower() for s in str(ticket_site_id_str).split(",") if s.strip()]
            user_sids = await _get_site_ids_from_entra(user_email)
            if any(sid in user_sids for sid in ticket_sids):
                is_site_id_match = True

        if not (is_reporter or is_watcher or is_site_id_match):
            raise HTTPException(status_code=404, detail="Ticket not found")

        if account_id:
            user_orgs_resp = await jira_client.get_user_organizations(account_id)
            allowed_org_names = {
                org.get("name")
                for org in (user_orgs_resp.get("values") or [])
                if isinstance(org, dict) and org.get("name")
            }
        else:
            allowed_org_names = set()

        ticket_orgs = {
            org.get("name")
            for org in (ticket.get("organizations") or [])
            if isinstance(org, dict) and org.get("name")
        }
        if ticket_orgs and allowed_org_names and not ticket_orgs.intersection(allowed_org_names):
            raise HTTPException(status_code=404, detail="Ticket not found")

    if require_edit:
        if not _is_support_request_ticket(ticket):
            raise HTTPException(
                status_code=400,
                detail="Labels can only be attached to Support Requests",
            )

        if account_type == "atlassian":
            # Full-access agents can modify labels
            pass
        elif account_type == "readonlyagent":
            logger.warning(
                f"[ticket_label_service] [_verify_ticket_view_and_edit_permission][{clean_key}] "
                f"user={user_email} denied label edit (read-only agent)"
            )
            raise HTTPException(
                status_code=403,
                detail="Read-only agents cannot modify ticket labels",
            )
        elif account_type == "customer":
            is_reporter = bool(
                (account_id and account_id == ticket.get("reporterAccountId"))
                or _is_ticket_requestor(session_data, ticket)
            )
            if not is_reporter:
                logger.warning(
                    f"[ticket_label_service] [_verify_ticket_view_and_edit_permission][{clean_key}] "
                    f"customer user={user_email} denied label edit (not ticket reporter)"
                )
                raise HTTPException(
                    status_code=403,
                    detail="Only the ticket reporter can modify labels",
                )
        else:
            logger.warning(
                f"[ticket_label_service] [_verify_ticket_view_and_edit_permission][{clean_key}] "
                f"user={user_email} denied label edit (account_type={account_type})"
            )
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to modify ticket labels",
            )

    return ticket, account_type, account_id


async def fetch_available_labels(
    session_data: Dict[str, Any],
    ticket_key: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Fetch the list of existing labels that the logged-in user is allowed to see.
    - Customers only see labels attached to tickets belonging to the SiteIDs the user is a part of.
    - Agents viewing/editing a specific ticket see labels for that ticket's SiteIDs (or all labels if ticket has no SiteID or when querying global filters).
    """
    try:
        user_email = (session_data.get("email") or "").strip()
        jira_client = get_jira_client()
        account_type, _ = await _resolve_account_info(session_data, jira_client, user_email)

        repo = get_ticket_labels_repo()

        if account_type not in ("atlassian", "readonlyagent"):
            # Customer: strictly scoped to the SiteIDs assigned to the logged-in user
            user_site_ids = await _get_site_ids_from_entra(user_email) if user_email else []
            if not user_site_ids:
                return {"success": True, "labels": [], "site_ids": []}

            labels = await asyncio.to_thread(repo.get_labels_by_site_ids, user_site_ids)
            return {"success": True, "labels": labels, "site_ids": user_site_ids}

        # Internal agent / readonlyagent:
        # If a ticket_key is provided, scope suggestions to that ticket's SiteIDs if available
        if ticket_key and ticket_key.strip() and jira_client:
            try:
                ticket, _, _ = await _verify_ticket_view_and_edit_permission(
                    jira_client=jira_client,
                    ticket_key=ticket_key,
                    session_data=session_data,
                    require_edit=False,
                )
                if not _is_support_request_ticket(ticket):
                    return {"success": True, "labels": [], "site_ids": []}
                ticket_site_str = str(ticket.get("siteId") or "").strip()
                if ticket_site_str.lower() in ("none", "null"):
                    ticket_site_str = ""
                ticket_site_ids = [s.strip().lower() for s in ticket_site_str.split(",") if s.strip()]

                # 1. Fallback to reporter's Entra Site IDs if ticket has no siteId in Jira
                if not ticket_site_ids:
                    rep_email = (ticket.get("reporterEmail") or "").strip()
                    if not rep_email:
                        rep_acc = ticket.get("reporterAccountId")
                        if rep_acc and jira_client:
                            try:
                                acc_info = await jira_client.get_user_account_info(rep_acc)
                                if not acc_info or not (acc_info.get("emailAddress") or acc_info.get("email")):
                                    acc_info = await jira_client.get_user_account_type(rep_acc)
                                if isinstance(acc_info, dict):
                                    rep_email = (acc_info.get("emailAddress") or acc_info.get("email") or "").strip()
                            except Exception as rep_err:
                                logger.debug(f"[ticket_label_service] Could not resolve reporter email: {rep_err}")
                    if rep_email:
                        ticket_site_ids = await _get_site_ids_from_entra(rep_email)

                # 2. Fallback to site_ids already associated with this ticket in DynamoDB
                if not ticket_site_ids:
                    existing_items = await asyncio.to_thread(repo.get_ticket_label_items, ticket_key.strip().upper())
                    for it in existing_items:
                        it_sids = it.get("site_ids")
                        if isinstance(it_sids, list):
                            ticket_site_ids.extend(str(s).strip().lower() for s in it_sids if s)
                        elif it.get("site_id") and it.get("site_id") != "unassigned":
                            ticket_site_ids.append(str(it.get("site_id")).strip().lower())
                    ticket_site_ids = sorted(list(set(ticket_site_ids)))

                if ticket_site_ids:
                    labels = await asyncio.to_thread(repo.get_labels_by_site_ids, ticket_site_ids)
                    return {"success": True, "labels": labels, "site_ids": ticket_site_ids}

                # Ticket has no site_id, reporter has no Entra Site IDs, and DynamoDB has no Site IDs:
                # Do not display all global labels; available labels remain empty.
                return {"success": True, "labels": [], "site_ids": []}
            except HTTPException:
                raise
            except Exception as ex:
                logger.warning(
                    f"[ticket_label_service] [fetch_available_labels][{ticket_key}] "
                    f"error fetching ticket-scoped labels: {ex}"
                )
                return {"success": True, "labels": [], "site_ids": []}

        # Global list query (when no ticket_key is provided, e.g. for filter dropdowns)
        all_labels = await asyncio.to_thread(repo.get_all_labels)
        return {"success": True, "labels": all_labels}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"[ticket_label_service] [fetch_available_labels] ✗ {e}", exc_info=True)
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Failed to fetch available labels"},
        )


async def fetch_ticket_custom_labels(
    ticket_key: str,
    session_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Fetch custom labels attached to a specific ticket after verifying ticket view permissions.
    """
    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    ticket, _, _ = await _verify_ticket_view_and_edit_permission(
        jira_client=jira_client,
        ticket_key=ticket_key,
        session_data=session_data,
        require_edit=False,
    )

    clean_key = (ticket.get("key") or ticket_key).strip().upper()
    if not _is_support_request_ticket(ticket):
        return {
            "success": True,
            "ticket_id": clean_key,
            "labels": [],
        }

    jira_custom_labels = ticket.get("customLabels")
    if isinstance(jira_custom_labels, list):
        labels = jira_custom_labels
    else:
        repo = get_ticket_labels_repo()
        labels = await asyncio.to_thread(repo.get_ticket_labels, clean_key)

    return {
        "success": True,
        "ticket_id": clean_key,
        "labels": labels,
    }


async def update_ticket_custom_labels(
    ticket_key: str,
    request: UpdateTicketLabelsRequest,
    session_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Attach existing labels, create new labels, or remove labels on a Support Request.
    1. Enforces permissions (Requester, Assignee, or Full-Access Agent) and Support Request check.
    2. Updates Jira custom field `customfield_10760` (comma-separated string).
    3. Syncs label records in DynamoDB (`starling-ticket-labels`).
    4. Logs activity to ActivityLogger.
    """
    if not is_jira_enabled():
        return JSONResponse(status_code=503, content={"success": False, "error": "JIRA is not configured"})

    jira_client = get_jira_client()
    if not jira_client:
        raise HTTPException(status_code=500, detail="JIRA client not available")

    try:
        validated_labels = _normalize_and_validate_custom_labels(request.labels)
    except ValueError as val_err:
        raise HTTPException(
            status_code=400,
            detail=str(val_err),
        )

    ticket, account_type, _ = await _verify_ticket_view_and_edit_permission(
        jira_client=jira_client,
        ticket_key=ticket_key,
        session_data=session_data,
        require_edit=True,
    )

    clean_key = (ticket.get("key") or ticket_key).strip().upper()
    user_email = (session_data.get("email") or "").strip().lower()
    repo = get_ticket_labels_repo()

    # Previous labels for activity log comparison
    old_labels = ticket.get("customLabels")
    if not isinstance(old_labels, list):
        old_labels = _parse_custom_labels_field(old_labels)

    # 1. Resolve Organization and SiteId for DynamoDB persistence & Jira sync
    orgs = ticket.get("organizations") or []
    organization_name = "—"
    if isinstance(orgs, list) and orgs:
        first_org = orgs[0]
        organization_name = (
            first_org.get("name", "—") if isinstance(first_org, dict) else str(first_org)
        )

    site_id_str = str(ticket.get("siteId") or "").strip()
    if site_id_str.lower() in ("none", "null"):
        site_id_str = ""

    if not site_id_str:
        reporter_email = (ticket.get("reporterEmail") or "").strip()
        if not reporter_email:
            rep_acc = ticket.get("reporterAccountId")
            if rep_acc and jira_client:
                try:
                    acc_info = await jira_client.get_user_account_info(rep_acc)
                    if not acc_info or not (acc_info.get("emailAddress") or acc_info.get("email")):
                        acc_info = await jira_client.get_user_account_type(rep_acc)
                    if isinstance(acc_info, dict):
                        reporter_email = (acc_info.get("emailAddress") or acc_info.get("email") or "").strip()
                except Exception as rep_err:
                    logger.debug(f"[ticket_label_service] Could not resolve reporter email: {rep_err}")

        target_lookup_email = reporter_email
        # Only fall back to session user_email if session user is a customer (agents do not have customer Site IDs)
        if not target_lookup_email and account_type not in ("atlassian", "readonlyagent"):
            target_lookup_email = user_email

        if target_lookup_email:
            resolved_sids = await _get_site_ids_from_entra(target_lookup_email)
            if resolved_sids:
                site_id_str = ", ".join(resolved_sids)

    # 1b. Fallback to site_id previously stored for this ticket in DynamoDB
    if not site_id_str:
        existing_items = await asyncio.to_thread(repo.get_ticket_label_items, clean_key)
        for it in existing_items:
            it_sids = it.get("site_ids")
            if isinstance(it_sids, list) and it_sids:
                site_id_str = ", ".join(str(s) for s in it_sids if s)
                break
            elif it.get("site_id") and it.get("site_id") != "unassigned":
                site_id_str = str(it.get("site_id"))
                break

    # 2. Update Jira Custom Field (customfield_10760) as comma-separated text
    custom_field_id = CUSTOM_LABELS_CUSTOM_FIELD
    if not custom_field_id:
        logger.error(
            f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
            "JIRA_CUSTOM_LABELS_CUSTOM_FIELD is not configured on the server"
        )
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": "Jira custom labels field (JIRA_CUSTOM_LABELS_CUSTOM_FIELD) is not configured",
            },
        )

    labels_csv = ", ".join(validated_labels) if validated_labels else None

    update_res = await jira_client.update_issue(
        clean_key,
        {custom_field_id: labels_csv},
    )
    if not update_res.get("success"):
        err_detail = update_res.get("error", "Failed to update labels in Jira")
        logger.error(
            f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
            f"✗ Jira update failed: {err_detail}"
        )
        return JSONResponse(
            status_code=502,
            content={
                "success": False,
                "error": "Failed to update custom labels in Jira",
                "details": err_detail,
            },
        )

    # 3. Sync label associations in DynamoDB
    saved_labels = validated_labels
    dynamo_error: Optional[str] = None
    failed_delete_labels: List[str] = []
    try:
        saved_labels = await asyncio.to_thread(
            repo.sync_ticket_labels,
            ticket_id=clean_key,
            labels=validated_labels,
            organization=organization_name,
            site_id=site_id_str,
            created_by=user_email,
        )
    except TicketLabelsSyncError as sync_err:
        dynamo_error = str(sync_err)
        failed_delete_labels = sync_err.failed_delete_labels
        logger.error(
            f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
            f"DynamoDB sync failed deleting removed labels after Jira update: {sync_err}"
        )
        saved_labels = sync_err.synced_labels or validated_labels
    except Exception as ddb_err:
        dynamo_error = str(ddb_err)
        logger.error(
            f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
            f"DynamoDB sync failed after Jira update: {ddb_err}"
        )
        saved_labels = validated_labels

    # 4. Log ticket activity if labels changed (case-insensitive comparison to prevent false logs on casing-only changes)
    old_set = {str(lbl).strip().lower() for lbl in (old_labels or []) if str(lbl).strip()}
    new_set = {str(lbl).strip().lower() for lbl in (saved_labels or []) if str(lbl).strip()}
    if old_set != new_set:
        old_str = ", ".join(old_labels) if old_labels else "None"
        new_str = ", ".join(saved_labels) if saved_labels else "None"
        try:
            await activity_logger.log(
                ticket_id=clean_key,
                session_data=session_data,
                action="UPDATED_TICKET",
                metadata=[
                    {
                        "field": "Labels",
                        "from": old_str,
                        "to": new_str,
                        "from_lbl": old_str,
                        "to_lbl": new_str,
                        "summary": f"Labels changed from '{old_str}' to '{new_str}'",
                    }
                ],
                internal_cc_recipients=ticket.get("internalCc"),
                email_list_recipients=ticket.get("emailList"),
                skip_email=True,
            )
        except Exception as log_err:
            logger.warning(
                f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
                f"activity log warning: {log_err}"
            )

    logger.info(
        f"[ticket_label_service] [update_ticket_custom_labels][{clean_key}] "
        f"✓ updated labels={saved_labels} by={user_email}"
    )

    if dynamo_error:
        content_data: Dict[str, Any] = {
            "success": False,
            "partial_success": True,
            "ticket_id": clean_key,
            "labels": saved_labels,
            "error": f"Labels were updated in Jira, but failed to synchronize with DynamoDB: {dynamo_error}",
        }
        if failed_delete_labels:
            content_data["failed_delete_labels"] = failed_delete_labels
        return JSONResponse(
            status_code=207,
            content=content_data,
        )

    return {
        "success": True,
        "ticket_id": clean_key,
        "labels": saved_labels,
    }

