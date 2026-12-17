"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Clock,
  Compass,
  Download,
  Fingerprint,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  PackageSearch,
  PenLine,
  Send,
  User,
  Users,
  X,
  AlertTriangle,
  BarChart3,
  Boxes,
  ChevronDown,
} from "lucide-react";
import { Button, Card, Heading, Text, Title } from "@/components/ui";
import { Spin } from "@/components/ui/Spin/Spin";
import { useUserSession } from "@/hooks/useUserSession";
import {
  useCreateAccessPermissionRequest,
  useMyAccessPermissions,
} from "@/hooks/useAccessPermissions";
import type {
  AccessPermissionItem,
  AccessPermissionKey,
  AccessPermissionRequest,
} from "@/types/accessPermissions";

const PERMISSION_OPTIONS: {
  key: AccessPermissionKey;
  label: string;
  description: string;
  icon: React.ElementType;
}[] = [
  {
    key: "view_entitlements",
    label: "View Entitlements",
    description: "Access Entitlements in FlexNet Operations (FNO).",
    icon: KeyRound,
  },
  {
    key: "view_product_downloads",
    label: "View Products Available for Download",
    description: "See the list of all downloadable products in Download Hub.",
    icon: PackageSearch,
  },
  {
    key: "download_products",
    label: "Download Products",
    description: "Download products listed in Download Hub.",
    icon: Download,
  },
  {
    key: "view_support_cases",
    label: "View Support Cases",
    description: "Read access to support cases, histories and updates.",
    icon: LifeBuoy,
  },
  {
    key: "write_support_cases",
    label: "Write Support Cases",
    description: "Create, update and link support cases.",
    icon: PenLine,
  },
  {
    key: "view_all_customer_groups",
    label: "View All Customer Groups",
    description: "See the list of all customer groups in the Admin Panel.",
    icon: Users,
  },
  {
    key: "access_atlas_explorer",
    label: "Access Atlas Explorer",
    description: "Get added to the group that grants access to Atlas Explorer.",
    icon: Compass,
  },
  {
    key: "view_activity_download_analytics",
    label: "Developer Activity & Download Analytics",
    description: "View GitHub and Perforce activity metrics and Atlas Portal customer download statistics.",
    icon: BarChart3,
  },
  {
    key: "dev_artifacts_arc",
    label: "Dev-Artifacts: ARC Project",
    description: "Access dev-artifacts in the ARC project.",
    icon: Boxes,
  },
  {
    key: "dev_artifacts_atlas_explorer",
    label: "Dev-Artifacts: Atlas Explorer Project",
    description: "Access dev-artifacts in the Atlas Explorer project.",
    icon: Boxes,
  },
  {
    key: "dev_artifacts_compiler",
    label: "Dev-Artifacts: Compiler Project",
    description: "Access dev-artifacts in the Compiler project.",
    icon: Boxes,
  },
  {
    key: "dev_artifacts_sdk_team",
    label: "Dev-Artifacts: SDK Team Project",
    description: "Access dev-artifacts in the SDK Team project.",
    icon: Boxes,
  },
];

const DEV_ARTIFACTS_PROJECT_OPTIONS: { key: AccessPermissionKey; projectLabel: string }[] = [
  { key: "dev_artifacts_arc", projectLabel: "ARC Project" },
  { key: "dev_artifacts_atlas_explorer", projectLabel: "Atlas Explorer Project" },
  { key: "dev_artifacts_compiler", projectLabel: "Compiler Project" },
  { key: "dev_artifacts_sdk_team", projectLabel: "SDK Project" },
];

const DEV_ARTIFACTS_KEYS: AccessPermissionKey[] = DEV_ARTIFACTS_PROJECT_OPTIONS.map((o) => o.key);

const formatDateTime = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";

function HeroBanner({ company }: { company: string }) {
  return (
    <Card className="relative border-0 border-b-4 border-brand-primary p-6 rounded-2xl" shadow="md">
      <div className="flex items-center gap-1.5 mb-2">
        <div className="w-2.5 h-2.5 rounded-full bg-purple-600" />
        <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
        <div className="w-2.5 h-2.5 rounded-full bg-teal-400" />
        <span className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider bg-white/10 text-neutral-300 rounded-full border border-white/10">
          ATLAS PORTAL
        </span>
      </div>
      <div className="max-w-2xl">
        <div className="flex items-center gap-2 mb-1">
          <Heading level={2}>Request Access</Heading>
          <span className="text-neutral-500">•</span>
          <span className="px-3 py-1 text-[11px] font-semibold rounded-full border bg-purple-500/20 text-purple-600 dark:text-white border-purple-500/30">
            {company} Internal
          </span>
        </div>
        <Text size="sm" color="neutral-400">
          Select the permissions you need and submit your request.
        </Text>
      </div>
    </Card>
  );
}

