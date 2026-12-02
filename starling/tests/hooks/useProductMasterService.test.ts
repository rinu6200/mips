import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom";
import { useProductMasterService } from "@/hooks/useProductMasterService";
import { MASTER_PRODUCT_COLUMNS } from "@/types/productData";

// ─── Fetch mock ───────────────────────────────────────────────────────────────
const mockFetch = jest.fn();
global.fetch = mockFetch;

const makeFetchResponse = (body: object, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body });

// ─── Query wrapper ────────────────────────────────────────────────────────────
function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 0 }, mutations: { retry: 0 } },
  });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);
}

// ─── Sample raw API data ──────────────────────────────────────────────────────
const masterRaw = {
  ProductId: "A435-0",
  Name: "Test Product",
  Description: "NULL",
  "Support_Product L1": "DesignWare Cores ARC Processors",
  Line: "ARC-Classic",
  Family: "ARCv1",
  "Country_of_ Origin": "US",
  Modified: "2026-06-12T13:41:00",
};

const bomRaw = {
  ParentProductId: "3270-0",
  Item_Number: "",
  ComponentProductId: "38026-000",
  ComponentProductQty: 1,
  RecStatus: "Active",
  IsDeleted: "N",
  ComponentDescription: "Comp Desc",
  Modified: "2026-05-28T11:43:00",
};

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => mockFetch.mockClear());

