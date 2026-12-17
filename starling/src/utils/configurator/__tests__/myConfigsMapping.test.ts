import {
  configurationStatusToMyConfigStatus,
  mapConfigurationReadToMyConfigRow,
} from "@/utils/configurator/myConfigsMapping";
import type { ConfigurationRead } from "@/types/configurator/configuratorApiSchemas";

describe("utils/configurator/myConfigsMapping", () => {
  test("configurationStatusToMyConfigStatus maps raw status values", () => {
    expect(configurationStatusToMyConfigStatus("DRAFT")).toBe("Draft");
    expect(configurationStatusToMyConfigStatus("draft_saved")).toBe("Draft");
    expect(configurationStatusToMyConfigStatus("Requested")).toBe("Requested");
    expect(configurationStatusToMyConfigStatus("Completed")).toBe("Complete");
    expect(configurationStatusToMyConfigStatus("OTHER")).toBe("N/A");
    expect(configurationStatusToMyConfigStatus("")).toBe("N/A");
  });

  test("mapConfigurationReadToMyConfigRow maps ConfigurationRead to row structure", () => {
    const config: ConfigurationRead = {
      configurationId: "cfg-123",
      projectId: "proj-1",
      name: "Alpha Config",
      ipId: "M8500",
      ipDisplayName: "M8500 Core",
      authorUserId: "user-1",
      authorDisplayName: "Alice",
      authorEmail: "alice@mips.com",
      status: "DRAFT",
      createdAt: "2026-11-01",
      updatedAt: "2026-11-02",
      updatedByUserId: "user-1",
      logoId: "logo-1",
    };

    const row = mapConfigurationReadToMyConfigRow(config, "Project Atlas");
    expect(row).toEqual({
      id: "cfg-123",
      project: "Project Atlas",
      projectId: "proj-1",
      logoId: "logo-1",
      ipId: "M8500",
      ipDisplayName: "M8500 Core",
      configName: "Alpha Config",
      author: "Alice",
      authorEmail: "alice@mips.com",
      backendStatus: "DRAFT",
      createdAt: "2026-11-01",
      updatedAt: "2026-11-02",
      lastSaved: "2026-11-02",
      status: "Draft",
    });
  });
});

