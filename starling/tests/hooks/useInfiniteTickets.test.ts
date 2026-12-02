import { renderHook, act, waitFor } from "@testing-library/react";
import { useInfiniteTickets } from "@/hooks/useInfiniteTickets";
import { http } from "@/lib/http";

jest.mock("@/lib/http");

const mockedHttp = http as jest.Mocked<typeof http>;

describe("useInfiniteTickets", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fetches first page of tickets and total count on reset", async () => {
    // Count endpoint
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ success: true, total: 42 }),
        } as any);
      }
      if (url.includes("/search")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tickets: [
              { issueKey: "UN-1", summary: "Ticket 1" },
              { issueKey: "UN-2", summary: "Ticket 2" },
            ],
            nextPageToken: "token-page-2",
            isLast: false,
          }),
        } as any);
      }
      return Promise.reject(new Error("Unknown route"));
    });

    const { result } = renderHook(() => useInfiniteTickets());

    expect(result.current.tickets.length).toBe(0);

    await act(async () => {
      result.current.reset({ status: ["Open"], priority: ["High"], customLabels: ["urgent"], search: "test" });
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tickets.length).toBe(2);
    expect(result.current.tickets[0].issueKey).toBe("UN-1");
    expect(result.current.totalCount).toBe(42);
    expect(result.current.hasMore).toBe(true);
  });

  it("fetches subsequent page on loadMore and appends new records deduplicated", async () => {
    let callCount = 0;
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ success: true, total: 3 }),
        } as any);
      }
      if (url.includes("/search")) {
        callCount++;
        if (callCount === 1) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              tickets: [{ issueKey: "UN-10" }],
              nextPageToken: "token-p2",
              isLast: false,
            }),
          } as any);
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            tickets: [
              { issueKey: "UN-10" }, // duplicate, should be skipped
              { issueKey: "UN-20" },
            ],
            nextPageToken: null,
            isLast: true,
          }),
        } as any);
      }
      return Promise.reject(new Error("Unknown route"));
    });

    const { result } = renderHook(() => useInfiniteTickets());

    await act(async () => {
      result.current.reset();
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.tickets.length).toBe(1);

    await act(async () => {
      result.current.loadMore();
    });

    await waitFor(() => {
      expect(result.current.loadingMore).toBe(false);
    });

    expect(result.current.tickets.length).toBe(2);
    expect(result.current.tickets[1].issueKey).toBe("UN-20");
    expect(result.current.hasMore).toBe(false);
  });

  it("handles 403 Forbidden on search endpoint", async () => {
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.resolve({ ok: true, json: async () => ({}) } as any);
      }
      return Promise.resolve({
        ok: false,
        status: 403,
      } as any);
    });

    const { result } = renderHook(() => useInfiniteTickets());

    await act(async () => {
      result.current.reset();
    });

    await waitFor(() => {
      expect(result.current.hasMore).toBe(false);
    });
  });

  it("handles search error and allows retry", async () => {
    let failFirst = true;
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.resolve({ ok: true, json: async () => ({}) } as any);
      }
      if (failFirst) {
        failFirst = false;
        return Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({ message: "Internal JIRA failure" }),
        } as any);
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          tickets: [{ issueKey: "UN-RETRY" }],
        }),
      } as any);
    });

    const { result } = renderHook(() => useInfiniteTickets());

    await act(async () => {
      result.current.reset();
    });

    await waitFor(() => {
      expect(result.current.error).toBe("Internal JIRA failure");
    });

    await act(async () => {
      result.current.retry();
    });

    await waitFor(() => {
      expect(result.current.tickets.length).toBe(1);
    });
    expect(result.current.tickets[0].issueKey).toBe("UN-RETRY");
  });

  it("attaches sentinelRef and observes intersection callback", async () => {
    let observerCallback: any;
    const mockDisconnect = jest.fn();

    // @ts-ignore
    window.IntersectionObserver = jest.fn().mockImplementation((cb) => {
      observerCallback = cb;
      return {
        observe: jest.fn(),
        disconnect: mockDisconnect,
      };
    });

    mockedHttp.post.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        tickets: [{ issueKey: "UN-99", summary: "Observer test" }],
        nextPageToken: "token-2",
        isLast: false,
      }),
    } as any);

    const { result } = renderHook(() => useInfiniteTickets());

    // 1. Initial fetch to establish readyRef = true
    await act(async () => {
      result.current.reset();
    });
    await waitFor(() => {
      expect(result.current.tickets.length).toBe(1);
    });

    // 2. Put dummyDiv in an overflow-auto parent to test line 205 and line 254 (scrollTop = 0)
    const parent = document.createElement("div");
    parent.className = "overflow-auto";
    const dummyDiv = document.createElement("div");
    parent.appendChild(dummyDiv);

    act(() => {
      result.current.sentinelRef(dummyDiv);
    });

    expect(window.IntersectionObserver).toHaveBeenCalled();

    // 3. Fire intersecting callback (lines 216-225)
    await act(async () => {
      observerCallback([{ isIntersecting: true }]);
    });

    // 4. Reset with parent element to hit scrollParentRef.current.scrollTop = 0 (line 254)
    act(() => {
      result.current.reset();
    });
    expect(parent.scrollTop).toBe(0);

    // 5. Detach sentinel
    act(() => {
      result.current.sentinelRef(null);
    });
    expect(mockDisconnect).not.toThrow();
  });

  it("handles count failure, success: false response, and stale request cancellation", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    // 1. Count failure (line 127) and stale request warning (lines 155-156)
    const searchResolvers: any[] = [];
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.reject(new Error("Count server error")); // line 127
      }
      return new Promise((resolve) => {
        searchResolvers.push(resolve);
      });
    });

    const { result } = renderHook(() => useInfiniteTickets());

    // First request
    act(() => {
      result.current.reset();
    });

    // Invalidate request 0 by calling reset again (second request)
    act(() => {
      result.current.reset();
    });

    // Now resolve request 0 (stale request -> lines 155-156)
    await act(async () => {
      searchResolvers[0]({
        ok: true,
        json: async () => ({
          success: true,
          tickets: [{ issueKey: "UN-STALE" }],
        }),
      });
    });

    expect(consoleWarnSpy).toHaveBeenCalledWith("Ignoring stale ticket fetch result");

    // 2. Response with success: false (line 150)
    mockedHttp.post.mockImplementation((url: string) => {
      if (url.includes("/count")) {
        return Promise.resolve({ ok: true, json: async () => ({}) } as any);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          success: false,
          message: "Failed ticket payload",
        }),
      } as any);
    });

    const { result: failResult } = renderHook(() => useInfiniteTickets());
    await act(async () => {
      failResult.current.reset();
    });

    await waitFor(() => {
      expect(failResult.current.error).toBe("Failed ticket payload");
    });

    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });
});

