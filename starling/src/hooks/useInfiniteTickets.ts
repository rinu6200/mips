"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { Ticket } from "@/types/ticket";
import { http } from "@/lib/http";

const PAGE_SIZE = 20;

export interface InfiniteTicketsFilters {
  status?: string[];
  priority?: string[];
  search?: string;
  filter?: string;
  assignee?: string[];
  organization?: string[];
  requestType?: string[];
  product?: string[];
  productL2?: string[];
  orderBy?: string;        // JQL field to sort by (e.g. "key", "created")
  orderDirection?: string; // "asc" or "desc"
  siteId?: string[];
  customLabels?: string[];
}

export interface UseInfiniteTicketsReturn {
  tickets: Ticket[];
  loading: boolean;       // true only on the very first load
  loadingMore: boolean;   // true on subsequent page loads
  error: string | null;
  hasMore: boolean;
  totalFetched: number;
  totalCount?: number;
  loadMore: () => void;
  reset: (filters?: InfiniteTicketsFilters) => void;
  retry: () => void;
  /**
   * Attach this to the sentinel <div> at the bottom of your list.
   * It is a CALLBACK ref — the IntersectionObserver is set up the moment
   * the DOM node mounts, not on component mount (when the node may be null).
   */
  sentinelRef: (node: HTMLDivElement | null) => void;
}