describe("useProductMasterService", () => {
  describe("initial state", () => {
    it("returns empty records while queries are loading", () => {
      mockFetch.mockReturnValue(new Promise(() => {})); // never resolves
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      expect(result.current.masterAllRecords).toEqual([]);
      expect(result.current.bomAllRecords).toEqual([]);
    });

    it("sets loading=true while fetching", () => {
      mockFetch.mockReturnValue(new Promise(() => {}));
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      expect(result.current.masterLoading).toBe(true);
      expect(result.current.bomLoading).toBe(true);
    });
  });

  describe("fetchMasterProducts", () => {
    it("sends no limit, query, or last_key params by default", async () => {
      mockFetch.mockResolvedValue(makeFetchResponse({ products: [], lastEvaluatedKey: null }));
      renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      const masterCall = mockFetch.mock.calls.find(([url]: [string]) =>
        url.includes("/products/master")
      );
      expect(masterCall[0]).not.toContain("limit=");
      expect(masterCall[0]).not.toContain("query=");
      expect(masterCall[0]).not.toContain("last_key=");
    });

    it("includes query param when searchQuery is provided", async () => {
      mockFetch.mockResolvedValue(makeFetchResponse({ products: [], lastEvaluatedKey: null }));
      renderHook(() => useProductMasterService("testquery"), { wrapper: createWrapper() });
      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      const masterCall = mockFetch.mock.calls.find(([url]: [string]) =>
        url.includes("/products/master")
      );
      expect(masterCall[0]).toContain("query=testquery");
    });

    it("maps API response to MasterProduct fields correctly", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) {
          return makeFetchResponse({ products: [masterRaw], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterAllRecords).toHaveLength(1));
      const record = result.current.masterAllRecords[0];
      expect(record.id).toBe("A435-0");
      expect(record.ProductId).toBe("A435-0");
      expect(record.Name).toBe("Test Product");
      expect(record.Description).toBe("NULL");
      expect(record["Support_Product L1"]).toBe("DesignWare Cores ARC Processors");
      expect(record.Line).toBe("ARC-Classic");
      expect(record.Family).toBe("ARCv1");
      expect(record["Country_of_ Origin"]).toBe("US");
      expect(record.Modified).toBe("2026-06-12T13:41:00");
      // Columns missing from the item come through as empty strings
      expect(record.Price).toBe("");
      expect(Object.keys(record)).toHaveLength(MASTER_PRODUCT_COLUMNS.length + 1);
    });

    it("sets hasMore=true when lastEvaluatedKey is present", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) {
          return makeFetchResponse({ products: [masterRaw], lastEvaluatedKey: { ProductId: "A435-0" } });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterAllRecords).toHaveLength(1));
      expect(result.current.masterHasMore).toBe(true);
    });

    it("sets hasMore=false when lastEvaluatedKey is absent", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) {
          return makeFetchResponse({ products: [masterRaw], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterAllRecords).toHaveLength(1));
      expect(result.current.masterHasMore).toBe(false);
    });

    it("sets masterError message when the request fails", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) return makeFetchResponse({}, false);
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterError).not.toBeNull());
      expect(result.current.masterError).toMatch(/500/);
    });

    it("clears loading and populates records after a successful fetch", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) {
          return makeFetchResponse({ products: [masterRaw], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterLoading).toBe(false));
      expect(result.current.masterAllRecords).toHaveLength(1);
    });
  });

  describe("fetchMoreMaster (next page)", () => {
    it("appends next page records and sends last_key in the URL", async () => {
      const lastKey = { ProductId: "A435-0" };
      const secondRaw = { ...masterRaw, ProductId: "A436-0" };
      let masterCallCount = 0;
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/master")) {
          masterCallCount++;
          if (masterCallCount === 1) {
            return makeFetchResponse({ products: [masterRaw], lastEvaluatedKey: lastKey });
          }
          return makeFetchResponse({ products: [secondRaw], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.masterAllRecords).toHaveLength(1));

      await result.current.fetchMoreMaster();
      await waitFor(() => expect(result.current.masterAllRecords).toHaveLength(2));

      expect(result.current.masterAllRecords[0].ProductId).toBe("A435-0");
      expect(result.current.masterAllRecords[1].ProductId).toBe("A436-0");
      expect(result.current.masterHasMore).toBe(false);

      const secondUrl = mockFetch.mock.calls.find(
        ([url]: [string]) => url.includes("/products/master") && url.includes("last_key=")
      )?.[0];
      expect(decodeURIComponent(secondUrl)).toContain(JSON.stringify(lastKey));
    });
  });

  describe("fetchBomDetails", () => {
    it("maps API response to BomDetail fields correctly", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/bom")) {
          return makeFetchResponse({ products: [bomRaw], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.bomAllRecords).toHaveLength(1));
      const record = result.current.bomAllRecords[0];
      expect(record.id).toBe("3270-0-38026-000");
      expect(record.parentProductId).toBe("3270-0");
      expect(record.itemNumber).toBe("");
      expect(record.componentProductId).toBe("38026-000");
      expect(record.componentProductQty).toBe("1");
      expect(record.recStatus).toBe("Active");
      expect(record.isDeleted).toBe("N");
      expect(record.componentDescription).toBe("Comp Desc");
      expect(record.modified).toBe("2026-05-28T11:43:00");
    });

    it("sets bomError when request fails", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/bom")) return makeFetchResponse({}, false);
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.bomError).not.toBeNull());
      expect(result.current.bomError).toMatch(/500/);
    });

    it("sets bomHasMore based on lastEvaluatedKey", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/bom")) {
          return makeFetchResponse({ products: [bomRaw], lastEvaluatedKey: { ParentProductId: "3270-0", ComponentProductId: "38026-000" } });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.bomAllRecords).toHaveLength(1));
      expect(result.current.bomHasMore).toBe(true);
    });
  });

  describe("fetchMoreBom (next page)", () => {
    it("appends BOM records from next page", async () => {
      const lastKey = { ParentProductId: "3270-0", ComponentProductId: "38026-000" };
      const secondBom = { ...bomRaw, ParentProductId: "3839-0", ComponentProductId: "38026-EST" };
      let bomCallCount = 0;
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/products/bom")) {
          bomCallCount++;
          return bomCallCount === 1
            ? makeFetchResponse({ products: [bomRaw], lastEvaluatedKey: lastKey })
            : makeFetchResponse({ products: [secondBom], lastEvaluatedKey: null });
        }
        return makeFetchResponse({ products: [], lastEvaluatedKey: null });
      });
      const { result } = renderHook(() => useProductMasterService(), { wrapper: createWrapper() });
      await waitFor(() => expect(result.current.bomAllRecords).toHaveLength(1));
      await result.current.fetchMoreBom();
      await waitFor(() => expect(result.current.bomAllRecords).toHaveLength(2));
    });
  });

  describe("search query changes", () => {
    it("uses a different cache key when searchQuery changes", async () => {
      mockFetch.mockResolvedValue(makeFetchResponse({ products: [], lastEvaluatedKey: null }));
      const { rerender } = renderHook(
        ({ q }: { q?: string }) => useProductMasterService(q),
        { wrapper: createWrapper(), initialProps: { q: undefined as string | undefined } }
      );
      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      const firstCallCount = mockFetch.mock.calls.length;
      rerender({ q: "newsearch" });
      await waitFor(() => expect(mockFetch.mock.calls.length).toBeGreaterThan(firstCallCount));
      const searchCall = mockFetch.mock.calls.find(([url]: [string]) =>
        url.includes("query=newsearch")
      );
      expect(searchCall).toBeDefined();
    });
  });
});
