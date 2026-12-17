"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Shield,
  UserCheck,
  Search,
  RefreshCw,
  Clock,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  FileText,
  LogOut,
  ChevronRight,
  Filter,
  X,
  Loader2,
  Calendar,
  Lock,
} from "lucide-react";
import {
  fetchImpersonationAuditLogs,
  fetchImpersonationSessionTimeline,
  type ImpersonationAuditParams,
} from "@/lib/api";

type EmailFilters = Pick<ImpersonationAuditParams, "customer_email" | "cae_email">;

interface AuditEvent {
  eventId: string;
  sessionId: string;
  eventType: string;
  timestamp: string;
  caeEmail: string;
  caeName?: string;
  customerEmail: string;
  customerName?: string;
  urlPath?: string;
  httpMethod?: string;
  httpStatus?: number;
  metadata?: Record<string, any>;
  ipAddress?: string;
  summary?: {
    endedAt: string | null;
    pageCount: number;
    blockedCount: number;
  };
}

function isPermissionProbe(event: AuditEvent) {
  return event.eventType === "ACCESS_DENIED" && event.urlPath?.replace(/\/$/, "") === "/api/admin/context";
}

function blockedResource(path?: string) {
  if (path?.startsWith("/api/auth/profile")) return "Account profile";
  if (path?.includes("notification-preferences")) return "Notification preferences";
  if (path?.includes("attachment")) return "Ticket attachments";
  if (path?.includes("comment")) return "Ticket discussion";
  if (path?.startsWith("/api/jira")) return "Support tickets";
  if (path?.startsWith("/api/admin")) return "Administration";
  return "Requested resource";
}

interface GroupedSession {
  sessionId: string;
  caeEmail: string;
  caeName: string;
  customerEmail: string;
  customerName: string;
  customerCompany?: string;
  startedAt: string;
  endedAt?: string;
  durationStr: string;
  pageCount: number;
  blockedCount: number;
  hasBlocked: boolean;
  events: AuditEvent[];
}