function Sidebar({ company, children }: { company: string; children?: React.ReactNode }) {
  return (
    <div className="w-full lg:w-[320px] xl:w-[350px] shrink-0 space-y-4">
      <div className="flex items-center gap-3 py-1">
        <Text size="xs" color="neutral-500">
          REQUEST TYPE
        </Text>
        <div className="flex-1 h-[1px] bg-neutral-200" />
      </div>

      <Card className="relative rounded-2xl border border-purple-500 bg-purple-500/[0.04] dark:bg-purple-950/20 shadow-sm p-4 md:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <Title level={4} className="text-purple-600 dark:text-purple-400">
            I am a {company} employee and need access to Atlas Portal.
          </Title>
          <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white bg-purple-600 shadow-lg shadow-purple-600/70">
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </div>
        </div>
        <div className="flex items-center gap-2 opacity-50">
          <div className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 bg-purple-100 text-purple-600 dark:bg-purple-900/50 dark:text-purple-300">
            <Fingerprint className="w-3.5 h-3.5" />
          </div>
          <Text size="xs" className="font-medium">
            Internal User Request
          </Text>
        </div>
      </Card>

      {children}

      <hr />
      <div className="rounded-2xl p-4 bg-blue-500/5 border border-sky-500/20 dark:bg-blue-950/10 flex items-start gap-3 mt-4">
        <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900/50 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
          <HelpCircle className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <Text size="xs" weight="medium" variant="info" display="block">
            How it works
          </Text>
          <Text size="xs" color="neutral-500" display="block">
            Each permission is reviewed by its own approvers and applied as soon as it&apos;s approved — you don&apos;t need to wait for the rest of your request.
          </Text>
        </div>
      </div>
    </div>
  );
}

function SubmittingAsChip({ email }: { email: string }) {
  return (
    <div className="absolute -top-3 right-3 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-card border border-brand-primary/50 dark:border-brand-primary/30 shadow-sm">
      <div className="w-4 h-4 rounded-full bg-brand-primary/10 dark:bg-brand-primary/90 text-brand-primary dark:text-white flex items-center justify-center shrink-0">
        <User className="w-2.5 h-2.5" />
      </div>
      <Text size="xs" color="neutral-500" className="dark:text-neutral-400 leading-none">Submitting as</Text>
      <Text size="xs" weight="semibold" color="neutral-600">{email}</Text>
    </div>
  );
}

const STATUS_STYLES: Record<
  string,
  { label: (item: AccessPermissionItem) => string; className: string; icon: React.ElementType }
> = {
  pending: {
    label: () => "Pending",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
    icon: Clock,
  },
  approved: {
    label: () => "Approved",
    className: "bg-blue-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
    icon: Check,
  },
  declined: {
    label: () => "Declined",
    className: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
    icon: X,
  },
  executed: {
    label: () => "Access granted",
    className: "bg-green-500/15 text-green-700 dark:text-green-300 border-green-500/30",
    icon: Check,
  },
  execution_failed: {
    label: () => "Setup failed",
    className: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
    icon: AlertTriangle,
  },
};

