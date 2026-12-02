import { renderHook, waitFor, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useBofData } from "@/hooks/useBofData";
import { BOF_COLUMNS } from "@/types/productData";

// ─── Mock: bofDatabase ────────────────────────────────────────────────────────
const mockCount = jest.fn();
const mockToArray = jest.fn();
const mockBulkPut = jest.fn();
const mockClear = jest.fn();

jest.mock("@/lib/bofDatabase", () => ({
  bofDb: {
    bofRecords: {
      count: () => mockCount(),
      toArray: () => mockToArray(),
      bulkPut: (records: any) => mockBulkPut(records),
      clear: () => mockClear(),
    },
  },
}));

// ─── Mock: fetch ──────────────────────────────────────────────────────────────
const mockFetch = jest.fn();
global.fetch = mockFetch;

const makeFetchResponse = (body: object, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body });

// ─── Sample raw API data ──────────────────────────────────────────────────────
const feature1 = {
  Material: "A452-0",
  Versions: "2014.09",
  Version_Description: "2014.09 P_snpslmd/S_targetld-P2",
  Version_Status: "A",
  Version_Start_Date: "9/5/2014",
  Version_End_Date: "12/31/9999",
  Primary_Daemon: "snpslmd",
  Sec_Daemon: "targetld",
  CVD_Flag: "P2",
  "TK?": "N",
  "Sa.Status": "",
  BOF_Status: "A",
  Feature_Status: "A",
  Feature_Name: "tct_bridge_adsp1",
  "TK_2?": "X",
  Primary_Fe: "N",
  Qty: 1,
  IsDeleted: "N",
};
// Same feature name under a different material: must not collide with feature1
const feature2 = { ...feature1, Material: "J699-0", "Sa.Status": "Z2", Qty: 10 };

