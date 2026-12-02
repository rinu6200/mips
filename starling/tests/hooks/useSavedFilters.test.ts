import { renderHook, act } from "@testing-library/react";
import { useSavedFilters } from "@/hooks/useSavedFilters";
import { http } from "@/lib/http";
import { useToast } from "@/components/ui";

jest.mock("@/lib/http");
jest.mock("@/components/ui", () => ({
  useToast: jest.fn(),
}));

const mockedHttp = http as jest.Mocked<typeof http>;
const mockedUseToast = useToast as jest.MockedFunction<typeof useToast>;

describe("useSavedFilters", () => {
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseToast.mockReturnValue({
      showToast: mockShowToast,
      hideToast: jest.fn(),
      toasts: [],
    } as any);
  });

  it("fetches saved filters successfully for both array and wrapped object formats", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [{ id: "f-1", name: "Filter 1", tab: "open", filters: {} }],
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    await act(async () => {
      await result.current.fetchSavedFilters();
    });

    expect(result.current.savedFilters.length).toBe(1);
    expect(result.current.savedFilters[0].id).toBe("f-1");

    // Test wrapped response format { filters: [...] }
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        filters: [
          { id: "f-1", name: "Filter 1", tab: "open", filters: {} },
          { id: "f-2", name: "Filter 2", tab: "closed", filters: {} },
        ],
      }),
    } as any);

    await act(async () => {
      await result.current.fetchSavedFilters();
    });

    expect(result.current.savedFilters.length).toBe(2);
  });

  it("saves filter and prepends to list on success", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        filter: { id: "f-new", name: "My New Filter", tab: "tickets", filters: {} },
      }),
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    let saved: any;
    await act(async () => {
      saved = await result.current.saveFilter("My New Filter", "tickets", { labelFilter: "urgent" } as any);
    });

    expect(saved).toEqual({ id: "f-new", name: "My New Filter", tab: "tickets", filters: {} });
    expect(result.current.savedFilters[0].id).toBe("f-new");
    expect(mockShowToast).toHaveBeenCalledWith("Filter saved successfully", "success");
  });

  it("handles save filter failure and shows error toast", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Name already exists" }),
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    let saved: any;
    await act(async () => {
      saved = await result.current.saveFilter("Duplicate Name", "tickets", {} as any);
    });

    expect(saved).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith("Name already exists", "error");
  });

  it("updates existing filter successfully", async () => {
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        filter: { id: "f-1", name: "Updated Name", tab: "tickets", filters: {} },
      }),
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    let updated: any;
    await act(async () => {
      updated = await result.current.updateFilter("f-1", "Updated Name");
    });

    expect(updated).toBe(true);
    expect(mockShowToast).toHaveBeenCalledWith("Filter updated successfully", "success");
  });

  it("deletes filter successfully on 204 or success payload", async () => {
    mockedHttp.delete.mockResolvedValueOnce({
      ok: true,
      status: 204,
      text: async () => "",
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    let deleted: any;
    await act(async () => {
      deleted = await result.current.deleteFilter("f-1");
    });

    expect(deleted).toBe(true);
    expect(mockShowToast).toHaveBeenCalledWith("Filter deleted successfully", "success");
  });

  it("handles delete error and displays error toast", async () => {
    mockedHttp.delete.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ message: "Cannot delete system filter" }),
    } as any);

    const { result } = renderHook(() => useSavedFilters());

    let deleted: any;
    await act(async () => {
      deleted = await result.current.deleteFilter("f-sys");
    });

    expect(deleted).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith("Cannot delete system filter", "error");
  });

  it("covers fetchSavedFilters error, saveFilter missing filter, updateFilter variations, and deleteFilter bad status", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    // 1. fetchSavedFilters error (line 40)
    mockedHttp.get.mockRejectedValueOnce(new Error("Network failed"));
    const { result } = renderHook(() => useSavedFilters());
    await act(async () => {
      await result.current.fetchSavedFilters();
    });
    expect(result.current.loading).toBe(false);

    // 2. saveFilter response ok but missing filter property (line 63)
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    } as any);
    let saveRes: any;
    await act(async () => {
      saveRes = await result.current.saveFilter("Test", "tab1", {} as any);
    });
    expect(saveRes).toBe(false);

    // 3. updateFilter returning data.filters array (lines 81-83)
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        filters: [{ id: "f-1", name: "Updated via array", tab: "t", filters: {} }],
      }),
    } as any);
    let updateRes: any;
    await act(async () => {
      updateRes = await result.current.updateFilter("f-1", "Updated via array", {} as any);
    });
    expect(updateRes).toBe(true);

    // 4. updateFilter response !ok (lines 76-77, 92-94)
    mockedHttp.put.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ detail: "Update forbidden" }),
    } as any);
    await act(async () => {
      updateRes = await result.current.updateFilter("f-1", "Name");
    });
    expect(updateRes).toBe(false);
    expect(mockShowToast).toHaveBeenCalledWith("Update forbidden", "error");

    // 5. updateFilter response ok but empty object without filter (line 89)
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    } as any);
    await act(async () => {
      updateRes = await result.current.updateFilter("f-1", "Name");
    });
    expect(updateRes).toBe(false);

    // 6. deleteFilter returning status !== 204 and data.status !== 'success' (line 113)
    mockedHttp.delete.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ status: "failed" }),
    } as any);
    let delRes: any;
    await act(async () => {
      delRes = await result.current.deleteFilter("f-1");
    });
    expect(delRes).toBe(false);

    consoleErrorSpy.mockRestore();
  });
});