export function PermissionStatusChip({ item }: { item: AccessPermissionItem }) {
  const style = STATUS_STYLES[item.status] ?? STATUS_STYLES.pending;
  const Icon = style.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full border whitespace-nowrap ${style.className}`}
    >
      <Icon className="w-3 h-3" />
      {style.label(item)}
    </span>
  );
}

function RequestStatusPanel({ request, email }: { request: AccessPermissionRequest; email: string }) {
  const hasPending = request.permissions.some((p) => p.status === "pending" || p.status === "approved");
  const hasGranted = request.permissions.some((p) => p.status === "executed");
  const hasFailed = request.permissions.some((p) => p.status === "execution_failed");

  return (
    <Card className="relative pt-6 p-4 md:pt-8 md:p-6 flex flex-col gap-6">
      <SubmittingAsChip email={email} />

      <div className="space-y-1">
        <Title level={4}>Your access request</Title>
        <Text size="xs" color="neutral-500">
          Submitted {formatDateTime(request.createdAt)}
        </Text>
      </div>

      {hasPending && (
        <div className="rounded-xl border border-sky-500/20 bg-blue-500/5 p-3 text-xs text-sky-700 dark:text-sky-300">
          Some permissions in this request are still being reviewed. Approved permissions are applied immediately — you don&apos;t need to wait for the rest.
        </div>
      )}
      {!hasPending && hasGranted && !hasFailed && (
        <div className="rounded-xl border border-green-500/30 bg-green-500/5 p-3 text-xs text-green-700 dark:text-green-300">
          All decisions are in. <strong className="font-bold">Sign out</strong> and sign in again for new access to take effect.
        </div>
      )}
      {hasFailed && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300">
          Some access could not be applied automatically. An approver will retry; no action is needed from you.
        </div>
      )}

      <div className="rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/20 dark:bg-orange-950/10 p-3 md:p-4 space-y-2">
        {request.permissions.map((item) => {
          const option = PERMISSION_OPTIONS.find((o) => o.key === item.permissionKey);
          const Icon = option?.icon ?? KeyRound;
          const declined = item.approvals.find((a) => a.decision === "declined");
          return (
            <div key={item.permissionKey} className="flex items-start gap-3 rounded-xl p-3 bg-card/60">
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-orange-100 text-orange-600 dark:bg-orange-900/50">
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Heading level={4}>{item.label}</Heading>
                  <PermissionStatusChip item={item} />
                </div>
                {declined?.reason && (
                  <Text size="xs" color="neutral-500">
                    Reason: {declined.reason}
                  </Text>
                )}
                {item.pendingApproverUsers?.length > 0 && (
                  <Text size="xs" color="neutral-500">
                    Pending on: {item.pendingApproverUsers
                      .map((u) => `${u.displayName} (${u.email})`)
                      .join(" or ")}
                  </Text>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function InternalAccessRequest() {
  const { user } = useUserSession();
  const email = user?.email || user?.username || "";
  const company = email.toLowerCase().endsWith("@globalfoundries.com") ? "GlobalFoundries" : "MIPS";
  const { data, isLoading, error } = useMyAccessPermissions();
  const createRequest = useCreateAccessPermissionRequest();
  const [selected, setSelected] = useState<AccessPermissionKey[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const requestable = data?.requestablePermissions ?? (data?.canRequest ? PERMISSION_OPTIONS.map((p) => p.key) : []);
  const availableSelected = selected.filter((key) => requestable.includes(key));
  const availableKey = requestable.join(",");
  useEffect(() => {
    const available = availableKey.split(",");
    setSelected((previous) => previous.filter((key) => available.includes(key)));
  }, [availableKey]);

  const toggle = (key: AccessPermissionKey) => {
    setSubmitted(false);
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  // If a selected permission conflicts with this one, return that selected permission's key.
  const selectedConflictFor = (key: AccessPermissionKey): AccessPermissionKey | undefined => {
    for (const [first, second] of data?.conflicts ?? []) {
      if (key === first && availableSelected.includes(second)) return second;
      if (key === second && availableSelected.includes(first)) return first;
    }
    return undefined;
  };

  const previousWasDeclined = data?.requests.some((request) => request.permissions.some((p) => p.status === "declined"));

  return (
    <div className="w-full max-w-5xl mx-auto space-y-8 pb-12">
      <HeroBanner company={company} />

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <Sidebar company={company} />

        <div className="flex-1 w-full min-w-0 space-y-6">
          {submitted && (
            <div role="status" className="rounded-xl border border-green-500/30 bg-green-500/5 p-4 text-sm text-green-700 dark:text-green-300">
              Request submitted. It is listed in your history below. You can submit another set of available permissions separately.
            </div>
          )}
          {isLoading ? (
            <Card className="py-16 flex justify-center">
              <Spin size="lg" />
            </Card>
          ) : error ? (
            <Card className="p-6">
              <Text size="sm" color="neutral-500">
                {(error as Error).message || "Unable to load your access requests."}
              </Text>
            </Card>
          ) : !data?.canRequest ? (
            <Card className="p-6">
              <Text size="sm" color="neutral-500">No additional permissions are available to request. Pending, approved, granted, or setup-failed permissions cannot be requested again. Review your requests below.</Text>
            </Card>
          ) : (
            <Card className="relative pt-6 p-4 md:pt-8 md:p-6 flex flex-col gap-6">
              <SubmittingAsChip email={email} />

              <div className="space-y-1">
                <Title level={4}>{data.requests.length > 0 ? "Create another request" : "Create an access request"}</Title>
                <Text size="xs" color="neutral-500">
                  Select one or more available permissions to submit as a new request. Your previous requests remain in the history below.
                  {previousWasDeclined && " Declined permissions can be requested again."}
                </Text>
              </div>

              <div className="rounded-xl border border-orange-200 dark:border-orange-900/40 bg-orange-50/20 dark:bg-orange-950/10 p-3 md:p-4 space-y-2">
                {PERMISSION_OPTIONS.filter((permission) => !DEV_ARTIFACTS_KEYS.includes(permission.key)).map((permission) => {
                  const isSelected = availableSelected.includes(permission.key);
                  const conflictKey = selectedConflictFor(permission.key);
                  const unavailable = !requestable.includes(permission.key);
                  const isBlocked = unavailable || !!conflictKey;
                  const conflictLabel = PERMISSION_OPTIONS.find((o) => o.key === conflictKey)?.label;
                  const Icon = permission.icon;
                  return (
                    <button
                      key={permission.key}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isBlocked || createRequest.isPending}
                      onClick={() => toggle(permission.key)}
                      className={`w-full flex items-center gap-3 rounded-xl border p-3 text-left transition-all duration-200 ${
                        isBlocked
                          ? "border-transparent opacity-50 cursor-not-allowed"
                          : isSelected
                            ? "border-purple-500 bg-purple-500/[0.06] dark:bg-purple-950/30 shadow-sm"
                            : "border-transparent hover:bg-card hover:border-neutral-200"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-purple-100 text-purple-600 dark:bg-purple-900/50 dark:text-purple-300"
                            : "bg-orange-100 text-orange-600 dark:bg-orange-900/50"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-0.5">
                        <Heading level={4}>{permission.label}</Heading>
                        <Text size="xs" color="neutral-500">
                          {unavailable
                            ? "Already requested or approved, or conflicts with existing access."
                            : isBlocked
                            ? `Can't be combined with ${conflictLabel}. Deselect it to choose this one.`
                            : permission.description}
                        </Text>
                      </div>
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-purple-600 text-white shadow-lg shadow-purple-600/70"
                            : "border border-neutral-300 text-transparent"
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    </button>
                  );
                })}

                <div className="flex items-center gap-3 rounded-xl p-3">
                  <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-orange-100 text-orange-600 dark:bg-orange-900/50">
                    <Boxes className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="space-y-0.5">
                      <Heading level={4}>Access dev-artifacts</Heading>
                      <Text size="xs" color="neutral-500">
                        It is to access dev-artifacts in below listed project:
                      </Text>
                    </div>

                    <div className="relative">
                      <select
                        value={availableSelected.find((key) => DEV_ARTIFACTS_KEYS.includes(key)) ?? ""}
                        disabled={createRequest.isPending}
                        onChange={(e) => {
                          setSubmitted(false);
                          const nextKey = e.target.value as AccessPermissionKey | "";
                          setSelected((prev) => {
                            const withoutDevArtifacts = prev.filter((key) => !DEV_ARTIFACTS_KEYS.includes(key));
                            return nextKey ? [...withoutDevArtifacts, nextKey] : withoutDevArtifacts;
                          });
                        }}
                        className="w-full appearance-none rounded-xl border border-neutral-200 dark:border-neutral-700 bg-card pl-4 pr-10 py-2.5 text-sm font-medium shadow-sm transition-colors hover:border-purple-400 dark:hover:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/40 focus:border-purple-500 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="">Select a project…</option>
                        {DEV_ARTIFACTS_PROJECT_OPTIONS.map(({ key, projectLabel }) => (
                          <option key={key} value={key} disabled={!requestable.includes(key)}>
                            {projectLabel}
                            {!requestable.includes(key) ? " (unavailable)" : ""}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
                    </div>

                    <Text size="xs" color="neutral-500">
                      Note: if 2 or more project access is required, reach out to the MIPS - Cloud Platform team.
                    </Text>
                  </div>
                </div>
              </div>

              {createRequest.error && (
                <Text size="xs" color="danger">
                  {(createRequest.error as Error).message}
                </Text>
              )}

              <div className="pt-4 border-t border-neutral-100 dark:border-neutral-100 flex items-center justify-between gap-4">
                <Text size="xs" color="neutral-500">
                  {availableSelected.length} selected
                </Text>
                <Button
                  size="lg"
                  disabled={availableSelected.length === 0 || createRequest.isPending || !data?.canRequest}
                  isLoading={createRequest.isPending}
                  onClick={() => createRequest.mutate(availableSelected, { onSuccess: () => {
                    setSelected([]);
                    setSubmitted(true);
                  } })}
                  icon={Send}
                >
                  Submit Request
                </Button>
              </div>
            </Card>
          )}
          {!isLoading && !error && (
            <section className="space-y-6" aria-label="Your access requests">
              <Title level={4}>Your request history</Title>
              {(data?.requests.length ?? 0) === 0 && (
                <Card className="p-6">
                  <Text size="sm" color="neutral-500">No requests yet. Submitted requests will appear here.</Text>
                </Card>
              )}
              {data?.requests.map((request) => (
                <RequestStatusPanel key={request.requestId} request={request} email={email} />
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