export function useInfiniteTickets(
  initialFilters?: InfiniteTicketsFilters
): UseInfiniteTicketsReturn {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [totalCount, setTotalCount] = useState<number | undefined>(undefined);

  // Internal refs — updates don't cause re-renders
  const nextPageTokenRef = useRef<string | null>(null);
  const isFetchingRef = useRef(false);
  const filtersRef = useRef<InfiniteTicketsFilters>(initialFilters ?? {});
  const seenKeysRef = useRef<Set<string>>(new Set());
  const isFirstPageRef = useRef(true);
  const scrollParentRef = useRef<HTMLElement | null>(null);

  /**
   * Guard: block the IntersectionObserver from triggering loadMore before
   * the first page has completed. Set to true in fetchPage's finally block.
   */
  const readyRef = useRef(false);

  // Keep a stable ref to hasMore so the observer callback always sees latest value
  const hasMoreRef = useRef(hasMore);
  useEffect(() => { hasMoreRef.current = hasMore; }, [hasMore]);

  /**
   * Request ID tracking to prevent race conditions.
   * If reset() is called while a background page is fetching,
   * we must ignore the result of that stale fetch.
   */
  const currentRequestIdRef = useRef(0);

  // ─── Internal fetch ──────────────────────────────────────────────────────────
  const fetchPage = useCallback(async (isFirstPage: boolean) => {
    if (isFetchingRef.current) return;
    isFetchingRef.current = true;
    const requestId = currentRequestIdRef.current;

    if (isFirstPage) {
      readyRef.current = false; // block observer until this page settles
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }

    try {
      const filters = filtersRef.current;
      // POST body — token is a plain JSON string, no URL encoding needed.
      const reqBody: Record<string, unknown> = {
        maxResults: PAGE_SIZE,
      };

      if (filters.status && filters.status.length > 0) reqBody.status = filters.status;
      if (filters.priority && filters.priority.length > 0) reqBody.priority = filters.priority;
      if (filters.search) reqBody.search = filters.search;
      if (filters.filter) reqBody.filter = filters.filter;
      if (filters.assignee && filters.assignee.length > 0) reqBody.assignee = filters.assignee;
      if (filters.organization && filters.organization.length > 0) reqBody.organization = filters.organization;
      if (filters.requestType && filters.requestType.length > 0) reqBody.requestType = filters.requestType;
      if (filters.product && filters.product.length > 0) reqBody.product = filters.product;
      if (filters.productL2 && filters.productL2.length > 0) reqBody.productL2 = filters.productL2;
      if (filters.orderBy) reqBody.orderBy = filters.orderBy;
      if (filters.orderDirection) reqBody.orderDirection = filters.orderDirection;
      if (filters.siteId && filters.siteId.length > 0) reqBody.siteId = filters.siteId;
      if (filters.customLabels && filters.customLabels.length > 0) reqBody.customLabels = filters.customLabels;

      // Include continuation token only on subsequent pages
      if (!isFirstPage && nextPageTokenRef.current) {
        reqBody.nextPageToken = nextPageTokenRef.current;
      }

      // Concurrently fetch total count for the first page
      if (isFirstPage) {
        http.post("/api/jira/tickets/search/count", reqBody)
          .then(res => res.json())
          .then(data => {
            console.log("🎟️ /count endpoint response:", data);
            if (data.success && requestId === currentRequestIdRef.current) {
              setTotalCount(data.total);
            }
          })
          .catch(err => console.error("Failed to fetch total count", err));
      }

      const url = "/api/jira/tickets/search";
      const response = await http.post(url, reqBody);

      if (response.status === 403) {
        if (requestId === currentRequestIdRef.current) {
          setHasMore(false);
          hasMoreRef.current = false;
        }
        return;
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(
          errData.message || errData.detail || `Request failed: ${response.status}`
        );
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.message || "Failed to fetch tickets");
      }

      // Check if request is stale before updating state
      if (requestId !== currentRequestIdRef.current) {
        console.warn("Ignoring stale ticket fetch result");
        return;
      }

      const incoming: Ticket[] = data.tickets ?? [];
      const token: string | null = data.nextPageToken ?? null;
      const isLast: boolean = data.isLast ?? true;

      // Deduplicate by issueKey
      const fresh = incoming.filter((t: any) => {
        const key = t.issueKey;
        if (!key || seenKeysRef.current.has(key)) return false;
        seenKeysRef.current.add(key);
        return true;
      });

      setTickets((prev) => (isFirstPage ? fresh : [...prev, ...fresh]));
      nextPageTokenRef.current = token;
      const moreAvailable = !isLast && !!token;
      setHasMore(moreAvailable);
      hasMoreRef.current = moreAvailable;
    } catch (err: any) {
      if (requestId === currentRequestIdRef.current) {
        setError(err.message ?? "Failed to fetch tickets");
      }
    } finally {
      if (requestId === currentRequestIdRef.current) {
        isFetchingRef.current = false;
        setLoading(false);
        setLoadingMore(false);
        // Unlock the observer only after the first page fully settles
        if (isFirstPage) {
          readyRef.current = true;
        }
      }
    }
  }, []);

  // ─── Callback ref sentinel ────────────────────────────────────────────────────
  // Using a callback ref (not useRef) so the IntersectionObserver is created
  // the moment the sentinel <div> is actually inserted into the DOM — which
  // only happens after the first batch of tickets renders. A plain useRef
  // would be null at the time the useEffect runs on mount.
  const sentinelRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) {
        scrollParentRef.current = null;
        return; // sentinel unmounted — nothing to observe
      }

      const scrollParent = node.closest('.overflow-auto') || null;
      scrollParentRef.current = scrollParent as HTMLElement;

      // Calculate dynamic margin to trigger fetch when user has scrolled through ~60-70% of loaded records.
      // We assume an average row height of ~48px and want to trigger when ~35% of records are remaining.
      // We set a minimum margin of 400px to ensure smooth loading for the first few small pages.
      const remainingRecordsToTrigger = tickets.length * 0.35;
      const marginPx = Math.max(400, Math.floor(remainingRecordsToTrigger * 48));

      const observer = new IntersectionObserver(
        (entries) => {
          const [entry] = entries;
          if (
            entry.isIntersecting &&
            readyRef.current &&       // first page must have finished
            !isFetchingRef.current && // no request in flight
            hasMoreRef.current        // still more pages available
          ) {
            isFirstPageRef.current = false;
            fetchPage(false);
          }
        },
        {
          root: scrollParent,
          rootMargin: `0px 0px ${marginPx}px 0px`,
          threshold: 0,
        }
      );

      observer.observe(node);

      return () => observer.disconnect();
    },
    [fetchPage, tickets.length]
  );

  // ─── Public API ───────────────────────────────────────────────────────────────
  const loadMore = useCallback(() => {
    if (isFetchingRef.current || !hasMoreRef.current || !readyRef.current) return;
    isFirstPageRef.current = false;
    fetchPage(false);
  }, [fetchPage]);

  const reset = useCallback(
    (filters?: InfiniteTicketsFilters) => {
      // Increment request ID to invalidate any in-flight fetches
      currentRequestIdRef.current += 1;

      if (scrollParentRef.current) {
        scrollParentRef.current.scrollTop = 0;
      }

      if (filters !== undefined) {
        filtersRef.current = filters;
      }
      nextPageTokenRef.current = null;
      seenKeysRef.current = new Set();
      isFetchingRef.current = false;
      isFirstPageRef.current = true;
      readyRef.current = false;
      setTickets([]);
      setError(null);
      setHasMore(true);
      hasMoreRef.current = true;
      fetchPage(true);
    },
    [fetchPage]
  );

  const retry = useCallback(() => {
    isFetchingRef.current = false;
    fetchPage(isFirstPageRef.current);
  }, [fetchPage]);

  // Initial load is intentionally omitted.
  // TicketsView drives all fetches via reset() after filters are hydrated.

  return {
    tickets,
    loading,
    loadingMore,
    error,
    hasMore,
    totalFetched: tickets.length,
    totalCount,
    loadMore,
    reset,
    retry,
    sentinelRef,
  };
}
