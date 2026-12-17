export type AccessPermissionKey =
  | "view_entitlements"
  | "view_product_downloads"
  | "download_products"
  | "view_support_cases"
  | "write_support_cases"
  | "view_all_customer_groups"
  | "access_atlas_explorer"
  | "view_activity_download_analytics"
  | "dev_artifacts_arc"
  | "dev_artifacts_atlas_explorer"
  | "dev_artifacts_compiler"
  | "dev_artifacts_sdk_team";

export type AccessPermissionStatus =
  | "pending"
  | "approved"
  | "declined"
  | "executed"
  | "execution_failed";

export interface AccessPermissionApproval {
  stage: string;
  stageLabel?: string | null;
  approverEmail: string;
  decision: "approved" | "declined" | "auto_approved";
  reason: string | null;
  decidedAt: string;
}

export interface PendingApproverUser {
  displayName: string;
  email: string;
}

export interface AccessPermissionItem {
  requestId: string;
  permissionKey: AccessPermissionKey;
  label: string;
  status: AccessPermissionStatus;
  requesterEmail: string;
  requesterName: string | null;
  requiredStages: string[];
  currentStage: string | null;
  currentStageLabel?: string | null;
  currentApproverGroupId: string | null;
  currentApproverGroupLabel: string | null;
  /** Fixed point-of-contact(s) for whoever this is currently pending on. Empty once nothing is pending. */
  pendingApproverUsers: PendingApproverUser[];
  approvals: AccessPermissionApproval[];
  executionOk: boolean | null;
  executionErrors?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AccessPermissionRequest {
  requestId: string;
  createdAt: string | null;
  status: string | null;
  permissions: AccessPermissionItem[];
}

export interface MyAccessPermissionsResponse {
  canRequest: boolean;
  requestablePermissions?: AccessPermissionKey[];
  isApprover: boolean;
  /** Pairs of permissions that cannot be requested together. */
  conflicts?: [AccessPermissionKey, AccessPermissionKey][];
  requests: AccessPermissionRequest[];
}

export interface AccessApprovalsResponse {
  approverGroupIds: string[];
  /** False for read-only viewers: they can see everything here but cannot approve/decline/retry. */
  canAct: boolean;
  pending: AccessPermissionItem[];
  failed: AccessPermissionItem[];
}

export interface AccessApprovalHistoryItem extends AccessPermissionItem {
  /** All approve/decline decisions recorded for this permission, by any approver. */
  decisions: AccessPermissionApproval[];
}

export interface AccessApprovalHistoryResponse {
  history: AccessApprovalHistoryItem[];
  nextCursor: string | null;
}
