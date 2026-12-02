import {
  configuratorProjectPath,
  configuratorProjectConfigPath,
  configuratorProjectConfigUrl,
  configuratorNewConfigPath,
  newConfigFormTitle,
  parseConfiguratorProjectIdFromPathname,
  parseConfiguratorProjectAndConfigFromPathname,
  configuratorFormPath,
} from "@/utils/configurator/urls";

describe("utils/configurator/urls", () => {
  test("configuratorProjectPath builds project URL", () => {
    expect(configuratorProjectPath("proj-123")).toBe("/configurator/project/proj-123");
  });

  test("configuratorProjectConfigPath and configuratorProjectConfigUrl encode IDs", () => {
    expect(configuratorProjectConfigPath("p/1", "c/2")).toBe("/configurator/project/p%2F1/c%2F2");
    expect(configuratorProjectConfigUrl("proj-1", "cfg-2")).toBe("/configurator/project/proj-1/cfg-2");
  });

  test("configuratorNewConfigPath handles ipId and optional name parameter", () => {
    expect(configuratorNewConfigPath("proj-1", "M8500")).toBe("/configurator/project/proj-1/new?id=M8500");
    expect(configuratorNewConfigPath("proj-1", "M8500", { name: "My Config" })).toBe(
      "/configurator/project/proj-1/new?id=M8500&name=My+Config"
    );
  });

  test("newConfigFormTitle formats form title", () => {
    expect(newConfigFormTitle("I8500")).toBe("New I8500 Config");
    expect(newConfigFormTitle("")).toBe("New config");
    expect(newConfigFormTitle(undefined)).toBe("New config");
  });

  test("parseConfiguratorProjectIdFromPathname extracts projectId from route", () => {
    expect(parseConfiguratorProjectIdFromPathname("/configurator/project/proj-123")).toBe("proj-123");
    expect(parseConfiguratorProjectIdFromPathname("/configurator/project/proj-123/new")).toBe("proj-123");
    expect(parseConfiguratorProjectIdFromPathname("/other")).toBeNull();
  });

  test("parseConfiguratorProjectAndConfigFromPathname extracts projectId and UUID configId", () => {
    const validUuid = "123e4567-e89b-12d3-a456-426614174000";
    expect(
      parseConfiguratorProjectAndConfigFromPathname(`/configurator/project/p1/${validUuid}`)
    ).toEqual({
      projectId: "p1",
      configId: validUuid,
    });
    expect(parseConfiguratorProjectAndConfigFromPathname("/configurator/project/p1/not-uuid")).toBeNull();
  });

  test("configuratorFormPath handles RavenDrive special case and encoding", () => {
    expect(configuratorFormPath("RavenDrive")).toBe("/configurator/ravenDrive");
    expect(configuratorFormPath("M8500 Core")).toBe("/configurator/M8500%20Core");
  });
});

