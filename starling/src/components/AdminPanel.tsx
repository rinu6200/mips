"use client";

import { useState, useEffect, useRef, JSX } from "react";
import DOMPurify from "dompurify";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import { Users, Shield, Plus, UserPlus, UserMinus, Loader2, ArrowLeft, Check, X, Mail, Trash2, Search, Upload, FileText, Download, Send } from "lucide-react";
import { setImpersonation } from "@/lib/api";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Modal } from "@/components/ui/Modal/Modal";
import { ConfirmModal } from "@/components/ui/ConfirmModal/ConfirmModal";
import ConfirmDialog from "./dialog/ConfirmDialog";
import { ArtifactoryPermissionResponseType, PermissionDataType, ProductTableDataType } from "@/types/admin";
import { DatePicker } from "@/components/ui/DatePicker/DatePicker";
import {
  Card, CardHeader, CardTitle, CardContent, CardFooter,
  Button,
  Badge,
  Alert,
  Text,
  Input,
  SimpleTable,
} from "@/components/ui";
import { useUserSession, clearSessionCache, refreshSession } from "@/hooks/useUserSession";
import PathModal from "./PathModel";
import { trackDatadogAction } from "@/lib/datadog";
import ImpersonationAuditTab from "./ImpersonationAuditTab";
const ARTIFACTORY_PERMISSION_MODIFIED = "artifactory_permission_modified";

type Group = {
  id: string;
  displayName: string;
  mail?: string;
  description?: string;
  memberCount?: number;
  logoId?: string;
  siteId?: string;
  logoName?: string;
  siteName?: string;
  allowedDomains?: string[];
};

type Member = {
  id: string;
  displayName: string;
  mail: string;
  userType: string;
  // "pending" / "completed" for customers invited via Create Customer
  registrationStatus?: string | null;
};

type EntraCustomerSearchResult = {
  id: string;
  displayName: string;
  email: string;
};

type GroupAdminAssignment = {
  email: string;
};

type JsmSyncResult = {
  applied?: boolean;
  action?: string;
  orgName?: string | null;
  orgId?: string | null;
  accountId?: string | null;
  status?: string;
  orgStatus?: string;
  error?: string;
};

type PostAddSyncResult = {
  applied?: boolean;
  status?: string;
  siteId?: string | null;
  fnoPortalGroupAssigned?: boolean;
  companyNameUpdated?: boolean;
  error?: string;
  jsmSync?: JsmSyncResult;
};

type AddUserAuditEntry = {
  userEmail: string;
  userDisplayName: string;
  mode: "direct_add";
  message?: string;
  postAddSync?: PostAddSyncResult;
};

type ActivityLogEntry = {
  logId: string;
  timestamp: string;
  action: "add_user" | "remove_user" | "create_permission" | "resend_invitation";
  actorEmail: string;
  actorName?: string;
  targetEmail?: string;
  targetName?: string;
  groupId?: string;
  groupName?: string;
  outcome?: string;
  ipAddress?: string;
  metadata?: {
    source?: string;
    postAddSync?: PostAddSyncResult;
    error_details?: string;
    [key: string]: unknown;
  };
};

type EvalAgreementAcceptance = {
  acceptanceId: string;
  ticketId: string;
  userEmail: string;
  agreementVersion: string;
  createdAt: string;
};

type FnoSiteAccountStatus = {
  logoId: string;
  siteId: string;
  logoName?: string;
  siteName?: string;
  logoAccountExists: boolean;
  siteAccountExists: boolean;
  canCreateSiteAccount: boolean;
};

