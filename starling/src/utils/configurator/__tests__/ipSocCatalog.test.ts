import {
  formIdFromDisplayName,
  hasFormRegistryEntry,
  ipSocBadgeVariantFromFormId,
  ipSocColumnBadgeDisplay,
  ipSocBackendTypeFromFormId,
  ipSocDisplayLabelFromFormId,
  ipSocDisplayLabel,
  configurationSubtitleFromFormId,
} from "@/utils/configurator/ipSocCatalog";

describe("utils/configurator/ipSocCatalog", () => {
  test("formIdFromDisplayName resolves catalog formId by display label case-insensitively", () => {
    expect(formIdFromDisplayName("I8500")).toBe("I8500");
    expect(formIdFromDisplayName("i8500")).toBe("I8500");
    expect(formIdFromDisplayName("non-existent-ip")).toBeNull();
  });

  test("hasFormRegistryEntry checks if form registry has entry", () => {
    expect(hasFormRegistryEntry("I8500")).toBe(true);
    expect(hasFormRegistryEntry("INVALID_ID")).toBe(false);
  });

  test("ipSocBadgeVariantFromFormId returns badge variant or default neutral", () => {
    const variant = ipSocBadgeVariantFromFormId("I8500");
    expect(typeof variant).toBe("string");
    expect(ipSocBadgeVariantFromFormId("unknown")).toBe("neutral");
  });

  test("ipSocColumnBadgeDisplay returns label and variant for known and fallback IPs", () => {
    const known = ipSocColumnBadgeDisplay("I8500");
    expect(known.label).toBe("I8500");
    expect(known.variant).toBeDefined();

    const fallback = ipSocColumnBadgeDisplay("custom-ip");
    expect(fallback.label).toBe("Custom-ip");
    expect(fallback.variant).toBe("neutral");

    // Case where formId exists (e.g. valid display name), but catalog lookup doesn't have displayLabel
    const resolvedFormOnly = ipSocColumnBadgeDisplay("i8500");
    expect(resolvedFormOnly.label).toBe("I8500");
    expect(resolvedFormOnly.variant).toBeDefined();

    const empty = ipSocColumnBadgeDisplay("");
    expect(empty.label).toBe("—");
  });

  test("ipSocBackendTypeFromFormId returns backendType or fallback key", () => {
    expect(ipSocBackendTypeFromFormId("I8500")).toBeDefined();
    expect(ipSocBackendTypeFromFormId("custom")).toBe("custom");
    expect(ipSocBackendTypeFromFormId("")).toBe("");
  });

  test("ipSocDisplayLabelFromFormId and ipSocDisplayLabel return display names", () => {
    expect(ipSocDisplayLabelFromFormId("I8500")).toBe("I8500");
    expect(ipSocDisplayLabelFromFormId("unknown_core")).toBe("Unknown_core");

    expect(ipSocDisplayLabel("I8500")).toBe("I8500");
    expect(ipSocDisplayLabel("i8500")).toBe("I8500");
    expect(ipSocDisplayLabel("test")).toBe("Test");
  });

  test("configurationSubtitleFromFormId formats subtitle", () => {
    expect(configurationSubtitleFromFormId("I8500")).toBe("I8500 Configuration");
  });
});

