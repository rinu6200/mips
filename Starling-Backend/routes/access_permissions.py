"""
Internal (MIPS staff) access-permission requests and approvals.

Endpoints (all require a valid session):
  GET  /api/access-permissions/me                 - requester: own requests + status
  POST /api/access-permissions/requests           - requester: create a request (batch)
  GET  /api/access-permissions/approvals          - approver (TicketsApproval / DownloadApproval / JSMAgentApproval groups)
                                                       or read-only viewer (ACCESS_APPROVALS_VIEWER_GROUP_IDS): pending + failed items.
                                                       Viewers see every pending item (not just their own stage) but the response's
                                                       "canAct" field is false for them, and they get no approver-only group IDs.
  POST /api/access-permissions/approvals/decision - approver only: approve / decline one permission
    GET  /api/access-permissions/approvals/history  - approver or read-only viewer: all recorded approve/decline decisions, by any approver (paginated)
  POST /api/access-permissions/approvals/retry    - approver only: retry failed Entra execution
"""

import uuid
import base64
import json
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from services.access_permission_approvals_repo import (
    ConcurrentUpdateError,
    get_access_permission_approvals_repo,
)
from services.access_permission_executor import execute_request_if_decided
from services.access_permission_notifications import fire_and_forget, notify_approvers
from services.access_permissions import (
    CONFLICTING_PERMISSIONS,
    META_PENDING,
    PERMISSIONS,
    STATUS_EXECUTION_FAILED,
    STATUS_PENDING,
    DecisionError,
    apply_decision,
    approvers_for_stage,
    build_permission_item,
    configured_approver_group_ids,
    configured_viewer_group_ids,
    find_permission_conflict,
    requestable_permission_keys,
    is_requester_eligible,
    normalize_email,
    now_iso,
    stage_label,
    stage_label_for_group,
)
from utils.graph_client import resolve_graph_client_and_user_for_email
from utils.logger import logger
from utils.session import validate_user_session

router = APIRouter()


class CreateAccessPermissionRequest(BaseModel):
    permissions: List[str] = Field(min_length=1, max_length=len(PERMISSIONS))


class AccessPermissionDecisionRequest(BaseModel):
    requestId: str = Field(min_length=1, max_length=64)
    permissionKey: str = Field(min_length=1, max_length=64)
    decision: Literal["approve", "decline"]
    reason: Optional[str] = Field(default=None, max_length=500)
    expectedStage: Optional[str] = Field(default=None, max_length=16)


class AccessPermissionRetryRequest(BaseModel):
    requestId: str = Field(min_length=1, max_length=64)


def _get_session(request: Request) -> Dict[str, Any]:
    return validate_user_session(
        user_session=request.cookies.get("user_session"),
        authorization=request.headers.get("authorization"),
    )


async def _get_fresh_group_ids(email: str, session_groups: List[str]) -> List[str]:
    """Current Entra memberships (so approver changes apply without re-login)."""
    try:
        resolved = await resolve_graph_client_and_user_for_email(email)
        if resolved:
            client, user, _tenant = resolved
            group_ids = await client.get_user_group_memberships(user["id"])
            if group_ids:
                return group_ids
    except Exception as exc:
        logger.warning(f"[AccessPermissions] Could not refresh groups for {email}: {exc}")
    return list(session_groups or [])


