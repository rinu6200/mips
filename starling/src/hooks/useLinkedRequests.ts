"use client";

import { useState, useEffect, useCallback } from "react";
import { useToast } from "@/components/ui";
import { http } from "@/lib/http";

export interface LinkedRequestItem {
  id: string;
  jiraId?: string;
  supportRequestId?: string;
  supportRequestNumber?: string;
  title: string;
  issueType: string;
  status: string;
  priority: string;
  dateCreated: string;
  siteId?: string;
  organization?: string;
  linkType?: string;
  direction?: string;
  parentTickets?: string[];
  url?: string;
  occurredAt?: string;
}

interface UseLinkedRequestsOptions {
  ticketId?: string;
  siteId?: string;
  filter?: string;
  initialTotal?: number;
  onRefresh?: () => Promise<void> | void;
}

import { JIRA_PROJECT_KEY } from "@/config/constants";

export const isPortalOrUnKey = (key?: string): boolean => {
  if (!key) return false;
  const upper = key.trim().toUpperCase();
  if (/^\d+$/.test(upper)) return true;
  const prefix = upper.split("-")[0];
  const primaryProject = (JIRA_PROJECT_KEY || "UN").toUpperCase();
  return prefix === primaryProject || prefix === "UN" || prefix === "ATLPORTAL";
};

const isRelatesLink = (linkType?: string): boolean => {
  if (!linkType) return true;
  const lower = linkType.trim().toLowerCase();
  return lower.includes("relat");
};

export function useLinkedRequests(options: UseLinkedRequestsOptions = {}) {
  const { ticketId, siteId, filter, initialTotal = 0, onRefresh } = options;
  const { showToast } = useToast();

  const [linkedRequests, setLinkedRequests] = useState<LinkedRequestItem[]>([]);
  const [linkedLoading, setLinkedLoading] = useState(false);
  const [linkedTotal, setLinkedTotal] = useState(initialTotal);
  const [requestToUnlink, setRequestToUnlink] = useState<LinkedRequestItem | null>(null);
  const [isUnlinking, setIsUnlinking] = useState(false);

  const fetchLinkedRequests = useCallback(
    async (showSpinner = true) => {
      if (showSpinner) setLinkedLoading(true);
      try {
        let endpoint = "";
        if (ticketId) {
          endpoint = `/api/jira/tickets/${ticketId}/linked-requests`;
        } else {
          const params = new URLSearchParams();
          if (siteId) params.set("site_id", siteId);
          if (filter) params.set("filter", filter);
          const qs = params.toString();
          endpoint = `/api/jira/linked-requests${qs ? `?${qs}` : ""}`;
        }

        const res = await http.get(endpoint);
        const data = await res.json();
        if (data.success) {
          const rawIssues: LinkedRequestItem[] = data.linked_issues || [];
          const filtered = rawIssues
            .filter((item) => {
              if (item.linkType && !isRelatesLink(item.linkType)) {
                return false;
              }
              return true;
            })
            .map((item: any) => {
              const rawOccurred =
                item.occurredAt ??
                item.occurred_at;
              let occurredAt: string | undefined = undefined;
              if (typeof rawOccurred === "string") {
                occurredAt = rawOccurred;
              } else if (Array.isArray(rawOccurred) && rawOccurred.length > 0) {
                const first = rawOccurred[0];
                occurredAt = typeof first === "string" ? first : (first?.value || first?.name || first?.label || undefined);
              } else if (rawOccurred && typeof rawOccurred === "object") {
                occurredAt = rawOccurred.value || rawOccurred.name || rawOccurred.label || undefined;
              }

              return {
                ...item,
                occurredAt: occurredAt || item.occurredAt || undefined,
                issueType:
                  item.issueType?.trim().toLowerCase() === "submit a request or incident"
                    ? "Support Request"
                    : (item.issueType || "Task"),
              };
            });
          setLinkedRequests(filtered);
          setLinkedTotal(filtered.length);
        } else {
          console.error("Failed to fetch linked requests:", data.error);
        }
      } catch (err) {
        console.error("Failed to fetch linked requests:", err);
      } finally {
        if (showSpinner) setLinkedLoading(false);
      }
    },
    [ticketId, siteId, filter]
  );

  useEffect(() => {
    fetchLinkedRequests();
  }, [fetchLinkedRequests]);

  const handleUnlinkConfirm = async (targetTicketId?: string | unknown) => {
    if (!requestToUnlink) return;
    const targetId = requestToUnlink.jiraId || (requestToUnlink.id.includes("_") ? requestToUnlink.id.split("_").pop()! : requestToUnlink.id);
    const validTargetParent = typeof targetTicketId === "string" && targetTicketId && targetTicketId !== "[object Object]" ? targetTicketId : null;
    const parentId = validTargetParent || ticketId || requestToUnlink.supportRequestId;
    if (!parentId) return;

    // Optimistic update
    setRequestToUnlink(null);
    setLinkedRequests((prev) => prev.filter((r) => r.id !== requestToUnlink.id && r.jiraId !== targetId));
    setLinkedTotal((prev) => Math.max(0, prev - 1));
    setIsUnlinking(true);

    try {
      const res = await http.delete(`/api/jira/tickets/${parentId}/unlink/${targetId}`);
      const data = await res.json();
      if (data.success) {
        showToast(`Successfully unlinked ${targetId}`, "success");
        fetchLinkedRequests(false);
        if (onRefresh) onRefresh();
      } else {
        fetchLinkedRequests(false);
        showToast(data.error || "Failed to unlink request", "error");
      }
    } catch (err) {
      console.error("Error unlinking request:", err);
      fetchLinkedRequests(false);
      showToast("A network error occurred while unlinking request", "error");
    } finally {
      setIsUnlinking(false);
    }
  };

  return {
    linkedRequests,
    setLinkedRequests,
    linkedLoading,
    linkedTotal,
    setLinkedTotal,
    fetchLinkedRequests,
    requestToUnlink,
    setRequestToUnlink,
    isUnlinking,
    handleUnlinkConfirm,
  };
}