export default function AdminPanel() {
  const GROUPS_PAGE_SIZE = 120;
  const [activeTab, setActiveTab] = useState<"manage" | "create" | "assignments" | "invite" | "logs" | "impersonation_audit">("create");
  const { user, loading } = useUserSession();
  console.log('AdminPanel current user:', user?.username);
  // Agreement states
  const [agreementContent, setAgreementContent] = useState("");
  const [agreementVersion, setAgreementVersion] = useState("");
  const [loadingAgreement, setLoadingAgreement] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [customVersionDate, setCustomVersionDate] = useState<Date>(new Date());
  const [pathPopupOpen, setPathPopupOpen] = useState(false);
  const router = useRouter()
  const fetchAgreementData = async () => {
    setLoadingAgreement(true);
    setError("");
    try {
      const response = await http.get("/api/jira/evaluation-agreement");
      if (!response.ok) {
        throw new Error("Failed to fetch evaluation agreement");
      }
      const data = await response.json();
      setAgreementContent(data.content || "");
      setAgreementVersion(data.version || "");
    } catch (err: any) {
      setError(err.message || "Failed to load agreement data");
    } finally {
      setLoadingAgreement(false);
    }
  };

  const handleUploadAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setIsUploading(true);
    setError("");
    setSuccess("");

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (customVersionDate) {
        const formattedVer = customVersionDate.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric"
        });
        formData.append("version", formattedVer);
      }

      const response = await http.post("/api/admin/evaluation-agreement/upload", formData);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to upload agreement document");
      }

      const data = await response.json();
      setSuccess(`Software Evaluation Agreement version "${ data.version }" uploaded and published successfully!`);
      setSelectedFile(null);
      fetchAgreementData();
    } catch (err: any) {
      setError(err.message || "Failed to upload agreement document");
    } finally {
      setIsUploading(false);
    }
  };

  // Online Training NDA states
  const [trainingNdaContent, setTrainingNdaContent] = useState("");
  const [trainingNdaVersion, setTrainingNdaVersion] = useState("");
  const [loadingTrainingNda, setLoadingTrainingNda] = useState(false);
  const [selectedTrainingNdaFile, setSelectedTrainingNdaFile] = useState<File | null>(null);
  const [isUploadingTrainingNda, setIsUploadingTrainingNda] = useState(false);
  const [customTrainingNdaVersionDate, setCustomTrainingNdaVersionDate] = useState<Date>(new Date());

  const fetchTrainingNdaData = async () => {
    setLoadingTrainingNda(true);
    setError("");
    try {
      const response = await http.get("/api/jira/training-nda-agreement");
      if (!response.ok) {
        throw new Error("Failed to fetch Online Training NDA");
      }
      const data = await response.json();
      setTrainingNdaContent(data.content || "");
      setTrainingNdaVersion(data.version || "");
    } catch (err: any) {
      setError(err.message || "Failed to load Online Training NDA data");
    } finally {
      setLoadingTrainingNda(false);
    }
  };

  const handleUploadTrainingNda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTrainingNdaFile) return;

    setIsUploadingTrainingNda(true);
    setError("");
    setSuccess("");

    try {
      const formData = new FormData();
      formData.append("file", selectedTrainingNdaFile);
      if (customTrainingNdaVersionDate) {
        const formattedVer = customTrainingNdaVersionDate.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric"
        });
        formData.append("version", formattedVer);
      }

      const response = await http.post("/api/admin/training-nda/upload", formData);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to upload Online Training NDA document");
      }

      const data = await response.json();
      setSuccess(`Online Training Non-Disclosure Agreement version "${ data.version }" uploaded and published successfully!`);
      setSelectedTrainingNdaFile(null);
      fetchTrainingNdaData();
    } catch (err: any) {
      setError(err.message || "Failed to upload Online Training NDA document");
    } finally {
      setIsUploadingTrainingNda(false);
    }
  };
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [loadingContext, setLoadingContext] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [error, setError] = useState<string>("");
  const [success, setSuccess] = useState<string>("");
  const [nextLink, setNextLink] = useState<string | null>(null);
  const [adminRole, setAdminRole] = useState<"super_admin" | "group_admin" | "read_only_admin" | null>(null);
  const [managedGroupIds, setManagedGroupIds] = useState<string[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isReadOnlyAdmin, setIsReadOnlyAdmin] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);

  // Create group form
  const [createGroupForm, setCreateGroupForm] = useState({
    groupType: "" as "" | "mips" | "pyrenees",
    logoId: "",
    siteId: "",
    logoName: "",
    siteName: "",
    description: "",
  });
  const [createGroupAllowedDomains, setCreateGroupAllowedDomains] = useState<string[]>([]);
  const [createGroupDomainInput, setCreateGroupDomainInput] = useState("");
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [assigningArtifactoryGroupId, setAssigningArtifactoryGroupId] = useState<string | null>(null);
  const [assigningArtifactoryPermissionGroupId, setAssignArtifactoryPermissionGroupId] = useState<string | null>(null);
  const [existingArtifactoryPermissionGroup, setExistingArtifactoryPermissionGroup] = useState<PermissionDataType | null>(null);
  const [existingArtifactoryPermissionProductTable, setExistingArtifactoryPermissionProductTable] = useState<ProductTableDataType[] | null>(null);

  const [isLoadingExistingArtifactoryPermissionGroup, setIsLoadingExistingArtifactoryPermissionGroup] = useState<boolean>(false);
  const [isRemovingArtifactoryPermissionGroup, setIsRemovingArtifactoryPermissionGroup] = useState<boolean>(false);

  const [checkingArtifactoryStatusGroupId, setCheckingArtifactoryStatusGroupId] = useState<string | null>(null);
  const [artifactoryAssignedByGroupId, setArtifactoryAssignedByGroupId] = useState<Record<string, boolean>>({});
  const [checkingFnoSiteStatusGroupId, setCheckingFnoSiteStatusGroupId] = useState<string | null>(null);
  const [creatingFnoSiteAccountGroupId, setCreatingFnoSiteAccountGroupId] = useState<string | null>(null);
  const [fnoSiteStatusByGroupId, setFnoSiteStatusByGroupId] = useState<Record<string, FnoSiteAccountStatus>>({});

  // Invite user form (super admin only)
  const [inviteDisplayName, setInviteDisplayName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteGroupId, setInviteGroupId] = useState("");
  const [inviting, setInviting] = useState(false);

  // Create customer local account form (super admin only)
  const [createCustomerForm, setCreateCustomerForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    jobTitle: "",
    streetAddress: "",
    city: "",
    state: "",
    postalCode: "",
    groupId: "",
  });

  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [isCreateCustomerModalOpen, setIsCreateCustomerModalOpen] = useState(false);
  const [createCustomerGroupQuery, setCreateCustomerGroupQuery] = useState("");
  const [showCreateCustomerGroupOptions, setShowCreateCustomerGroupOptions] = useState(false);
  const [open, setOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)

  // Add user form
  const [userEmail, setUserEmail] = useState("");

  const [users, setUsers] = useState<Member[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [entraCustomerQuery, setEntraCustomerQuery] = useState("");
  const [entraCustomerSearchResults, setEntraCustomerSearchResults] = useState<EntraCustomerSearchResult[]>([]);
  const [selectedEntraCustomer, setSelectedEntraCustomer] = useState<EntraCustomerSearchResult | null>(null);
  const [selectedEntraCustomerPartnerGroups, setSelectedEntraCustomerPartnerGroups] = useState<string[]>([]);
  const [searchingEntraCustomers, setSearchingEntraCustomers] = useState(false);
  const [loadingEntraCustomerGroups, setLoadingEntraCustomerGroups] = useState(false);
  const [landingSearchMode, setLandingSearchMode] = useState<"group" | "user">("group");
  const [selectedUserIdsForAdd, setSelectedUserIdsForAdd] = useState<string[]>([]);
  const [selectedMemberIdsForRemove, setSelectedMemberIdsForRemove] = useState<string[]>([]);
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [addingUser, setAddingUser] = useState(false);
  const [removingUsers, setRemovingUsers] = useState(false);
  const [resendingInvitationUserId, setResendingInvitationUserId] = useState<string | null>(null);
  const [resendConfirmMember, setResendConfirmMember] = useState<Member | null>(null);
  const [lastAddUserAudit, setLastAddUserAudit] = useState<AddUserAuditEntry[]>([]);

  // Group-admin assignment state (super admin only)
  const [assignments, setAssignments] = useState<Record<string, GroupAdminAssignment[]>>({});
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [savingAssignments, setSavingAssignments] = useState(false);
  const selectedGroupForAssignment = selectedGroup?.id || "";
  const [selectedAssignmentMap, setSelectedAssignmentMap] = useState<Record<string, boolean>>({});
  const [groupAllowedDomainsByGroup, setGroupAllowedDomainsByGroup] = useState<Record<string, string[]>>({});
  const [selectedGroupAllowedDomains, setSelectedGroupAllowedDomains] = useState<string[]>([]);
  const [groupDomainInput, setGroupDomainInput] = useState("");
  const [domainPolicyNotice, setDomainPolicyNotice] = useState<string>("");
  const [assignmentUserSearchQuery, setAssignmentUserSearchQuery] = useState("");
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [activityLogsLoading, setActivityLogsLoading] = useState(false);
  const [activityLogSearchQuery, setActivityLogSearchQuery] = useState("");
  const [activityLogActionFilter, setActivityLogActionFilter] = useState<"all" | ActivityLogEntry["action"]>("all");
  const [activityLogNextCursor, setActivityLogNextCursor] = useState<string | null>(null);
  const [auditAgreementType, setAuditAgreementType] = useState<"eval" | "training">("eval");
  const [evalAcceptances, setEvalAcceptances] = useState<EvalAgreementAcceptance[]>([]);
  const [evalAcceptancesLoading, setEvalAcceptancesLoading] = useState(false);
  const [evalAcceptanceTicketIdFilter, setEvalAcceptanceTicketIdFilter] = useState("");
  const [evalAcceptanceEmailFilter, setEvalAcceptanceEmailFilter] = useState("");
  const [evalAcceptanceNextCursor, setEvalAcceptanceNextCursor] = useState<string | null>(null);
  const [evalAcceptanceTotal, setEvalAcceptanceTotal] = useState<number | null>(null);
  const [impersonatingEmail, setImpersonatingEmail] = useState<string | null>(null);
  // Filters behind the currently displayed rows - what "Load More" pages with,
  // as opposed to the filter-box state, which may have been edited since.
  const [evalAcceptanceActiveFilters, setEvalAcceptanceActiveFilters] = useState<{
    ticketId: string;
    userEmail: string;
    agreementType: "eval" | "training";
  }>({ ticketId: "", userEmail: "", agreementType: "eval" });
  const latestAuditRequestRef = useRef(0);
  const [panelView, setPanelView] = useState<"group-list" | "workflow" | "agreement" | "training-nda" | "eval-agreement-audit">("group-list");
  const [workflowMode, setWorkflowMode] = useState<"existing" | "create">("existing");
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [refreshingData, setRefreshingData] = useState(false);
  const latestGroupsRequestRef = useRef(0);
  const latestMembersRequestRef = useRef(0);
  const latestUsersRequestRef = useRef(0);
  const latestEntraGroupActionRef = useRef(0);
  const membersAbortControllerRef = useRef<AbortController | null>(null);
  const usersAbortControllerRef = useRef<AbortController | null>(null);
  const [activeEntraGroupAction, setActiveEntraGroupAction] = useState<{
    groupName: string;
    mode: "open" | "manage";
  } | null>(null);

  const selectedGroupMemberEmailSet = new Set(
    members
      .map((member) => (member.mail || "").toLowerCase())
      .filter(Boolean)
  );

  const selectedGroupMemberIdSet = new Set(members.map((member) => member.id));

  // Filter users based on search query and exclude users already in selected group
  const filteredUsers = users.filter(user => {
    const query = userSearchQuery.toLowerCase();
    const normalizedMail = (user.mail || "").toLowerCase();
    const alreadyInSelectedGroup =
      selectedGroupMemberIdSet.has(user.id) ||
      (normalizedMail ? selectedGroupMemberEmailSet.has(normalizedMail) : false);

    if (alreadyInSelectedGroup) {
      return false;
    }

    return (
      user.displayName.toLowerCase().includes(query) ||
      user.mail.toLowerCase().includes(query)
    );
  });

  const filteredAssignmentUsers = members
    .filter((user) => user.mail) // Only include members with email
    .filter((user) => {
      const query = assignmentUserSearchQuery.toLowerCase();
      return (
        user.displayName.toLowerCase().includes(query) ||
        (user.mail?.toLowerCase() || "").includes(query)
      );
    });

  const filteredGroups = groups.filter((group) => {
    const query = groupSearchQuery.trim().toLowerCase();
    if (!query) return true;
    const searchFields = [
      group.displayName,
      group.id,
      group.logoId,
      group.siteId,
      group.logoName,
      group.siteName,
      group.description,
    ];
    return searchFields.some((value) => String(value || "").toLowerCase().includes(query));
  });

  const selectedCreateCustomerGroupName = groups.find(
    (group) => group.id === createCustomerForm.groupId
  )?.displayName || "";

  const filteredCreateCustomerGroupOptions = groups
    .filter((group) => {
      const query = createCustomerGroupQuery.trim().toLowerCase();
      if (!query) return true;
      return group.displayName.toLowerCase().includes(query);
    })
    .slice(0, 12);

  const clearGroupErrorBanner = () => {
    setError((prev) => (/group/i.test(prev) ? "" : prev));
  };

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const normalizeDomain = (domain: string): string => domain.trim().toLowerCase().replace(/^@+/, "");

  const normalizeGroupIdentifier = (value: string): string =>
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-_]+|[-_]+$/g, "");

  const generatedGroupName = `partner-${normalizeGroupIdentifier(createGroupForm.logoId) || "<logo-id>"}-${createGroupForm.groupType || "<group-type>"}-${normalizeGroupIdentifier(createGroupForm.siteId) || "<site-id>"}`;

  const panelInputClass =
    "w-full rounded-lg border border-border bg-card px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/40 focus:border-brand-primary";
  const panelCompactInputClass =
    "w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary/40 focus:border-brand-primary";
  const panelSecondaryButtonClass =
    "inline-flex items-center gap-2 rounded-md border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50 transition-colors";
  const panelGhostButtonClass =
    "px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-md transition-colors disabled:opacity-50";

  const formatStatusLabel = (value?: string | null) => {
    if (!value) return "Unknown";
    return value
      .replace(/_/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase());
  };

  const renderPostAddSyncDetails = (postAddSync?: PostAddSyncResult | null, compact = false) => {
    if (!postAddSync) {
      return <span className="text-xs text-muted-foreground">No sync details recorded.</span>;
    }

    const jsmSync = postAddSync.jsmSync;
    const wrapperClass = compact
      ? "mt-2 rounded-md border border-border/80 bg-muted/30 p-2 text-xs text-muted-foreground"
      : "rounded-lg border border-border/80 bg-muted/30 p-3 text-sm text-muted-foreground";


    return (
      <div className={wrapperClass}>
        <div><span className="font-medium text-foreground">Sync status:</span> {formatStatusLabel(postAddSync.status || (postAddSync.applied ? "applied" : "skipped"))}</div>
        {postAddSync.siteId && <div><span className="font-medium text-foreground">Site ID:</span> {postAddSync.siteId}</div>}
        {typeof postAddSync.fnoPortalGroupAssigned === "boolean" && (
          <div><span className="font-medium text-foreground">FNO Portal Group:</span> {postAddSync.fnoPortalGroupAssigned ? "Added" : "Not added"}</div>
        )}
        {typeof postAddSync.companyNameUpdated === "boolean" && (
          <div><span className="font-medium text-foreground">Company Name:</span> {postAddSync.companyNameUpdated ? "Updated" : "Not updated"}</div>
        )}
        {jsmSync && (
          <>
            <div className="pt-1"><span className="font-medium text-foreground">JSM status:</span> {formatStatusLabel(jsmSync.status || (jsmSync.applied ? "applied" : "skipped"))}</div>
            {jsmSync.orgName && <div><span className="font-medium text-foreground">JSM Org:</span> {jsmSync.orgName}</div>}
            {jsmSync.orgId && <div><span className="font-medium text-foreground">JSM Org ID:</span> {jsmSync.orgId}</div>}
            {jsmSync.accountId && <div className="break-all"><span className="font-medium text-foreground">Jira Account ID:</span> {jsmSync.accountId}</div>}
            {jsmSync.orgStatus && <div><span className="font-medium text-foreground">Org resolution:</span> {formatStatusLabel(jsmSync.orgStatus)}</div>}
            {jsmSync.error && <div className="text-red-300"><span className="font-medium">JSM error:</span> {jsmSync.error}</div>}
          </>
        )}
        {postAddSync.error && <div className="text-red-300"><span className="font-medium">Sync error:</span> {postAddSync.error}</div>}
      </div>
    );
  };

  const renderPermissionMetadataDetails = (
    metadata?: {
      includesPattern?: string | null;
      principals?: {
        groups?: Record<string, string[]>;
      } | null;
      permissionName?: string | null;
      excludesPattern?: string | null;
      repositories?: string[] | null;
      previousPermissionData?: unknown;
      permissionId?: string | null;
      source?: string | null;
    } | null,
    compact = false,
  ): JSX.Element => {
    if (!metadata) {
      return (
        <span className="text-xs text-muted-foreground">
          No permission metadata recorded.
        </span>
      );
    }

    const wrapperClass = compact
      ? "mt-2 rounded-md border border-border/80 bg-muted/30 p-2 text-xs text-muted-foreground"
      : "rounded-lg border border-border/80 bg-muted/30 p-3 text-sm text-muted-foreground";

    const groups = metadata.principals?.groups ?? {};
    const repositories = metadata.repositories ?? [];

    return (
      <div className={wrapperClass}>
        {metadata.permissionName && (
          <div>
            <span className="font-medium text-foreground">Permission:</span>{" "}
            {metadata.permissionName}
          </div>
        )}

        {metadata.permissionId && (
          <div className="break-all">
            <span className="font-medium text-foreground">Permission ID:</span>{" "}
            {metadata.permissionId}
          </div>
        )}

        {metadata.source && (
          <div>
            <span className="font-medium text-foreground">Source:</span>{" "}
            {metadata.source}
          </div>
        )}

        {metadata.includesPattern && (
          <div className="break-all">
            <span className="font-medium text-foreground">
              Includes pattern:
            </span>{" "}
            {metadata.includesPattern}
          </div>
        )}

        {metadata.excludesPattern && (
          <div className="break-all">
            <span className="font-medium text-foreground">
              Excludes pattern:
            </span>{" "}
            {metadata.excludesPattern}
          </div>
        )}

        {repositories.length > 0 && (
          <div className="pt-1">
            <span className="font-medium text-foreground">Repositories:</span>
            <div className="mt-1 space-y-0.5 pl-2">
              {repositories.map((repository) => (
                <div key={repository} className="break-all">
                  {repository}
                </div>
              ))}
            </div>
          </div>
        )}

        {Object.keys(groups).length > 0 && (
          <div className="pt-1">
            <span className="font-medium text-foreground">Groups:</span>

            <div className="mt-1 space-y-1 pl-2">
              {Object.entries(groups).map(([groupId, permissions]) => (
                <div key={groupId}>
                  <div className="break-all font-medium text-foreground/90">
                    {groupId}
                  </div>

                  <div className="pl-2">
                    Permissions: {permissions.join(", ")}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {metadata.previousPermissionData != null && (
          <div className="pt-1">
            <span className="font-medium text-foreground">
              Previous permission data:
            </span>{" "}
            Available
          </div>
        )}
      </div>
    ) as JSX.Element;
  };

  const addGroupAllowedDomain = () => {
    const normalized = normalizeDomain(groupDomainInput);
    if (!normalized) return;
    setSelectedGroupAllowedDomains((prev) => {
      if (prev.includes(normalized)) return prev;
      return [...prev, normalized].sort();
    });
    setGroupDomainInput("");
  };

  const removeGroupAllowedDomain = (domainToRemove: string) => {
    setSelectedGroupAllowedDomains((prev) => prev.filter((domain) => domain !== domainToRemove));
  };

  const addCreateGroupAllowedDomain = () => {
    const normalized = normalizeDomain(createGroupDomainInput);
    if (!normalized) return;
    setCreateGroupAllowedDomains((prev) => {
      if (prev.includes(normalized)) return prev;
      return [...prev, normalized].sort();
    });
    setCreateGroupDomainInput("");
  };

  const removeCreateGroupAllowedDomain = (domainToRemove: string) => {
    setCreateGroupAllowedDomains((prev) => prev.filter((domain) => domain !== domainToRemove));
  };

  const buildAssignmentMap = (groupId: string): Record<string, boolean> =>
    Object.fromEntries(
      (assignments[groupId] || []).map((assignment) => [assignment.email.toLowerCase(), true])
    );

  const buildGroupAllowedDomains = (groupId: string): string[] =>
    (groupAllowedDomainsByGroup[groupId] || []).map((domain) => normalizeDomain(domain)).filter(Boolean);

  const isDirectGroupManagementAllowed = isSuperAdmin || (
    adminRole === "group_admin" && Boolean(selectedGroup && managedGroupIds.includes(selectedGroup.id))
  );

  const selectedGroupAdmins = selectedGroup ? (assignments[selectedGroup.id] || []) : [];
  const selectedGroupAdminEmailSet = new Set(selectedGroupAdmins.map((a) => a.email.toLowerCase()));

  const prioritizedSelectedGroupMembers = [...members].sort((a, b) => {
    const aIsAdmin = selectedGroupAdminEmailSet.has((a.mail || "").toLowerCase()) ? 0 : 1;
    const bIsAdmin = selectedGroupAdminEmailSet.has((b.mail || "").toLowerCase()) ? 0 : 1;
    if (aIsAdmin !== bIsAdmin) return aIsAdmin - bIsAdmin;
    return (a.displayName || "").localeCompare(b.displayName || "");
  });

  const filteredSelectedGroupMembers = prioritizedSelectedGroupMembers.filter((member) => {
    const query = memberSearchQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      (member.displayName || "").toLowerCase().includes(query) ||
      (member.mail || "").toLowerCase().includes(query)
    );
  });

  const enterManageWorkflow = () => {
    if (!selectedGroup) return;
    const groupId = selectedGroup.id;
    setWorkflowMode("existing");
    setPanelView("workflow");
    setActiveTab("create");
    setSelectedAssignmentMap(buildAssignmentMap(groupId));
    // Fetch allowed domains on-demand when managing this group
    fetchGroupAllowedDomains(groupId);
  };

  const enterViewWorkflow = () => {
    if (!selectedGroup) return;
    const groupId = selectedGroup.id;
    setWorkflowMode("existing");
    setPanelView("workflow");
    setActiveTab("create");
    setSelectedAssignmentMap(buildAssignmentMap(groupId));

  };

  const startCreateWorkflow = () => {
    setWorkflowMode("create");
    setPanelView("workflow");
    setActiveTab("create");
    setSelectedGroup(null);
    setMembers([]);
    setSelectedAssignmentMap({});
    setSelectedGroupAllowedDomains([]);
    setGroupDomainInput("");
    setDomainPolicyNotice("");
    setCreateGroupForm({
      groupType: "",
      logoId: "",
      siteId: "",
      logoName: "",
      siteName: "",
      description: "",
    });
    setCreateGroupAllowedDomains([]);
    setCreateGroupDomainInput("");
    setAssignmentUserSearchQuery("");
    setSelectedUserIdsForAdd([]);
    setSelectedMemberIdsForRemove([]);
  };

  const goBackToGroupList = () => {
    setSelectedGroup(null);
    setAssigningArtifactoryGroupId(null)
    setAssignArtifactoryPermissionGroupId(null)
    setExistingArtifactoryPermissionGroup(null)
    setExistingArtifactoryPermissionProductTable(null)
    setIsLoadingExistingArtifactoryPermissionGroup(false)
    setIsRemovingArtifactoryPermissionGroup(false)
    setPanelView("group-list");
    setActiveTab("manage");

  };

  useEffect(() => {
    const initialize = async () => {
      setLoadingContext(true);
      try {
        const response = await http.post(API_ENDPOINTS.ADMIN_CONTEXT, {});

        if (!response.ok) {
          const errorData = await response.json();
          if (response.status === 403) {
            setAccessDenied(true);
            return;
          }
          throw new Error(errorData.detail || "Failed to resolve admin context");
        }

        const data = await response.json();
        setAdminRole(data.role || null);
        setIsSuperAdmin(Boolean(data.isSuperAdmin));
        setIsReadOnlyAdmin(Boolean(data.isReadOnlyAdmin));
        setManagedGroupIds(data.managedGroupIds || []);

        if (data.role === "group_admin") {
          setActiveTab("manage");
        }

        if (data.role !== "read_only_admin") {
          await fetchAssignments();
        }
      } catch (err: any) {
        setError(err.message || "Failed to initialize admin panel");
      } finally {
        setLoadingContext(false);
      }
    };

    initialize();
  }, []);

  useEffect(() => {
    if (!selectedGroupForAssignment) return;
    setSelectedAssignmentMap(buildAssignmentMap(selectedGroupForAssignment));
    setSelectedGroupAllowedDomains(buildGroupAllowedDomains(selectedGroupForAssignment));
  }, [assignments, selectedGroupForAssignment, groupAllowedDomainsByGroup]);

  useEffect(() => {
    if (activeTab !== "logs") return;
    fetchActivityLogs({ reset: true });
  }, [activeTab, selectedGroup?.id]);

  useEffect(() => {
    if (!selectedGroup?.id) return;
    setCreateCustomerForm((prev) => ({
      ...prev,
      groupId: selectedGroup.id,
    }));
    if (!isCreateCustomerModalOpen) {
      setCreateCustomerGroupQuery(selectedGroup.displayName || "");
      setShowCreateCustomerGroupOptions(false);
    }
    fetchArtifactoryAssignmentStatus(selectedGroup.id);
    fetchFnoSiteAccountStatus(selectedGroup.id);
  }, [selectedGroup?.id, selectedGroup?.displayName, isCreateCustomerModalOpen, isSuperAdmin, isReadOnlyAdmin]);

  const fetchUsers = async (groupId?: string) => {
    const requestId = ++latestUsersRequestRef.current;
    usersAbortControllerRef.current?.abort();
    const controller = new AbortController();
    usersAbortControllerRef.current = controller;

    setLoadingUsers(true);
    if (requestId === latestUsersRequestRef.current) {
      setError("");
    }
    setDomainPolicyNotice("");
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_USERS_SEARCH, groupId ? { groupId } : {}, { signal: controller.signal });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to fetch users");
      }

      const data = await response.json();
      /* istanbul ignore next */
      if (requestId !== latestUsersRequestRef.current) {
        return;
      }
      setUsers(data.users || []);
      if (data.message) {
        setDomainPolicyNotice(data.message);
      }
    } catch (err: any) {
      /* istanbul ignore next */
      if (err?.name === "AbortError") {
        return;
      }
      /* istanbul ignore next */
      if (requestId !== latestUsersRequestRef.current) {
        return;
      }
      setError(err.message || "Failed to load users");
    } finally {
      if (requestId === latestUsersRequestRef.current) {
        setLoadingUsers(false);
      }
    }
  };

  const handleSearchEntraCustomers = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = entraCustomerQuery.trim();
    if (query.length < 2) {
      setEntraCustomerSearchResults([]);
      return;
    }

    setSearchingEntraCustomers(true);
    setError("");
    setSelectedEntraCustomer(null);
    setSelectedEntraCustomerPartnerGroups([]);

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_SEARCH, { query });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to search Entra customers");
      }

      const data = await response.json();
      setEntraCustomerSearchResults(data.users || []);
    } catch (err: any) {
      setError(err.message || "Failed to search Entra customers");
    } finally {
      setSearchingEntraCustomers(false);
    }
  };

  const handleSelectEntraCustomer = async (customer: EntraCustomerSearchResult) => {
    setSelectedEntraCustomer(customer);
    setSelectedEntraCustomerPartnerGroups([]);
    setLoadingEntraCustomerGroups(true);
    setError("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_ENTRA_CUSTOMER_PARTNER_GROUPS, { userId: customer.id, email: customer.email });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to fetch customer groups");
      }

      const data = await response.json();
      setSelectedEntraCustomerPartnerGroups(data.partnerGroups || []);
    } catch (err: any) {
      setError(err.message || "Failed to fetch customer groups");
    } finally {
      setLoadingEntraCustomerGroups(false);
    }
  };

  const fetchGroups = async (appendToExisting = false, query = "") => {
    const requestId = ++latestGroupsRequestRef.current;
    const normalizedQuery = query.trim();

    clearGroupErrorBanner();

    const requestBody = {
      query: normalizedQuery,
      limit: GROUPS_PAGE_SIZE,
      nextCursor: appendToExisting ? nextLink : undefined,
    };

    const loadGroupsPage = async () => {
      const response = await http.post(API_ENDPOINTS.ADMIN_GROUPS, requestBody);

      return response;
    };

    if (!appendToExisting) {
      setLoadingGroups(true);
    }
    try {
      const response = await loadGroupsPage();

      if (!response.ok) {
        throw new Error(`Group fetch failed (${ response.status })`);
      }

      const data = await response.json();
      /* istanbul ignore next */
      if (requestId !== latestGroupsRequestRef.current) {
        return;
      }
      const newGroups = data.groups || [];

      // Append to existing or replace
      setGroups((prev) => (appendToExisting ? [...prev, ...newGroups] : newGroups));
      setNextLink(data.nextCursor || null);
      clearGroupErrorBanner();
    } catch (err: any) {
      /* istanbul ignore next */
      if (requestId !== latestGroupsRequestRef.current) {
        return;
      }

      // Group list errors are silent to avoid noisy admin-banner popups.
      if (!appendToExisting) {
        setGroups([]);
        setNextLink(null);
      }

      console.warn("Failed to fetch groups", err);
    } finally {
      if (!appendToExisting && requestId === latestGroupsRequestRef.current) {
        setLoadingGroups(false);
      }
    }
  };

  useEffect(() => {
    if (!groupSearchQuery.trim()) {
      clearGroupErrorBanner();
    }
  }, [groupSearchQuery]);

  useEffect(() => {
    return () => {
      membersAbortControllerRef.current?.abort();
      usersAbortControllerRef.current?.abort();
    };
  }, []);

  const fetchAssignments = async () => {
    setAssignmentsLoading(true);
    let lastError: any = null;
    const retryDelaysMs = [0, 350, 800];

    try {
      for (let attempt = 0; attempt < retryDelaysMs.length; attempt += 1) {
        const waitMs = retryDelaysMs[attempt];
        if (waitMs > 0) {
          await sleep(waitMs);
        }

        try {
          const response = await http.post(API_ENDPOINTS.ADMIN_GROUP_ADMIN_ASSIGNMENTS, {});

          if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || "Failed to load group-admin assignments");
          }

          const data = await response.json();
          const nextAssignments = data.assignments || {};
          const nextGroupAllowedDomains = data.groupAllowedDomains || {};
          const hasAssignments = Object.keys(nextAssignments).length > 0;
          const hasGroupAllowedDomains = Object.keys(nextGroupAllowedDomains).length > 0;
          const shouldRetryForEmptyDomains = hasAssignments && !hasGroupAllowedDomains && attempt < retryDelaysMs.length - 1;

          if (shouldRetryForEmptyDomains) {
            continue;
          }

          if (hasAssignments && !hasGroupAllowedDomains) {
            throw new Error("Group domains are not loaded yet. Please retry in a moment.");
          }

          setAssignments(nextAssignments);
          setGroupAllowedDomainsByGroup(nextGroupAllowedDomains);
          lastError = null;
          break;
        } catch (err: any) {
          lastError = err;
          if (attempt === retryDelaysMs.length - 1) {
            throw err;
          }
        }
      }
    } catch (err: any) {
      const effectiveError = lastError || err;
      setError(effectiveError?.message || "Failed to load group-admin assignments");
    } finally {
      setAssignmentsLoading(false);
    }
  };

  // Fetch allowed domains for a specific group on-demand
  const fetchGroupAllowedDomains = async (groupId: string) => {
    const retryDelaysMs = [0, 350, 800];

    for (let attempt = 0; attempt < retryDelaysMs.length; attempt += 1) {
      const waitMs = retryDelaysMs[attempt];
      if (waitMs > 0) {
        await sleep(waitMs);
      }

      try {
        const response = await http.post(API_ENDPOINTS.ADMIN_GROUP_ALLOWED_DOMAINS, { groupId });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.detail || "Failed to load group domains");
        }

        const data = await response.json();
        const domains = data.allowedDomains || [];

        // If we got empty domains but this isn't the last attempt, retry
        if (domains.length === 0 && attempt < retryDelaysMs.length - 1) {
          continue;
        }

        setGroupAllowedDomainsByGroup((prev) => ({
          ...prev,
          [groupId]: domains,
        }));
        setSelectedGroupAllowedDomains(domains);
        return domains;
      } catch (err: any) {
        /* istanbul ignore next -- retry exhaustion guard */
        if (attempt === retryDelaysMs.length - 1) {
          console.error(`Error fetching domains for group ${ groupId }:`, err);
          setError(`Failed to load domains for group: ${ err.message }`);
          return [];
        }
      }
    }
  };

  const fetchActivityLogs = async ({
    reset,
    query,
    action,
  }: {
    reset: boolean;
    query?: string;
    action?: "all" | "add_user" | "remove_user";
  }) => {
    const resolvedQuery = (query ?? activityLogSearchQuery).trim();
    const resolvedAction = action ?? activityLogActionFilter;
    const resolvedGroupId = selectedGroup?.id || "";

    /* istanbul ignore next -- defensive guard: Activity Logs tab is hidden when !isSuperAdmin */
    if (!isSuperAdmin && !resolvedGroupId) {
      setActivityLogs([]);
      setActivityLogNextCursor(null);
      setError("Select a group to view activity logs.");
      return;
    }

    setError("");
    setActivityLogsLoading(true);
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_ACTIVITY_LOGS, {
        groupId: resolvedGroupId || undefined,
        query: resolvedQuery || undefined,
        action: resolvedAction === "all" ? undefined : resolvedAction,
        limit: 50,
        nextCursor: reset ? undefined : activityLogNextCursor,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to load activity logs");
      }

      const data = await response.json();
      const nextLogs = data.logs || [];
      setActivityLogs((prev) => (reset ? nextLogs : [...prev, ...nextLogs]));
      setActivityLogNextCursor(data.nextCursor || null);
    } catch (err: any) {
      setError(err.message || "Failed to load activity logs");
    } finally {
      setActivityLogsLoading(false);
    }
  };

  const fetchEvalAcceptances = async ({
    reset,
    ticketId,
    userEmail,
    agreementType,
  }: {
    reset: boolean;
    ticketId?: string;
    userEmail?: string;
    agreementType?: "eval" | "training";
  }) => {
    const requestId = ++latestAuditRequestRef.current;
    setError("");
    setEvalAcceptancesLoading(true);

    // A reset starts a new query from the filter boxes (or explicit overrides,
    // which the Reset/toggle buttons need since their setState calls have not applied
    // yet). "Load More" must reuse the filters that produced the current page:
    // the cursor is only valid for the index those filters selected, so pairing
    // it with edited boxes hands e.g. a base-table key to a GSI query, which
    // DynamoDB rejects outright.
    const activeAgreementType = reset
      ? (agreementType ?? auditAgreementType)
      : evalAcceptanceActiveFilters.agreementType;
    const activeTicketId = reset
      ? (ticketId ?? evalAcceptanceTicketIdFilter).trim()
      : evalAcceptanceActiveFilters.ticketId;
    const activeUserEmail = reset
      ? (userEmail ?? evalAcceptanceEmailFilter).trim()
      : evalAcceptanceActiveFilters.userEmail;

    const params = new URLSearchParams({
      limit: "50",
      agreementType: activeAgreementType,
    });
    if (activeTicketId) params.set("ticketId", activeTicketId);
    if (activeUserEmail) params.set("userEmail", activeUserEmail);
    if (!reset && evalAcceptanceNextCursor) params.set("nextCursor", evalAcceptanceNextCursor);

    try {
      const response = await http.get(`${API_ENDPOINTS.ADMIN_AGREEMENT_ACCEPTANCES}?${params.toString()}`);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || "Failed to load audit logs");
      }

      const data = await response.json();
      if (requestId !== latestAuditRequestRef.current) return;

      const nextItems: EvalAgreementAcceptance[] = data.acceptances || [];
      setEvalAcceptances((prev) => (reset ? nextItems : [...prev, ...nextItems]));
      // Committed together and only on success, so the cursor and the filters
      // it belongs to always describe the same query - a failed search must not
      // leave new filters paired with the previous query's cursor.
      setEvalAcceptanceNextCursor(data.nextCursor || null);
      setEvalAcceptanceActiveFilters({
        ticketId: activeTicketId,
        userEmail: activeUserEmail,
        agreementType: activeAgreementType,
      });
      // Total is only sent on the first page of a search; carry the existing
      // value forward across "Load More" clicks instead of clearing it.
      if (reset) {
        setEvalAcceptanceTotal(typeof data.total === "number" ? data.total : null);
      }
    } catch (err: any) {
      if (requestId !== latestAuditRequestRef.current) return;
      setError(err.message || "Failed to load audit logs");
    } finally {
      if (requestId === latestAuditRequestRef.current) {
        setEvalAcceptancesLoading(false);
      }
    }
  };

  const handleAuditAgreementTypeChange = (nextType: "eval" | "training") => {
    if (nextType === auditAgreementType) return;
    setAuditAgreementType(nextType);
    setEvalAcceptanceTicketIdFilter("");
    setEvalAcceptances([]);
    setEvalAcceptanceNextCursor(null);
    setEvalAcceptanceTotal(null);
    fetchEvalAcceptances({ reset: true, agreementType: nextType, ticketId: "" });
  };

  const exportEvalAcceptancesToCSV = () => {
    if (!evalAcceptances.length) return;

    const headers = ["Ticket #", "User Email", "Agreement Version", "Timestamp"];
    const escapeCSV = (value: any) => {
      if (value === null || value === undefined) return '""';
      const stringified = String(value);
      if (stringified.includes(",") || stringified.includes('"') || stringified.includes("\n")) {
        return `"${ stringified.replace(/"/g, '""') }"`;
      }
      return stringified;
    };

    const csvRows = [
      headers.join(","),
      ...evalAcceptances.map((item) => [
        escapeCSV(item.ticketId),
        escapeCSV(item.userEmail),
        escapeCSV(item.agreementVersion),
        escapeCSV(item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"),
      ].join(",")),
    ];

    const csvString = csvRows.join("\n");
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `audit_logs_${evalAcceptanceActiveFilters.agreementType}_${new Date().toISOString().split("T")[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSaveAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupForAssignment) return;

    setSavingAssignments(true);
    setError("");
    setSuccess("");
    try {
      const admins = Object.keys(selectedAssignmentMap).map((email) => ({
        email: email.trim().toLowerCase(),
      }));

      const response = await http.post(API_ENDPOINTS.ADMIN_SET_GROUP_ADMIN_ASSIGNMENTS, {
        groupId: selectedGroupForAssignment,
        admins,
        groupAllowedDomains: selectedGroupAllowedDomains,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to update assignments");
      }

      const data = await response.json();
      setSuccess(data.message || "Assignments updated");
      await fetchAssignments();
    } catch (err: any) {
      setError(err.message || "Failed to update assignments");
    } finally {
      setSavingAssignments(false);
    }
  };

  const loadMoreGroups = async () => {
    if (!nextLink) return;
    await fetchGroups(true, groupSearchQuery); // append to existing
  };

  const fetchGroupMembers = async (groupId: string) => {
    const requestId = ++latestMembersRequestRef.current;
    membersAbortControllerRef.current?.abort();
    const controller = new AbortController();
    membersAbortControllerRef.current = controller;

    setLoadingMembers(true);
    if (requestId === latestMembersRequestRef.current) {
      setError("");
    }
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_GROUP_MEMBERS, { groupId }, { signal: controller.signal });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to fetch members");
      }

      const data = await response.json();
      /* istanbul ignore next */
      if (requestId !== latestMembersRequestRef.current) {
        return;
      }
      setMembers(data.members || []);
    } catch (err: any) {
      /* istanbul ignore next */
      if (err?.name === "AbortError") {
        return;
      }
      /* istanbul ignore next */
      if (requestId !== latestMembersRequestRef.current) {
        return;
      }
      setError(err.message || "Failed to load members");
    } finally {
      if (requestId === latestMembersRequestRef.current) {
        setLoadingMembers(false);
      }
    }
  };

  const handleSelectGroup = (group: Group) => {
    setPanelView("group-list");
    setWorkflowMode("existing");
    setSelectedGroup(group);
    setMembers([]);
    setSelectedUserIdsForAdd([]);
    setSelectedMemberIdsForRemove([]);
    setMemberSearchQuery("");
    fetchGroupMembers(group.id);
    if (!group.displayName.includes("-mips-")) {
      fetchArtifactoryPermission(group)
    }


    fetchArtifactoryAssignmentStatus(group.id);
    fetchFnoSiteAccountStatus(group.id);
    if (!isReadOnlyAdmin) {
      fetchUsers(group.id);
    }
  };

  const resolveGroupByDisplayName = async (groupName: string): Promise<Group | null> => {
    const normalizedName = groupName.trim().toLowerCase();
    if (!normalizedName) return null;

    const localMatch = groups.find((group) => group.displayName.toLowerCase() === normalizedName);
    if (localMatch) return localMatch;

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_GROUPS, { query: groupName.trim(), limit: GROUPS_PAGE_SIZE });

      if (!response.ok) {
        return null;
      }

      const data = await response.json();
      const fetchedGroups: Group[] = data.groups || [];
      const fetchedMatch = fetchedGroups.find((group) => group.displayName.toLowerCase() === normalizedName)
        || fetchedGroups.find((group) => group.displayName.toLowerCase().includes(normalizedName));

      if (!fetchedMatch) {
        return null;
      }

      setGroups((prev) => (prev.some((group) => group.id === fetchedMatch.id) ? prev : [fetchedMatch, ...prev]));
      return fetchedMatch;
    } catch {
      return null;
    }
  };

  const handleSelectPartnerGroupFromEntra = async (groupName: string) => {
    const requestId = ++latestEntraGroupActionRef.current;
    setActiveEntraGroupAction({ groupName, mode: "open" });
    const resolvedGroup = await resolveGroupByDisplayName(groupName);
    /* istanbul ignore next */
    if (requestId !== latestEntraGroupActionRef.current) {
      return;
    }
    setActiveEntraGroupAction(null);
    if (!resolvedGroup) {
      setError(`Group \"${ groupName }\" could not be found in the admin group list.`);
      return;
    }

    setError("");
    handleSelectGroup(resolvedGroup);
  };

  const handleManagePartnerGroupFromEntra = async (groupName: string) => {
    const requestId = ++latestEntraGroupActionRef.current;
    setActiveEntraGroupAction({ groupName, mode: "manage" });
    const resolvedGroup = await resolveGroupByDisplayName(groupName);
    /* istanbul ignore next */
    if (requestId !== latestEntraGroupActionRef.current) {
      return;
    }
    setActiveEntraGroupAction(null);
    if (!resolvedGroup) {
      setError(`Group \"${ groupName }\" could not be found in the admin group list.`);
      return;
    }

    setError("");
    handleSelectGroup(resolvedGroup);
    setWorkflowMode("existing");
    setPanelView("workflow");
    setActiveTab("create");
    setSelectedAssignmentMap(buildAssignmentMap(resolvedGroup.id));
    setSelectedGroupAllowedDomains(buildGroupAllowedDomains(resolvedGroup.id));
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createGroupForm.groupType) {
      setError("Select MIPS or Pyrenees before creating a group.");
      return;
    }
    setCreatingGroup(true);
    setError("");
    setSuccess("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_CREATE_GROUP, {
        displayName: generatedGroupName,
        groupType: createGroupForm.groupType,
        logoId: createGroupForm.logoId,
        siteId: createGroupForm.siteId,
        logoName: createGroupForm.logoName,
        siteName: createGroupForm.siteName,
        description: createGroupForm.description,
        allowedDomains: createGroupAllowedDomains,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to create group");
      }

      const data = await response.json();
      const createdGroup = data.group;
      const createdMetadata = data.metadata || {};
      const createdWarnings = Array.isArray(data.warnings) ? data.warnings.filter(Boolean) : [];
      setSuccess(
        createdWarnings.length > 0
          ? `${ data.message || "Group created successfully!" } Warnings: ${ createdWarnings.join(" | ") }`
          : data.message || "Group created successfully!"
      );

      if (createdGroup?.id) {
        const createdAllowedDomains = createdMetadata.allowedDomains || createGroupAllowedDomains;
        setSelectedGroup({
          id: createdGroup.id,
          displayName: createdGroup.displayName || generatedGroupName,
          mail: createdGroup.mail,
          description: createdGroup.description,
          logoId: createdMetadata.logoId,
          siteId: createdMetadata.siteId,
          logoName: createdMetadata.logoName,
          siteName: createdMetadata.siteName,
          allowedDomains: createdAllowedDomains,
        });
        setWorkflowMode("existing");
        setPanelView("workflow");
        setActiveTab("manage");
        setSelectedAssignmentMap({});
        setSelectedGroupAllowedDomains(createdAllowedDomains);
        setGroupAllowedDomainsByGroup((prev) => ({
          ...prev,
          [createdGroup.id]: createdAllowedDomains,
        }));
        setGroupDomainInput("");
        await fetchGroupMembers(createdGroup.id);
        await fetchUsers(createdGroup.id);
      }

      setCreateGroupForm({
        groupType: "",
        logoId: "",
        siteId: "",
        logoName: "",
        siteName: "",
        description: "",
      });
      setCreateGroupAllowedDomains([]);
      setCreateGroupDomainInput("");

      // Refresh groups list
      await fetchGroups();
    } catch (err: any) {
      setError(err.message || "Failed to create group");
    } finally {
      setCreatingGroup(false);
    }
  };

  const handleAssignArtifactoryPermissionToGroupConfirm = async (group: Group | null) => {
    if (!group?.id) return;

    //setAssignArtifactoryPermissionGroupId(group.id);
    setError("");
    setSuccess("");
    setOpen(true)
    //setConfirmDialogApplyButtonTitle("Assigning....")


  };

  const handleDeleteAssignArtifactoryPermissionToGroupConfirm = async (group: Group | null) => {
    if (!group?.id) return;
    setError("");
    setSuccess("");
    setRemoveOpen(true)
  };

  const fetchArtifactoryPermission = async (group: Group | null) => {

    if (!group?.id) return;

    try {

      setIsLoadingExistingArtifactoryPermissionGroup(true)

      const response = await http.post(API_ENDPOINTS.ADMIN_GET_ARTIFACTORY_PERMISSION_OF_GROUP, { groupId: group.id });

      if (response.ok) {
        const responseData: ArtifactoryPermissionResponseType = await response.json();
        if (
          !responseData.existingPermission.errors ||
          responseData.existingPermission.errors.length === 0
        ) {
          setExistingArtifactoryPermissionGroup(responseData.existingPermission);
          setExistingArtifactoryPermissionProductTable(responseData.product_table);
        }
      } else {
        /* istanbul ignore next */
        setExistingArtifactoryPermissionGroup(null);
        /* istanbul ignore next */
        setExistingArtifactoryPermissionProductTable(null);
        setIsLoadingExistingArtifactoryPermissionGroup(false)
      }
      //dont need to handle response if it is not ok, because it means the group does not have permission assigned yet, we can leave state as it
    }
    catch (e) {
      setExistingArtifactoryPermissionGroup(null);
      setExistingArtifactoryPermissionProductTable(null);
      console.error("Error fetching artifactory permission:", e);
    }
    finally {
      setIsLoadingExistingArtifactoryPermissionGroup(false)
    }
  }


  const handleRemoveAssignArtifactoryPermissionToGroup = async (group: Group | null) => {
    if (!group?.id) return;

    setError("");
    setSuccess("");
    setRemoveOpen(false)
    setIsRemovingArtifactoryPermissionGroup(true)
    console.log("group", group);
    try {

      const response = await http.post(API_ENDPOINTS.ADMIN_REMOVE_ARTIFACTORY_PERMISSION_TO_GROUP, { groupId: group.id });

      if (!response.ok) {

        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to remove group to Artifactory Cloud");

      } else {
        const responseData = await response.json();
        console.log(responseData)
        setExistingArtifactoryPermissionGroup(null)
        setSuccess(responseData.message || `Removed ${ group.displayName } Artifactory Permissions successfully`);
      }

      // const data = await response.json();


    } catch (err: any) {
      setError(err.message || "Failed to remove Artifactory Permission");
    } finally {
      setAssignArtifactoryPermissionGroupId(null);
      setIsRemovingArtifactoryPermissionGroup(false)
    }
  };

  const handleAssignArtifactoryPermissionToGroup = async (group: Group | null) => {
    if (!group?.id) return;

    setAssignArtifactoryPermissionGroupId(group.id);
    setError("");
    setSuccess("");
    setOpen(false)

    trackDatadogAction(ARTIFACTORY_PERMISSION_MODIFIED, {
      page: window.location.pathname,
      feature: "artifactory_permission",
      groupId: group.id,
    });

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_ASSIGN_ARTIFACTORY_PERMISSION_TO_GROUP, { groupId: group.id });


      if (!response.ok) {

        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to assign group to Artifactory Cloud");

      } else {
        const responseData: ArtifactoryPermissionResponseType = await response.json();
        setOpen(false)
        setSuccess(responseData.message);
        if (
          !responseData.existingPermission.errors ||
          responseData.existingPermission.errors.length === 0
        ) {
          setExistingArtifactoryPermissionGroup(responseData.existingPermission);
          setExistingArtifactoryPermissionProductTable(responseData.product_table);
        }
      }

      // const data = await response.json();

    } catch (err: any) {
      setError(err.message || "Failed to assign group to Artifactory Cloud");
    } finally {
      setAssignArtifactoryPermissionGroupId(null);
    }
  };

  const handleAssignGroupToArtifactory = async (group: Group | null) => {
    if (!group?.id) return;

    setAssigningArtifactoryGroupId(group.id);
    setError("");
    setSuccess("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_ASSIGN_GROUP_TO_APPLICATIONS, { groupId: group.id, target: "artifactory_cloud" });

      /* istanbul ignore next */
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to assign group to Artifactory Cloud");
      }

      const data = await response.json();
      setSuccess(data.message || `Assigned ${ group.displayName } to Artifactory Cloud successfully`);
      setArtifactoryAssignedByGroupId((prev) => ({
        ...prev,
        [group.id]: true,
      }));
    } catch (err: any) {
      /* istanbul ignore next */
      setError(err.message || "Failed to assign group to Artifactory Cloud");
    } finally {
      setAssigningArtifactoryGroupId(null);
    }
  };

  const fetchArtifactoryAssignmentStatus = async (groupId: string) => {
    if (!groupId || (!isSuperAdmin && !isReadOnlyAdmin)) return;

    setCheckingArtifactoryStatusGroupId(groupId);
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_GROUP_APPLICATION_STATUS, { groupId });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to fetch Artifactory assignment status");
      }

      const data = await response.json();
      const fullyAssigned = Boolean(data?.statusByTarget?.artifactory_cloud?.fullyAssigned);
      setArtifactoryAssignedByGroupId((prev) => ({
        ...prev,
        [groupId]: fullyAssigned,
      }));
    } catch {
      setArtifactoryAssignedByGroupId((prev) => ({
        ...prev,
        [groupId]: false,
      }));
    } finally {
      setCheckingArtifactoryStatusGroupId((current) => (current === groupId ? null : current));
    }
  };

  const fetchFnoSiteAccountStatus = async (groupId: string) => {
    if (!groupId || (!isSuperAdmin && !isReadOnlyAdmin)) return;

    setCheckingFnoSiteStatusGroupId(groupId);
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_STATUS, { groupId });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to fetch FNO account status");
      }

      const data = await response.json();
      setFnoSiteStatusByGroupId((prev) => ({
        ...prev,
        [groupId]: {
          logoId: data.logoId || "",
          siteId: data.siteId || "",
          logoName: data.logoName || "",
          siteName: data.siteName || "",
          logoAccountExists: Boolean(data.logoAccountExists),
          siteAccountExists: Boolean(data.siteAccountExists),
          canCreateSiteAccount: Boolean(data.canCreateSiteAccount),
        },
      }));
    } catch {
      setFnoSiteStatusByGroupId((prev) => ({
        ...prev,
        [groupId]: {
          logoId: "",
          siteId: "",
          logoAccountExists: false,
          siteAccountExists: false,
          canCreateSiteAccount: false,
        },
      }));
    } finally {
      setCheckingFnoSiteStatusGroupId((current) => (current === groupId ? null : current));
    }
  };

  const handleCreateFnoSiteAccount = async (group: Group | null) => {
    if (!group?.id) return;

    setCreatingFnoSiteAccountGroupId(group.id);
    setError("");
    setSuccess("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_FNO_SITE_ACCOUNT_CREATE, { groupId: group.id });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to create FNO site account");
      }

      const data = await response.json();
      setSuccess(data.message || "FNO site account is present and linked to parent account");
      setFnoSiteStatusByGroupId((prev) => ({
        ...prev,
        [group.id]: {
          logoId: data.logoId || "",
          siteId: data.siteId || "",
          logoAccountExists: Boolean(data.logoAccountExists),
          siteAccountExists: Boolean(data.siteAccountExists),
          canCreateSiteAccount: false,
        },
      }));
    } catch (err: any) {
      setError(err.message || "Failed to create FNO site account");
    } finally {
      setCreatingFnoSiteAccountGroupId(null);
      fetchFnoSiteAccountStatus(group.id);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup || !isDirectGroupManagementAllowed || selectedUserIdsForAdd.length === 0) return;

    setAddingUser(true);
    setError("");
    setSuccess("");
    setLastAddUserAudit([]);

    try {
      const usersToAdd = users.filter((u) => selectedUserIdsForAdd.includes(u.id));
      let successCount = 0;
      const failures: string[] = [];
      const auditEntries: AddUserAuditEntry[] = [];

      for (const user of usersToAdd) {
        try {
          const response = await http.post(API_ENDPOINTS.ADMIN_ADD_USER, {
            groupId: selectedGroup.id,
            userEmail: user.mail,
          });

          if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || `Failed to add ${user.mail}`);
          }
          const data = await response.json();
          auditEntries.push({
            userEmail: user.mail,
            userDisplayName: user.displayName,
            mode: "direct_add",
            message: data.message,
            postAddSync: data.postAddSync,
          });
          successCount += 1;
        } catch (itemError: any) {
          failures.push(itemError?.message || `Failed for ${ user.mail }`);
        }
      }

      setLastAddUserAudit(auditEntries);

      if (successCount > 0) {
        setSuccess(
          failures.length > 0
            ? `${ successCount } user(s) processed. ${ failures.length } failed.`
            : `${ successCount } user(s) processed successfully.`
        );
      } else if (failures.length > 0) {
        throw new Error(failures[0]);
      }

      setSelectedUserIdsForAdd([]);

      // Refresh members list
      await fetchGroupMembers(selectedGroup.id);
    } catch (err: any) {
      setError(err.message || "Failed to add user");
    } finally {
      setAddingUser(false);
    }
  };

  const handleRemoveSelectedUsers = async () => {
    if (!selectedGroup || !isDirectGroupManagementAllowed || selectedMemberIdsForRemove.length === 0) return;
    if (!confirm(`Remove ${selectedMemberIdsForRemove.length} selected user(s) from ${selectedGroup.displayName}?`)) return;

    setRemovingUsers(true);
    setError("");
    setSuccess("");

    try {
      const selectedMembers = members.filter((m) => selectedMemberIdsForRemove.includes(m.id));
      let successCount = 0;
      const failures: string[] = [];

      for (const member of selectedMembers) {
        try {
          const response = await http.post(API_ENDPOINTS.ADMIN_REMOVE_USER, {
            groupId: selectedGroup.id,
            userId: member.id,
          });

          if (!response.ok) {
            const errorData = await response.json();
            throw new Error(errorData.detail || `Failed to remove ${member.displayName}`);
          }
          successCount += 1;
        } catch (itemError: any) {
          failures.push(itemError?.message || `Failed for ${ member.displayName }`);
        }
      }

      if (successCount > 0) {
        setSuccess(
          failures.length > 0
            ? `${ successCount } user(s) processed. ${ failures.length } failed.`
            : `${ successCount } user(s) processed successfully.`
        );
      } else if (failures.length > 0) {
        throw new Error(failures[0]);
      }

      setSelectedMemberIdsForRemove([]);
      await fetchGroupMembers(selectedGroup.id);
    } catch (err: any) {
      setError(err.message || "Failed to process removals");
    } finally {
      setRemovingUsers(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    setError("");
    setSuccess("");
    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_INVITE_USER, {
        displayName: inviteDisplayName,
        email: inviteEmail,
        groupId: inviteGroupId || undefined,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to invite user");
      }

      const data = await response.json();
      const created = data.created;
      const groupOk = data.groupResult?.success;
      let msg = data.message;
      if (inviteGroupId && data.groupResult) {
        msg += groupOk
          ? " and added to group."
          : ` (note: ${ data.groupResult.reason || "could not add to group" })`;
      }
      setSuccess(msg);
      if (created) {
        setInviteDisplayName("");
        setInviteEmail("");
        setInviteGroupId("");
      }
      // Refresh member list if we added to a group
      if (inviteGroupId && groupOk) {
        await fetchGroupMembers(inviteGroupId);
      }
    } catch (err: any) {
      setError(err.message || "Failed to invite user");
    } finally {
      setInviting(false);
    }
  };

  const handleCreateCustomerLocalAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingCustomer(true);
    setError("");
    setSuccess("");

    try {
      const payload = {
        firstName: createCustomerForm.firstName || undefined,
        lastName: createCustomerForm.lastName || undefined,
        email: createCustomerForm.email,
        jobTitle: createCustomerForm.jobTitle || undefined,
        streetAddress: createCustomerForm.streetAddress || undefined,
        city: createCustomerForm.city || undefined,
        state: createCustomerForm.state || undefined,
        postalCode: createCustomerForm.postalCode || undefined,
        groupId: createCustomerForm.groupId || undefined,
      };

      const response = await http.post(API_ENDPOINTS.ADMIN_CREATE_CUSTOMER_LOCAL, payload);

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to create customer local account");
      }

      const data = await response.json();
      if (!data.created) {
        setSuccess(
          data.groupResult?.success
            ? "Customer already exists and was added to the selected group. No invitation was sent."
            : "Customer already exists. No invitation was sent."
        );
      } else if (data.invitation?.sent) {
        setSuccess(`Customer created. Invitation email sent to ${data.userEmail}.`);
      } else {
        setSuccess("Customer created, but the invitation email could not be sent.");
      }

      setCreateCustomerForm({
        firstName: "",
        lastName: "",
        email: "",
        jobTitle: "",
        streetAddress: "",
        city: "",
        state: "",
        postalCode: "",
        groupId: selectedGroup?.id || "",
      });
      setCreateCustomerGroupQuery(selectedGroup?.displayName || "");
      setIsCreateCustomerModalOpen(false);

      // Unblock the form immediately; refreshes run in background.
      setCreatingCustomer(false);

      const selectedGroupId = createCustomerForm.groupId || selectedGroup?.id || "";
      const activeGroupId = data.groupResult?.groupId || selectedGroupId;
      void Promise.allSettled([
        activeGroupId ? fetchGroupMembers(activeGroupId) : Promise.resolve(),
        fetchUsers(selectedGroup?.id),
      ]);
    } catch (err: any) {
      setError(err.message || "Failed to create customer local account");
      setCreatingCustomer(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!selectedGroup || deletingGroup) return;

    const confirmed = confirm(
      `Delete group "${ selectedGroup.displayName }"? This will also remove all admin assignments and related membership requests.`
    );
    if (!confirmed) return;

    setDeletingGroup(true);
    setError("");
    setSuccess("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_DELETE_GROUP, { groupId: selectedGroup.id });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to delete group");
      }

      const data = await response.json();
      setSuccess(data.message || "Group deleted successfully");
      setSelectedGroup(null);
      setMembers([]);
      setSelectedAssignmentMap({});
      setSelectedGroupAllowedDomains([]);
      setGroupDomainInput("");
      setSelectedUserIdsForAdd([]);
      setSelectedMemberIdsForRemove([]);
      setPanelView("group-list");
      setActiveTab("manage");
      await fetchGroups(false);
      await fetchAssignments();
    } catch (err: any) {
      setError(err.message || "Failed to delete group");
    } finally {
      setDeletingGroup(false);
    }
  };

  const handleRefreshSelectedGroupData = async () => {
    if (!selectedGroup) return;

    setRefreshingData(true);
    setError("");
    try {
      await fetchGroupMembers(selectedGroup.id);
      await fetchUsers(selectedGroup.id);
      await fetchAssignments();
      await fetchGroups(false, groupSearchQuery);
      setSuccess("Data refreshed");
    } catch (err: any) {
      /* istanbul ignore next */
      setError(err.message || "Failed to refresh data");
    } finally {
      setRefreshingData(false);
    }
  };

  const handleRemoveUser = async (userId: string, userName: string) => {
    if (!selectedGroup || !isDirectGroupManagementAllowed) return;
    if (!confirm(`Remove ${userName} from ${selectedGroup.displayName}?`)) return;

    setError("");
    setSuccess("");

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_REMOVE_USER, {
        groupId: selectedGroup.id,
        userId,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to remove user");
      }

      const data = await response.json();
      setSuccess(data.message || "User removed successfully!");
      await fetchGroupMembers(selectedGroup.id);
    } catch (err: any) {
      setError(err.message || "Failed to remove user");
    }
  };

  const handleResendInvitation = async (member: Member) => {
    if (!selectedGroup || !isSuperAdmin) return;

    setError("");
    setSuccess("");
    setResendingInvitationUserId(member.id);

    try {
      const response = await http.post(API_ENDPOINTS.ADMIN_RESEND_CUSTOMER_INVITATION, {
        groupId: selectedGroup.id,
        userId: member.id,
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.detail || "Failed to resend invitation");
      }

      const data = await response.json();
      setSuccess(data.message || `Invitation email resent to ${member.mail}`);
    } catch (err: any) {
      setError(err.message || "Failed to resend invitation");
    } finally {
      setResendingInvitationUserId(null);
      setResendConfirmMember(null);
    }
  };

  const permissionPaths =
    existingArtifactoryPermissionGroup?.includesPattern
      ?.split(",")
      .map((path) => path.trim())
      .filter(Boolean) ?? [];

  useEffect(() => {
    if (loadingContext) return;
    const handle = setTimeout(() => {
      fetchGroups(false, groupSearchQuery);
    }, 250);
    return () => clearTimeout(handle);
  }, [groupSearchQuery, loadingContext]);


  let showAssignButton = true
  if (selectedGroup && selectedGroup?.displayName.includes("-mips-")) {
    showAssignButton = false
  }
  const artifactoryPermissionSubtitle = isSuperAdmin ? "Assign artifactory permission to this group" : "View artifactory permission for this group"

  if (accessDenied) {
    const isImpersonatingCustomer = Boolean(
      user?.isImpersonating ||
      (typeof window !== "undefined" && sessionStorage.getItem("impersonated_user_id"))
    );

    if (isImpersonatingCustomer) {
      return (
        <div className="min-h-[calc(100vh-200px)] py-8 px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
          <p className="text-sm text-muted-foreground font-medium">Switching to Customer View...</p>
        </div>
      );
    }

    return (
      <div className="min-h-[calc(100vh-200px)] flex items-center justify-center">
        <div className="max-w-md w-full bg-card shadow-lg rounded-xl border border-border p-8 text-center">
          <Shield className="mx-auto h-12 w-12 text-red-500 mb-4" />
          <h1 className="text-2xl font-bold text-foreground mb-2">Access Denied</h1>
          <p className="text-muted-foreground mb-6">
            You do not have permission to access the admin panel.
          </p>
          <a
            href="/dashboard"
            className="inline-block px-6 py-2 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
          >
            Return to Dashboard
          </a>
        </div>
      </div>
    );
  }

  if (loadingContext) {
    return (
      <div className="min-h-[calc(100vh-200px)] py-8 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    );
  }
  existingArtifactoryPermissionGroup?.name
  return (
    <div>
      {/* Header */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Admin Panel</h1>
            {/* <p className="text-xs text-muted-foreground mt-1">
                Customer Portal &gt; Admin Panel
              </p> */}
          </div>
          <Link
            href="/customerportal"
            className="flex items-center gap-2 px-4 py-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
          >
            <ArrowLeft size={18} />
            <span className="font-medium">Back to Portal</span>
          </Link>
        </div>
        <p className="text-muted-foreground text-sm">
          {adminRole === "super_admin"
            ? "Super Admin: manage all groups, users, and group-admin assignments"
            : adminRole === "read_only_admin"
              ? "Read-only Admin: browse groups and view members only"
              : `Group Admin: add or remove users directly in assigned groups (${managedGroupIds.length} assigned). All changes are logged.`}
        </p>
      </div>

      {/* Alerts */}
      {error && (
        <Alert
          variant="danger"
          description={error}
          onClose={() => {
            /* istanbul ignore next */
            setError("");
          }}
          className="mb-3"
        />
      )}
      {success && (
        <Alert
          variant="success"
          description={success}
          onClose={() => setSuccess("")}
          className="mb-3"
        />
      )}
      {lastAddUserAudit.length > 0 && (
        <div className="mb-6 rounded-lg border border-border bg-card px-4 py-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Latest Add User Sync Details</h3>
              <p className="text-xs text-muted-foreground">Shows where each user was added and the post-add sync status returned by the backend.</p>
            </div>
          </div>
          <div className="space-y-3">
            {lastAddUserAudit.map((entry) => (
              <div key={`${ entry.userEmail }-${ entry.mode }`} className="rounded-lg border border-border/80 bg-muted/20 p-3">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="font-medium text-foreground">{entry.userDisplayName || entry.userEmail}</div>
                    <div className="text-xs text-muted-foreground break-all">{entry.userEmail}</div>
                  </div>
                  <span className="inline-flex w-fit rounded-full px-2 py-1 text-xs font-semibold bg-emerald-100 text-emerald-700">
                    Direct Add
                  </span>
                </div>
                {entry.message && <div className="mt-2 text-sm text-muted-foreground">{entry.message}</div>}
                {renderPostAddSyncDetails(entry.postAddSync)}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top-Level Admin Navigation */}
      {isSuperAdmin && (
        <div className="flex items-center gap-4 border-b border-border mb-6">
          <button
            onClick={() => {
              setPanelView("group-list");
            }}
            className={`px-4 py-3 border-b-2 text-sm font-semibold transition-colors ${ panelView === "group-list" || panelView === "workflow"
              ? "border-brand-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              }`}
          >
            Group Management
          </button>
          <button
            onClick={() => {
              setPanelView("agreement");
              fetchAgreementData();
            }}
            className={`px-4 py-3 border-b-2 text-sm font-semibold transition-colors ${ panelView === "agreement"
              ? "border-brand-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              }`}
          >
            Evaluation Agreement
          </button>
          <button
            onClick={() => {
              setPanelView("training-nda");
              fetchTrainingNdaData();
            }}
            className={`px-4 py-3 border-b-2 text-sm font-semibold transition-colors ${ panelView === "training-nda"
              ? "border-brand-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              }`}
          >
            Online Training NDA
          </button>
          <button
            onClick={() => {
              setPanelView("eval-agreement-audit");
              fetchEvalAcceptances({ reset: true });
            }}
            className={`px-4 py-3 border-b-2 text-sm font-semibold transition-colors ${ panelView === "eval-agreement-audit"
              ? "border-brand-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
              }`}
          >
            Audit Logs
          </button>
        </div>
      )}

      {/* Group List Landing */}
      {panelView === "group-list" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(320px,0.95fr)_minmax(0,1.35fr)]">
          <div className="bg-card rounded-xl border border-border p-5 min-h-[680px]">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-foreground">Search</h2>
              <div className="flex items-end gap-4 border-b border-border">
                <button
                  type="button"
                  onClick={() => setLandingSearchMode("group")}
                  className={`w-24 text-center px-1 pb-2 border-b-2 -mb-px text-xs font-semibold transition-colors ${ landingSearchMode === "group"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
                    }`}
                >
                  Group Search
                </button>
                <button
                  type="button"
                  onClick={() => setLandingSearchMode("user")}
                  className={`w-24 text-center px-1 pb-2 border-b-2 -mb-px text-xs font-semibold transition-colors ${ landingSearchMode === "user"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
                    }`}
                >
                  User Search
                </button>
              </div>
            </div>

            {landingSearchMode === "group" ? (
              <>
                <div className="flex items-center justify-end gap-2 mt-2 mb-3">
                  <button
                    onClick={() => fetchGroups(false, groupSearchQuery)}
                    disabled={loadingGroups}
                    className={panelGhostButtonClass}
                  >
                    {loadingGroups ? "Loading..." : "Refresh"}
                  </button>
                  {isSuperAdmin && (
                    <button
                      onClick={startCreateWorkflow}
                      className="inline-flex items-center gap-2 px-3 py-1.5 text-sm bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                    >
                      <Plus className="w-4 h-4" /> Create
                    </button>
                  )}
                </div>

                <div className="mb-3 relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={groupSearchQuery}
                    onChange={(e) => setGroupSearchQuery(e.target.value)}
                    placeholder="Search by logo/site name, logo/site ID, or group"
                    className={`${ panelInputClass } pl-9 pr-3`}
                  />
                </div>

                {loadingGroups ? (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                  </div>
                ) : filteredGroups.length === 0 ? (
                  <div className="text-center py-16 text-muted-foreground">No groups found</div>
                ) : (
                  <div className="space-y-2 max-h-[620px] overflow-y-auto">
                    {filteredGroups.map((group) => (
                      <button
                        key={group.id}
                        onClick={() => handleSelectGroup(group)}
                        className={`w-full text-left p-4 rounded-lg border transition-colors ${ selectedGroup?.id === group.id
                          ? "border-brand-primary bg-brand-primary/10 shadow-sm"
                          : "border-border bg-card hover:bg-muted/60 hover:border-brand-primary/30"
                          }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="font-semibold text-foreground">
                            {group.logoName || "Unknown Logo"}
                          </div>
                          {selectedGroup?.id === group.id && isDirectGroupManagementAllowed && (
                            <span
                              role="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                enterManageWorkflow();
                              }}
                              className="inline-flex items-center px-2.5 py-1 text-xs font-medium bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                            >
                              Manage
                            </span>
                          )}
                          {selectedGroup?.id === group.id && !isSuperAdmin && isReadOnlyAdmin && (
                            <span
                              role="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                enterViewWorkflow();
                              }}
                              className="inline-flex items-center px-2.5 py-1 text-xs font-medium bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                            >
                              View
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Site: {group.siteName || "Unknown Site"}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1 break-all">
                          Group: {group.displayName}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {!loadingGroups && nextLink && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={loadMoreGroups}
                      className="w-full rounded-md border border-border bg-card py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                    >
                      Load more groups
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-lg border border-border bg-muted/20 p-4">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <h3 className="text-sm font-semibold text-foreground">Find Customer</h3>
                  <span className="text-[11px] text-muted-foreground">Shows partner-* groups only</span>
                </div>
                <form onSubmit={handleSearchEntraCustomers} noValidate className="flex items-center gap-2 mb-3">
                  <div className="relative flex-1 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={entraCustomerQuery}
                      onChange={(e) => setEntraCustomerQuery(e.target.value)}
                      placeholder="Search customer email or prefix"
                      className={`${ panelCompactInputClass } pl-8 py-1.5`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={searchingEntraCustomers || entraCustomerQuery.trim().length < 2}
                    className="inline-flex items-center justify-center rounded-md bg-brand-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-primary/90 disabled:opacity-50 transition-colors"
                  >
                    {searchingEntraCustomers ? "Searching..." : "Search"}
                  </button>
                </form>

                {entraCustomerSearchResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto space-y-1 mb-3">
                    {entraCustomerSearchResults.map((customer) => (
                      <button
                        key={customer.id}
                        type="button"
                        onClick={() => handleSelectEntraCustomer(customer)}
                        className={`w-full text-left rounded-md border px-2.5 py-2 transition-colors ${ selectedEntraCustomer?.id === customer.id
                          ? "border-brand-primary bg-brand-primary/10"
                          : "border-border bg-card hover:bg-muted/60"
                          }`}
                      >
                        <div className="text-xs font-medium text-foreground break-all">{customer.email}</div>
                        <div className="text-xs text-muted-foreground truncate">{customer.displayName}</div>
                      </button>
                    ))}
                  </div>
                )}

                {selectedEntraCustomer && (
                  <div className="rounded-md border border-border bg-card p-3">
                    <div className="text-xs font-semibold text-foreground break-all">{selectedEntraCustomer.email}</div>
                    {selectedEntraCustomer.displayName && (
                      <div className="text-xs text-muted-foreground">{selectedEntraCustomer.displayName}</div>
                    )}
                    <div className="mt-2 text-[11px] text-muted-foreground">Partner groups in Entra ID</div>
                    {loadingEntraCustomerGroups ? (
                      <div className="mt-2 text-xs text-muted-foreground">Loading groups...</div>
                    ) : selectedEntraCustomerPartnerGroups.length === 0 ? (
                      <div className="mt-2 text-xs text-muted-foreground">No partner-* groups found.</div>
                    ) : (
                      <div className="mt-2 max-h-56 overflow-y-auto space-y-1.5">
                        {selectedEntraCustomerPartnerGroups.map((groupName) => {
                          const isSelectedGroup = (selectedGroup?.displayName || "").toLowerCase() === groupName.toLowerCase();
                          const isLoadingOpen =
                            activeEntraGroupAction?.groupName === groupName && activeEntraGroupAction.mode === "open";
                          const isLoadingManage =
                            activeEntraGroupAction?.groupName === groupName && activeEntraGroupAction.mode === "manage";
                          return (
                            <button
                              key={groupName}
                              type="button"
                              onClick={() => handleSelectPartnerGroupFromEntra(groupName)}
                              disabled={isLoadingOpen || isLoadingManage}
                              className={`w-full rounded border px-2.5 py-2 text-left transition-colors ${ isSelectedGroup
                                ? "border-brand-primary bg-brand-primary/10"
                                : "border-border bg-muted/40 hover:bg-muted/60"
                                }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-xs text-foreground break-all">{groupName}</div>
                                {!isReadOnlyAdmin && (
                                  <span
                                    role="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleManagePartnerGroupFromEntra(groupName);
                                    }}
                                    className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                                  >
                                    {isLoadingManage ? "Loading..." : "Manage"}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="bg-card rounded-xl border border-border p-5 min-h-[680px]">
            {!selectedGroup ? (
              <div className="h-full flex flex-col items-start justify-start text-left text-neutral-400 pt-6">
                <Users className="w-10 h-10 mb-3 opacity-50" />
                <p className="text-lg font-medium">Select a group</p>
                <p className="text-sm">Group users and admins will appear here</p>
              </div>
            ) : (
              <>
                <div className="mb-4">
                  <div className="flex items-center justify-end gap-2 mb-3">
                    <button
                      onClick={handleRefreshSelectedGroupData}
                      disabled={refreshingData}
                      className={panelSecondaryButtonClass}
                    >
                      {refreshingData ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                      Refresh
                    </button>
                    {isSuperAdmin && (
                      <button
                        onClick={handleDeleteGroup}
                        disabled={deletingGroup}
                        className="inline-flex items-center gap-2 rounded-md border border-red-500/30 bg-card px-4 py-2 text-sm font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-50 transition-colors"
                      >
                        {deletingGroup ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                        Delete
                      </button>
                    )}
                  </div>
                  <div>
                    <h3
                      className="text-xl md:text-2xl font-bold text-foreground leading-tight whitespace-nowrap overflow-hidden text-ellipsis"
                      title={selectedGroup.displayName}
                    >
                      {selectedGroup.displayName}
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">Users in this group (admins pinned on top)</p>
                  </div>
                </div>

                {loadingMembers ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                  </div>
                ) : (
                  <>
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-muted-foreground mb-2">Search Members</label>
                      <input
                        type="text"
                        value={memberSearchQuery}
                        onChange={(e) => setMemberSearchQuery(e.target.value)}
                        placeholder="Type name or email"
                        className={panelCompactInputClass}
                      />
                    </div>
                    <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
                      {filteredSelectedGroupMembers.map((member) => {
                        const isAdmin = selectedGroupAdminEmailSet.has((member.mail || "").toLowerCase());
                        return (
                          <div key={member.id} className="flex items-center justify-between rounded-xl border border-border bg-muted/30 p-4 transition-colors hover:bg-muted/50">
                            <div>
                              <div className="font-semibold text-lg text-foreground flex items-center gap-2">
                                {member.displayName}
                                {isAdmin && (
                                  <span className="text-sm px-3 py-1 rounded-full border font-medium bg-brand-primary/10 text-brand-primary border-brand-primary/25">
                                    Group Admin
                                  </span>
                                )}
                              </div>
                              <div className="text-sm text-muted-foreground">{member.mail}</div>
                              <button
                                className="inline-flex items-center mt-2 rounded-md bg-brand-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-primary/90 disabled:opacity-50 transition-colors"
                                disabled={impersonatingEmail === member.mail}
                                onClick={async () => {
                                  setImpersonatingEmail(member.mail);
                                  try {
                                    await setImpersonation(member.mail);
                                    clearSessionCache();
                                    // Direct window navigation immediately takes the user to dashboard,
                                    // preventing the admin panel from flashing an access denied state.
                                    window.location.href = '/dashboard';
                                  } catch (err) {
                                    console.error('Failed to set impersonation:', err);
                                    setImpersonatingEmail(null);
                                  }
                                }}
                              >
                                {impersonatingEmail === member.mail ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                                    Switching...
                                  </>
                                ) : (
                                  "View as Customer"
                                )}
                              </button>
                            </div>
                            <div className="text-sm text-muted-foreground">{member.userType}</div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            )}
          </div>

        </div>
      )}

      {/* Workflow */}
      {panelView === "workflow" && (
        <>
          <div className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
            <button onClick={goBackToGroupList} className="hover:text-foreground transition-colors">Groups</button>
            <span>&gt;</span>
            <button
              onClick={() => setActiveTab("create")}
              className="font-medium text-foreground hover:text-brand-primary transition-colors"
            >
              {workflowMode === "create" ? "Create New Group" : (selectedGroup?.displayName || "Manage Group")}
            </button>
            <span>&gt;</span>
            <span className="text-brand-primary font-semibold">
              {activeTab === "create"
                ? "Details"
                : activeTab === "manage"
                  ? "Add/Remove Members"
                  : activeTab === "assignments"
                    ? "Manage Admins"
                    : "Activity Logs"}
            </span>
          </div>

          <div className="bg-card rounded-xl border border-border overflow-hidden">
            <div className="border-b border-border">
              <nav className="flex -mb-px justify-center gap-8 px-6">
                <button
                  onClick={() => setActiveTab("create")}
                  className={`px-2 py-4 border-b-[3px] font-semibold text-lg transition-colors ${ activeTab === "create"
                    ? "border-brand-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-brand-primary/40"
                    }`}
                >
                  Details
                </button>
                {isDirectGroupManagementAllowed && (
                  <button
                    onClick={() => {
                      setActiveTab("manage");
                      if (users.length === 0) fetchUsers(selectedGroup?.id);
                      if (selectedGroup) fetchGroupMembers(selectedGroup.id);
                    }}
                    className={`px-2 py-4 border-b-[3px] font-semibold text-lg transition-colors ${activeTab === "manage"
                      ? "border-brand-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-brand-primary/40"
                      }`}
                  >
                    Add/Remove Members
                  </button>)}
                {isSuperAdmin && (
                  <button
                    onClick={() => setActiveTab("assignments")}
                    className={`px-2 py-4 border-b-[3px] font-semibold text-lg transition-colors ${ activeTab === "assignments"
                      ? "border-brand-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-brand-primary/40"
                      }`}
                  >
                    Manage Admins
                  </button>
                )}
                {isDirectGroupManagementAllowed && (
                  <button
                    onClick={() => {
                      setActiveTab("logs");
                      fetchActivityLogs({ reset: true });
                    }}
                    className={`px-2 py-4 border-b-[3px] font-semibold text-lg transition-colors ${activeTab === "logs"
                      ? "border-brand-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-brand-primary/40"
                      }`}
                  >
                    Activity Logs
                  </button>)}
                {isDirectGroupManagementAllowed && (
                  <button
                    onClick={() => {
                      setActiveTab("impersonation_audit");
                    }}
                    className={`px-2 py-4 border-b-[3px] font-semibold text-lg transition-colors ${activeTab === "impersonation_audit"
                      ? "border-brand-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground hover:border-brand-primary/40"
                      }`}
                  >
                    Impersonation Audit
                  </button>)}
              </nav>
            </div>

            <div className="p-6">
              {/* Manage Groups Tab */}
              {activeTab === "manage" && (
                <div className="max-w-6xl mx-auto space-y-5">
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-2xl font-bold text-foreground">
                          {workflowMode === "create" ? "Add members" : "Add & Remove Members"}
                        </h2>
                        <p className="text-neutral-500 mt-1">{selectedGroup?.displayName || "Select group"}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isSuperAdmin && selectedGroup && (
                          <button
                            type="button"
                            onClick={() => {
                              const prefilledGroupId = selectedGroup.id;
                              const prefilledGroupName = selectedGroup.displayName || "";
                              setCreateCustomerForm((prev) => ({
                                ...prev,
                                groupId: prefilledGroupId,
                              }));
                              setCreateCustomerGroupQuery(prefilledGroupName);
                              setShowCreateCustomerGroupOptions(false);
                              setIsCreateCustomerModalOpen(true);
                            }}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors font-semibold"
                          >
                            <UserPlus className="w-4 h-4" />
                            Create Customer
                          </button>
                        )}
                        {selectedGroup && (
                          <button
                            type="button"
                            onClick={handleRefreshSelectedGroupData}
                            disabled={refreshingData}
                            className={panelSecondaryButtonClass}
                          >
                            {refreshingData ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                            Refresh
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {!selectedGroup ? (
                    <div className="text-center py-16 text-neutral-500 border border-border rounded-xl bg-card">Create or select a group first.</div>
                  ) : (
                    <div className="space-y-4">
                      {domainPolicyNotice && (
                        <div className="border border-amber-300 bg-amber-50 rounded-lg px-4 py-3 text-sm text-amber-800">
                          {domainPolicyNotice}
                        </div>
                      )}

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <div className="border border-border rounded-xl bg-card p-4">
                          <h3 className="text-xl font-semibold text-foreground mb-4">Select Members to Add</h3>
                          <label className="block text-sm font-medium text-muted-foreground mb-2">Search Members</label>
                          <input
                            type="text"
                            value={userSearchQuery}
                            onChange={(e) => setUserSearchQuery(e.target.value)}
                            placeholder="Type name or email"
                            className={panelCompactInputClass}
                          />

                          <div className="mt-3 max-h-[520px] overflow-y-auto space-y-2">
                            {loadingUsers ? (
                              <div className="flex items-center justify-center py-8">
                                <Loader2 className="w-5 h-5 text-brand-primary animate-spin" />
                              </div>
                            ) : filteredUsers.length === 0 ? (
                              <p className="text-sm text-neutral-500 py-6 text-center">No users found</p>
                            ) : (
                              filteredUsers.map((user) => (
                                <div
                                  key={user.id}
                                  className="flex items-center justify-between p-3 border border-border rounded-lg bg-card"
                                >
                                  <label className="flex items-center gap-3 flex-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={selectedUserIdsForAdd.includes(user.id)}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedUserIdsForAdd((prev) => [...prev, user.id]);
                                        } else {
                                          setSelectedUserIdsForAdd((prev) => prev.filter((id) => id !== user.id));
                                        }
                                      }}
                                      className="rounded border-gray-300 text-brand-primary focus:ring-brand-primary"
                                    />
                                    <div>
                                      <div className="font-medium text-foreground">{user.displayName}</div>
                                      <div className="text-xs text-muted-foreground">{user.mail}</div>
                                    </div>
                                  </label>
                                </div>
                              ))
                            )}
                          </div>

                          <form onSubmit={handleAddUser} className="mt-4 space-y-2">
                            {selectedUserIdsForAdd.length > 0 && (
                              <p className="text-xs text-neutral-500">{selectedUserIdsForAdd.length} user(s) selected</p>
                            )}
                            <button
                              type="submit"
                              disabled={!isDirectGroupManagementAllowed || addingUser || selectedUserIdsForAdd.length === 0}
                              className="w-full bg-brand-primary text-white py-2.5 rounded-md hover:bg-brand-primary/90 disabled:opacity-50 transition-colors font-semibold"
                            >
                              {addingUser ? "Submitting..." : workflowMode === "create" ? "Review & Submit" : "Add Selected Users"}
                            </button>
                          </form>
                        </div>

                        <div className="border border-border rounded-xl bg-card p-4">
                          <h3 className="text-xl font-semibold text-foreground">New Members List</h3>
                          <p className="text-muted-foreground mb-4">{members.length} Members</p>

                          <label className="block text-sm font-medium text-muted-foreground mb-2">Search Members</label>
                          <input
                            type="text"
                            value={memberSearchQuery}
                            onChange={(e) => setMemberSearchQuery(e.target.value)}
                            placeholder="Type name or email"
                            className={`${ panelCompactInputClass } mb-3`}
                          />

                          {loadingMembers ? (
                            <div className="flex items-center justify-center py-8">
                              <Loader2 className="w-5 h-5 text-brand-primary animate-spin" />
                            </div>
                          ) : (
                            <>
                              <div className="space-y-2 max-h-[520px] overflow-y-auto">
                                {filteredSelectedGroupMembers.map((member) => {
                                  const isAdmin = selectedGroupAdminEmailSet.has((member.mail || "").toLowerCase());
                                  const isPendingRegistration = member.registrationStatus === "pending";
                                  return (
                                    <div key={member.id} className="flex items-center justify-between gap-2 p-3 border border-border rounded-lg">
                                      <label className="flex items-center gap-3 flex-1 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={selectedMemberIdsForRemove.includes(member.id)}
                                          onChange={(e) => {
                                            if (e.target.checked) {
                                              setSelectedMemberIdsForRemove((prev) => [...prev, member.id]);
                                            } else {
                                              setSelectedMemberIdsForRemove((prev) => prev.filter((id) => id !== member.id));
                                            }
                                          }}
                                          className="rounded border-gray-300 text-brand-primary focus:ring-brand-primary"
                                        />
                                        <div>
                                          <div className="font-medium text-foreground flex items-center gap-2">
                                            {member.displayName}
                                            {isAdmin && (
                                              <span className="text-[11px] px-2 py-0.5 rounded-full border bg-brand-primary/10 text-brand-primary border-brand-primary/25">
                                                Group Admin
                                              </span>
                                            )}
                                            {isPendingRegistration && (
                                              <span className="text-[11px] px-2 py-0.5 rounded-full border bg-amber-100 text-amber-800 border-amber-300">
                                                Pending registration
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-xs text-muted-foreground">{member.mail}</div>
                                        </div>
                                      </label>
                                      {isPendingRegistration && isSuperAdmin && (
                                        <button
                                          onClick={() => setResendConfirmMember(member)}
                                          disabled={resendingInvitationUserId !== null}
                                          className="p-1.5 text-brand-primary bg-brand-primary/10 hover:bg-brand-primary/20 rounded-full transition-colors disabled:opacity-50"
                                          title="Resend invitation"
                                          aria-label={`Resend invitation to ${member.mail}`}
                                        >
                                          {resendingInvitationUserId === member.id ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                          ) : (
                                            <Send className="w-4 h-4" />
                                          )}
                                        </button>
                                      )}
                                      <button
                                        onClick={() => handleRemoveUser(member.id, member.displayName)}
                                        disabled={!isDirectGroupManagementAllowed}
                                        className="p-1.5 text-red-600 bg-red-500/10 hover:bg-red-500/20 rounded-full transition-colors"
                                        title="Remove user"
                                      >
                                        <UserMinus className="w-4 h-4" />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>

                              <div className="mt-4 space-y-2">
                                {selectedMemberIdsForRemove.length > 0 && (
                                  <p className="text-xs text-neutral-500">{selectedMemberIdsForRemove.length} user(s) selected</p>
                                )}
                                <button
                                  type="button"
                                  onClick={handleRemoveSelectedUsers}
                                  disabled={!isDirectGroupManagementAllowed || removingUsers || selectedMemberIdsForRemove.length === 0}
                                  className="w-full bg-red-600 text-white py-2.5 rounded-md hover:bg-red-700 disabled:opacity-50 transition-colors font-semibold"
                                >
                                  {removingUsers ? "Processing..." : "Remove Selected Users"}
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {isSuperAdmin && selectedGroup && (
                        <Modal
                          isOpen={isCreateCustomerModalOpen}
                          onClose={() => {
                            if (!creatingCustomer) {
                              setIsCreateCustomerModalOpen(false);
                            }
                          }}
                          title="Create Customer"
                          maxWidth="max-w-3xl"
                        >
                          <form onSubmit={handleCreateCustomerLocalAccount} className="space-y-4 p-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  First Name <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.firstName}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, firstName: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  Last Name <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.lastName}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, lastName: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  Email <span className="text-red-500">*</span>
                                </label>
                                <input
                                  type="email"
                                  value={createCustomerForm.email}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, email: e.target.value }))}
                                  required
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  Job Title <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.jobTitle}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, jobTitle: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  Street Address <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.streetAddress}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, streetAddress: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  City <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.city}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, city: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  State <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.state}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, state: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium text-muted-foreground mb-2">
                                  Postal Code <span className="text-neutral-400 font-normal">(optional)</span>
                                </label>
                                <input
                                  type="text"
                                  value={createCustomerForm.postalCode}
                                  onChange={(e) => setCreateCustomerForm((prev) => ({ ...prev, postalCode: e.target.value }))}
                                  className={panelCompactInputClass}
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-sm font-medium text-muted-foreground mb-2">
                                Add To Site Group <span className="text-neutral-400 font-normal">(optional)</span>
                              </label>
                              <div className="relative">
                                <input
                                  type="text"
                                  value={createCustomerGroupQuery}
                                  onChange={(e) => {
                                    const value = e.target.value;
                                    setCreateCustomerGroupQuery(value);
                                    setShowCreateCustomerGroupOptions(true);
                                    const selectedName = selectedCreateCustomerGroupName.trim().toLowerCase();
                                    if (value.trim().toLowerCase() !== selectedName) {
                                      setCreateCustomerForm((prev) => ({ ...prev, groupId: "" }));
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key !== "Enter") return;
                                    e.preventDefault();
                                    const query = createCustomerGroupQuery.trim().toLowerCase();
                                    const exact = groups.find(
                                      (group) => group.displayName.trim().toLowerCase() === query
                                    );
                                    if (exact) {
                                      setCreateCustomerForm((prev) => ({ ...prev, groupId: exact.id }));
                                      setCreateCustomerGroupQuery(exact.displayName);
                                    } else if (!query) {
                                      setCreateCustomerForm((prev) => ({ ...prev, groupId: "" }));
                                    }
                                    setShowCreateCustomerGroupOptions(false);
                                  }}
                                  onFocus={() => setShowCreateCustomerGroupOptions(true)}
                                  onBlur={() => {
                                    setTimeout(() => {
                                      setShowCreateCustomerGroupOptions(false);
                                    }, 120);
                                  }}
                                  placeholder="Search by group name"
                                  className={panelCompactInputClass}
                                />

                                {showCreateCustomerGroupOptions && (
                                  <div className="absolute z-20 mt-2 w-full max-h-56 overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCreateCustomerForm((prev) => ({ ...prev, groupId: "" }));
                                        setCreateCustomerGroupQuery("");
                                        setShowCreateCustomerGroupOptions(false);
                                      }}
                                      className="w-full text-left px-3 py-2 text-sm text-muted-foreground hover:bg-muted/60 transition-colors"
                                    >
                                      Do not add to group
                                    </button>

                                    {filteredCreateCustomerGroupOptions.map((group) => (
                                      <button
                                        key={group.id}
                                        type="button"
                                        onClick={() => {
                                          setCreateCustomerForm((prev) => ({ ...prev, groupId: group.id }));
                                          setCreateCustomerGroupQuery(group.displayName);
                                          setShowCreateCustomerGroupOptions(false);
                                        }}
                                        className="w-full text-left px-3 py-2 text-sm text-foreground hover:bg-muted/60 transition-colors"
                                      >
                                        {group.displayName}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {createCustomerForm.groupId && selectedCreateCustomerGroupName && (
                                <p className="text-xs text-muted-foreground mt-2">
                                  Selected: {selectedCreateCustomerGroupName}
                                </p>
                              )}
                            </div>

                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setIsCreateCustomerModalOpen(false)}
                                disabled={creatingCustomer}
                                className={panelSecondaryButtonClass}
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={creatingCustomer}
                                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 disabled:opacity-50 transition-colors font-semibold"
                              >
                                {creatingCustomer ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Creating Customer...
                                  </>
                                ) : (
                                  <>
                                    <UserPlus className="w-4 h-4" />
                                    Create Customer
                                  </>
                                )}
                              </button>
                            </div>
                          </form>
                        </Modal>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Create Group Tab */}
              {activeTab === "create" && (
                <div className="max-w-4xl mx-auto border border-border rounded-xl p-8 bg-card">
                  {workflowMode === "create" ? (
                    <>
                      <h2 className="text-3xl font-bold text-foreground mb-6">Create New Group</h2>
                      <h3 className="text-2xl font-semibold text-brand-primary mb-4">Group Information</h3>
                      <form onSubmit={handleCreateGroup} className="space-y-6">
                        <div className="grid gap-6 md:grid-cols-2">
                          <div className="md:col-span-2">
                            <label htmlFor="create-group-type" className="block text-sm font-medium text-muted-foreground mb-2">
                              Group Type <span className="text-red-500">*</span>
                            </label>
                            <select
                              id="create-group-type"
                              value={createGroupForm.groupType}
                              onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, groupType: e.target.value as "" | "mips" | "pyrenees" }))}
                              required
                              className={panelCompactInputClass}
                            >
                              <option value="" disabled>Select MIPS or Pyrenees</option>
                              <option value="mips">MIPS</option>
                              <option value="pyrenees">Pyrenees</option>
                            </select>
                            <p className="text-xs text-neutral-500 mt-1">Sets the third part of the generated Entra group name.</p>
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-muted-foreground mb-2">
                              Logo ID <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={createGroupForm.logoId}
                              onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, logoId: e.target.value }))}
                              placeholder="e.g., mips"
                              required
                              className={panelCompactInputClass}
                            />
                            <p className="text-xs text-neutral-500 mt-1">Used in the generated Entra group name.</p>
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-muted-foreground mb-2">
                              Site ID <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={createGroupForm.siteId}
                              onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, siteId: e.target.value }))}
                              placeholder="e.g., example-site"
                              required
                              className={panelCompactInputClass}
                            />
                            <p className="text-xs text-neutral-500 mt-1">Stored in AWS and used for post-add user sync.</p>
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-muted-foreground mb-2">
                              Logo Name <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={createGroupForm.logoName}
                              onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, logoName: e.target.value }))}
                              placeholder="e.g., MIPS"
                              required
                              className={panelCompactInputClass}
                            />
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-muted-foreground mb-2">
                              Site Name <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={createGroupForm.siteName}
                              onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, siteName: e.target.value }))}
                              placeholder="e.g., Example Plant"
                              required
                              className={panelCompactInputClass}
                            />
                          </div>
                        </div>

                        <div className="rounded-lg border border-border bg-muted/40 px-4 py-3">
                          <div className="text-sm text-muted-foreground mb-1">Generated Group Name</div>
                          <div className="font-mono text-sm text-foreground break-all">{generatedGroupName}</div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-muted-foreground mb-2">
                            Allowed Email Domains <span className="text-red-500">*</span>
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={createGroupDomainInput}
                              onChange={(e) => setCreateGroupDomainInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addCreateGroupAllowedDomain();
                                }
                              }}
                              placeholder="e.g., partner.com"
                              className={`${ panelCompactInputClass } flex-1`}
                            />
                            <button
                              type="button"
                              onClick={addCreateGroupAllowedDomain}
                              className="px-4 py-2 border border-brand-primary text-brand-primary rounded-md hover:bg-brand-primary/5 transition-colors"
                            >
                              Add Domain
                            </button>
                          </div>
                          <p className="text-xs text-neutral-500 mt-1">Users can only be added from these domains after creation.</p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {createGroupAllowedDomains.length === 0 ? (
                              <span className="text-sm text-neutral-500">No domains added yet.</span>
                            ) : (
                              createGroupAllowedDomains.map((domain) => (
                                <span key={domain} className="inline-flex items-center gap-2 rounded-full bg-brand-primary/10 px-3 py-1 text-sm text-brand-primary">
                                  @{domain}
                                  <button
                                    type="button"
                                    onClick={() => removeCreateGroupAllowedDomain(domain)}
                                    className="text-brand-primary/80 hover:text-brand-primary"
                                    aria-label={`Remove ${ domain }`}
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </span>
                              ))
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-muted-foreground mb-2">
                            Notes (Optional)
                          </label>
                          <textarea
                            value={createGroupForm.description}
                            onChange={(e) => setCreateGroupForm((prev) => ({ ...prev, description: e.target.value }))}
                            placeholder="Operational notes for this group"
                            rows={5}
                            maxLength={1024}
                            className={panelCompactInputClass}
                          />
                          <p className="text-xs text-neutral-500 mt-1">
                            {createGroupForm.description.length}/1024 characters
                          </p>
                        </div>

                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                          Group creation no longer assigns Artifactory automatically. Use the separate Artifactory button after creation.
                        </div>

                        <button
                          type="submit"
                          disabled={creatingGroup || !createGroupForm.groupType || createGroupAllowedDomains.length === 0}
                          className="ml-auto flex items-center justify-center gap-2 px-8 py-3 bg-brand-primary text-white rounded-lg hover:bg-brand-primary/90 disabled:opacity-50 transition-colors font-semibold"
                        >
                          {creatingGroup ? (
                            <>
                              <Loader2 className="w-5 h-5 animate-spin" />
                              Creating Group...
                            </>
                          ) : (
                            <>
                              <Plus className="w-5 h-5" />
                              Create Group
                            </>
                          )}
                        </button>
                      </form>
                    </>
                  ) : (
                    <>
                      <h2 className="text-2xl font-bold text-foreground mb-4">{selectedGroup?.displayName || "Group Details"}</h2>
                      <h3 className="text-xl font-semibold text-brand-primary mb-4">Details</h3>

                      <div className="space-y-4">
                        <div
                          className={`rounded-lg px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between ${ selectedGroup?.id && artifactoryAssignedByGroupId[selectedGroup.id]
                            ? "border border-emerald-400/70 bg-emerald-100/80 dark:border-emerald-500/60 dark:bg-emerald-950/35"
                            : "border border-border bg-muted/40"
                            }`}
                        >
                          <div>
                            <div
                              className={`text-sm font-medium ${ selectedGroup?.id && artifactoryAssignedByGroupId[selectedGroup.id]
                                ? "text-emerald-900 dark:text-emerald-100"
                                : "text-foreground"
                                }`}
                            >
                              Artifactory Status:{" "}
                              {selectedGroup?.id && checkingArtifactoryStatusGroupId === selectedGroup.id
                                ? "Checking..."
                                : selectedGroup?.id && artifactoryAssignedByGroupId[selectedGroup.id]
                                  ? "Assigned"
                                  : "Not Assigned"}
                            </div>
                          </div>
                          {isSuperAdmin && selectedGroup?.id && !artifactoryAssignedByGroupId[selectedGroup.id] && (
                            <button
                              type="button"
                              onClick={() => handleAssignGroupToArtifactory(selectedGroup)}
                              disabled={!selectedGroup?.id || assigningArtifactoryGroupId === selectedGroup?.id || checkingArtifactoryStatusGroupId === selectedGroup?.id}
                              className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-primary px-4 py-2 text-sm font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:opacity-50"
                            >
                              {assigningArtifactoryGroupId === selectedGroup?.id ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Assigning...
                                </>
                              ) : (
                                <>
                                  <Shield className="w-4 h-4" />
                                  Add Group To Artifactory
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        <div
                          className={`rounded-lg px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between ${ selectedGroup?.id && fnoSiteStatusByGroupId[selectedGroup.id]?.siteAccountExists
                            ? "border border-emerald-400/70 bg-emerald-100/80 dark:border-emerald-500/60 dark:bg-emerald-950/35"
                            : "border border-border bg-muted/40"
                            }`}
                        >
                          <div>
                            <div
                              className={`text-sm font-medium ${ selectedGroup?.id && fnoSiteStatusByGroupId[selectedGroup.id]?.siteAccountExists
                                ? "text-emerald-900 dark:text-emerald-100"
                                : "text-foreground"
                                }`}
                            >
                              FNO Account Status:{" "}
                              {selectedGroup?.id && checkingFnoSiteStatusGroupId === selectedGroup.id
                                ? "Checking..."
                                : selectedGroup?.id && fnoSiteStatusByGroupId[selectedGroup.id]?.siteAccountExists
                                  ? "Assigned"
                                  : "Not Assigned"}
                            </div>
                            {selectedGroup?.id && checkingFnoSiteStatusGroupId !== selectedGroup.id && fnoSiteStatusByGroupId[selectedGroup.id] && !fnoSiteStatusByGroupId[selectedGroup.id].logoAccountExists && (
                              <div className="mt-1 text-xs text-amber-300">Parent logo account is missing in FNO (it will be created automatically).</div>
                            )}
                          </div>
                          {isSuperAdmin && selectedGroup?.id && !fnoSiteStatusByGroupId[selectedGroup.id]?.siteAccountExists && (
                            <button
                              type="button"
                              onClick={() => handleCreateFnoSiteAccount(selectedGroup)}
                              disabled={
                                !selectedGroup?.id ||
                                checkingFnoSiteStatusGroupId === selectedGroup?.id ||
                                creatingFnoSiteAccountGroupId === selectedGroup?.id
                              }
                              className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-primary px-4 py-2 text-sm font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:opacity-50"
                            >
                              {creatingFnoSiteAccountGroupId === selectedGroup?.id ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Creating...
                                </>
                              ) : (
                                <>
                                  <Plus className="w-4 h-4" />
                                  Create Account in FNO
                                </>
                              )}
                            </button>
                          )}
                        </div>
                        <div className="rounded-lg border border-border bg-muted/40 px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                          <div>
                            <div className="text-sm font-medium text-foreground">Artifactory Permission</div>
                            <div className="text-sm text-muted-foreground">{artifactoryPermissionSubtitle}.</div>
                            {showAssignButton === true && existingArtifactoryPermissionGroup && (
                              <a
                                onClick={() => setPathPopupOpen(true)}
                                className="text-sm text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                              >
                                {existingArtifactoryPermissionGroup.name}
                              </a>
                            )}
                            {existingArtifactoryPermissionGroup && existingArtifactoryPermissionProductTable && existingArtifactoryPermissionProductTable.length > 0 && (
                              <PathModal
                                open={pathPopupOpen}
                                onClose={() => setPathPopupOpen(false)}
                                paths={permissionPaths}
                                productTableData={existingArtifactoryPermissionProductTable}
                              />)}
                          </div>
                          {showAssignButton === true && isLoadingExistingArtifactoryPermissionGroup === true && (
                            <div className="flex items-center gap-0.5">
                              <Loader2 className="h-4 w-4 animate-spin text-brand-primary" />
                              <span>Checking existing permission...</span>
                            </div>
                          )}
                          {showAssignButton === false && (
                            <button
                              type="button"
                              disabled={true}
                              className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-primary px-4 py-2 text-sm font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:bg-gray-300 disabled:border-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed"
                            >
                              {(
                                <>
                                  <Shield className="w-4 h-4" />
                                  {existingArtifactoryPermissionGroup ? "Update Artifactory Permissions To Group" : "Add Artifactory Permissions To Group"}
                                </>
                              )}
                            </button>
                          )}

                          {showAssignButton == true && isLoadingExistingArtifactoryPermissionGroup === false && (isSuperAdmin || (isReadOnlyAdmin && !!existingArtifactoryPermissionGroup)) && (
                            <button
                              type="button"
                              onClick={() => handleAssignArtifactoryPermissionToGroupConfirm(selectedGroup)}
                              disabled={!selectedGroup?.id || assigningArtifactoryPermissionGroupId === selectedGroup?.id}
                              className="inline-flex items-center justify-center gap-2 rounded-lg border border-brand-primary px-4 py-2 text-sm font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:opacity-50"
                            >
                              {assigningArtifactoryPermissionGroupId === selectedGroup?.id ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Assigning...
                                </>
                              ) : (
                                <>
                                  <Shield className="w-4 h-4" />
                                  {existingArtifactoryPermissionGroup ? "Update Artifactory Permissions To Group" : "Add Artifactory Permissions To Group"}
                                </>
                              )}
                            </button>)}
                          {isLoadingExistingArtifactoryPermissionGroup === false && existingArtifactoryPermissionGroup && isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAssignArtifactoryPermissionToGroupConfirm(selectedGroup)}
                              disabled={!selectedGroup?.id || assigningArtifactoryPermissionGroupId === selectedGroup?.id}
                              className="inline-flex hidden items-center justify-center gap-2 rounded-lg border border-brand-primary px-4 py-2 text-sm font-semibold text-brand-primary hover:bg-brand-primary/5 disabled:opacity-50"
                            >
                              {isRemovingArtifactoryPermissionGroup === true ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Removing...
                                </>
                              ) : (
                                <>
                                  <Trash2 className="h-5 w-5" />
                                </>
                              )}
                            </button>)}
                          <ConfirmDialog
                            open={open}
                            title="Provision Artifactory Permission"
                            message="Are you sure you want to apply the Artifactory permission to this group?."
                            confirmText="Apply"
                            cancelText="Cancel"
                            onCancel={() => setOpen(false)}
                            onConfirm={() => handleAssignArtifactoryPermissionToGroup(selectedGroup)}
                          />
                          <ConfirmDialog
                            open={removeOpen}
                            title="Remove Artifactory Permission"
                            message="Are you sure you want to remove artifactory permission from this group?"
                            confirmText="Remove"
                            cancelText="Cancel"
                            onCancel={() => setRemoveOpen(false)}
                            onConfirm={() => handleRemoveAssignArtifactoryPermissionToGroup(selectedGroup)}
                          />
                        </div>
                        <div>
                          <div className="text-sm text-muted-foreground">Group Name</div>
                          <div className="text-lg font-semibold text-foreground">{selectedGroup?.displayName || "-"}</div>
                        </div>
                        <div>
                          <div className="text-sm text-muted-foreground">Description</div>
                          <div className="text-foreground">{selectedGroup?.description || "No description provided"}</div>
                        </div>
                        <div>
                          <div className="text-sm text-muted-foreground mb-2">Current Members ({members.length})</div>
                          <div className="space-y-2 max-h-[360px] overflow-y-auto">
                            {prioritizedSelectedGroupMembers.map((member) => {
                              const isAdmin = selectedGroupAdminEmailSet.has((member.mail || "").toLowerCase());
                              return (
                                <div key={member.id} className="flex items-center justify-between px-4 py-3 border border-border rounded-lg">
                                  <div>
                                    <div className="font-medium text-foreground">{member.displayName}</div>
                                    <div className="text-sm text-muted-foreground">{member.mail}</div>
                                  </div>
                                  {isAdmin && (
                                    <span className="text-xs px-2 py-1 rounded-full border bg-brand-primary/10 text-brand-primary border-brand-primary/25">
                                      Group Admin
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        {isSuperAdmin && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setActiveTab("manage")}
                              className="px-6 py-2.5 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors font-semibold"
                            >
                              Continue to Add/Remove Members
                            </button>
                          </div>)
                        }
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Group Admin Assignments Tab (super admin only) */}
              {activeTab === "assignments" && isSuperAdmin && (
                <div className="max-w-4xl mx-auto space-y-6">
                  {/* Assignment Form */}
                  <div className="bg-card border border-border rounded-lg p-6">
                    <h3 className="text-lg font-semibold text-foreground mb-4">Add Group Admins</h3>

                    <form onSubmit={handleSaveAssignments} className="space-y-5">
                      {/* User Selection */}
                      {selectedGroupForAssignment && (
                        <div>
                          <div className="mb-4 p-3 rounded-lg border border-brand-primary/25 bg-brand-primary/5">
                            <h4 className="text-sm font-semibold text-foreground mb-2">Group Allowed Domains (Mandatory)</h4>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={groupDomainInput}
                                onChange={(e) => setGroupDomainInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    addGroupAllowedDomain();
                                  }
                                }}
                                placeholder="Add domain (e.g., partner.com)"
                                className={panelCompactInputClass}
                              />
                              <button
                                type="button"
                                onClick={addGroupAllowedDomain}
                                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" /> Add
                              </button>
                            </div>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {selectedGroupAllowedDomains.length === 0 ? (
                                <span className="text-[11px] text-brand-primary">No group domains configured. Nobody can be added to this group until at least one domain is set.</span>
                              ) : (
                                selectedGroupAllowedDomains.map((domain) => (
                                  <span key={`group-domain-${ domain }`} className="inline-flex items-center gap-1 px-2 py-1 text-xs bg-card border border-brand-primary/30 text-brand-primary rounded-full">
                                    @{domain}
                                    <button
                                      type="button"
                                      onClick={() => removeGroupAllowedDomain(domain)}
                                      className="text-brand-primary hover:text-red-600"
                                      aria-label={`Remove ${ domain }`}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                ))
                              )}
                            </div>
                          </div>

                          <label className="block text-sm font-medium text-muted-foreground mb-2">Search & Add Admins</label>
                          <input
                            type="text"
                            value={assignmentUserSearchQuery}
                            onChange={(e) => setAssignmentUserSearchQuery(e.target.value)}
                            placeholder="Type name or email..."
                            className={`${ panelInputClass } mb-3`}
                          />

                          <div className="max-h-72 overflow-y-auto rounded-lg border border-border bg-muted/30 divide-y divide-border">
                            {loadingUsers ? (
                              <div className="flex items-center justify-center py-8">
                                <Loader2 className="w-5 h-5 text-brand-primary animate-spin" />
                              </div>
                            ) : filteredAssignmentUsers.length === 0 ? (
                              <div className="px-4 py-8 text-sm text-neutral-500 text-center">
                                {members.length === 0 ? "No group members available" : "No matching members found"}
                              </div>
                            ) : (
                              filteredAssignmentUsers.map((user, idx) => {
                                const normalizedEmail = (user.mail || "").toLowerCase();
                                const checked = Boolean(selectedAssignmentMap[normalizedEmail]);
                                return (
                                  <div
                                    key={user.id}
                                    className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-brand-primary/10 ${ idx % 2 === 0 ? 'bg-card' : 'bg-muted/30' }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      aria-label={`Assign ${user.displayName || user.mail} as Group Admin`}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedAssignmentMap((prev) => ({
                                            ...prev,
                                            [normalizedEmail]: true,
                                          }));
                                        } else {
                                          setSelectedAssignmentMap((prev) => {
                                            const next = { ...prev };
                                            delete next[normalizedEmail];
                                            return next;
                                          });
                                        }
                                      }}
                                      className="rounded border-gray-300 text-brand-primary focus:ring-brand-primary cursor-pointer w-4 h-4"
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="font-medium text-foreground text-sm">{user.displayName}</div>
                                      <div className="text-xs text-muted-foreground">{user.mail}</div>
                                    </div>
                                    {checked && (
                                      <span className="rounded-full border border-brand-primary/25 bg-brand-primary/10 px-3 py-1.5 text-xs font-medium text-brand-primary">
                                        Group Admin
                                      </span>
                                    )}
                                  </div>
                                );
                              })
                            )}
                          </div>

                          {/* Summary Stats */}
                          <div className="mt-4">
                            <div className="px-4 py-3 bg-muted rounded-lg border border-border">
                              <div className="text-2xl font-bold text-foreground">{Object.keys(selectedAssignmentMap).length}</div>
                              <div className="text-xs text-muted-foreground">Group Admins selected</div>
                            </div>
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={savingAssignments || !selectedGroupForAssignment}
                        className="w-full px-6 py-2.5 bg-brand-primary text-white rounded-lg hover:bg-brand-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
                      >
                        {savingAssignments ? <span className="flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Saving...</span> : "Save Assignments"}
                      </button>
                    </form>
                  </div>

                  {/* Current Assignments - Only for selected group */}
                  {selectedGroupForAssignment && (
                    <div className="bg-card border border-border rounded-lg p-6">
                      <h3 className="text-lg font-semibold text-foreground mb-4">Current Group Admins</h3>
                      <div className="mb-4 p-3 rounded-lg border border-border bg-muted/50">
                        <div className="text-xs text-neutral-500 mb-1">Group Allowed Domains</div>
                        {(groupAllowedDomainsByGroup[selectedGroupForAssignment] || []).length === 0 ? (
                          <div className="text-sm text-red-600">None configured. Add-user actions are blocked for this group.</div>
                        ) : (
                          <div className="text-sm text-neutral-800">
                            {(groupAllowedDomainsByGroup[selectedGroupForAssignment] || []).map((domain) => `@${ domain }`).join(", ")}
                          </div>
                        )}
                      </div>
                      {assignmentsLoading ? (
                        <div className="flex items-center gap-2 text-muted-foreground py-8">
                          <Loader2 className="w-5 h-5 animate-spin" /> Loading...
                        </div>
                      ) : (
                        <div>
                          {(assignments[selectedGroupForAssignment] || []).length === 0 ? (
                            <p className="text-muted-foreground py-6 text-center bg-muted rounded-lg">No Group Admins assigned. Super Admins can manage this group.</p>
                          ) : (
                            <div className="space-y-2">
                              {(assignments[selectedGroupForAssignment] || []).map((admin) => (
                                <div
                                  key={`${selectedGroupForAssignment}-${admin.email}`}
                                  className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-muted/30 border border-border"
                                >
                                  <Shield className="w-4 h-4 text-brand-primary shrink-0" />
                                  <div className="flex-1 min-w-0 text-sm font-medium text-foreground truncate">{admin.email}</div>
                                  <span className="text-xs font-medium text-brand-primary">Group Admin</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Invite User Tab (super admin only) */}
              {activeTab === "invite" && isSuperAdmin && (
                <div className="max-w-2xl mx-auto space-y-6">
                  <div className="bg-gradient-to-r from-brand-primary/10 to-brand-primary/5 border border-brand-primary/25 rounded-lg p-4">
                    <p className="text-sm text-brand-primary">Invite an external user to Entra ID. They will receive an invitation email. Optionally assign them to a group immediately.</p>
                  </div>

                  <div className="bg-card border border-border rounded-lg p-6">
                    <h3 className="text-lg font-semibold text-foreground mb-5">Invite External User</h3>
                    <form onSubmit={handleInviteUser} className="space-y-5">
                      <div>
                        <label className="block text-sm font-medium text-muted-foreground mb-2">
                          Display Name <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={inviteDisplayName}
                          onChange={(e) => setInviteDisplayName(e.target.value)}
                          placeholder="e.g., John Smith"
                          required
                          className={panelInputClass}
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-muted-foreground mb-2">
                          Email Address <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="e.g., john@example.com"
                          required
                          className={panelInputClass}
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-muted-foreground mb-2">
                          Add to Group <span className="text-neutral-400 font-normal">(optional)</span>
                        </label>
                        <select
                          value={inviteGroupId}
                          onChange={(e) => setInviteGroupId(e.target.value)}
                          className={panelInputClass}
                        >
                          <option value="">No group — invite only</option>
                          {groups.map((group) => (
                            <option key={group.id} value={group.id}>
                              {group.displayName}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="submit"
                        disabled={inviting}
                        className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-brand-primary text-white rounded-lg hover:bg-brand-primary/90 disabled:opacity-50 transition-colors font-medium"
                      >
                        {inviting ? (
                          <><Loader2 className="w-5 h-5 animate-spin" /> Sending Invitation...</>
                        ) : (
                          <><Mail className="w-5 h-5" /> Send Invitation</>
                        )}
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {activeTab === "logs" && (
                <div className="max-w-6xl mx-auto space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-muted-foreground mb-2">Search</label>
                      <input
                        type="text"
                        value={activityLogSearchQuery}
                        onChange={(e) => setActivityLogSearchQuery(e.target.value)}
                        placeholder="Actor/target name, email, group"
                        className={panelCompactInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-muted-foreground mb-2">Action</label>
                      <select
                        value={activityLogActionFilter}
                        onChange={(e) => setActivityLogActionFilter(e.target.value as "all" | ActivityLogEntry["action"])}
                        className={panelCompactInputClass}
                      >
                        <option value="all">All actions</option>
                        <option value="add_user">Add user</option>
                        <option value="remove_user">Remove user</option>
                        <option value="create_permission">Artifactory Permission</option>
                        <option value="resend_invitation">Resend invitation</option>
                      </select>
                    </div>
                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        onClick={() => fetchActivityLogs({ reset: true })}
                        className="px-4 py-2 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                      >
                        Search
                        {activityLogsLoading && <Loader2 className="w-4 h-4 ml-2 inline-block animate-spin" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActivityLogSearchQuery("");
                          setActivityLogActionFilter("all");
                          fetchActivityLogs({ reset: true, query: "", action: "all" });
                        }}
                        className="px-4 py-2 border border-border rounded-md hover:bg-muted transition-colors"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {selectedGroup && (
                    <p className="text-xs text-neutral-500">Showing logs for group: {selectedGroup.displayName}</p>
                  )}

                  <div className="border border-border rounded-xl overflow-hidden bg-card">
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-border">
                        <thead className="bg-muted/60">
                          <tr>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">When</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Action</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Performed By</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Performed On</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Group</th>
                            <th className="px-3 py-2 text-left text-xs font-semibold text-muted-foreground">Sync Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {activityLogs.map((log) => (
                            <tr key={log.logId}>
                              <td className="px-3 py-3 text-sm text-muted-foreground whitespace-nowrap">
                                {log.timestamp ? new Date(log.timestamp).toLocaleString() : "-"}
                              </td>
                              <td className="px-3 py-3 text-sm">
                                <span
                                  className={`px-2 py-1 rounded-full text-xs font-semibold ${log.action === "add_user"
                                      ? "bg-emerald-100 text-emerald-700"
                                      : log.action === "resend_invitation"
                                        ? "bg-amber-100 text-amber-800"
                                      : log.action === "create_permission"
                                        ? log.outcome === "failure"
                                          ? "bg-red-100 text-red-700"
                                          : "bg-blue-100 text-blue-700"
                                        : "bg-red-100 text-red-700"
                                    }`}
                                >
                                  {log.action === "add_user"
                                    ? "Add User"
                                    : log.action === "resend_invitation"
                                      ? log.metadata?.invitationSent === false
                                        ? "Resend Invitation failed"
                                        : "Resend Invitation"
                                    : log.action === "create_permission"
                                      ? log.outcome === "failure"
                                        ? "Provision Artifactory Permission failed"
                                        : "Provision Artifactory Permission"
                                      : "Remove User"}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-sm text-muted-foreground">
                                <div className="font-medium text-foreground">{log.actorName || "-"}</div>
                                <div className="text-xs text-muted-foreground break-all">{log.actorEmail || "-"}</div>
                              </td>
                              <td className="px-3 py-3 text-sm text-muted-foreground">
                                <div className="font-medium text-foreground">{log.targetName || "-"}</div>
                                <div className="text-xs text-muted-foreground break-all">{log.targetEmail || "-"}</div>
                              </td>
                              <td className="px-3 py-3 text-sm text-muted-foreground">
                                <div className="font-medium text-foreground">{log.groupName || "-"}</div>
                                <div className="text-xs text-muted-foreground break-all">{log.groupId || "-"}</div>
                              </td>
                              <td className="px-3 py-3 text-sm text-muted-foreground align-top min-w-[320px]">
                                {
                                  (
                                    (log.action === "create_permission" && log.metadata?.includesPattern) ||
                                    ((log.action === "add_user" || log.action === "remove_user") &&
                                      log.metadata?.postAddSync)
                                  ) ? (
                                    <details>
                                      <summary className="cursor-pointer text-xs font-medium text-foreground hover:text-brand-primary transition-colors">
                                        View sync details
                                      </summary>

                                      {log.action === "create_permission" &&
                                        log.metadata?.includesPattern as string &&
                                        (renderPermissionMetadataDetails(log.metadata, true))}

                                      {(log.action === "add_user" || log.action === "remove_user") &&
                                        log.metadata?.postAddSync &&
                                        renderPostAddSyncDetails(log.metadata.postAddSync, true)}
                                    </details>
                                  ) : null}

                                {log.action === "create_permission" && log.outcome === "failure" ? (
                                  <div className="text-xs text-red-600">
                                    {log?.metadata?.error_details}
                                  </div>
                                ) : null}

                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {activityLogsLoading && (
                      <div className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading activity logs...
                      </div>
                    )}

                    {!activityLogsLoading && activityLogs.length === 0 && (
                      <div className="px-4 py-10 text-center text-neutral-500 text-sm">No activity logs found.</div>
                    )}

                    {!activityLogsLoading && activityLogNextCursor && (
                      <div className="px-4 py-4 border-t border-border">
                        <button
                          type="button"
                          onClick={() => fetchActivityLogs({ reset: false })}
                          className="px-4 py-2 border border-border rounded-md hover:bg-muted transition-colors"
                        >
                          Load More
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Impersonation Audit Tab */}
              {activeTab === "impersonation_audit" && (
                <ImpersonationAuditTab />
              )}

            </div>
          </div>
        </>
      )}

      {/* Evaluation Agreement Global View */}
      {panelView === "agreement" && isSuperAdmin && (
        <div className="max-w-4xl mx-auto space-y-6">

          {/* Info alert */}
          <Alert
            variant="info"
            description="Upload a Microsoft Word document (.docx) to update the Software Evaluation Agreement and set its version date."
          />

          {/* Upload card */}
          <Card>
            <CardHeader withBorder>
              <CardTitle level={4} color="slate">Upload Agreement Document</CardTitle>
              <Badge variant="success-light" icon={FileText}>
                Currently Active: {agreementVersion || "Loading..."}
              </Badge>
            </CardHeader>

            <CardContent spacing="loose">
              <form onSubmit={handleUploadAgreement} className="space-y-6">
                <div className="w-full max-w-xs">
                  <DatePicker
                    label="Agreement Version Date"
                    value={customVersionDate}
                    onChange={(date) => setCustomVersionDate(date)}
                    required
                  />
                </div>

                <div className="flex flex-col items-center justify-center border-2 border-dashed border-border rounded-xl p-8 bg-muted/5 hover:bg-muted/10 transition-colors">
                  <Upload className="w-10 h-10 text-muted-foreground mb-3" />
                  <Text as="p" size="sm" weight="semibold" className="mb-1">
                    Click to select or drag and drop your document
                  </Text>
                  <Text as="p" size="xs" variant="muted" className="mb-4">
                    Microsoft Word files (.docx) only
                  </Text>
                  <input
                    type="file"
                    accept=".docx"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file && !file.name.toLowerCase().endsWith(".docx")) {
                        setError("Only Microsoft Word (.docx) files are supported.");
                        setSelectedFile(null);
                      } else {
                        setError("");
                        setSelectedFile(file);
                      }
                    }}
                    className="hidden"
                    id="docx-upload-input"
                  />
                  <label
                    htmlFor="docx-upload-input"
                    className="cursor-pointer"
                  >
                    <Button type="button" variant="default" size="sm" onClick={() => document.getElementById("docx-upload-input")?.click()}>
                      Browse Files
                    </Button>
                  </label>

                  {selectedFile && (
                    <div className="mt-4 flex items-center gap-2 bg-muted px-3 py-1.5 rounded-lg border border-border">
                      <FileText className="w-4 h-4 text-brand-primary" />
                      <Text as="span" size="sm" weight="medium" className="max-w-xs truncate">
                        {selectedFile.name}
                      </Text>
                      <button
                        type="button"
                        onClick={() => setSelectedFile(null)}
                        className="text-muted-foreground hover:text-foreground p-0.5 rounded-full"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </CardContent>

            <CardFooter withBorder>
              <div className="flex justify-end w-full">
                <Button
                  type="submit"
                  variant="primary"
                  icon={isUploading ? Loader2 : Upload}
                  isLoading={isUploading}
                  disabled={isUploading || !selectedFile}
                  onClick={handleUploadAgreement as any}
                >
                  Upload & Publish
                </Button>
              </div>
            </CardFooter>
          </Card>

          {/* Preview card */}
          <Card>
            <CardHeader withBorder>
              <CardTitle level={4} color="slate">Active Agreement Preview</CardTitle>
              {agreementVersion && (
                <Badge variant="info-light">
                  v{agreementVersion}
                </Badge>
              )}
            </CardHeader>

            <CardContent>
              {loadingAgreement ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                </div>
              ) : agreementContent ? (
                <div
                  className="prose dark:prose-invert max-w-none text-neutral-800 border border-border rounded-lg p-6 bg-muted/5 max-h-[40vh] overflow-y-auto"
                  dangerouslySetInnerHTML={{ __html: agreementContent }}
                />
              ) : (
                <Text as="p" variant="muted" size="sm" italic className="text-center py-6">
                  No active agreement content available.
                </Text>
              )}
            </CardContent>
          </Card>

        </div>
      )}

      {/* Online Training NDA Global View */}
      {panelView === "training-nda" && isSuperAdmin && (
        <div className="max-w-4xl mx-auto space-y-6">

          {/* Info alert */}
          <Alert
            variant="info"
            description="Upload a Microsoft Word document (.docx) to update the Online Training Non-Disclosure Agreement and set its version date."
          />

          {/* Upload card */}
          <Card>
            <CardHeader withBorder>
              <CardTitle level={4} color="slate">Upload NDA Document</CardTitle>
              <Badge variant="success-light" icon={FileText}>
                Currently Active: {trainingNdaVersion || "Loading..."}
              </Badge>
            </CardHeader>

            <CardContent spacing="loose">
              <form onSubmit={handleUploadTrainingNda} className="space-y-6">
                <div className="w-full max-w-xs">
                  <DatePicker
                    label="Agreement Version Date"
                    value={customTrainingNdaVersionDate}
                    onChange={(date) => setCustomTrainingNdaVersionDate(date)}
                    required
                  />
                </div>

                <div className="flex flex-col items-center justify-center border-2 border-dashed border-border rounded-xl p-8 bg-muted/5 hover:bg-muted/10 transition-colors">
                  <Upload className="w-10 h-10 text-muted-foreground mb-3" />
                  <Text as="p" size="sm" weight="semibold" className="mb-1">
                    Click to select or drag and drop your document
                  </Text>
                  <Text as="p" size="xs" variant="muted" className="mb-4">
                    Microsoft Word files (.docx) only
                  </Text>
                  <input
                    type="file"
                    accept=".docx"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file && !file.name.toLowerCase().endsWith(".docx")) {
                        setError("Only Microsoft Word (.docx) files are supported.");
                        setSelectedTrainingNdaFile(null);
                      } else {
                        setError("");
                        setSelectedTrainingNdaFile(file);
                      }
                    }}
                    className="hidden"
                    id="training-nda-docx-upload-input"
                  />
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => document.getElementById("training-nda-docx-upload-input")?.click()}
                  >
                    Browse Files
                  </Button>

                  {selectedTrainingNdaFile && (
                    <div className="mt-4 flex items-center gap-2 bg-muted px-3 py-1.5 rounded-lg border border-border">
                      <FileText className="w-4 h-4 text-brand-primary" />
                      <Text as="span" size="sm" weight="medium" className="max-w-xs truncate">
                        {selectedTrainingNdaFile.name}
                      </Text>
                      <button
                        type="button"
                        onClick={() => setSelectedTrainingNdaFile(null)}
                        className="text-muted-foreground hover:text-foreground p-0.5 rounded-full"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </CardContent>

            <CardFooter withBorder>
              <div className="flex justify-end w-full">
                <Button
                  type="submit"
                  variant="primary"
                  icon={isUploadingTrainingNda ? Loader2 : Upload}
                  isLoading={isUploadingTrainingNda}
                  disabled={isUploadingTrainingNda || !selectedTrainingNdaFile}
                  onClick={handleUploadTrainingNda as any}
                >
                  Upload & Publish
                </Button>
              </div>
            </CardFooter>
          </Card>

          {/* Preview card */}
          <Card>
            <CardHeader withBorder>
              <CardTitle level={4} color="slate">Active NDA Preview</CardTitle>
              {trainingNdaVersion && (
                <Badge variant="info-light">
                  v{trainingNdaVersion}
                </Badge>
              )}
            </CardHeader>

            <CardContent>
              {loadingTrainingNda ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
                </div>
              ) : trainingNdaContent ? (
                <div
                  className="prose dark:prose-invert max-w-none text-neutral-800 border border-border rounded-lg p-6 bg-muted/5 max-h-[40vh] overflow-y-auto"
                  dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(trainingNdaContent) }}
                />
              ) : (
                <Text as="p" variant="muted" size="sm" italic className="text-center py-6">
                  No active NDA content available.
                </Text>
              )}
            </CardContent>
          </Card>

        </div>
      )}

      {panelView === "eval-agreement-audit" && isSuperAdmin && (
        <div className="max-w-6xl mx-auto space-y-5">
          <div className="flex items-center gap-2 border-b border-border pb-3">
            <button
              type="button"
              onClick={() => handleAuditAgreementTypeChange("eval")}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                auditAgreementType === "eval"
                  ? "bg-brand-primary text-white"
                  : "bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              Eval Agreement
            </button>
            <button
              type="button"
              onClick={() => handleAuditAgreementTypeChange("training")}
              className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                auditAgreementType === "training"
                  ? "bg-brand-primary text-white"
                  : "bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              Training NDA
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Input
              label="Ticket #"
              type="text"
              value={evalAcceptanceTicketIdFilter}
              onChange={(e) => setEvalAcceptanceTicketIdFilter(e.target.value)}
              placeholder="e.g. UN-1234"
              className="h-10"
            />
            <Input
              label="User Email"
              type="text"
              className="h-10"
              value={evalAcceptanceEmailFilter}
              onChange={(e) => setEvalAcceptanceEmailFilter(e.target.value)}
              placeholder="customer@example.com"
            />
            <div className="flex items-end gap-2 md:col-span-2">
              <Button
                type="button"
                variant="primary"
                className="h-10"
                onClick={() => fetchEvalAcceptances({ reset: true })}
              >
                Search
              </Button>
              <Button
                type="button"
                variant="default"
                icon={X}
                className="h-10"
                onClick={() => {
                  setEvalAcceptanceTicketIdFilter("");
                  setEvalAcceptanceEmailFilter("");
                  setEvalAcceptances([]);
                  setEvalAcceptanceNextCursor(null);
                  setEvalAcceptanceTotal(null);
                  fetchEvalAcceptances({ reset: true, ticketId: "", userEmail: "" });
                }}
              >
                Reset
              </Button>
              <Button
                type="button"
                variant="default"
                icon={Download}
                className="ml-auto h-10"
                onClick={exportEvalAcceptancesToCSV}
                disabled={!evalAcceptances.length}
              >
                Export CSV
              </Button>
            </div>
          </div>

          <div className="border border-border rounded-xl overflow-hidden bg-card">
            {evalAcceptancesLoading && evalAcceptances.length === 0 ? (
              <div className="px-4 py-10 text-sm text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading audit logs...
              </div>
            ) : (
              <SimpleTable<EvalAgreementAcceptance>
                className="border-0 rounded-none"
                columns={[
                  {
                    header: "Ticket #",
                    key: "ticketId",
                    render: (item) => (
                      <Link href={`/tickets/${ item.ticketId }`} className="text-brand-primary underline hover:text-brand-primary/80 transition-colors">
                        {item.ticketId}
                      </Link>
                    ),
                  },
                  {
                    header: "User Email",
                    key: "userEmail",
                    render: (item) => <span className="break-all">{item.userEmail}</span>,
                  },
                  { header: "Agreement Version", key: "agreementVersion" },
                  {
                    header: "Timestamp",
                    key: "createdAt",
                    render: (item) => (
                      <span className="whitespace-nowrap">
                        {item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"}
                      </span>
                    ),
                  },
                ]}
                data={evalAcceptances}
                emptyState={<Text variant="muted" size="sm">No agreement acceptance records found.</Text>}
              />
            )}

            {evalAcceptancesLoading && evalAcceptances.length > 0 && (
              <div className="px-4 py-4 text-sm text-muted-foreground flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading audit logs...
              </div>
            )}

            {!evalAcceptancesLoading && evalAcceptances.length > 0 && (
              <div className="px-4 py-3 border-t border-border flex items-center justify-between">
                <span className="text-xs text-muted-foreground">
                  {evalAcceptanceTotal !== null
                    ? `Showing ${ evalAcceptances.length } of ${ evalAcceptanceTotal }`
                    : `Showing ${ evalAcceptances.length } record${ evalAcceptances.length === 1 ? "" : "s" }`}
                </span>
                {evalAcceptanceNextCursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() => fetchEvalAcceptances({ reset: false })}
                  >
                    Load More
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={resendConfirmMember !== null}
        onClose={() => {
          if (!resendingInvitationUserId) setResendConfirmMember(null);
        }}
        onConfirm={() => resendConfirmMember && handleResendInvitation(resendConfirmMember)}
        title="Resend Invitation"
        message={`Send a new invitation email to ${resendConfirmMember?.mail ?? ""}? Earlier invitation links will stop working. If the user has already set a password, it will be reset.`}
        confirmText="Resend"
        type="warning"
        isLoading={resendingInvitationUserId !== null}
      />
    </div>
  );
}

