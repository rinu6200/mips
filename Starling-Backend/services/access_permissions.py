"""
Internal (MIPS staff) access-permission requests: static configuration and
pure workflow logic (no I/O, easy to unit test).

Flow:
  - A MIPS user requests one or more permissions (a "request" = batch).
  - Each permission is approved by one or more approver stages, in order. The stage
    codes are A = TicketsApproval, B = DownloadApproval, C = JSMAgentApproval. A
    permission with no stages is auto-approved.
  - Once EVERY permission in the batch has a decision (approved/declined), the
    approved ones are executed (Entra group adds / companyName update).
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

# Approver stages. The stage codes ("A"/"B"/"C") are what is stored on request items in
# DynamoDB, so they stay stable. Each stage has a display name, and its Entra group ID is
# read from the environment (read on each call so it is never baked into the code).
STAGE_LABELS: Dict[str, str] = {
    "A": "TicketsApproval",
    "B": "DownloadApproval",
    "C": "JSMAgentApproval",
}
STAGE_GROUP_ENV_VARS: Dict[str, str] = {
    "A": "ACCESS_APPROVER_TICKETS_GROUP_ID",
    "B": "ACCESS_APPROVER_DOWNLOAD_GROUP_ID",
    "C": "ACCESS_APPROVER_JSM_AGENT_GROUP_ID",
}

# Fixed (not looked up from Entra) point-of-contact(s) per approver stage, shown to
# requesters and to Access Approvals viewers so they know exactly who a pending
# request is waiting on, without a live group-membership lookup.
STAGE_APPROVER_CONTACTS: Dict[str, List[Dict[str, str]]] = {
    "A": [{"displayName": "Raza Malik", "email": "raza.malik@globalfoundries.com"}],
    "B": [{"displayName": "Drew Barbier", "email": "drew.barbier@globalfoundries.com"}],
    "C": [
        {"displayName": "Vivek Singh", "email": "vivek.singh@globalfoundries.com"},
        {"displayName": "Sidharrth Gandhi", "email": "sidharrth.gandhi@globalfoundries.com"},
    ],
}

# Entra group(s) (comma-separated) whose members can VIEW the Access Approvals page
# (pending requests, who they're pending on, and approval history) without being able
# to approve/decline/retry anything. Read on each call, same as the approver groups.
VIEWER_GROUP_ENV_VAR = "ACCESS_APPROVALS_VIEWER_GROUP_IDS"

REQUESTER_EMAIL_DOMAINS = ("@mips.com", "@globalfoundries.com")

# Permission statuses
STATUS_PENDING = "pending"
STATUS_APPROVED = "approved"  # all stages approved, waiting for the rest of the batch
STATUS_DECLINED = "declined"
STATUS_EXECUTED = "executed"
STATUS_EXECUTION_FAILED = "execution_failed"

# Batch (META item) statuses
META_PENDING = "pending"
META_EXECUTING = "executing"
META_COMPLETED = "completed"
META_EXECUTION_FAILED = "execution_failed"

# actions: {"type": "add_group_name", "value": <Entra group displayName>}
#          {"type": "add_group_id", "value_env": <environment variable name>}
#          {"type": "set_company_name", "value": <companyName>}
PERMISSIONS: Dict[str, Dict[str, Any]] = {
    "view_entitlements": {
        "label": "View Entitlements",
        "stages": ["A"],
        "actions": [
            {"type": "set_company_name", "value": "MYORG"},
            {"type": "add_group_name", "value": "FNO-GFReportPROD"},
        ],
    },
    "view_product_downloads": {
        "label": "View Products Available for Download",
        "stages": ["B"],
        "actions": [
            {"type": "add_group_name", "value": "partner-ReadOnly-pyrenees-GFTEST100001"},
            # partner-ReadOnly-mips-MIPS100001
            {"type": "add_group_id", "value_env": "ACCESS_MIPS_VIEW_PRODUCTS_GROUP_ID"},
        ],
    },
    "download_products": {
        "label": "Download Products",
        "stages": ["B"],
        "actions": [
            {"type": "add_group_name", "value": "partner-logoA-pyrenees-GFTEST100001"},
            # partner-logoA-mips-MIPS100001
            {"type": "add_group_id", "value_env": "ACCESS_MIPS_DOWNLOAD_PRODUCTS_GROUP_ID"},
        ],
    },
    "view_support_cases": {
        "label": "View Support Cases",
        "stages": ["A"],
        "actions": [{"type": "add_group_name", "value": "AtlasPortalTicketsReadOnly"}],
    },
    "write_support_cases": {
        "label": "Write Support Cases",
        "stages": ["A", "C"],
        # Approval only: no Entra action.
        "actions": [],
    },
    "view_all_customer_groups": {
        "label": "View All Customer Groups",
        "stages": ["A"],
        "actions": [{"type": "add_group_name", "value": "Starling-AdminPanel-Read"}],
    },
    "access_atlas_explorer": {
        "label": "Access Atlas Explorer",
        "stages": [],  # directly approved
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_ATLAS_EXPLORER_GROUP_ID"}],
    },
    "view_activity_download_analytics": {
        "label": "Developer Activity & Download Analytics",
        "stages": [],  # directly approved, like Atlas Explorer
        # ObservXViewers
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_OBSERVX_VIEWERS_GROUP_ID"}],
    },
    "dev_artifacts_arc": {
        "label": "Dev-Artifacts: ARC Project",
        "stages": [],  # directly approved
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_DEV_ARTIFACTS_ARC_GROUP_ID"}],
    },
    "dev_artifacts_atlas_explorer": {
        "label": "Dev-Artifacts: Atlas Explorer Project",
        "stages": [],  # directly approved
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_DEV_ARTIFACTS_ATLAS_EXPLORER_GROUP_ID"}],
    },
    "dev_artifacts_compiler": {
        "label": "Dev-Artifacts: Compiler Project",
        "stages": [],  # directly approved
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_DEV_ARTIFACTS_COMPILER_GROUP_ID"}],
    },
    "dev_artifacts_sdk_team": {
        "label": "Dev-Artifacts: SDK Team Project",
        "stages": [],  # directly approved
        "actions": [{"type": "add_group_id", "value_env": "ACCESS_DEV_ARTIFACTS_SDK_TEAM_GROUP_ID"}],
    },
}


# Permissions that cannot be requested together (a user picks one or the other).
CONFLICTING_PERMISSIONS: List[Tuple[str, str]] = [
    ("view_product_downloads", "download_products"),
    ("view_support_cases", "write_support_cases"),
    # Dev-Artifacts project access: at most one project at a time. If 2+ are
    # needed, the requester is directed (in the UI) to contact the MIPS - Cloud
    # Platform team instead.
    ("dev_artifacts_arc", "dev_artifacts_atlas_explorer"),
    ("dev_artifacts_arc", "dev_artifacts_compiler"),
    ("dev_artifacts_arc", "dev_artifacts_sdk_team"),
    ("dev_artifacts_atlas_explorer", "dev_artifacts_compiler"),
    ("dev_artifacts_atlas_explorer", "dev_artifacts_sdk_team"),
    ("dev_artifacts_compiler", "dev_artifacts_sdk_team"),
]


def find_permission_conflict(permission_keys: List[str]) -> Optional[Tuple[str, str]]:
    """Return the first conflicting pair present in permission_keys, or None."""
    requested = set(permission_keys)
    for first, second in CONFLICTING_PERMISSIONS:
        if first in requested and second in requested:
            return first, second
    return None


class DecisionError(Exception):
    """Raised when a decision is not allowed."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def stage_groups() -> Dict[str, str]:
    """Stage code -> Entra group ID, for the stages that are configured in the environment."""
    result: Dict[str, str] = {}
    for stage, env_var in STAGE_GROUP_ENV_VARS.items():
        value = os.environ.get(env_var, "").strip()
        if value:
            result[stage] = value
    return result