export default function ImpersonationAuditTab() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [callerEmail, setCallerEmail] = useState<string>("");

  // Filters
  const [customerFilter, setCustomerFilter] = useState("");
  const [caeFilter, setCaeFilter] = useState("");
  const [nextKey, setNextKey] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const appliedFilters = useRef<EmailFilters>({});
  const latestRequest = useRef(0);

  // Selected session for timeline drawer
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineEvents, setTimelineEvents] = useState<AuditEvent[]>([]);
  const [timelineError, setTimelineError] = useState<string | null>(null);
  const latestTimelineRequest = useRef(0);

  // Load audit logs
  const loadLogs = useCallback(async (filters: EmailFilters, cursor?: string) => {
    const requestId = ++latestRequest.current;
    const append = Boolean(cursor);
    setLoadMoreError(null);
    if (append) {
      setLoadingMore(true);
    } else {
      appliedFilters.current = filters;
      setLoading(true);
      setLoadingMore(false);
      setError(null);
      setEvents([]);
      setNextKey(null);
    }
    try {
      const data = await fetchImpersonationAuditLogs({
        ...filters,
        partial_match: true,
        sessions_only: true,
        limit: 20,
        next_key: cursor,
      });
      if (requestId !== latestRequest.current) return;
      const items: AuditEvent[] = data.items;
      setEvents((previous) => {
        if (!append) return items;
        const merged = new Map(previous.map((event) => [event.eventId, event]));
        items.forEach((event) => merged.set(event.eventId, event));
        return Array.from(merged.values());
      });
      setNextKey(data.nextKey ?? null);
      setIsSuperAdmin(Boolean(data.isSuperAdmin));
      if (data.callerEmail) setCallerEmail(data.callerEmail);
    } catch (err: unknown) {
      if (requestId !== latestRequest.current) return;
      const message = err instanceof Error ? err.message : "Failed to load audit logs";
      if (append) setLoadMoreError(message);
      else setError(message);
    } finally {
      if (requestId === latestRequest.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    loadLogs({});
    return () => { latestRequest.current += 1; };
  }, [loadLogs]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadLogs({
      customer_email: customerFilter.trim().toLowerCase() || undefined,
      cae_email: isSuperAdmin ? caeFilter.trim().toLowerCase() || undefined : undefined,
    });
  };

  // Open timeline drawer for a session
  const openTimeline = async (sessionId: string) => {
    const requestId = ++latestTimelineRequest.current;
    setSelectedSessionId(sessionId);
    setTimelineLoading(true);
    setTimelineError(null);
    try {
      const items: AuditEvent[] = [];
      let nextKey: string | undefined;
      do {
        const data = nextKey
          ? await fetchImpersonationSessionTimeline(sessionId, nextKey)
          : await fetchImpersonationSessionTimeline(sessionId);
        items.push(...data.items);
        nextKey = data.nextKey || undefined;
      } while (nextKey);
      if (requestId !== latestTimelineRequest.current) return;
      setTimelineEvents(items.filter((event) => !isPermissionProbe(event)));
    } catch (err: any) {
      if (requestId !== latestTimelineRequest.current) return;
      setTimelineError(err.message || "Failed to load session timeline");
    } finally {
      if (requestId === latestTimelineRequest.current) setTimelineLoading(false);
    }
  };

  const closeTimeline = () => {
    latestTimelineRequest.current += 1;
    setSelectedSessionId(null);
    setTimelineEvents([]);
    setTimelineError(null);
  };

  // Group events into structured sessions
  const sessions = useMemo(() => {
    const map = new Map<string, GroupedSession>();

    events.forEach((ev) => {
      if (isPermissionProbe(ev)) return;
      const sid = ev.sessionId || "unknown";
      if (!map.has(sid)) {
        map.set(sid, {
          sessionId: sid,
          caeEmail: ev.caeEmail || "unknown",
          caeName: ev.caeName || "",
          customerEmail: ev.customerEmail || "unknown",
          customerName: ev.customerName || "",
          customerCompany: ev.metadata?.customerCompany || undefined,
          startedAt: ev.timestamp,
          endedAt: undefined,
          durationStr: "In progress",
          pageCount: 0,
          blockedCount: 0,
          hasBlocked: false,
          events: [],
        });
      }

      const s = map.get(sid)!;
      s.events.push(ev);

      if (ev.eventType === "SESSION_START") {
        s.startedAt = ev.timestamp;
        if (ev.caeEmail) s.caeEmail = ev.caeEmail;
        if (ev.caeName) s.caeName = ev.caeName;
        if (ev.customerEmail) s.customerEmail = ev.customerEmail;
        if (ev.customerName) s.customerName = ev.customerName;
        if (ev.metadata?.customerCompany) s.customerCompany = ev.metadata.customerCompany;
      } else if (ev.eventType === "SESSION_END") {
        s.endedAt = ev.timestamp;
      } else if (ev.eventType === "PAGE_VIEW") {
        s.pageCount += 1;
      } else if (ev.eventType === "WRITE_BLOCKED" || ev.eventType === "ACCESS_DENIED") {
        s.blockedCount += 1;
        s.hasBlocked = true;
      }
      if (ev.summary) {
        s.endedAt = ev.summary.endedAt || undefined;
        s.pageCount = ev.summary.pageCount;
        s.blockedCount = ev.summary.blockedCount;
        s.hasBlocked = ev.summary.blockedCount > 0;
      }
    });

    // Compute durations
    const list = Array.from(map.values());
    list.forEach((s) => {
      if (s.startedAt && s.endedAt) {
        const start = new Date(s.startedAt).getTime();
        const end = new Date(s.endedAt).getTime();
        const diffMs = Math.max(0, end - start);
        const mins = Math.floor(diffMs / 60000);
        const secs = Math.floor((diffMs % 60000) / 1000);
        s.durationStr = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
      } else {
        s.durationStr = s.endedAt ? "Completed"
          : s.events.some((event) => event.summary) ? "No exit recorded" : "In progress";
      }
    });

    // Sort newest first
    list.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
    return list;
  }, [events]);

  const formatDateTime = (iso?: string) => {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      return d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  const formatTimeOnly = (iso?: string) => {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-foreground">Impersonation Audit Trail</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Audit records of admins and CAEs viewing customer portal accounts, pages viewed, and blocked actions.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!isSuperAdmin && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-border">
              <Lock className="w-3 h-3" />
              Showing your own sessions
            </span>
          )}
          <button
            type="button"
            onClick={() => loadLogs(appliedFilters.current)}
            disabled={loading || loadingMore}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-neutral-100 dark:hover:bg-neutral-800 text-sm font-medium text-foreground transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-xl bg-card border border-border">
        <div className={isSuperAdmin ? "md:col-span-5" : "md:col-span-10"}>
          <label htmlFor="audit-customer-email" className="block text-xs font-semibold text-muted-foreground mb-1.5 uppercase tracking-wider">
            Customer Email
          </label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              id="audit-customer-email"
              type="text"
              value={customerFilter}
              onChange={(e) => setCustomerFilter(e.target.value)}
              placeholder="Search customer email..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary"
            />
          </div>
        </div>

        {isSuperAdmin && (
          <div className="md:col-span-5">
            <label htmlFor="audit-cae-email" className="block text-xs font-semibold text-muted-foreground mb-1.5 uppercase tracking-wider">
              CAE / Agent Email
            </label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                id="audit-cae-email"
                type="text"
                value={caeFilter}
                onChange={(e) => setCaeFilter(e.target.value)}
                placeholder="Search CAE email..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary"
              />
            </div>
          </div>
        )}

        <div className="md:col-span-2 flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="w-full h-[38px] mt-6 px-3 bg-brand-primary text-white text-sm font-semibold rounded-lg hover:bg-brand-primary/90 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            Filter
          </button>
        </div>
      </form>

      {/* Error state */}
      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-400 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadLogs(appliedFilters.current)}
            className="underline font-semibold hover:text-red-800"
          >
            Retry
          </button>
        </div>
      )}

      {/* Sessions Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
            <p className="text-sm">Loading impersonation audit records...</p>
          </div>
        ) : sessions.length === 0 ? (
          <div className="py-16 text-center text-muted-foreground">
            <UserCheck className="w-8 h-8 mx-auto mb-2 opacity-40" />
            <p className="text-base font-semibold text-foreground">
              {nextKey ? "No matching sessions in the records loaded so far" : "No impersonation sessions found"}
            </p>
            <p className="text-sm mt-1">
              {nextKey ? "Load more to continue searching." : "Try adjusting your customer or CAE email search filters."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-neutral-50 dark:bg-neutral-900/60 text-xs uppercase tracking-wider text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">CAE / Agent</th>
                  <th className="px-5 py-3.5 font-semibold">Customer Viewed</th>
                  <th className="px-5 py-3.5 font-semibold">Started</th>
                  <th className="px-5 py-3.5 font-semibold">Duration</th>
                  <th className="px-5 py-3.5 font-semibold text-center">Pages</th>
                  <th className="px-5 py-3.5 font-semibold text-center">Security Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sessions.map((session) => (
                  <tr
                    key={session.sessionId}
                    className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40 transition-colors"
                  >
                    {/* CAE Info */}
                    <td className="px-5 py-4">
                      <div className="font-medium text-foreground">
                        {session.caeName || session.caeEmail.split("@")[0]}
                      </div>
                      <div className="text-xs text-muted-foreground truncate max-w-[180px]">
                        {session.caeEmail}
                      </div>
                    </td>

                    {/* Customer Info */}
                    <td className="px-5 py-4">
                      <div className="font-medium text-foreground">
                        {session.customerName || session.customerEmail.split("@")[0]}
                      </div>
                      <div className="text-xs text-muted-foreground truncate max-w-[200px]">
                        {session.customerEmail}
                      </div>
                      {session.customerCompany && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                          {session.customerCompany}
                        </span>
                      )}
                    </td>

                    {/* Start Time */}
                    <td className="px-5 py-4 text-xs text-muted-foreground whitespace-nowrap">
                      {formatDateTime(session.startedAt)}
                    </td>

                    {/* Duration */}
                    <td className="px-5 py-4 text-xs font-medium text-foreground whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                        {session.durationStr}
                      </span>
                    </td>

                    {/* Page Count */}
                    <td className="px-5 py-4 text-center">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                        {session.pageCount} {session.pageCount === 1 ? "page" : "pages"}
                      </span>
                    </td>

                    {/* Security Status */}
                    <td className="px-5 py-4 text-center whitespace-nowrap">
                      {session.hasBlocked ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {session.blockedCount} Blocked
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-500/15 text-green-700 dark:text-green-300 border border-green-500/30">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Clean
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => openTimeline(session.sessionId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-card hover:bg-neutral-100 dark:hover:bg-neutral-800 text-brand-primary border border-border shadow-2xs transition-all active:scale-95 cursor-pointer"
                      >
                        View Timeline
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && nextKey && (
        <div className="flex flex-col items-center gap-2">
          {loadMoreError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{loadMoreError}</p>}
          <button
            type="button"
            onClick={() => loadLogs(appliedFilters.current, nextKey)}
            disabled={loadingMore}
            className="px-4 py-2 rounded-lg border border-border bg-card text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            {loadingMore ? "Loading more..." : loadMoreError ? "Retry loading more" : "Load more"}
          </button>
          <p className="text-xs text-muted-foreground">
            {sessions.length} {sessions.length === 1 ? "session" : "sessions"} loaded, newest first. Up to 20 sessions per page.
          </p>
        </div>
      )}

      {/* Timeline Slide-Out Drawer / Modal */}
      {selectedSessionId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity animate-in fade-in">
          <div className="w-full max-w-xl h-full bg-card border-l border-border shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="p-5 border-b border-border flex items-center justify-between bg-neutral-50/50 dark:bg-neutral-900/50">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30">
                    Session Audit
                  </span>
                  <h3 className="text-base font-bold text-foreground">Timeline Journey</h3>
                </div>
                <p className="text-xs text-muted-foreground font-mono mt-1 truncate max-w-sm">
                  {selectedSessionId}
                </p>
              </div>
              <button
                type="button"
                onClick={closeTimeline}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {timelineLoading ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-muted-foreground">
                  <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
                  <p className="text-sm">Fetching chronological events...</p>
                </div>
              ) : timelineError ? (
                <div className="p-4 rounded-lg bg-red-500/10 text-red-600 text-sm">
                  {timelineError}
                </div>
              ) : timelineEvents.length === 0 ? (
                <div className="py-20 text-center text-muted-foreground text-sm">
                  No events found for this session ID.
                </div>
              ) : (
                <div className="relative pl-6 border-l-2 border-border space-y-6">
                  {timelineEvents.map((ev, idx) => {
                    const isStart = ev.eventType === "SESSION_START";
                    const isEnd = ev.eventType === "SESSION_END";
                    const isBlocked = ev.eventType === "WRITE_BLOCKED" || ev.eventType === "ACCESS_DENIED";
                    const isPageView = ev.eventType === "PAGE_VIEW";

                    return (
                      <div key={ev.eventId || idx} className="relative group">
                        {/* Dot Indicator */}
                        <div
                          className={`absolute -left-[31px] top-1 w-4 h-4 rounded-full border-2 border-card flex items-center justify-center ${
                            isStart
                              ? "bg-blue-500 ring-4 ring-blue-500/20"
                              : isEnd
                              ? "bg-purple-500 ring-4 ring-purple-500/20"
                              : isBlocked
                              ? "bg-red-500 ring-4 ring-red-500/20"
                              : "bg-emerald-500 ring-4 ring-emerald-500/10"
                          }`}
                        />

                        {/* Event Card */}
                        <div className="p-4 rounded-xl border border-border bg-background/50 hover:bg-background transition-colors space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-bold tracking-wider uppercase ${
                                isStart
                                  ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                                  : isEnd
                                  ? "bg-purple-500/15 text-purple-700 dark:text-purple-300"
                                  : isBlocked
                                  ? "bg-red-500/15 text-red-700 dark:text-red-300"
                                  : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              }`}
                            >
                              {ev.eventType}
                            </span>
                            <span className="text-xs text-muted-foreground font-mono">
                              {formatTimeOnly(ev.timestamp)}
                            </span>
                          </div>

                          {/* Event Details */}
                          {isStart && (
                            <div className="text-xs text-muted-foreground space-y-1">
                              <p className="font-medium text-foreground">
                                CAE <span className="font-semibold text-brand-primary">{ev.caeName || ev.caeEmail}</span> started viewing as{" "}
                                <span className="font-semibold text-foreground">{ev.customerEmail}</span>
                              </p>
                              {ev.metadata?.customerCompany && (
                                <p>Company: <span className="font-medium text-foreground">{ev.metadata.customerCompany}</span></p>
                              )}
                              {ev.metadata?.jiraAccountId && (
                                <p>Jira Account ID: <span className="font-mono text-foreground">{ev.metadata.jiraAccountId}</span></p>
                              )}
                            </div>
                          )}

                          {isPageView && (
                            <div className="text-xs space-y-1">
                              <p className="font-semibold text-foreground text-sm">
                                {ev.metadata?.pageTitle || ev.urlPath}
                              </p>
                              <p className="font-mono text-muted-foreground text-[11px]">
                                {ev.urlPath}
                              </p>
                            </div>
                          )}

                          {isBlocked && (
                            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-700 dark:text-red-300 space-y-1">
                              <p className="font-bold flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {ev.eventType === "WRITE_BLOCKED" ? "Change prevented" : "Access denied"}
                              </p>
                              <p>{blockedResource(ev.urlPath)}</p>
                              <p className="text-[11px] text-red-600 dark:text-red-400">
                                {ev.eventType === "WRITE_BLOCKED"
                                  ? "This change was prevented because Customer View is read-only."
                                  : "The customer does not have permission to access this resource."}
                              </p>
                            </div>
                          )}

                          {isEnd && (
                            <div className="text-xs text-muted-foreground">
                              <p className="font-medium text-foreground">
                                Exited Customer View mode and restored admin session.
                              </p>
                              {ev.metadata?.reason && (
                                <p className="text-[11px] mt-0.5">Reason: {ev.metadata.reason}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-border bg-neutral-50/50 dark:bg-neutral-900/50 flex justify-end">
              <button
                type="button"
                onClick={closeTimeline}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-border bg-card hover:bg-neutral-100 dark:hover:bg-neutral-800 text-foreground transition-all cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
