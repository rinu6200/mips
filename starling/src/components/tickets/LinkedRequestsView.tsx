"use client";

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Search, X, RotateCcw } from "lucide-react";
import { PageHeader, TitleMain, ActionRight } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter/MultiSelectFilter";
import {
  Badge,
  Priority,
  Button,
  Input,
  Spin,
  Empty,
  Title,
  Text,
} from "@/components/ui";
import { IssueTypeIcon, getRelatedRequestStatusVariant } from "./issueTypeUtils";
import { useLinkedRequests, LinkedRequestItem, isPortalOrUnKey } from "@/hooks/useLinkedRequests";
import { useUserSession } from "@/hooks/useUserSession";
import { isCustomerAccount } from "@/lib/accountRole";
import { JIRA_BROWSE_URL } from "@/config/constants";
import { http } from "@/lib/http";

const formatCreatedDate = (dateStr?: string) => {
  if (!dateStr) return "—";
  try {
    const parts = dateStr.split("T")[0].split("-");
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const d = new Date(year, month, day);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "2-digit",
        year: "numeric",
      });
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      year: "numeric",
    });
  } catch /* istanbul ignore next */ {
    return dateStr;
  }
};

export function LinkedRequestsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromTab = searchParams.get("fromTab");
  const ticketIdParam = searchParams.get("ticketId") || undefined;
  const siteIdParam = searchParams.get("siteId") || undefined;

  const { user, loading: userLoading } = useUserSession();
  const isCustomer = isCustomerAccount(user?.accountType);

  // Client-side route guard: if customer has no site IDs, redirect back to tickets
  useEffect(() => {
    if (isCustomer && !userLoading) {
      http.get('/api/jira/user/site-ids')
        .then((res) => res.json())
        .then((data) => {
          if (!data.success || !Array.isArray(data.site_ids) || data.site_ids.length === 0) {
            router.replace("/tickets");
          }
        })
        .catch(() => {
          router.replace("/tickets");
        });
    }
  }, [isCustomer, userLoading, router]);

  const { linkedRequests, linkedLoading, fetchLinkedRequests } = useLinkedRequests({
    ticketId: ticketIdParam,
    siteId: siteIdParam,
    filter: isCustomer ? "My Site Id Requests" : (fromTab === "My Site Id Requests" ? "My Site Id Requests" : undefined),
  });

  // Filter states
  const [searchQuery, setSearchQuery] = useState("");
  const [issueTypeFilter, setIssueTypeFilter] = useState<string[]>([]);
  const [siteIdFilter, setSiteIdFilter] = useState<string[]>([]);
  const [organizationFilter, setOrganizationFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [priorityFilter, setPriorityFilter] = useState<string[]>([]);
  const [occurredAtFilter, setOccurredAtFilter] = useState<string[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>({ key: "supportRequestId", direction: "desc" });

  // Client-side chunked rendering (infinite scroll)
  const PAGE_SIZE = 20;
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Dynamic filter options derived from current data
  const availableIssueTypes = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.issueType) set.add(r.issueType);
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const availableSiteIds = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.siteId) {
        r.siteId
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((s) => set.add(s));
      }
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const availableOrganizations = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.organization) {
        r.organization
          .split(",")
          .map((o) => o.trim())
          .filter(Boolean)
          .forEach((o) => set.add(o));
      }
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const availableStatuses = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.status) set.add(r.status);
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const availablePriorities = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.priority) set.add(r.priority);
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const availableOccurredAt = useMemo(() => {
    const set = new Set<string>();
    linkedRequests.forEach((r) => {
      if (r.occurredAt) set.add(r.occurredAt);
    });
    return Array.from(set).sort();
  }, [linkedRequests]);

  const hasActiveFilters = useMemo(
    () =>
      searchQuery.trim().length > 0 ||
      issueTypeFilter.length > 0 ||
      siteIdFilter.length > 0 ||
      (!isCustomer && organizationFilter.length > 0) ||
      statusFilter.length > 0 ||
      (!isCustomer && priorityFilter.length > 0) ||
      (!isCustomer && occurredAtFilter.length > 0),
    [searchQuery, issueTypeFilter, siteIdFilter, organizationFilter, statusFilter, priorityFilter, occurredAtFilter, isCustomer]
  );

  const handleClearFilters = () => {
    setSearchQuery("");
    setIssueTypeFilter([]);
    setSiteIdFilter([]);
    setOrganizationFilter([]);
    setStatusFilter([]);
    setPriorityFilter([]);
    setOccurredAtFilter([]);
  };

  // Filtered and sorted data
  const filteredData = useMemo(() => {
    let result = linkedRequests.filter((item) => {
      // 1. Search Query
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        const matchesSupportId =
          item.supportRequestId?.toLowerCase().includes(query) ||
          item.supportRequestNumber?.toLowerCase().includes(query);
        const matchesJiraId =
          item.jiraId?.toLowerCase().includes(query) ||
          item.id?.toLowerCase().includes(query);
        const matchesTitle = item.title?.toLowerCase().includes(query);
        const matchesSiteId = item.siteId?.toLowerCase().includes(query);
        const matchesOrg = !isCustomer && item.organization?.toLowerCase().includes(query);
        const matchesOccurredAt = !isCustomer && item.occurredAt?.toLowerCase().includes(query);
        if (!matchesSupportId && !matchesJiraId && !matchesTitle && !matchesSiteId && !matchesOrg && !matchesOccurredAt) {
          return false;
        }
      }

      // 2. Issue Type
      if (issueTypeFilter.length > 0) {
        if (!issueTypeFilter.includes(item.issueType)) {
          return false;
        }
      }

      // 3. Site ID
      if (siteIdFilter.length > 0) {
        if (!item.siteId) return false;
        const itemSites = item.siteId.split(",").map((s) => s.trim().toLowerCase());
        const hasMatch = siteIdFilter.some((f) => itemSites.includes(f.toLowerCase()));
        if (!hasMatch) return false;
      }

      // 4. Organization (Agent only)
      if (!isCustomer && organizationFilter.length > 0) {
        if (!item.organization) return false;
        const itemOrgs = item.organization.split(",").map((o) => o.trim().toLowerCase());
        const hasMatch = organizationFilter.some((f) => itemOrgs.includes(f.toLowerCase()));
        if (!hasMatch) return false;
      }

      // 5. Status
      if (statusFilter.length > 0) {
        if (!statusFilter.includes(item.status)) {
          return false;
        }
      }

      // 6. Priority (Agent only)
      if (!isCustomer && priorityFilter.length > 0) {
        if (!priorityFilter.includes(item.priority)) {
          return false;
        }
      }

      // 7. Occurred At (Agent only)
      if (!isCustomer && occurredAtFilter.length > 0) {
        if (!item.occurredAt || !occurredAtFilter.includes(item.occurredAt)) {
          return false;
        }
      }

      return true;
    });

    // Sorting
    if (sortConfig) {
      result = [...result].sort((a, b) => {
        if (sortConfig.key === "supportRequestId" || sortConfig.key === "supportRequestNumber") {
          const aNum = parseInt(a.supportRequestNumber || a.supportRequestId?.replace(/\D/g, "") || "0", 10);
          const bNum = parseInt(b.supportRequestNumber || b.supportRequestId?.replace(/\D/g, "") || "0", 10);
          return sortConfig.direction === "asc" ? aNum - bNum : bNum - aNum;
        }

        if (sortConfig.key === "dateCreated") {
          const aTime = new Date(a.dateCreated || 0).getTime();
          const bTime = new Date(b.dateCreated || 0).getTime();
          return sortConfig.direction === "asc" ? aTime - bTime : bTime - aTime;
        }

        let aVal = (a as any)[sortConfig.key] || "";
        let bVal = (b as any)[sortConfig.key] || "";

        if (sortConfig.key === "priority") {
          const PRIORITY_ORDER: Record<string, number> = {
            blocker: 1,
            critical: 1,
            highest: 1,
            urgent: 2,
            high: 3,
            medium: 4,
            normal: 5,
            low: 6,
            lowest: 7,
            trivial: 8,
          };
          const aClean = String(a.priority || "").trim().toLowerCase();
          const bClean = String(b.priority || "").trim().toLowerCase();
          const aRank = PRIORITY_ORDER[aClean] ?? 99;
          const bRank = PRIORITY_ORDER[bClean] ?? 99;
          if (aRank !== bRank) {
            return sortConfig.direction === "asc" ? aRank - bRank : bRank - aRank;
          }
        }

        const aEmpty = !aVal || aVal === "—";
        const bEmpty = !bVal || bVal === "—";
        if (aEmpty && bEmpty) return 0;
        if (aEmpty) return 1;
        if (bEmpty) return -1;

        const cmp = String(aVal).localeCompare(String(bVal), undefined, {
          numeric: true,
          sensitivity: "base",
        });
        return sortConfig.direction === "asc" ? cmp : -cmp;
      });
    }

    return result;
  }, [
    linkedRequests,
    searchQuery,
    issueTypeFilter,
    siteIdFilter,
    organizationFilter,
    statusFilter,
    priorityFilter,
    occurredAtFilter,
    sortConfig,
    isCustomer,
  ]);

  // Reset display window whenever the filtered/sorted set changes
  useEffect(() => {
    setDisplayCount(PAGE_SIZE);
  }, [filteredData]);

  // The visible slice shown in the table
  const displayedData = useMemo(
    () => filteredData.slice(0, displayCount),
    [filteredData, displayCount]
  );

  const hasMoreToShow = displayCount < filteredData.length;

  // IntersectionObserver — load next page when sentinel enters viewport
  const loadMore = useCallback(() => {
    setDisplayCount((prev) => Math.min(prev + PAGE_SIZE, filteredData.length));
  }, [filteredData.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMoreToShow) {
          loadMore();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreToShow, loadMore]);

  const handleSort = (key: string) => {
    setSortConfig((prev) => {
      if (prev?.key === key && prev.direction === "asc") {
        return { key, direction: "desc" };
      }
      return { key, direction: "asc" };
    });
  };

  // Columns definition matching user screenshot
  const columns: Column<LinkedRequestItem>[] = useMemo(() => {
    const cols: Column<LinkedRequestItem>[] = [
      {
        label: "SUPPORT REQUEST ID",
        key: "supportRequestId",
        sortable: true,
        sticky: true,
        width: "160px",
        minWidth: "140px",
        render: (item) => {
          const displayNum = item.supportRequestNumber || item.supportRequestId?.replace(/^[A-Z]+-/, "") || item.id;
          const targetTicket = item.supportRequestId || item.id;
          return (
            <Link
              href={`/tickets/${targetTicket}${fromTab ? `?fromTab=${encodeURIComponent(fromTab)}` : ""}`}
              className="font-medium text-brand-primary underline hover:text-brand-primary/80 transition-colors"
            >
              {displayNum}
            </Link>
          );
        },
      },
      {
        label: "SITE ID",
        key: "siteId",
        sortable: true,
        width: "130px",
        minWidth: "110px",
        render: (item) => (
          <span title={item.siteId} className="truncate block text-neutral-700">
            {item.siteId || "—"}
          </span>
        ),
      },
      {
        label: "ISSUE TYPE",
        key: "issueType",
        sortable: true,
        width: "135px",
        minWidth: "125px",
        render: (item) => (
          <div className="flex items-center gap-2 text-neutral-700">
            <IssueTypeIcon issueType={item.issueType} />
            <span>{item.issueType || "Task"}</span>
          </div>
        ),
      },
      {
        label: "JIRA ID",
        key: "jiraId",
        sortable: true,
        width: "135px",
        minWidth: "120px",
        render: (item) => {
          const jiraKey = item.jiraId || item.id;
          if (isCustomer) {
            return (
              <span className="font-medium text-neutral-700">
                {jiraKey}
              </span>
            );
          }
          if (isPortalOrUnKey(jiraKey)) {
            return (
              <Link
                href={`/tickets/${jiraKey}${fromTab ? `?fromTab=${encodeURIComponent(fromTab)}` : ""}`}
                className="font-medium text-brand-primary underline hover:text-brand-primary/80 transition-colors"
              >
                {jiraKey}
              </Link>
            );
          }
          const targetUrl = item.url || (JIRA_BROWSE_URL ? `${JIRA_BROWSE_URL}/${jiraKey}` : "");
          if (!targetUrl) {
            return (
              <span className="font-medium text-neutral-700">
                {jiraKey}
              </span>
            );
          }
          return (
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-brand-primary underline hover:text-brand-primary/80 transition-colors"
            >
              {jiraKey}
            </a>
          );
        },
      },
    ];

    // Summary is visible only for Agent View (removed for Customer View)
    if (!isCustomer) {
      cols.push({
        label: "SUMMARY",
        key: "title",
        sortable: true,
        width: "300px",
        minWidth: "220px",
        render: (item) => (
          <span title={item.title} className="truncate max-w-md block text-neutral-700">
            {item.title}
          </span>
        ),
      });
    }

    // Status column
    cols.push({
      label: "STATUS",
      key: "status",
      sortable: true,
      width: "140px",
      minWidth: "125px",
      render: (item) => (
        <Badge variant={getRelatedRequestStatusVariant(item.status)}>
          {item.status || "Open"}
        </Badge>
      ),
    });

    // Priority is visible only for Agent View (removed for Customer View)
    if (!isCustomer) {
      cols.push({
        label: "PRIORITY",
        key: "priority",
        sortable: true,
        width: "130px",
        minWidth: "115px",
        render: (item) => <Priority level={item.priority || "Medium"} showLabel />,
      });
    }

    // Organization is visible only for Agent View (8th column in Agent view)
    if (!isCustomer) {
      cols.push({
        label: "ORGANIZATION",
        key: "organization",
        sortable: true,
        width: "160px",
        minWidth: "130px",
        render: (item) => (
          <span title={item.organization} className="truncate block max-w-[160px] text-neutral-700">
            {item.organization || "—"}
          </span>
        ),
      });
    }

    // Occurred At is visible only for Agent View (9th column in Agent view, before Created At)
    if (!isCustomer) {
      cols.push({
        label: "OCCURRED AT",
        key: "occurredAt",
        sortable: true,
        width: "160px",
        minWidth: "130px",
        render: (item) => (
          <span title={item.occurredAt} className="truncate block max-w-[160px] text-neutral-700">
            {item.occurredAt || "—"}
          </span>
        ),
      });
    }

    // Created At column (6th in Customer view, 10th in Agent view)
    cols.push({
      label: "CREATED AT",
      key: "dateCreated",
      sortable: true,
      width: "130px",
      minWidth: "115px",
      render: (item) => (
        <span className="text-neutral-700 whitespace-nowrap">
          {formatCreatedDate(item.dateCreated)}
        </span>
      ),
    });

    return cols;
  }, [isCustomer, fromTab]);

  const handleBack = () => {
    const backUrl = fromTab ? `/tickets?tab=${encodeURIComponent(fromTab)}` : "/tickets";
    router.push(backUrl);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-5rem)] max-h-[calc(100vh-5rem)] overflow-hidden">
      <PageHeader>
        <TitleMain>
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              icon={ArrowLeft}
              onClick={handleBack}
              className="hover:bg-neutral-100"
              aria-label="Back to Requests"
            />
            <div>
              <div className="flex items-center gap-2">
                <span
                  onClick={handleBack}
                  className="text-xs text-neutral-500 hover:text-brand-primary cursor-pointer transition-colors"
                >
                  Requests
                </span>
                <span className="text-xs text-neutral-400">/</span>
                <span className="text-xs text-neutral-700 dark:text-neutral-300 font-medium">
                  Linked Jira Requests
                </span>
              </div>
              <Title level={1} className="mt-0.5">
                Linked Jira Requests
              </Title>
            </div>
          </div>
        </TitleMain>

        <ActionRight>
          <Button
            variant="default"
            size="sm"
            icon={RotateCcw}
            onClick={() => fetchLinkedRequests(true)}
            isLoading={linkedLoading}
          >
            Refresh
          </Button>
        </ActionRight>
      </PageHeader>

      <PageContent
        outerClassName="flex-1 min-h-0 flex-col overflow-hidden !bg-card"
        className="!py-0 flex-1 flex flex-col min-h-0 overflow-hidden h-full"
      >
        {/* Toolbar & Filters — single scrollable row, search pinned right */}
        <div className="pt-2 pb-1">
          <div className="flex items-center gap-2.5 overflow-x-auto p-1 scrollbar-thin scrollbar-thumb-neutral-300 dark:scrollbar-thumb-neutral-600">

            {/* 1. Site ID filter */}
            <MultiSelectFilter
              value={siteIdFilter}
              onChange={setSiteIdFilter}
              placeholder="All Site IDs"
              variant="compact"
              options={availableSiteIds.map((sid) => ({
                label: sid,
                value: sid,
              }))}
              className="shrink-0 min-w-[140px]"
            />

            {/* 2. Issue Type filter */}
            <MultiSelectFilter
              value={issueTypeFilter}
              onChange={setIssueTypeFilter}
              placeholder="All Issue Types"
              variant="compact"
              options={availableIssueTypes.map((type) => ({
                label: type,
                value: type,
                render: () => (
                  <div className="flex items-center gap-2">
                    <IssueTypeIcon issueType={type} />
                    <span>{type}</span>
                  </div>
                ),
              }))}
              className="shrink-0 min-w-[150px]"
            />


            {/* 3. Status filter */}
            <MultiSelectFilter
              value={statusFilter}
              onChange={setStatusFilter}
              placeholder="All Status"
              variant="compact"
              options={availableStatuses.map((st) => ({
                label: st,
                value: st,
                render: () => (
                  <Badge variant={getRelatedRequestStatusVariant(st)}>
                    {st}
                  </Badge>
                ),
              }))}
              className="shrink-0 min-w-[140px]"
            />

            {/* 4. Priority filter (Only shown for Agent View) */}
            {!isCustomer && (
              <MultiSelectFilter
                value={priorityFilter}
                onChange={setPriorityFilter}
                placeholder="All Priority"
                variant="compact"
                options={availablePriorities.map((p) => ({
                  label: p,
                  value: p,
                  render: () => <Priority level={p} showLabel />,
                }))}
                className="shrink-0 min-w-[140px]"
              />
            )}

            {/* 5. Organization filter (Only shown for Agent View) */}
            {!isCustomer && (
              <MultiSelectFilter
                value={organizationFilter}
                onChange={setOrganizationFilter}
                placeholder="All Organizations"
                variant="compact"
                options={availableOrganizations.map((org) => ({
                  label: org,
                  value: org,
                }))}
                className="shrink-0 min-w-[160px]"
              />
            )}

            {/* 6. Occurred At filter (Only shown for Agent View) */}
            {!isCustomer && (
              <MultiSelectFilter
                value={occurredAtFilter}
                onChange={setOccurredAtFilter}
                placeholder="All Occurred At"
                variant="compact"
                options={availableOccurredAt.map((val) => ({
                  label: val,
                  value: val,
                }))}
                className="shrink-0 min-w-[160px]"
              />
            )}

            {/* Clear filters button */}
            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                icon={X}
                onClick={handleClearFilters}
                className="shrink-0 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
              >
                Clear filters
              </Button>
            )}

            {/* Search input — pinned to the right */}
            <div className="ml-auto shrink-0 w-56">
              <Input
                icon={Search}
                size="sm"
                placeholder="Search requests"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="flex-1 min-h-0 flex flex-col pt-2 pb-4 overflow-hidden">
          {linkedLoading && linkedRequests.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-20">
              <Spin size="lg" />
            </div>
          ) : filteredData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center">
              <Empty
                heading={hasActiveFilters ? "No Matching Requests" : "No Linked Jira Requests"}
                message={
                  hasActiveFilters
                    ? "No requests match your selected filters. Try clearing some filters."
                    : "No Jira requests are currently linked to this context."
                }
                action={
                  hasActiveFilters ? (
                    <Button variant="outline" size="sm" onClick={handleClearFilters}>
                      Clear all filters
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col min-w-0">
              <DataTable
                variant="condensed"
                shadow
                data={displayedData}
                columns={columns}
                loading={linkedLoading}
                onSort={handleSort}
                sortConfig={sortConfig}
                actions={null}
                infiniteScroll={true}
                totalCount={filteredData.length}
                footer={
                  <>
                    {hasMoreToShow && (
                      <div ref={sentinelRef} className="h-8 w-full" aria-hidden />
                    )}
                    {!hasMoreToShow && displayedData.length > 0 && (
                      <p className="text-center text-xs text-neutral-400 py-2">
                        All {filteredData.length} requests loaded
                      </p>
                    )}
                  </>
                }
              />
            </div>
          )}
        </div>
      </PageContent>
    </div>
  );
}
