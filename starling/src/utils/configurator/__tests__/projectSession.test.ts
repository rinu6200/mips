import {
  rememberConfiguratorProjectInSession,
  readConfiguratorProjectTitleFromSession,
} from "@/utils/configurator/projectSession";

describe("utils/configurator/projectSession", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  test("stores and reads project title from sessionStorage", () => {
    rememberConfiguratorProjectInSession("p-123", "Atlas Server");
    expect(readConfiguratorProjectTitleFromSession("p-123")).toBe("Atlas Server");
  });

  test("returns null if item is not found or corrupted", () => {
    expect(readConfiguratorProjectTitleFromSession("p-nonexistent")).toBeNull();

    sessionStorage.setItem("starling:configuratorProject:corrupt", "not-json");
    expect(readConfiguratorProjectTitleFromSession("corrupt")).toBeNull();

    sessionStorage.setItem("starling:configuratorProject:notitle", JSON.stringify({ other: 123 }));
    expect(readConfiguratorProjectTitleFromSession("notitle")).toBeNull();
  });
});

