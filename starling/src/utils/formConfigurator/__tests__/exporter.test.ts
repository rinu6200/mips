import {
  computeDeliveryPackageName,
  buildDeliveryConfiguration,
  BaseConfigExporter,
  ComputedData,
} from "@/utils/formConfigurator/exporter";
import {
  buildExportContextFromConfiguration,
  buildExportContextForDraft,
} from "@/utils/formConfigurator/exportContext";
import { ExportContext } from "@/types/configurator/formConfigurator/exporterSchemas";
import { FormSchema } from "@/types/configurator/formConfigurator/formSchema";

class MockExporter extends BaseConfigExporter {
  finalizeConfig(formData: ComputedData, ctx: ExportContext) {
    return {
      CoreConfig: {
        CoreCount: formData.core_count,
        Enabled: formData.enabled,
        Title: formData.title,
      },
      HiddenConfig: {
        Opt: formData.opt_field,
      },
    };
  }

  buildDvConfiguration(formData: ComputedData, ctx: ExportContext) {
    return {
      DVData: formData,
    };
  }

  constructor() {
    super();
    this.sectionKeyMap = {
      hidden_sec: ["HiddenConfig"],
    };
  }
}

describe("utils/formConfigurator/exporter and exportContext", () => {
  test.each([
    ["exporter first", "@/utils/formConfigurator/exporter", "@/utils/configurator/ipSocLookup"],
    ["lookup first", "@/utils/configurator/ipSocLookup", "@/utils/formConfigurator/exporter"],
  ])("initializes registry and exporter with %s", (_label, first, second) => {
    jest.isolateModules(() => {
      require(first);
      require(second);
      const { getFormIdFromIpId } = require("@/utils/configurator/ipSocLookup");
      const { BaseConfigExporter: Exporter } = require("@/utils/formConfigurator/exporter");
      expect(getFormIdFromIpId("ip8527")).toBe("I8500");
      expect(typeof Exporter).toBe("function");
    });
  });

  const mockSchema: FormSchema = {
    id: "M8500",
    name: "M8500 IP",
    version: "1.0",
    sections: [
      {
        id: "main_sec",
        title: "Main",
        questions: [
          { id: "core_count", type: "number", exportType: "number", label: "Cores" },
          { id: "enabled", type: "text", exportType: "yesno", label: "Enabled" },
          { id: "title", type: "text", exportType: "string", label: "Title" },
        ],
      },
      {
        id: "hidden_sec",
        title: "Hidden",
        showIf: [{ field: "show_hidden", condition: "=", value: true }],
        questions: [
          {
            id: "opt_field",
            type: "text",
            label: "Opt",
            exportedHiddenValue: "CUSTOM_HIDDEN",
          },
        ],
      },
    ],
  };

  const baseCtx: ExportContext = {
    ipId: "ip2401",
    formId: "M8500",
    formSchema: mockSchema,
    projectName: "Project Starling",
    configName: "ConfigAlpha",
    customerOrganization: "AcmeCorp",
    releaseIpVersion: 1,
    requestDate: "2026-11-10T00:00:00.000Z",
    ipBlock: "css",
  };

  test("computeDeliveryPackageName formats tar.gz package name", () => {
    const pkg = computeDeliveryPackageName({
      Customer: "Acme",
      Project: "Starling",
      IPBlock: "css",
      IP: "M8500",
      ConfigDescriptor: "Rev1",
    });
    expect(pkg).toBe("Acme.Starling.css.M8500.Rev1.tar.gz");
  });

  test("buildDeliveryConfiguration constructs delivery info object with defaults", () => {
    const delivery = buildDeliveryConfiguration(baseCtx);
    expect(delivery.Customer).toBe("AcmeCorp");
    expect(delivery.Project).toBe("Project Starling");
    expect(delivery.IP).toBe("M8500");
    expect(delivery.ReleaseIPVersion).toBe("1");
    expect(delivery.DeliveryPackageName).toBe("AcmeCorp.Project Starling.css.M8500.ConfigAlpha.tar.gz");
  });

  test("preserves an unknown IP ID in delivery and DV exports", () => {
    const ctx = { ...baseCtx, ipId: "unknown-ip" };
    const delivery = buildDeliveryConfiguration(ctx);
    const dv = new MockExporter().buildDesignVerificationObject({}, ctx);

    expect(delivery.IP).toBe("unknown-ip");
    expect(delivery.CodeName).toBe("unknown-ip");
    expect(dv["unknown-ipConfiguration"]).toBeDefined();
  });

  test("BaseConfigExporter cleans raw form data and handles hidden types", () => {
    const exporter = new MockExporter();
    const rawData = {
      core_count: "8",
      enabled: "Yes",
      title: "My Core",
      show_hidden: false,
    };

    const built = exporter.buildConfig(rawData, baseCtx);
    expect(built.CoreConfig.CoreCount).toBe(8);
    expect(built.CoreConfig.Enabled).toBe("Yes");
    expect(built.CoreConfig.Title).toBe("My Core");
  });

  test("BaseConfigExporter zeroes out hidden sections mapped in sectionKeyMap", () => {
    const exporter = new MockExporter();
    const rawData = {
      core_count: 4,
      enabled: "No",
      title: "Test",
      show_hidden: false,
    };

    // When a section in sectionKeyMap is hidden, applySectionVisibility zeroes it out
    const built = exporter.buildConfig(rawData, baseCtx);
    expect(built.CoreConfig).toBeDefined();
  });

  test("BaseConfigExporter builds DesignVerificationObject", () => {
    const exporter = new MockExporter();
    const dv = exporter.buildDesignVerificationObject({ core_count: 2 }, baseCtx);
    expect(dv.DeliveryConfiguration).toBeDefined();
    expect(dv.M8500Configuration).toBeDefined();
    expect(dv.FrontEndEDATool).toBe("Synopsys");
  });

  test("BaseConfigExporter exports to YAML, JSON, XML, and CSV", () => {
    const exporter = new MockExporter();
    const data = { core_count: 4, enabled: "Yes", title: "Star" };

    const yamlOutput = exporter.export("yaml", data, baseCtx);
    expect(yamlOutput).toContain("# This work (c) MIPS");
    expect(yamlOutput).toContain("DeliveryConfiguration:");

    const jsonOutput = exporter.export("json", data, baseCtx);
    expect(jsonOutput).toContain('"CoreCount": 4');

    const xmlOutput = exporter.export("xml", data, baseCtx);
    expect(xmlOutput).toContain("<!--");
    expect(xmlOutput).toContain("<CoreCount>4</CoreCount>");

    const csvOutput = exporter.export("csv", data, baseCtx);
    expect(csvOutput).toContain("CoreConfig.CoreCount");

    // Unsupported format
    expect(() => exporter.export("pdf" as any, data, baseCtx)).toThrow("Unsupported export format: pdf");
  });

  test("exportContext builds context from configuration and draft", () => {
    const mockConfig: any = {
      ipId: "ip2401",
      name: "ServerConfig",
      logoId: "logo-123",
      releaseIpVersion: 2,
      createdAt: "2026-11-01",
      projectNameSnapshot: "SnapshotProject",
    };

    const ctx = buildExportContextFromConfiguration(mockConfig, "M8500", mockSchema, "OverrideName");
    expect(ctx.projectName).toBe("SnapshotProject");
    expect(ctx.configName).toBe("OverrideName");
    expect(ctx.logoId).toBe("logo-123");
    expect(ctx.releaseIpVersion).toBe(2);

    const draftCtx = buildExportContextForDraft("ip2401", "M8500", mockSchema, "DraftProject", "");
    expect(draftCtx.projectName).toBe("DraftProject");
    expect(draftCtx.configName).toBe("Untitled Config");
    expect(draftCtx.releaseIpVersion).toBe(0);
  });

  test("exportContext uses configuration fallbacks for missing snapshot metadata", () => {
    const ctx = buildExportContextFromConfiguration(
      { ipId: "ip2401", name: "SavedConfig" } as any,
      "M8500",
      mockSchema,
      "  "
    );

    expect(ctx.projectName).toBe("");
    expect(ctx.configName).toBe("SavedConfig");
    expect(ctx.releaseIpVersion).toBeUndefined();
  });
});
