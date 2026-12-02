import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import type {
  AccessApprovalsResponse,
  AccessApprovalHistoryResponse,
  AccessPermissionKey,
  MyAccessPermissionsResponse,
} from "@/types/accessPermissions";

async function request<T>(url: string, body?: unknown): Promise<T> {
  const res = body !== undefined
    ? await http.post(url, body as Record<string, unknown>)
    : await http.get(url);
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.detail || data?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const MY_ACCESS_PERMISSIONS_KEY = ["access-permissions", "me"];
export const ACCESS_APPROVALS_KEY = ["access-permissions", "approvals"];
export const ACCESS_APPROVAL_HISTORY_KEY = [...ACCESS_APPROVALS_KEY, "history"];

export function useMyAccessPermissions(enabled = true) {
  return useQuery<MyAccessPermissionsResponse>({
    queryKey: MY_ACCESS_PERMISSIONS_KEY,
    queryFn: () => request<MyAccessPermissionsResponse>(API_ENDPOINTS.ACCESS_PERMISSIONS_ME),
    enabled,
    staleTime: 15 * 1000,
  });
}

/**
 * Whether the current user is an access approver. The backend decides (from the
 * approver groups configured in its environment), so no group IDs live in the frontend.
 * Cached for a while because it is read by the header on every page.
 */
export function useIsAccessApprover(enabled = true) {
  return useQuery<boolean>({
    queryKey: ["access-permissions", "is-approver"],
    queryFn: async () =>
      (await request<MyAccessPermissionsResponse>(API_ENDPOINTS.ACCESS_PERMISSIONS_ME)).isApprover,
    enabled,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
}

export function useCreateAccessPermissionRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (permissions: AccessPermissionKey[]) =>
      request<MyAccessPermissionsResponse>(
        API_ENDPOINTS.ACCESS_PERMISSIONS_CREATE,
        { permissions },
      ),
    onSuccess: (data) => queryClient.setQueryData(MY_ACCESS_PERMISSIONS_KEY, data),
  });
}

export function useAccessApprovals() {
  return useQuery<AccessApprovalsResponse>({
    queryKey: ACCESS_APPROVALS_KEY,
    queryFn: () => request<AccessApprovalsResponse>(API_ENDPOINTS.ACCESS_PERMISSIONS_APPROVALS),
    retry: false,
  });
}

export function useAccessApprovalHistory(enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ACCESS_APPROVAL_HISTORY_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => request<AccessApprovalHistoryResponse>(
      `${API_ENDPOINTS.ACCESS_PERMISSIONS_HISTORY}${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
    ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled,
    retry: false,
  });
}

export function useDecideAccessPermission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      requestId: string;
      permissionKey: AccessPermissionKey;
      decision: "approve" | "decline";
      reason?: string;
      expectedStage?: string;
    }) =>
      request<{ success: boolean; executed: boolean; executionError: boolean }>(
        API_ENDPOINTS.ACCESS_PERMISSIONS_DECISION,
        vars,
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ACCESS_APPROVALS_KEY }),
  });
}

export function useRetryAccessPermission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) =>
      request<{ success: boolean; executed: boolean; executionError: boolean }>(
        API_ENDPOINTS.ACCESS_PERMISSIONS_RETRY,
        { requestId },
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ACCESS_APPROVALS_KEY }),
  });
}