def _serialize_permission(item: Dict[str, Any], *, include_details: bool = False) -> Dict[str, Any]:
    key = item.get("permissionKey", "")
    execution = item.get("executionResult") or {}
    data: Dict[str, Any] = {
        "requestId": item.get("requestId"),
        "permissionKey": key,
        "label": PERMISSIONS.get(key, {}).get("label", key),
        "status": item.get("status"),
        "requesterEmail": item.get("requesterEmail"),
        "requesterName": item.get("requesterName") or None,
        "requiredStages": item.get("requiredStages") or [],
        "currentStage": item.get("currentStage"),
        "currentApproverGroupId": item.get("currentApproverGroupId"),
        "currentApproverGroupLabel": stage_label_for_group(item.get("currentApproverGroupId")),
        "currentStageLabel": stage_label(item.get("currentStage")) if item.get("currentStage") else None,
        # Fixed point-of-contact(s) for whoever the request is currently pending on
        # (not a live Entra group-membership lookup). Empty once nothing is pending.
        "pendingApproverUsers": approvers_for_stage(item.get("currentStage")),
        "approvals": [
            {
                "stage": a.get("stage"),
                "stageLabel": stage_label(a.get("stage")) if a.get("stage") else None,
                "approverEmail": a.get("approverEmail"),
                "decision": a.get("decision"),
                "reason": a.get("reason") or None,
                "decidedAt": a.get("decidedAt"),
            }
            for a in (item.get("approvals") or [])
        ],
        "executionOk": execution.get("success") if execution else None,
        "createdAt": item.get("createdAt"),
        "updatedAt": item.get("updatedAt"),
    }
    if include_details:
        data["executionErrors"] = [
            a.get("error") for a in (execution.get("actions") or []) if a.get("error")
        ]
    return data


