import {
  PPA_QUERY_NOT_FOUND_MESSAGE,
  PpaQueryNotFoundError,
  queryPpa,
  resolveSourceTechNode,
  getPpaAvailableNodes,
  getPpaHierarchy,
  buildPpaQueryRequest,
} from "@/utils/configurator/ppa/api";

describe("utils/configurator/ppa/api", () => {
  let mockFetch: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch = jest.spyOn(global, "fetch").mockReset();
  });

  test("PpaQueryNotFoundError provides the current not-found message", () => {
    expect(new PpaQueryNotFoundError().message).toBe(PPA_QUERY_NOT_FOUND_MESSAGE);
    expect(PPA_QUERY_NOT_FOUND_MESSAGE).toBe("No PPA data found for this configuration");
  });

  test("queryPpa queries PPA data successfully", async () => {
    mockFetch.mockResolvedValueOnce({
      status: 200,
      ok: true,
      json: async () => ({ frequency_mhz: 1500 }),
    });

    const res = await queryPpa({ ip: "M8500", config_id: "c1", config: {} }, "test-token");
    expect(res).toEqual({ frequency_mhz: 1500 });
  });

  test("queryPpa throws PpaQueryNotFoundError on 404", async () => {
    mockFetch.mockResolvedValueOnce({
      status: 404,
      ok: false,
      json: async () => ({ detail: "Not found" }),
    });

    await expect(queryPpa({ ip: "M8500", config_id: "c1", config: {} }, "test-token")).rejects.toThrow(
      PpaQueryNotFoundError
    );
  });

  test("queryPpa throws generic error on other failures", async () => {
    mockFetch.mockResolvedValueOnce({
      status: 500,
      ok: false,
      json: async () => ({ detail: "Server error" }),
    });

    await expect(queryPpa({ ip: "M8500", config_id: "c1", config: {} }, "test-token")).rejects.toThrow(
      "Server error"
    );

    // Fallback status message when no detail
    mockFetch.mockResolvedValueOnce({
      status: 502,
      ok: false,
      json: async () => ({}),
    });
    await expect(queryPpa({ ip: "M8500", config_id: "c1", config: {} }, "test-token")).rejects.toThrow(
      "PPA query failed (502)"
    );
  });

  test("queryPpa throws error when response is ok but data is null", async () => {
    mockFetch.mockResolvedValueOnce({
      status: 200,
      ok: true,
      json: async () => {
        throw new Error("Invalid JSON");
      },
    });

    await expect(queryPpa({ ip: "M8500", config_id: "c1", config: {} }, "test-token")).rejects.toThrow(
      "PPA query returned an invalid response"
    );
  });

  test("resolveSourceTechNode matches source_node with available_nodes", () => {
    const nodes = {
      config_id: "c1",
      source_node: "GF12",
      available_nodes: [
        { name: "TSMC7", timing: "TT", power: "typ" },
        { name: "GF12", timing: "SS", power: "max" },
      ],
    };

    expect(resolveSourceTechNode(nodes as any)).toEqual({
      name: "GF12",
      timing: "SS",
      power: "max",
    });

    // Timing and power default to null when absent in match
    expect(
      resolveSourceTechNode({
        ...nodes,
        available_nodes: [{ name: "GF12" }],
      } as any)
    ).toEqual({
      name: "GF12",
      timing: null,
      power: null,
    });

    expect(
      resolveSourceTechNode({
        ...nodes,
        source_node: "UNKNOWN",
      } as any)
    ).toBeNull();
  });

  test("getPpaAvailableNodes fetches and validates available nodes", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        config_id: "c1",
        source_node: "GF12",
        available_nodes: [{ name: "GF12" }],
      }),
    });

    const res = await getPpaAvailableNodes("c1", "test-token");
    expect(res.config_id).toBe("c1");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Bad request" }),
    });
    await expect(getPpaAvailableNodes("c1", "test-token")).rejects.toThrow("Bad request");

    // Fallback status message when no detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    await expect(getPpaAvailableNodes("c1", "test-token")).rejects.toThrow("Failed to load tech nodes (500)");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ invalid: true }),
    });
    await expect(getPpaAvailableNodes("c1", "test-token")).rejects.toThrow("Tech nodes response was invalid");
  });

  test("getPpaHierarchy fetches and validates hierarchy tree", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        config_id: "c1",
        display_name: "Top",
        children: [],
      }),
    });

    const res = await getPpaHierarchy("c1", "test-token");
    expect(res.display_name).toBe("Top");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ detail: "Hierarchy not found" }),
    });
    await expect(getPpaHierarchy("c1", "test-token")).rejects.toThrow("Hierarchy not found");

    // Fallback status message when no detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({}),
    });
    await expect(getPpaHierarchy("c1", "test-token")).rejects.toThrow("Failed to load PPA hierarchy (503)");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(getPpaHierarchy("c1", "test-token")).rejects.toThrow("PPA hierarchy response was invalid");
  });

  test("buildPpaQueryRequest constructs request body with optional parameters", () => {
    const req = buildPpaQueryRequest({
      ip: "M8500",
      configId: "cfg-123",
      config: { core: 1 },
      configUpdatedAt: "2026-11-01",
      configStatus: "draft",
    });

    expect(req).toEqual({
      ip: "M8500",
      config_id: "cfg-123",
      config: { core: 1 },
      config_updated_at: "2026-11-01",
      config_status: "DRAFT",
    });

    const minimalReq = buildPpaQueryRequest({
      ip: "M8500",
      configId: "cfg-123",
      config: {},
      configUpdatedAt: "   ",
      configStatus: "",
    });
    expect(minimalReq).toEqual({
      ip: "M8500",
      config_id: "cfg-123",
      config: {},
    });
  });
});

