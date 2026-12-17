import {
  ensureProjectOptionInList,
  loadConfiguratorProjectSelectOptions,
} from "@/utils/configurator/projectSelectOptions";
import { readConfiguratorProjectTitleFromSession } from "@/utils/configurator/projectSession";

jest.mock("@/utils/configurator/projectSession", () => ({
  readConfiguratorProjectTitleFromSession: jest.fn(),
  rememberConfiguratorProjectInSession: jest.fn(),
}));

describe("utils/configurator/projectSelectOptions", () => {
  let mockFetch: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch = jest.spyOn(global, "fetch").mockReset();
  });

  describe("ensureProjectOptionInList", () => {
    test("returns options as-is if projectId already exists or is empty", async () => {
      const options = [{ value: "p1", label: "Project 1" }];
      expect(await ensureProjectOptionInList(options, "p1")).toBe(options);
      expect(await ensureProjectOptionInList(options, "")).toBe(options);
    });

    test("fetches project details from API if missing and sorts options", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          project: { projectId: "p2", name: "Alpha Project" },
        }),
      });

      const options = [{ value: "p1", label: "Beta Project" }];
      const result = await ensureProjectOptionInList(options, "p2");
      expect(result).toEqual([
        { value: "p2", label: "Alpha Project" },
        { value: "p1", label: "Beta Project" },
      ]);

      // When response is ok but project data is missing name/projectId
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({ project: null }),
      });
      (readConfiguratorProjectTitleFromSession as jest.Mock).mockReturnValue("Fallback Name");
      const resultMissingData = await ensureProjectOptionInList(options, "p3");
      expect(resultMissingData).toEqual([
        { value: "p1", label: "Beta Project" },
        { value: "p3", label: "Fallback Name", logoId: "" },
      ]);
    });

    test("falls back to session title or placeholder if fetch fails", async () => {
      mockFetch.mockRejectedValue(new Error("Network fail"));
      (readConfiguratorProjectTitleFromSession as jest.Mock).mockReturnValue("Saved Session Title");

      const options = [{ value: "p1", label: "Beta Project" }];
      const result = await ensureProjectOptionInList(options, "p9999");
      expect(result).toEqual([
        { value: "p1", label: "Beta Project" },
        { value: "p9999", label: "Saved Session Title", logoId: "" },
      ]);

      // When session has no title, falls back to placeholder
      (readConfiguratorProjectTitleFromSession as jest.Mock).mockReturnValue(null);
      const resultPlaceholder = await ensureProjectOptionInList(options, "abcdef123456");
      expect(resultPlaceholder).toEqual([
        { value: "p1", label: "Beta Project" },
        { value: "abcdef123456", label: "Project abcdef12…", logoId: "" },
      ]);
    });
  });

  describe("loadConfiguratorProjectSelectOptions", () => {
    test("loads, maps, and sorts project options from API", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          projects: [
            { projectId: "p1", name: "Zeta" },
            { projectId: "p2", name: "Alpha" },
          ],
        }),
      });

      const { options, error } = await loadConfiguratorProjectSelectOptions();
      expect(error).toBeNull();
      expect(options).toEqual([
        { value: "p2", label: "Alpha" },
        { value: "p1", label: "Zeta" },
      ]);
    });

    test("ensures project option when ensureId is provided", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          projects: [{ projectId: "p1", name: "Zeta" }],
        }),
      });

      const { options, error } = await loadConfiguratorProjectSelectOptions({ ensureProjectId: "p1" });
      expect(error).toBeNull();
      expect(options).toEqual([{ value: "p1", label: "Zeta" }]);
    });

    test("handles API errors with detail gracefully", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ detail: "Database unavailable" }),
      });

      const { options, error } = await loadConfiguratorProjectSelectOptions();
      expect(options).toEqual([]);
      expect(error).toBe("Database unavailable (500)");

      // API error without detail uses fallback status message
      mockFetch.mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({}),
      });

      const resFallback = await loadConfiguratorProjectSelectOptions();
      expect(resFallback.options).toEqual([]);
      expect(resFallback.error).toBe("Failed to load projects (503)");

      // API error when data is null/undefined
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => null,
      });

      const resNullProjects = await loadConfiguratorProjectSelectOptions();
      expect(resNullProjects.options).toEqual([]);
      expect(resNullProjects.error).toBeNull();
    });

    test("handles network exception", async () => {
      mockFetch.mockRejectedValue(new Error("Network down"));

      const { options, error } = await loadConfiguratorProjectSelectOptions();
      expect(options).toEqual([]);
      expect(error).toBe("Network down");

      // Non-Error exception
      mockFetch.mockRejectedValue("String error");
      const resNonError = await loadConfiguratorProjectSelectOptions();
      expect(resNonError.options).toEqual([]);
      expect(resNonError.error).toBe("Failed to load projects");
    });
  });
});
