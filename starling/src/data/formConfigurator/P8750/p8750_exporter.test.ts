// Exporter imports the IP lookup, which loads the registry and constructs exporters.
// Mock it so this file can import P8750Exporter without that cycle.
jest.mock("@/utils/configurator/ipSocLookup", () => ({
  getIpSocDisplayNameFromIpId: () => "P8750",
  getCodeNameFromIpId: () => "king_v_1.5",
}));

import { p8750_form } from "./p8750_form";
import { P8750Exporter } from "./p8750_exporter";
import { buildExportContextForDraft } from "@/utils/formConfigurator/exportContext";
import {
  buildFormDefaultValuesFromSchema,
  mergePersistedConfigDataIntoFormValues,
} from "@/utils/formConfigurator/formValuesFromPersistedConfig";

const exporter = new P8750Exporter();
const exportContext = buildExportContextForDraft(
  "ip6375",
  "P8750",
  p8750_form,
  "Project",
  "Config",
);

function truMemOptions(): string[] {
  for (const section of p8750_form.sections) {
    const question = section.questions.find((q) => q.id === "tru_mem");
    if (question?.options) return question.options;
  }
  throw new Error("tru_mem question missing");
}

/** QuestionRenderer resets a select value that is not one of its options to the first option. */
function valueAfterSelect(current: unknown, options: string[]): string {
  if (current != null && current !== "" && !options.includes(String(current))) {
    return options[0];
  }
  return String(current);
}

describe("P8750 tru_mem save → reopen → save", () => {
  const options = truMemOptions();

  it.each([
    ["16", 6],
    ["32", 7],
    ["64", 8],
  ])("keeps a %s kB trace sink encoded as %s", (sizeKb, encoded) => {
    const initial = {
      ...buildFormDefaultValuesFromSchema(p8750_form.sections),
      tru_mem: sizeKb,
    };

    const saved = exporter.buildConfig(initial, exportContext);
    expect(saved.tru_mem).toBe(encoded);

    const reopened = exporter.decodePersistedFormValues(
      mergePersistedConfigDataIntoFormValues(p8750_form.sections, saved),
    );
    expect(reopened.tru_mem).toBe(sizeKb);
    expect(options).toContain(String(reopened.tru_mem));

    const shown = valueAfterSelect(reopened.tru_mem, options);
    expect(shown).toBe(sizeKb);

    const savedAgain = exporter.buildConfig({ ...reopened, tru_mem: shown }, exportContext);
    expect(savedAgain.tru_mem).toBe(encoded);
  });

  it("decodes a string export code without changing the next save", () => {
    const reopened = exporter.decodePersistedFormValues(
      mergePersistedConfigDataIntoFormValues(p8750_form.sections, { tru_mem: "8" }),
    );

    expect(reopened.tru_mem).toBe("64");
    expect(valueAfterSelect(reopened.tru_mem, options)).toBe("64");
    expect(exporter.buildConfig(reopened, exportContext).tru_mem).toBe(8);
  });
});
