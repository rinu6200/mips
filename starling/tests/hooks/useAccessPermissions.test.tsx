jest.unmock("@/hooks/useAccessPermissions");

import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  useMyAccessPermissions,
  useIsAccessApprover,
  useCreateAccessPermissionRequest,
  useAccessApprovals,
  useAccessApprovalHistory,
  useDecideAccessPermission,
  useRetryAccessPermission,
} from "@/hooks/useAccessPermissions";
import { http } from "@/lib/http";
import { API_ENDPOINTS } from "@/config/api";

jest.mock("@/lib/http");

const mockedHttp = http as jest.Mocked<typeof http>;

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useAccessPermissions", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("fetches my access permissions with useMyAccessPermissions", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        permissions: { download_hub: true, configurator: false },
        isApprover: true,
      }),
    } as any);

    const { result } = renderHook(() => useMyAccessPermissions(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockedHttp.get).toHaveBeenCalledWith(API_ENDPOINTS.ACCESS_PERMISSIONS_ME);
    expect(result.current.data?.isApprover).toBe(true);
  });

  it("resolves whether current user is an access approver with useIsAccessApprover", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        isApprover: true,
      }),
    } as any);

    const { result } = renderHook(() => useIsAccessApprover(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.data).toBe(true);
    });
  });

  it("mutates create permission request with useCreateAccessPermissionRequest", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ permissions: { download_hub: true } }),
    } as any);

    const { result } = renderHook(() => useCreateAccessPermissionRequest(), {
      wrapper: createWrapper(),
    });

    await result.current.mutateAsync(["download_hub" as any]);

    expect(mockedHttp.post).toHaveBeenCalledWith(
      API_ENDPOINTS.ACCESS_PERMISSIONS_CREATE,
      { permissions: ["download_hub"] }
    );
  });

  it("fetches access approvals list with useAccessApprovals", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        pending: [{ id: "req-1", userEmail: "bob@mips.com" }],
        failed: [],
      }),
    } as any);

    const { result } = renderHook(() => useAccessApprovals(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockedHttp.get).toHaveBeenCalledWith(API_ENDPOINTS.ACCESS_PERMISSIONS_APPROVALS);
    expect(result.current.data?.pending.length).toBe(1);
  });

  it("fetches paginated approval history with useAccessApprovalHistory", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        items: [{ id: "hist-1" }],
        nextCursor: "cursor-page-2",
      }),
    } as any);

    const { result } = renderHook(() => useAccessApprovalHistory(true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(mockedHttp.get).toHaveBeenCalledWith(API_ENDPOINTS.ACCESS_PERMISSIONS_HISTORY);
  });

  it("decides on an access approval request with useDecideAccessPermission", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, executed: true, executionError: false }),
    } as any);

    const { result } = renderHook(() => useDecideAccessPermission(), {
      wrapper: createWrapper(),
    });

    await result.current.mutateAsync({
      requestId: "req-1",
      permissionKey: "download_hub" as any,
      decision: "approve",
    });

    expect(mockedHttp.post).toHaveBeenCalledWith(
      API_ENDPOINTS.ACCESS_PERMISSIONS_DECISION,
      expect.objectContaining({ requestId: "req-1", decision: "approve" })
    );
  });

  it("retries an access approval request with useRetryAccessPermission", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, executed: true, executionError: false }),
    } as any);

    const { result } = renderHook(() => useRetryAccessPermission(), {
      wrapper: createWrapper(),
    });

    await result.current.mutateAsync("req-retry-99");

    expect(mockedHttp.post).toHaveBeenCalledWith(
      API_ENDPOINTS.ACCESS_PERMISSIONS_RETRY,
      { requestId: "req-retry-99" }
    );
  });

  it("handles non-JSON error and message/status fallback on failure", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error("Invalid json");
      },
    } as any);

    const { result } = renderHook(() => useMyAccessPermissions(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });

    expect(result.current.error?.message).toContain("Request failed (502)");

    // Test with message property in error JSON
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ message: "Bad Request" }),
    } as any);

    const { result: res2 } = renderHook(() => useMyAccessPermissions(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(res2.current.isError).toBe(true);
    });

    expect(res2.current.error?.message).toContain("Bad Request");
  });
});

