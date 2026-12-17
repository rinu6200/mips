import React from "react";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useProgressiveProductDetail } from "@/data/downloadHub/useProgressiveProductDetail";
import { fetchProductOrSiteDetail, getPackageCount } from "@/data/downloadHub/fetchers";

jest.mock("@/data/downloadHub/fetchers");

const mockedFetchDetail = fetchProductOrSiteDetail as jest.MockedFunction<typeof fetchProductOrSiteDetail>;
const mockedGetPackageCount = getPackageCount as jest.MockedFunction<typeof getPackageCount>;

function createWrapper(queryClient = new QueryClient()) {
  return function QueryClientWrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe("useProgressiveProductDetail", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetPackageCount.mockReturnValue(5);
  });

  it("returns null data and not loading when targetId is empty", () => {
    const { result } = renderHook(() => useProgressiveProductDetail("", "SITE-1"), {
      wrapper: createWrapper(),
    });

    expect(result.current.data).toBeNull();
    expect(result.current.isLoading).toBe(false);
  });

  it("handles progressive streaming callbacks and final resolved detail", async () => {
    let progressCb: any;
    mockedFetchDetail.mockImplementation(async (targetId, siteId, onProgress) => {
      progressCb = onProgress;
      // Simulate partial progress page 1
      if (onProgress) {
        onProgress(
          { id: "prod-1", components: [{ id: "comp-1" }] } as any,
          { page: 1, isDone: false }
        );
      }
      return { id: "prod-1", components: [{ id: "comp-1" }, { id: "comp-2" }] } as any;
    });

    const { result } = renderHook(() => useProgressiveProductDetail("prod-1", "SITE-1"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.data?.components?.length).toBe(2);
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isStreaming).toBe(false);
  });

  it("uses cached data from queryClient when already available", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["productOrSite", "cached-prod", "SITE-1"], {
      id: "cached-prod",
      components: [{ id: "c-1" }],
      isStreaming: false,
    });

    const { result } = renderHook(() => useProgressiveProductDetail("cached-prod", "SITE-1"), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.data?.id).toBe("cached-prod");
    expect(result.current.isLoading).toBe(false);
    expect(mockedFetchDetail).not.toHaveBeenCalled();
  });

  it("does not mark a previous site's data as current while the next site loads", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["productOrSite", "SITE-1", "SITE-1"], {
      name: "Site 1", productId: "SITE-1", components: [{ componentName: "A", folders: [] }],
    });
    let reportProgress: NonNullable<Parameters<typeof fetchProductOrSiteDetail>[2]> | undefined;
    mockedFetchDetail.mockImplementation((_targetId, _siteId, onProgress) => {
      reportProgress = onProgress;
      return new Promise(() => {});
    });

    const { result, rerender } = renderHook(
      ({ site }) => useProgressiveProductDetail(site, site),
      { initialProps: { site: "SITE-1" }, wrapper: createWrapper(queryClient) },
    );
    expect(result.current.isCurrentTarget).toBe(true);

    rerender({ site: "SITE-2" });
    expect(result.current.isCurrentTarget).toBe(false);

    act(() => {
      reportProgress?.(
        { name: "Site 2", productId: "SITE-2", components: [] },
        { page: 1, isDone: true },
      );
    });
    expect(result.current.isCurrentTarget).toBe(true);
    expect(result.current.data?.productId).toBe("SITE-2");
  });

  it("handles progressive streaming callbacks and final resolved detail without siteId", async () => {
    mockedFetchDetail.mockImplementation(async (targetId, siteId, onProgress) => {
      if (onProgress) {
        onProgress(
          { id: "prod-no-site", components: [{ id: "comp-1" }] } as any,
          { page: 1, isDone: false }
        );
      }
      return { id: "prod-no-site", components: [{ id: "comp-1" }] } as any;
    });

    const { result } = renderHook(() => useProgressiveProductDetail("prod-no-site"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.data?.components?.length).toBe(1);
    });

    expect(result.current.isLoading).toBe(false);
  });

  it("handles streaming error gracefully", async () => {
    mockedFetchDetail.mockRejectedValueOnce(new Error("Network timeout loading packages"));

    const { result } = renderHook(() => useProgressiveProductDetail("err-prod"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.error?.message).toBe("Network timeout loading packages");
    });
    expect(result.current.isLoading).toBe(false);
  });

  it("ignores callbacks and resolution after unmount or key change", async () => {
    let capturedCb: any;
    let resolveDetail: any;
    mockedFetchDetail.mockImplementation((targetId, siteId, onProgress) => {
      capturedCb = onProgress;
      return new Promise((resolve) => {
        resolveDetail = resolve;
      });
    });

    const { result, unmount } = renderHook(() => useProgressiveProductDetail("prod-unmount"), {
      wrapper: createWrapper(),
    });

    unmount();

    act(() => {
      if (capturedCb) {
        capturedCb({ id: "prod-unmount" }, { page: 1, isDone: false });
      }
      if (resolveDetail) {
        resolveDetail({ id: "prod-unmount" });
      }
    });

    expect(result.current.data).toBeNull();
  });

  it("ignores error after unmount", async () => {
    let rejectDetail: any;
    mockedFetchDetail.mockImplementation(() => {
      return new Promise((_, reject) => {
        rejectDetail = reject;
      });
    });

    const { result, unmount } = renderHook(() => useProgressiveProductDetail("prod-err-unmount"), {
      wrapper: createWrapper(),
    });

    unmount();

    act(() => {
      if (rejectDetail) {
        rejectDetail("non-error string");
      }
    });

    expect(result.current.error).toBeNull();
  });

  it("handles non-Error rejection when hook is still mounted", async () => {
    mockedFetchDetail.mockRejectedValueOnce("Plain string error");

    const { result } = renderHook(() => useProgressiveProductDetail("err-string"), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.error?.message).toBe("Plain string error");
    });
  });
});