def configured_approver_group_ids() -> List[str]:
    return list(stage_groups().values())


def configured_viewer_group_ids() -> List[str]:
    raw = os.environ.get(VIEWER_GROUP_ENV_VAR, "")
    return [group_id.strip() for group_id in raw.split(",") if group_id.strip()]


def stage_label(stage: Optional[str]) -> Optional[str]:
    return STAGE_LABELS.get(stage or "", stage)


def approvers_for_stage(stage: Optional[str]) -> List[Dict[str, str]]:
    """Fixed point-of-contact(s) for a stage, or [] if there's none pending (stage is None)."""
    return STAGE_APPROVER_CONTACTS.get(stage or "", [])


def stage_label_for_group(group_id: Optional[str]) -> Optional[str]:
    for stage, configured_id in stage_groups().items():
        if configured_id == group_id:
            return STAGE_LABELS[stage]
    return None


def group_for_stage(stage: str) -> str:
    group_id = stage_groups().get(stage)
    if not group_id:
        raise DecisionError(
            f"Approver group for {STAGE_LABELS.get(stage, stage)} is not configured "
            f"({STAGE_GROUP_ENV_VARS.get(stage, 'unknown stage')})",
            500,
        )
    return group_id


def now_iso() -> str:
    return datetime.utcnow().isoformat() + "Z"


def normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def is_requester_eligible(email: str) -> bool:
    return normalize_email(email).endswith(REQUESTER_EMAIL_DOMAINS)


def build_permission_item(
    *, request_id: str, permission_key: str, requester_email: str, requester_name: str, created_at: str
) -> Dict[str, Any]:
    """Build the initial per-permission item (without index keys)."""
    config = PERMISSIONS[permission_key]
    stages: List[str] = list(config["stages"])
    item: Dict[str, Any] = {
        "requestId": request_id,
        "permissionKey": permission_key,
        "requesterEmail": normalize_email(requester_email),
        "requesterName": requester_name or "",
        "requiredStages": stages,
        "approvals": [],
        "executionResult": None,
        "createdAt": created_at,
    }
    if stages:
        item["status"] = STATUS_PENDING
        item["currentStage"] = stages[0]
        item["currentApproverGroupId"] = group_for_stage(stages[0])
    else:
        item["status"] = STATUS_APPROVED
        item["currentStage"] = None
        item["currentApproverGroupId"] = None
        item["approvals"].append(
            {
                "stage": "AUTO",
                "groupId": None,
                "approverEmail": "system",
                "decision": "auto_approved",
                "reason": "",
                "decidedAt": created_at,
            }
        )
    return item


def apply_decision(
    item: Dict[str, Any],
    *,
    approver_email: str,
    approver_group_ids: List[str],
    decision: str,
    reason: str = "",
    decided_at: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Apply an approve/decline decision to a permission item and return it.
    Raises DecisionError when the actor may not decide at the current stage.
    """
    if decision not in ("approve", "decline"):
        raise DecisionError("Decision must be 'approve' or 'decline'")

    if item.get("status") != STATUS_PENDING:
        raise DecisionError("This permission has already been decided", 409)

    stage = item.get("currentStage")
    group_id = item.get("currentApproverGroupId")
    if not stage or not group_id:
        raise DecisionError("This permission is not awaiting approval", 409)

    if group_id not in (approver_group_ids or []):
        raise DecisionError("You are not an approver for this stage", 403)

    approver = normalize_email(approver_email)
    if approver == normalize_email(item.get("requesterEmail", "")):
        raise DecisionError("You cannot decide your own request", 403)

    # Resolve the next stage's group first so a missing configuration never leaves a half-applied decision.
    stages: List[str] = list(item.get("requiredStages") or [])
    next_index = stages.index(stage) + 1 if stage in stages else len(stages)
    next_group_id: Optional[str] = None
    if decision == "approve" and next_index < len(stages):
        next_group_id = group_for_stage(stages[next_index])

    decided_at = decided_at or now_iso()
    item["approvals"] = list(item.get("approvals") or []) + [
        {
            "stage": stage,
            "groupId": group_id,
            "approverEmail": approver,
            "decision": "approved" if decision == "approve" else "declined",
            "reason": (reason or "").strip()[:500],
            "decidedAt": decided_at,
        }
    ]

    if decision == "decline":
        item["status"] = STATUS_DECLINED
        item["currentStage"] = None
        item["currentApproverGroupId"] = None
        return item

    if next_group_id is None:
        item["status"] = STATUS_APPROVED
        item["currentStage"] = None
        item["currentApproverGroupId"] = None
    else:
        item["currentStage"] = stages[next_index]
        item["currentApproverGroupId"] = next_group_id
    return item


def batch_is_decided(permission_items: List[Dict[str, Any]]) -> bool:
    """True when no permission in the batch is still pending a decision."""
    return bool(permission_items) and all(p.get("status") != STATUS_PENDING for p in permission_items)


def requestable_permission_keys(items: List[Dict[str, Any]]) -> List[str]:
    """Allow new/declined permissions without duplicating active or granted access."""
    active = {
        item.get("permissionKey")
        for item in items
        if str(item.get("sk", "")).startswith("PERMISSION#")
        and item.get("status") != STATUS_DECLINED
    }
    blocked = set(active)
    for first, second in CONFLICTING_PERMISSIONS:
        if first in active:
            blocked.add(second)
        if second in active:
            blocked.add(first)
    return [key for key in PERMISSIONS if key not in blocked]


def has_active_request(items: List[Dict[str, Any]]) -> bool:
    """
    True if the user has any permission that is not declined. A user whose
    requests were all declined may submit a new request.
    """
    return any(
        str(i.get("sk", "")).startswith("PERMISSION#") and i.get("status") != STATUS_DECLINED
        for i in items
    )
