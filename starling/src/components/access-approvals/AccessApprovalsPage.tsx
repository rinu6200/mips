"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, Check, Loader2, RefreshCw, ShieldCheck, X } from "lucide-react";
import { PageHeader, TitleMain, ActionRight } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { Button, Card, Text, Title, Textarea } from "@/components/ui";
import { useToast } from "@/components/ui/Toast/Toast";
import {
  useAccessApprovals,
  useAccessApprovalHistory,
  useDecideAccessPermission,
  useRetryAccessPermission,
} from "@/hooks/useAccessPermissions";
import { PermissionStatusChip } from "@/components/dashboard/access-request/InternalAccessRequest";
import type { AccessPermissionItem } from "@/types/accessPermissions";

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

const daysPending = (createdAt?: string | null): number | null => {
  if (!createdAt) return null;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return null;
  return Math.max(0, Math.floor((Date.now() - created) / (24 * 60 * 60 * 1000)));
};

const pendingChipClasses = (days: number): string => {
  if (days <= 2) return "bg-green-500/15 text-green-700 dark:text-green-300 border-green-500/30";
  if (days <= 5) return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
  return "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30";
};

function PendingDaysChip({ createdAt }: { createdAt?: string | null }) {
  const days = daysPending(createdAt);
  if (days === null) return null;
  const label = days === 0 ? "< 1 day" : `${days} day${days === 1 ? "" : "s"}`;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full border whitespace-nowrap ${pendingChipClasses(days)}`}
    >
      Pending {label}
    </span>
  );
}

const rowKey = (item: AccessPermissionItem) => `${item.requestId}:${item.permissionKey}`;

export function AccessApprovalsPage() {
  const { showToast } = useToast();
  const { data, isLoading, isFetching, error, refetch } = useAccessApprovals();
  const decide = useDecideAccessPermission();
  const retry = useRetryAccessPermission();
  const [decliningKey, setDecliningKey] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyQuery = useAccessApprovalHistory(historyOpen);
  const [confirmUser, setConfirmUser] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState("");
  const actionInProgress = useRef(false);
  const actionsDisabled = busyKey !== null;

  const submitDecision = async (item: AccessPermissionItem, decision: "approve" | "decline") => {
    /* istanbul ignore next */
    if (actionInProgress.current) return;
    actionInProgress.current = true;
    setBusyKey(rowKey(item));
    try {
      const result = await decide.mutateAsync({
        requestId: item.requestId,
        permissionKey: item.permissionKey,
        decision,
        reason: decision === "decline" ? reason.trim() || undefined : undefined,
        expectedStage: item.currentStage ?? undefined,
      });
      setDecliningKey(null);
      setReason("");
      if (result.executionError) {
        showToast("Decision saved, but applying access failed. Use Retry below.", "error");
      } else if (result.executed) {
        showToast("Decision saved and access has been applied for the full request.", "success");
      } else {
        showToast(decision === "approve" ? "Approved." : "Declined.", "success");
      }
    } catch (err) {
      showToast((err as Error).message || "Could not save decision", "error");
    } finally {
      actionInProgress.current = false;
      setBusyKey(null);
    }
  };

  const acceptAll = async (email: string, items: AccessPermissionItem[]) => {
    /* istanbul ignore next */
    if (actionInProgress.current) return;
    actionInProgress.current = true;
    setBusyKey(`user:${email}`);
    setConfirmUser(null);
    setDecliningKey(null);
    setReason("");
    let accepted = 0;
    let failedCount = 0;
    let executionErrors = 0;
    // Snapshot only the displayed stages. Never automatically approve later stages
    // that become available as a result of this operation.
    const snapshot = [...items];
    try {
      for (const [index, item] of snapshot.entries()) {
        setBulkProgress(`Processing ${index + 1} of ${snapshot.length} for ${email}`);
        try {
          const result = await decide.mutateAsync({
            requestId: item.requestId,
            permissionKey: item.permissionKey,
            decision: "approve",
            expectedStage: item.currentStage ?? undefined,
          });
          accepted += 1;
          if (result.executionError) executionErrors += 1;
        } catch {
          failedCount += 1;
        }
      }
      showToast(
        `${accepted} approved for ${email}.${failedCount ? ` ${failedCount} could not be approved; refresh and review the remaining items.` : ""}${executionErrors ? " Some access could not be applied; review Failed to apply access." : ""}`,
        failedCount || executionErrors ? "error" : "success",
      );
    } finally {
      actionInProgress.current = false;
      setBusyKey(null);
      setBulkProgress("");
    }
  };

  const retryExecution = async (item: AccessPermissionItem) => {
    /* istanbul ignore next */
    if (actionInProgress.current) return;
    actionInProgress.current = true;
    setBusyKey(rowKey(item));
    try {
      const result = await retry.mutateAsync(item.requestId);
      showToast(
        result.executionError ? "Access still could not be applied. Review the execution errors." : "Retry completed.",
        result.executionError ? "error" : "success",
      );
    } catch (err) {
      showToast((err as Error).message || "Retry failed", "error");
    } finally {
      actionInProgress.current = false;
      setBusyKey(null);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[calc(100vh-100px)] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    );
  }

  if (error) {
    const message = (error as Error).message || "";
    const denied = /access denied|not an access approver|authentication|403|401/i.test(message);
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-6">
        <div className="min-h-[calc(100vh-200px)] flex items-center justify-center">
          <div className="max-w-md w-full bg-card shadow-lg rounded-xl border border-border p-8 text-center">
            <AlertCircle className="mx-auto h-12 w-12 text-red-500 mb-4" />
            <h1 className="text-2xl font-bold text-foreground mb-2">
              {denied ? "Access Denied" : "Something went wrong"}
            </h1>
            <p className="text-muted-foreground">
              {denied
                ? "You do not have permission to approve access requests."
                : message || "Unable to load access requests."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const pending = data?.pending ?? [];
  const failed = data?.failed ?? [];
  const canAct = data?.canAct ?? true;
  const users = new Map<string, AccessPermissionItem[]>();
  for (const item of pending) {
    const email = item.requesterEmail.trim().toLowerCase();
    const items = users.get(email) ?? [];
    if (!items.some((existing) => rowKey(existing) === rowKey(item))) items.push(item);
    users.set(email, items);
  }
  const history = Array.from(new Map(
    (historyQuery.data?.pages.flatMap((page) => page.history) ?? []).map((item) => [rowKey(item), item]),
  ).values()).sort((a, b) =>
    Math.max(...b.decisions.map((decision) => Date.parse(decision.decidedAt))) -
    Math.max(...a.decisions.map((decision) => Date.parse(decision.decidedAt))),
  );

  return (
    <div className="flex flex-col min-h-screen bg-neutral-10">
      <PageHeader>
        <TitleMain>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-brand-primary/10 text-brand-primary">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <Title level={3} className="font-bold text-foreground">
                Access Approvals
              </Title>
              <Text size="xs" color="neutral-500">
                <strong className="text-foreground">{pending.length}</strong> awaiting your decision
              </Text>
            </div>
          </div>
        </TitleMain>
        <ActionRight>
          <Button variant="outline" size="sm" icon={RefreshCw} disabled={actionsDisabled} onClick={() => {
            void refetch();
            if (historyOpen) void historyQuery.refetch();
          }} isLoading={isFetching}>
            Refresh
          </Button>
        </ActionRight>
      </PageHeader>

      <PageContent>
        <div className="space-y-8">
          {!canAct && (
            <div className="rounded-xl border border-sky-500/30 bg-blue-500/5 p-3 text-xs text-sky-700 dark:text-sky-300">
              Read-only access: you can see pending requests, who they&apos;re waiting on, and approval history, but you cannot approve, decline, or retry anything.
            </div>
          )}
          {bulkProgress && <p role="status" className="text-sm text-muted-foreground">{bulkProgress}</p>}
          <section className="space-y-3">
            <Title level={4}>Pending requests</Title>
            {pending.length === 0 ? (
              <Card className="p-8 text-center">
                <Text size="sm" color="neutral-500">
                  No requests are waiting for your approval.
                </Text>
              </Card>
            ) : (
              <div className="space-y-3">
                {Array.from(users.entries()).map(([email, items]) => {
                  const oldestCreatedAt = items.reduce<string | null>((oldest, current) => {
                    if (!current.createdAt) return oldest;
                    if (!oldest) return current.createdAt;
                    return Date.parse(current.createdAt) < Date.parse(oldest) ? current.createdAt : oldest;
                  }, null);
                  return (
                  <Card key={email} className="overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-brand-primary/5 p-4 md:p-5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Title level={4}>{items[0].requesterName || email}</Title>
                          <PendingDaysChip createdAt={oldestCreatedAt} />
                        </div>
                        <p className="text-sm text-muted-foreground break-all">{email}</p>
                        <p className="text-xs text-muted-foreground mt-1">{items.length} pending permission{items.length === 1 ? "" : "s"}</p>
                      </div>
                      {canAct && (
                        <Button variant="success" size="sm" icon={Check} disabled={actionsDisabled}
                          isLoading={busyKey === `user:${email}`} onClick={() => setConfirmUser(email)}>
                          Accept all ({items.length})
                        </Button>
                      )}
                    </div>
                    {confirmUser === email && (
                      <div className="p-4 border-b border-border space-y-3">
                        <p className="text-sm">Approve all {items.length} displayed permissions for {email}? Only their current approval stages will be accepted; later stages still require approval.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="success" size="sm" disabled={actionsDisabled} onClick={() => acceptAll(email, items)}>Confirm accept all</Button>
                          <Button variant="ghost" size="sm" disabled={actionsDisabled} onClick={() => setConfirmUser(null)}>Cancel</Button>
                        </div>
                      </div>
                    )}
                    <div className="divide-y divide-border">
                {items.map((item) => {
                  const key = rowKey(item);
                  const busy = busyKey === key;
                  const isDeclining = decliningKey === key;
                  return (
                    <div key={key} className="p-4 md:p-5 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Title level={4}>{item.label}</Title>
                          </div>
                          <Text size="xs" color="neutral-400">
                            Requested {formatDateTime(item.createdAt)}
                            {item.approvals.length > 0 &&
                              ` · Approved earlier by ${item.approvals
                                .filter((a) => a.decision === "approved")
                                .map((a) => `${a.approverEmail} (${a.stageLabel ?? a.stage})`)
                                .join(", ")}`}
                          </Text>
                        </div>

                        <div className="flex flex-col items-end gap-2 shrink-0">
                          {item.pendingApproverUsers?.length > 0 && (
                            <Text size="xs" color="neutral-400" weight="bold" className="text-right">
                              Pending on: {item.pendingApproverUsers
                                .map((u) => `${u.displayName} (${u.email})`)
                                .join(" or ")}
                            </Text>
                          )}
                          {!isDeclining && canAct && (
                            <div className="flex items-center gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                icon={X}
                                disabled={actionsDisabled}
                                onClick={() => {
                                  setDecliningKey(key);
                                  setReason("");
                                }}
                              >
                                Decline
                              </Button>
                              <Button
                                variant="success"
                                size="sm"
                                icon={Check}
                                isLoading={busy}
                                disabled={actionsDisabled}
                                onClick={() => submitDecision(item, "approve")}
                              >
                                Approve
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>

                      {isDeclining && (
                        <div className="space-y-3 border-t border-border pt-3">
                          <Textarea
                            label="Reason (optional)"
                            value={reason}
                            maxLength={500}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Let the requester know why this was declined"
                          />
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={actionsDisabled}
                              onClick={() => setDecliningKey(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              isLoading={busy}
                              disabled={actionsDisabled}
                              onClick={() => submitDecision(item, "decline")}
                            >
                              Confirm decline
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                    </div>
                  </Card>
                );
                })}
              </div>
            )}
          </section>

          {failed.length > 0 && (
            <section className="space-y-3">
              <Title level={4}>Failed to apply access</Title>
              <Text size="xs" color="neutral-500">
                These were approved but could not be applied in Entra ID. Retry once the cause is fixed.
              </Text>
              <div className="space-y-3">
                {failed.map((item) => {
                  const key = rowKey(item);
                  return (
                    <Card key={key} className="p-4 md:p-5 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Title level={4}>{item.label}</Title>
                          <PermissionStatusChip item={item} />
                        </div>
                        <Text size="sm" color="neutral-500">
                          {item.requesterEmail}
                        </Text>
                        {(item.executionErrors ?? []).map((message, index) => (
                          <Text key={index} size="xs" color="danger" display="block">
                            {message}
                          </Text>
                        ))}
                      </div>
                      {canAct && (
                        <Button
                          variant="outline"
                          size="sm"
                          icon={RefreshCw}
                          isLoading={busyKey === key}
                          disabled={actionsDisabled}
                          onClick={() => retryExecution(item)}
                        >
                          Retry
                        </Button>
                      )}
                    </Card>
                  );
                })}
              </div>
            </section>
          )}

          <details className="rounded-xl border border-border bg-card" onToggle={(event) => setHistoryOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer p-4 md:p-5 font-semibold text-foreground focus-visible:outline-brand-primary">
              Approval history
            </summary>
            {historyOpen && (
              <div className="border-t border-border p-4 md:p-5 space-y-4">
                <Text size="sm" color="neutral-500">All approve/decline decisions made by any approver, including those still awaiting another stage or access provisioning. Loaded records are shown newest first.</Text>
                {historyQuery.isLoading && <p role="status">Loading approval history…</p>}
                {historyQuery.error && (
                  <div role="alert" className="space-y-2">
                    <p>Could not load approval history.</p>
                    <Button variant="outline" size="sm" onClick={() => historyQuery.refetch()}>Retry history</Button>
                  </div>
                )}
                {!historyQuery.isLoading && !historyQuery.error && history.length === 0 && (
                  <p className="text-sm text-muted-foreground">{historyQuery.hasNextPage ? "No approvals found in this page. Load more to search additional records." : "No approve/decline decisions have been recorded yet."}</p>
                )}
                {history.map((item) => (
                  <div key={rowKey(item)} className="rounded-lg border border-border p-4 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{item.label}</span>
                      <PermissionStatusChip item={item} />
                    </div>
                    <p className="text-sm text-muted-foreground break-all">{item.requesterName ? `${item.requesterName} · ` : ""}{item.requesterEmail}</p>
                    {item.decisions.map((decision, index) => (
                      <p key={`${decision.stage}:${index}`} className="text-xs text-muted-foreground">
                        {decision.decision === "approved" ? "Approved" : "Declined"} by {decision.approverEmail} on {formatDateTime(decision.decidedAt)} · {decision.stageLabel ?? decision.stage}
                        {decision.reason && ` · "${decision.reason}"`}
                      </p>
                    ))}
                  </div>
                ))}
                {historyQuery.hasNextPage && (
                  <Button variant="outline" size="sm" disabled={actionsDisabled || historyQuery.isFetching} isLoading={historyQuery.isFetchingNextPage} onClick={() => historyQuery.fetchNextPage()}>
                    Load more history
                  </Button>
                )}
              </div>
            )}
          </details>
        </div>
      </PageContent>
    </div>
  );
}
