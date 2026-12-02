import {
  parseConfiguratorApiErrorDetail,
  fetchIpAccess,
  createNewConfig,
  getConfiguration,
  duplicateConfiguration,
  deleteConfiguration,
  updateConfiguration,
  fetchConfiguratorProjectDetail,
} from "@/utils/configurator/api";

describe("utils/configurator/api", () => {
  let mockFetch: jest.SpyInstance;

  beforeEach(() => {
    mockFetch = jest.spyOn(global, "fetch").mockReset();
  });

  test("fetchIpAccess returns data on success and throws on error", async () => {
    expect(parseConfiguratorApiErrorDetail).toBeDefined();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ips: ["M8500"] }),
    });

    const res = await fetchIpAccess();
    expect(res).toEqual({ ips: ["M8500"] });

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Access denied" }),
    });
    await expect(fetchIpAccess()).rejects.toThrow("Access denied");

    // Failure with no detail fallback message
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    await expect(fetchIpAccess()).rejects.toThrow("Failed to load IP access (500)");
  });

  test("createNewConfig posts body and returns configuration data", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ configurationId: "cfg-1", name: "New Config" }),
    });

    const res = await createNewConfig({
      projectId: "p1",
      name: "New Config",
      ipId: "M8500",
      releaseIpVersion: 1,
      configData: {},
    });
    expect(res.configurationId).toBe("cfg-1");

    // Missing configurationId error
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(
      createNewConfig({ projectId: "p1", name: "Bad", ipId: "M8500", releaseIpVersion: 1, configData: {} })
    ).rejects.toThrow("Create succeeded but response was missing configurationId");

    // Failure response
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Validation failed" }),
    });
    await expect(
      createNewConfig({ projectId: "p1", name: "Bad", ipId: "M8500", releaseIpVersion: 1, configData: {} })
    ).rejects.toThrow("Validation failed");

    // Failure response without detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({}),
    });
    await expect(
      createNewConfig({ projectId: "p1", name: "Bad", ipId: "M8500", releaseIpVersion: 1, configData: {} })
    ).rejects.toThrow("Failed to create configuration (400)");
  });

  test("getConfiguration loads configuration by ID", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ configurationId: "cfg-123" }),
    });

    const res = await getConfiguration("cfg-123");
    expect(res.configurationId).toBe("cfg-123");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ detail: "Config not found" }),
    });
    await expect(getConfiguration("cfg-123")).rejects.toThrow("Config not found");

    // Failure without detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({}),
    });
    await expect(getConfiguration("cfg-123")).rejects.toThrow("Failed to load configuration (404)");
  });

  test("duplicateConfiguration duplicates config and returns new config", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ configurationId: "cfg-dup" }),
    });

    const res = await duplicateConfiguration("cfg-1", {});
    expect(res.configurationId).toBe("cfg-dup");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ detail: "Duplicate failed" }),
    });
    await expect(duplicateConfiguration("cfg-1", {})).rejects.toThrow("Duplicate failed");

    // Failure without detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    await expect(duplicateConfiguration("cfg-1", {})).rejects.toThrow("Failed to duplicate configuration (500)");
  });

  test("deleteConfiguration deletes configuration", async () => {
    mockFetch.mockResolvedValueOnce({ status: 204 });
    await expect(deleteConfiguration("cfg-1")).resolves.toBeUndefined();

    mockFetch.mockResolvedValueOnce({
      status: 400,
      json: async () => ({ detail: "Cannot delete" }),
    });
    await expect(deleteConfiguration("cfg-1")).rejects.toThrow("Cannot delete");

    // Failure without detail
    mockFetch.mockResolvedValueOnce({
      status: 400,
      json: async () => ({}),
    });
    await expect(deleteConfiguration("cfg-1")).rejects.toThrow("Failed to delete configuration (400)");
  });

  test("updateConfiguration patches configuration", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ configurationId: "cfg-1", name: "Updated" }),
    });

    const res = await updateConfiguration("cfg-1", { name: "Updated" });
    expect(res.name).toBe("Updated");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Not author" }),
    });
    await expect(updateConfiguration("cfg-1", { name: "Updated" })).rejects.toThrow("Not author");

    // Failure without detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({}),
    });
    await expect(updateConfiguration("cfg-1", { name: "Updated" })).rejects.toThrow("Failed to update configuration (403)");
  });

  test("fetchConfiguratorProjectDetail fetches project detail", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ project: { projectId: "proj-1", name: "Atlas" } }),
    });

    const res = await fetchConfiguratorProjectDetail("proj-1");
    expect(res.project.projectId).toBe("proj-1");

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ detail: "Project missing" }),
    });
    await expect(fetchConfiguratorProjectDetail("proj-1")).rejects.toThrow("Project missing");

    // Failure without detail
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({}),
    });
    await expect(fetchConfiguratorProjectDetail("proj-1")).rejects.toThrow("Failed to load project (404)");

    // Missing required fields tests
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(getConfiguration("c1")).rejects.toThrow("Configuration response was missing configurationId");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(duplicateConfiguration("c1", {})).rejects.toThrow("Duplicate succeeded but response was missing configurationId");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(updateConfiguration("c1", { name: "Upd" })).rejects.toThrow("Update succeeded but response was missing configurationId");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    await expect(fetchConfiguratorProjectDetail("proj-1")).rejects.toThrow("Project response was missing required fields.");
  });
});

