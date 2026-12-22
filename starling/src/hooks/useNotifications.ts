"use client";

import {
  InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import type {
  NotificationFeedPage,
  NotificationSource,
  NotificationVisitResult,
} from "@/types/notifications";

export const NOTIFICATIONS_QUERY_KEY = ["notifications"] as const;
const FEED_QUERY_KEY = [...NOTIFICATIONS_QUERY_KEY, "feed"] as const;
const VISIT_QUERY_KEY = [...NOTIFICATIONS_QUERY_KEY, "visit"] as const;
const PAGE_SIZE = 10;

type FeedData = InfiniteData<NotificationFeedPage, string | undefined>;

async function readJson<T>(res: Response, fallbackMessage: string): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.detail || fallbackMessage);
  }
  return res.json() as Promise<T>;
}

export async function fetchNotifications(params: {
  cursor?: string;
  source?: NotificationSource;
  limit?: number;
}): Promise<NotificationFeedPage> {
  const query = new URLSearchParams({ limit: String(params.limit ?? PAGE_SIZE) });
  if (params.cursor) query.set("cursor", params.cursor);
  if (params.source) query.set("source", params.source);
  const res = await http.get(`${API_ENDPOINTS.NOTIFICATIONS}?${query.toString()}`, { cache: "no-store" });
  return readJson<NotificationFeedPage>(res, "Failed to load updates");
}

/** Paginated "What's New" feed for the signed-in user, optionally limited to one source. */
export function useNotificationFeed(source?: NotificationSource, enabled = true) {
  return useInfiniteQuery<NotificationFeedPage, Error, FeedData, readonly unknown[], string | undefined>({
    queryKey: [...FEED_QUERY_KEY, source ?? "all"],
    queryFn: ({ pageParam }) => fetchNotifications({ cursor: pageParam, source }),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
  });
}

/**
 * Records the visit server-side once per page session and returns when the
 * previous visit started ("since your last visit"). The feed should load after
 * this settles so its "new" flags use the same visit boundary.
 */
export function useNotificationVisit() {
  return useQuery<NotificationVisitResult, Error>({
    queryKey: VISIT_QUERY_KEY,
    queryFn: async () => {
      const res = await http.post(API_ENDPOINTS.NOTIFICATIONS_VISIT);
      return readJson<NotificationVisitResult>(res, "Failed to record visit");
    },
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 0,
    refetchOnWindowFocus: false,
  });
}

function markItemsRead(ids: Set<string> | "all") {
  return (data: FeedData | undefined): FeedData | undefined => {
    if (!data) return data;
    let newlyRead = 0;
    const pages = data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => {
        if (item.read || (ids !== "all" && !ids.has(item.id))) return item;
        newlyRead += 1;
        return { ...item, read: true };
      }),
    }));
    return {
      ...data,
      pages: pages.map((page) => ({
        ...page,
        unreadCount: ids === "all" ? 0 : Math.max(page.unreadCount - newlyRead, 0),
      })),
    };
  };
}

function useOptimisticReadMutation<TVariables>(
  request: (variables: TVariables) => Promise<Response>,
  toIds: (variables: TVariables) => Set<string> | "all",
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variables: TVariables) => readJson<{ updated: number }>(
      await request(variables),
      "Failed to update notifications",
    ),
    onMutate: async (variables: TVariables) => {
      await queryClient.cancelQueries({ queryKey: FEED_QUERY_KEY });
      const previous = queryClient.getQueriesData<FeedData>({ queryKey: FEED_QUERY_KEY });
      queryClient.setQueriesData<FeedData>({ queryKey: FEED_QUERY_KEY }, markItemsRead(toIds(variables)));
      return { previous };
    },
    onError: (_error, _variables, context) => {
      context?.previous.forEach(([key, data]) => queryClient.setQueryData(key, data));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: FEED_QUERY_KEY });
    },
  });
}

export function useMarkNotificationsRead() {
  return useOptimisticReadMutation<string[]>(
    (ids) => http.post(API_ENDPOINTS.NOTIFICATIONS_READ, { ids }),
    (ids) => new Set(ids),
  );
}

export function useMarkAllNotificationsRead() {
  return useOptimisticReadMutation<void>(
    () => http.post(API_ENDPOINTS.NOTIFICATIONS_READ_ALL),
    () => "all",
  );
}
