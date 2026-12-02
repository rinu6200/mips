jest.unmock("@/hooks/useAdminAccess");

import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAdminAccess } from "@/hooks/useAdminAccess";

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useAdminAccess", () => {
  let originalFetch: any;

  beforeEach(() => {
    jest.clearAllMocks();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("returns false access when email is empty or enabled is false", () => {
    const { result: noEmail } = renderHook(() => useAdminAccess(""), {
      wrapper: createWrapper(),
    });
    expect(noEmail.current.canAccessAdminPanel).toBe(false);
    expect(noEmail.current.canAccessAdminTools).toBe(false);

    const { result: disabled } = renderHook(() => useAdminAccess("admin@mips.com", false), {
      wrapper: createWrapper(),
    });
    expect(disabled.current.canAccessAdminPanel).toBe(false);
    expect(disabled.current.canAccessAdminTools).toBe(false);
  });

  it("resolves super_admin with both panel and tools access", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ role: "super_admin", managedGroupIds: ["g1"] }),
    });

    const { result } = renderHook(() => useAdminAccess("super@mips.com"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.canAccessAdminPanel).toBe(true);
    });

    expect(result.current.canAccessAdminTools).toBe(true);
  });

  it("resolves group_admin with panel access but NOT tools access", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ role: "group_admin", managedGroupIds: ["g2"] }),
    });

    const { result } = renderHook(() => useAdminAccess("group@mips.com"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.canAccessAdminPanel).toBe(true);
    });

    expect(result.current.canAccessAdminTools).toBe(false);
  });

  it("resolves read_only_admin with both panel and tools access", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ role: "read_only_admin" }),
    });

    const { result } = renderHook(() => useAdminAccess("readonly@mips.com"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.canAccessAdminPanel).toBe(true);
    });

    expect(result.current.canAccessAdminTools).toBe(true);
  });

  it("handles 401 and 403 responses by returning false access", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
    });

    const { result } = renderHook(() => useAdminAccess("forbidden@mips.com"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.canAccessAdminPanel).toBe(false);
    });

    expect(result.current.canAccessAdminTools).toBe(false);
  });

  it("handles server 500 error gracefully", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });

    const { result } = renderHook(() => useAdminAccess("error@mips.com"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.canAccessAdminPanel).toBe(false);
    });

    expect(result.current.canAccessAdminTools).toBe(false);
  });
});