def _group_requests(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    by_request: Dict[str, Dict[str, Any]] = {}
    for item in items:
        request_id = item.get("requestId")
        if not request_id:
            continue
        entry = by_request.setdefault(
            request_id, {"requestId": request_id, "createdAt": None, "status": None, "permissions": []}
        )
        if item.get("sk") == "META":
            entry["createdAt"] = item.get("createdAt")
            entry["status"] = item.get("status")
            entry["_order"] = item.get("permissions") or []
        else:
            entry["permissions"].append(_serialize_permission(item))

    requests: List[Dict[str, Any]] = []
    for entry in by_request.values():
        order = entry.pop("_order", [])
        entry["permissions"].sort(
            key=lambda p: order.index(p["permissionKey"]) if p["permissionKey"] in order else len(order)
        )
        requests.append(entry)
    return sorted(requests, key=lambda r: r.get("createdAt") or "", reverse=True)


def _build_me_response(email: str, session_groups: List[str]) -> Dict[str, Any]:
    items = get_access_permission_approvals_repo().list_by_requester(email)
    requests = _group_requests(items)
    available = requestable_permission_keys(items) if is_requester_eligible(email) else []
    groups = session_groups or []
    # "isApprover" gates nav visibility for the Access Approvals page; read-only viewers
    # also need the link to show, even though they can't act (enforced server-side on
    # /approvals, /approvals/decision, and /approvals/retry).
    can_see_approvals = (
        any(g in configured_approver_group_ids() for g in groups)
        or any(g in configured_viewer_group_ids() for g in groups)
    )
    return {
        "canRequest": bool(available),
        "requestablePermissions": available,
        "isApprover": can_see_approvals,
        "conflicts": [list(pair) for pair in CONFLICTING_PERMISSIONS],
        "requests": requests,
    }


@router.get("/access-permissions/me")
async def get_my_access_permissions(request: Request):
    session = _get_session(request)
    email = normalize_email(session.get("email", ""))
    # Fresh groups (not the session's cached list from login time), same as /approvals,
    # so newly added approver/viewer group membership shows up without re-login.
    group_ids = await _get_fresh_group_ids(email, session.get("groups", []))
    return _build_me_response(email, group_ids)


@router.post("/access-permissions/requests")
async def create_access_permission_request(request: Request, body: CreateAccessPermissionRequest):
    session = _get_session(request)
    email = normalize_email(session.get("email", ""))
    if not is_requester_eligible(email):
        raise HTTPException(status_code=403, detail="Only MIPS or GlobalFoundries users can request internal access")

    permission_keys: List[str] = []
    for key in body.permissions:
        if key not in PERMISSIONS:
            raise HTTPException(status_code=400, detail=f"Unknown permission: {key}")
        if key not in permission_keys:
            permission_keys.append(key)

    conflict = find_permission_conflict(permission_keys)
    if conflict:
        first, second = (PERMISSIONS[k]["label"] for k in conflict)
        raise HTTPException(
            status_code=400,
            detail=f"'{first}' and '{second}' cannot be requested together. Choose one.",
        )

    repo = get_access_permission_approvals_repo()
    available = set(requestable_permission_keys(repo.list_by_requester(email)))
    unavailable = [PERMISSIONS[key]["label"] for key in permission_keys if key not in available]
    if unavailable:
        raise HTTPException(
            status_code=409,
            detail=f"Already requested, approved, or conflicting with existing access: {', '.join(unavailable)}. Refresh and select only available permissions.",
        )

    request_id = str(uuid.uuid4())
    created_at = now_iso()
    requester_name = session.get("displayName") or ""
    permission_items = []
    try:
        for key in permission_keys:
            permission_items.append(
                build_permission_item(
                    request_id=request_id,
                    permission_key=key,
                    requester_email=email,
                    requester_name=requester_name,
                    created_at=created_at,
                )
            )
    except DecisionError as exc:
        # e.g. an approver group is not configured in the environment
        logger.error(f"[AccessPermissions] {exc}")
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    repo.create_request(
        request_id=request_id,
        requester_email=email,
        requester_name=requester_name,
        created_at=created_at,
        permission_items=permission_items,
        meta_status=META_PENDING,
    )

    # One email per approver listing all of this user's permissions awaiting them.
    fire_and_forget(
        notify_approvers([p for p in permission_items if p.get("status") == STATUS_PENDING])
    )

    # Any auto-approved permission in this batch is granted immediately, even if
    # sibling permissions in the same request still need approval.
    try:
        await execute_request_if_decided(repo, request_id)
    except Exception as exc:
        logger.error(f"[AccessPermissions] Execution failed for {request_id}: {exc}")

    return _build_me_response(email, session.get("groups", []))


async def _require_approver(request: Request):
    session = _get_session(request)
    email = normalize_email(session.get("email", ""))
    group_ids = await _get_fresh_group_ids(email, session.get("groups", []))
    approver_groups = [g for g in group_ids if g in configured_approver_group_ids()]
    if not approver_groups:
        raise HTTPException(status_code=403, detail="Access Denied: you are not an access approver")
    return email, group_ids, approver_groups


async def _require_approver_or_viewer(request: Request):
    """
    Allow either a real approver (can act) or a read-only viewer (cannot act) onto
    the Access Approvals page. Returns (email, group_ids, approver_groups, can_act).
    """
    session = _get_session(request)
    email = normalize_email(session.get("email", ""))
    group_ids = await _get_fresh_group_ids(email, session.get("groups", []))
    approver_groups = [g for g in group_ids if g in configured_approver_group_ids()]
    if approver_groups:
        return email, group_ids, approver_groups, True
    if any(g in configured_viewer_group_ids() for g in group_ids):
        return email, group_ids, [], False
    raise HTTPException(status_code=403, detail="Access Denied: you are not an access approver or viewer")


@router.get("/access-permissions/approvals")
async def list_access_permission_approvals(request: Request):
    email, _group_ids, approver_groups, can_act = await _require_approver_or_viewer(request)
    repo = get_access_permission_approvals_repo()

    if can_act:
        pending: List[Dict[str, Any]] = []
        for group_id in approver_groups:
            pending.extend(repo.list_pending_for_group(group_id))
    else:
        # Read-only viewers see every pending item, regardless of which stage/group it's on.
        pending = [
            i for i in repo.list_by_status(STATUS_PENDING) if str(i.get("sk", "")).startswith("PERMISSION#")
        ]
    pending = [i for i in pending if normalize_email(i.get("requesterEmail", "")) != email]
    failed = [
        i for i in repo.list_by_status(STATUS_EXECUTION_FAILED) if str(i.get("sk", "")).startswith("PERMISSION#")
    ]

    def by_created(item: Dict[str, Any]) -> str:
        return item.get("createdAt") or ""

    serialized_pending = [_serialize_permission(i) for i in sorted(pending, key=by_created)]

    return {
        "approverGroupIds": approver_groups,
        "canAct": can_act,
        "pending": serialized_pending,
        "failed": [_serialize_permission(i, include_details=True) for i in sorted(failed, key=by_created)],
    }


@router.get("/access-permissions/approvals/history")
async def list_access_permission_history(
    request: Request, cursor: Optional[str] = Query(default=None, max_length=2048)
):
    _email, _group_ids, _approver_groups, _can_act = await _require_approver_or_viewer(request)
    last_key = None
    if cursor:
        try:
            last_key = json.loads(base64.urlsafe_b64decode(cursor).decode())
            if (
                not isinstance(last_key, dict) or set(last_key) != {"pk", "sk"}
                or not all(isinstance(value, str) for value in last_key.values())
                or not last_key["pk"].startswith("REQUEST#")
            ):
                raise ValueError("Invalid cursor")
        except (ValueError, TypeError, UnicodeError):
            raise HTTPException(status_code=400, detail="Invalid history cursor")

    items, next_key = get_access_permission_approvals_repo().list_all_decided_by_page(last_key)
    history = []
    for item in items:
        serialized = _serialize_permission(item, include_details=True)
        decisions = [
            a for a in serialized["approvals"]
            if a["decision"] in ("approved", "declined")
        ]
        if decisions:
            history.append({**serialized, "decisions": decisions})
    history.sort(key=lambda i: max(a["decidedAt"] or "" for a in i["decisions"]), reverse=True)
    return {
        "history": history,
        "nextCursor": base64.urlsafe_b64encode(json.dumps(next_key).encode()).decode() if next_key else None,
    }


@router.post("/access-permissions/approvals/decision")
async def decide_access_permission(request: Request, body: AccessPermissionDecisionRequest):
    email, group_ids, _approver_groups = await _require_approver(request)
    if body.permissionKey not in PERMISSIONS:
        raise HTTPException(status_code=400, detail="Unknown permission")

    repo = get_access_permission_approvals_repo()
    items = repo.get_request_items(body.requestId)
    sk = f"PERMISSION#{body.permissionKey}"
    item = next((i for i in items if i.get("sk") == sk), None)
    if not item:
        raise HTTPException(status_code=404, detail="Request not found")

    expected_status = item.get("status")
    expected_stage = item.get("currentStage")
    if body.expectedStage is not None and body.expectedStage != expected_stage:
        raise HTTPException(status_code=409, detail="The approval stage has changed. Please refresh.")
    try:
        apply_decision(
            item,
            approver_email=email,
            approver_group_ids=group_ids,
            decision=body.decision,
            reason=body.reason or "",
        )
    except DecisionError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))

    try:
        repo.save_permission(item, expected_status=expected_status, expected_stage=expected_stage)
    except ConcurrentUpdateError:
        raise HTTPException(status_code=409, detail="This request was just updated. Please refresh.")

    # A multi-stage permission that moved to its next stage now awaits the next group.
    if item.get("status") == STATUS_PENDING:
        fire_and_forget(notify_approvers([item]))

    executed = False
    execution_error = False
    try:
        executed = await execute_request_if_decided(repo, body.requestId)
        if executed:
            # Execution can finish with recorded failures without raising.
            execution_error = any(
                i.get("status") == STATUS_EXECUTION_FAILED for i in repo.get_request_items(body.requestId)
            )
    except Exception as exc:
        execution_error = True
        logger.error(f"[AccessPermissions] Execution failed for {body.requestId}: {exc}")

    return {
        "success": True,
        "permission": _serialize_permission(item),
        "executed": executed,
        "executionError": execution_error,
    }


@router.post("/access-permissions/approvals/retry")
async def retry_access_permission_execution(request: Request, body: AccessPermissionRetryRequest):
    await _require_approver(request)
    repo = get_access_permission_approvals_repo()
    try:
        executed = await execute_request_if_decided(repo, body.requestId, retry=True)
    except Exception as exc:
        logger.error(f"[AccessPermissions] Retry failed for {body.requestId}: {exc}")
        raise HTTPException(status_code=502, detail="Retry failed. Please try again.")
    execution_error = any(
        i.get("status") == STATUS_EXECUTION_FAILED for i in repo.get_request_items(body.requestId)
    )
    return {"success": True, "executed": executed, "executionError": execution_error}
