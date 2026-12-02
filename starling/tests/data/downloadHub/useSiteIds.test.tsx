import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useSiteIds } from "@/data/downloadHub/useSiteIds";
import { fetchSiteIds } from "@/data/downloadHub/fetchers";

jest.mock("@/data/downloadHub/fetchers");

const mockedFetchSiteIds = fetchSiteIds as jest.MockedFunction<typeof fetchSiteIds>;

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

describe("useSiteIds", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("fetches site IDs successfully", async () => {
    mockedFetchSiteIds.mockResolvedValueOnce([
      { siteId: "SITE-1", name: "Site One" } as any,
      { siteId: "SITE-2", name: "Site Two" } as any,
    ]);

    const { result } = renderHook(() => useSiteIds(true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data?.length).toBe(2);
    expect(result.current.data?.[0].siteId).toBe("SITE-1");
  });

  it("handles fetchSiteIds error", async () => {
    mockedFetchSiteIds.mockRejectedValueOnce(new Error("Failed to load sites"));

    const { result } = renderHook(() => useSiteIds(true), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toBe("Failed to load sites");
  });

  it("handles non-Error thrown exception", async () => {
    mockedFetchSiteIds.mockRejectedValueOnce("A string error");

    const { result } = renderHook(() => useSiteIds(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.error?.message).toBe("Failed to load site IDs");
  });
});