beforeEach(() => {
  jest.clearAllMocks();
  mockBulkPut.mockResolvedValue(undefined);
  mockClear.mockResolvedValue(undefined);
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("useBofData", () => {
  describe("when IndexedDB is empty (first visit)", () => {
    beforeEach(() => {
      mockCount.mockResolvedValue(0);
    });

    it("fetches from API and stores records when IndexedDB is empty", async () => {
      mockFetch.mockResolvedValueOnce(
        makeFetchResponse({ features: [feature1, feature2] })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch.mock.calls[0][0]).toContain("/api/products/bof_all");
      expect(mockBulkPut).toHaveBeenCalledTimes(1);
      expect(mockBulkPut.mock.calls[0][0]).toHaveLength(2);
    });

    it("maps API response fields to BofDetail correctly", async () => {
      mockFetch.mockResolvedValueOnce(
        makeFetchResponse({ features: [feature1] })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords).toHaveLength(1));
      const record = result.current.allRecords[0];
      expect(record.id).toBe("A452-0#tct_bridge_adsp1");
      expect(record.Material).toBe("A452-0");
      expect(record.Feature_Name).toBe("tct_bridge_adsp1");
      expect(record.Version_Description).toBe("2014.09 P_snpslmd/S_targetld-P2");
      expect(record["TK?"]).toBe("N");
      expect(record["Sa.Status"]).toBe("");
      expect(record.Qty).toBe("1");
      expect(record.Version_End_Date).toBe("12/31/9999");
      expect(Object.keys(record)).toHaveLength(BOF_COLUMNS.length + 1);
    });

    it("gives the same feature under different materials distinct ids", async () => {
      mockFetch.mockResolvedValueOnce(
        makeFetchResponse({ features: [feature1, feature2] })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords).toHaveLength(2));
      const ids = result.current.allRecords.map((r) => r.id);
      expect(ids).toEqual(["A452-0#tct_bridge_adsp1", "J699-0#tct_bridge_adsp1"]);
    });

    it("maps columns missing from the API item to empty strings", async () => {
      mockFetch.mockResolvedValueOnce(
        makeFetchResponse({ features: [{ Material: "A452-0", Feature_Name: "tct_bridge_adsp1" }] })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords).toHaveLength(1));
      const record = result.current.allRecords[0];
      expect(record.Qty).toBe("");
      expect(record["Sa.Status"]).toBe("");
    });

    it("clears IndexedDB before storing fresh records", async () => {
      mockFetch.mockResolvedValueOnce(
        makeFetchResponse({ features: [feature1] })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(mockClear).toHaveBeenCalledTimes(1);
    });

    it("sets loading=true during fetch and false after", async () => {
      let resolveFetch!: (v: any) => void;
      mockFetch.mockReturnValueOnce(
        new Promise((resolve) => { resolveFetch = resolve; })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.loading).toBe(true));
      await act(async () => {
        resolveFetch({ ok: true, json: async () => ({ features: [] }) });
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
    });

    it("sets error when API returns non-ok status", async () => {
      mockFetch.mockResolvedValueOnce(makeFetchResponse({}, false));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.error).not.toBeNull());
      expect(result.current.error).toMatch(/500/);
      expect(result.current.loading).toBe(false);
    });

    it("sets error when fetch throws a network error", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Network failure"));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.error).toBe("Network failure"));
    });

    it("handles empty features array in API response", async () => {
      mockFetch.mockResolvedValueOnce(makeFetchResponse({ features: [] }));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.allRecords).toEqual([]);
      expect(mockBulkPut).toHaveBeenCalledWith([]);
    });

    it("handles missing features key in API response gracefully", async () => {
      mockFetch.mockResolvedValueOnce(makeFetchResponse({ success: true }));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.allRecords).toEqual([]);
    });
  });

  describe("when IndexedDB has cached data (stale-while-revalidate)", () => {
    const cachedRecords = [
      {
        ...Object.fromEntries(BOF_COLUMNS.map((column) => [column, ""])),
        id: "A452-0#tct_bridge_adsp1",
        Material: "A452-0",
        Feature_Name: "tct_bridge_adsp1",
      },
    ];

    beforeEach(() => {
      mockCount.mockResolvedValue(1);
      mockToArray.mockResolvedValue(cachedRecords);
    });

    it("shows cached records immediately before background API resolves", async () => {
      mockFetch.mockReturnValue(new Promise(() => {})); // never resolves
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords).toHaveLength(1));
      expect(result.current.allRecords[0]).toEqual(cachedRecords[0]);
    });

    it("triggers a background API refresh even when cache exists", async () => {
      mockFetch.mockResolvedValue(makeFetchResponse({ features: [] }));
      renderHook(() => useBofData());
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      expect(mockFetch.mock.calls[0][0]).toContain("/api/products/bof_all");
    });

    it("does not show loading spinner during background refresh", async () => {
      let resolveApi!: (v: any) => void;
      mockFetch.mockReturnValue(
        new Promise((resolve) => { resolveApi = resolve; })
      );
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords).toHaveLength(1));
      expect(result.current.loading).toBe(false);
      await act(async () => {
        resolveApi({ ok: true, json: async () => ({ features: [] }) });
      });
    });

    it("updates records when background API response arrives", async () => {
      const freshRecord = { ...feature1, Material: "Z999-0" };
      mockFetch.mockResolvedValue(makeFetchResponse({ features: [freshRecord] }));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(result.current.allRecords[0]?.Material).toBe("Z999-0"));
      expect(mockBulkPut).toHaveBeenCalledTimes(1);
    });

    it("has no error when background refresh succeeds", async () => {
      mockFetch.mockResolvedValue(makeFetchResponse({ features: [] }));
      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
      expect(result.current.error).toBeNull();
    });

    it("logs a warning when background refresh fails and covers refresh() callback", async () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      mockFetch.mockRejectedValueOnce(new Error("Network timeout"));

      const { result } = renderHook(() => useBofData());
      await waitFor(() => expect(warnSpy).toHaveBeenCalledWith("BOF background refresh failed:", "Network timeout"));

      // Call refresh() directly (line 60)
      mockFetch.mockResolvedValueOnce(makeFetchResponse({ features: [feature1] }));
      await act(async () => {
        await result.current.refresh();
      });

      expect(result.current.allRecords).toHaveLength(1);
      warnSpy.mockRestore();
    });
  });
});
