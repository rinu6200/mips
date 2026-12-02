import {
  buildFormDefaultValuesFromSchema,
  mergePersistedConfigDataIntoFormValues,
} from "@/utils/formConfigurator/formValuesFromPersistedConfig";
import type { SectionSchema } from "@/types/configurator/formConfigurator/sectionSchema";

describe("utils/formConfigurator/formValuesFromPersistedConfig", () => {
  const mockSections: SectionSchema[] = [
    {
      id: "sec-1",
      title: "General",
      questions: [
        { id: "q1", type: "text", label: "Q1", defaultValue: "default-1" },
        { id: "q2", type: "number", label: "Q2" }, // no default
      ],
      subsections: [
        {
          id: "sub-1",
          title: "Sub",
          questions: [
            { id: "q3", type: "boolean", label: "Q3", defaultValue: true },
          ],
        },
      ],
    },
  ];

  test("buildFormDefaultValuesFromSchema extracts default values from sections and subsections", () => {
    const defaults = buildFormDefaultValuesFromSchema(mockSections);
    expect(defaults).toEqual({
      q1: "default-1",
      q3: true,
    });
  });

  test("mergePersistedConfigDataIntoFormValues overlays persisted data on top of defaults", () => {
    const persisted = {
      q1: "custom-value",
      q2: 42,
    };

    const merged = mergePersistedConfigDataIntoFormValues(mockSections, persisted);
    expect(merged).toEqual({
      q1: "custom-value",
      q2: 42,
      q3: true,
    });
  });

  test("mergePersistedConfigDataIntoFormValues handles null/undefined configData gracefully", () => {
    expect(mergePersistedConfigDataIntoFormValues(mockSections, null)).toEqual({
      q1: "default-1",
      q3: true,
    });
    expect(mergePersistedConfigDataIntoFormValues(mockSections, undefined)).toEqual({
      q1: "default-1",
      q3: true,
    });
  });
});

