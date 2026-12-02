"""
Executes approved internal access permissions against Microsoft Entra ID.

Each permission's actions run as soon as THAT permission is approved (either
auto-approved at request creation, or approved by its last required stage) -
it does not wait for sibling permissions in the same request/batch to be
decided. Idempotent: users already in a group are treated as success.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import httpx

from services.access_permission_approvals_repo import AccessPermissionApprovalsRepo
from services.access_permission_notifications import fire_and_forget, notify_requester
from services.access_permissions import (
    META_COMPLETED,
    META_EXECUTION_FAILED,
    PERMISSIONS,
    STATUS_APPROVED,
    STATUS_DECLINED,
    STATUS_EXECUTED,
    STATUS_EXECUTION_FAILED,
    STATUS_PENDING,
)
from utils.graph_client import resolve_graph_client_and_user_for_email
from utils.logger import logger


async def _find_group_id_by_name(client, display_name: str) -> Optional[str]:
    token = await client.get_app_token()
    safe_name = display_name.replace("'", "''")
    async with httpx.AsyncClient(timeout=15.0) as http:
        response = await http.get(
            f"{client.base_url}/groups",
            params={"$filter": f"displayName eq '{safe_name}'", "$select": "id,displayName"},
            headers={"Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        raise RuntimeError(f"Group lookup failed for '{display_name}': HTTP {response.status_code}")
    groups = response.json().get("value", [])
    return groups[0]["id"] if groups else None


async def _run_action(client, user_id: str, action: Dict[str, Any]) -> Dict[str, Any]:
    action = dict(action)
    result: Dict[str, Any] = {"type": action["type"], "value": action.get("value", ""), "success": False}
    try:
        if action.get("value_env"):
            value = os.environ.get(action["value_env"], "").strip()
            if not value:
                raise RuntimeError(f"Required environment variable {action['value_env']} is not configured")
            action["value"] = value
            result["value"] = value
        if action["type"] == "set_company_name":
            await client.update_user(user_id, {"companyName": action["value"]})
            result["success"] = True
        elif action["type"] == "add_group_id":
            result["resolvedGroupId"] = action["value"]
            if await client.check_user_in_group(user_id, action["value"]):
                result["alreadyMember"] = True
                result["success"] = True
            else:
                added = await client.add_user_to_group(user_id, action["value"])
                if not added:
                    raise RuntimeError(f"Failed to add user to group {action['value']}")
                result["success"] = True
        elif action["type"] == "add_group_name":
            group_id = await _find_group_id_by_name(client, action["value"])
            if not group_id:
                raise RuntimeError(f"Entra group '{action['value']}' not found")
            result["resolvedGroupId"] = group_id
            if await client.check_user_in_group(user_id, group_id):
                result["alreadyMember"] = True
                result["success"] = True
            else:
                added = await client.add_user_to_group(user_id, group_id)
                if not added:
                    raise RuntimeError(f"Failed to add user to group '{action['value']}'")
                result["success"] = True
        else:
            raise RuntimeError(f"Unknown action type '{action['type']}'")
    except Exception as exc:
        logger.error(f"[AccessPermissions] Action {action} failed: {exc}")
        result["error"] = str(exc)[:300]
    return result


async def execute_request_if_decided(
    repo: AccessPermissionApprovalsRepo, request_id: str, *, retry: bool = False
) -> bool:
    """
    Run the Entra actions for any permission in the request that is ready
    (STATUS_APPROVED, or STATUS_EXECUTION_FAILED when retry=True) - independently
    of whether sibling permissions in the same request are still pending. The
    request's META status is refreshed to reflect the current state of all its
    permissions, but never gates when an individual permission's access is granted.

    Returns True when this call executed at least one permission.
    """
    items = repo.get_request_items(request_id)
    permissions = [i for i in items if i.get("sk", "").startswith("PERMISSION#")]
    if not permissions:
        return False
    meta = next((i for i in items if i.get("sk") == "META"), None)
    if meta is None:
        # Defensive fallback: all permissions in a request share the same requesterEmail.
        meta = {
            "sk": "META",
            "requestId": request_id,
            "requesterEmail": permissions[0].get("requesterEmail", ""),
            "status": "pending",
        }

    ready_statuses = (STATUS_APPROVED, STATUS_EXECUTION_FAILED) if retry else (STATUS_APPROVED,)
    to_run = [p for p in permissions if p.get("status") in ready_statuses]

    if not to_run:
        _refresh_meta_status(repo, meta, permissions)
        return False

    requester_email = meta.get("requesterEmail", "")
    resolved = None
    resolve_error: Optional[str] = None
    if any(PERMISSIONS[p["permissionKey"]]["actions"] for p in to_run):
        try:
            resolved = await resolve_graph_client_and_user_for_email(requester_email)
            if not resolved:
                resolve_error = f"User {requester_email} not found in Entra ID"
        except Exception as exc:
            resolve_error = str(exc)[:300]

    executed_permissions: List[Dict[str, Any]] = []
    # Several permissions can grant the same membership. Reuse successful
    # actions within this call rather than write twice while Graph catches up.
    successful_actions: Dict[tuple, Dict[str, Any]] = {}
    for permission in to_run:
        action_results: List[Dict[str, Any]] = []
        actions = PERMISSIONS[permission["permissionKey"]]["actions"]
        if actions and (resolve_error or not resolved):
            action_results.append({"type": "resolve_user", "success": False, "error": resolve_error})
        elif actions:
            client, user, _tenant = resolved
            for action in actions:
                action_key = (action["type"], action.get("value_env"), action.get("value"))
                if action_key in successful_actions:
                    result = {**successful_actions[action_key], "reusedInBatch": True}
                else:
                    result = await _run_action(client, user["id"], action)
                    if result.get("success"):
                        successful_actions[action_key] = result
                action_results.append(result)

        success = all(r.get("success") for r in action_results)
        permission["executionResult"] = {"actions": action_results, "success": success}
        permission["status"] = STATUS_EXECUTED if success else STATUS_EXECUTION_FAILED
        repo.save_permission(permission)
        executed_permissions.append(permission)

    # Notify the requester once the whole request reaches a terminal state (same as
    # before) - only the Entra action itself is granted immediately per-permission.
    all_permissions = [
        next((p for p in executed_permissions if p["permissionKey"] == orig["permissionKey"]), orig)
        for orig in permissions
    ]
    _refresh_meta_status(repo, meta, all_permissions)
    return True


def _refresh_meta_status(
    repo: AccessPermissionApprovalsRepo, meta: Dict[str, Any], permissions: List[Dict[str, Any]]
) -> None:
    """Update the request's overall status once every permission has reached a terminal state."""
    terminal_statuses = (STATUS_EXECUTED, STATUS_DECLINED, STATUS_EXECUTION_FAILED)
    if any(p.get("status") not in terminal_statuses and p.get("status") != STATUS_PENDING for p in permissions):
        return
    if any(p.get("status") == STATUS_PENDING for p in permissions):
        return  # still awaiting a decision on at least one permission

    has_failed = any(p.get("status") == STATUS_EXECUTION_FAILED for p in permissions)
    new_status = META_EXECUTION_FAILED if has_failed else META_COMPLETED
    if meta.get("status") == new_status:
        return
    meta["status"] = new_status
    meta["approvedBy"] = _approver_summary(permissions)
    repo.save_meta(meta)

    # One email to the requester with the outcome of every permission, once the whole
    # request is fully decided and every permission succeeded.
    if new_status == META_COMPLETED:
        fire_and_forget(notify_requester(permissions))


def _approver_summary(permissions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    summary: List[Dict[str, Any]] = []
    for permission in permissions:
        for approval in permission.get("approvals") or []:
            if approval.get("decision") == "approved":
                summary.append(
                    {
                        "email": approval.get("approverEmail"),
                        "approvedAt": approval.get("decidedAt"),
                        "permission": permission.get("permissionKey"),
                    }
                )
    return summary
