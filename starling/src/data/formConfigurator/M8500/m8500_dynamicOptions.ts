/**
 * Maps dynamic-option question IDs to the field IDs that control their available options.
 */
export const dynamicDependsOn: Record<string, string[]> = {
  num_itcm_banks: ["itcm_bank_size"],
  num_dtcm_banks: ["dtcm_bank_size"],
  num_utcm_banks: ["utcm_bank_size"],
};

export function getDynamicOptions(
  questionId: string,
  values: Record<string, unknown>
): string[] | undefined {
  if (questionId === "num_itcm_banks") {
    const bankSize = String(values.itcm_bank_size ?? "");
    switch (bankSize) {
      case "0":
        return ["0"];
      default:
        return ["1", "2", "4", "8"];
    }
  }else if (questionId === "num_dtcm_banks") {
    const bankSize = String(values.dtcm_bank_size ?? "");
    switch (bankSize) {
      case "0":
        return ["0"];
      default:
        return ["1", "2", "4", "8"];
    }
  }else if (questionId === "num_utcm_banks") {
    const bankSize = String(values.utcm_bank_size ?? "");
    switch (bankSize) {
      case "0":
        return ["0"];
      case "128":
        return ["2", "4", "8"];
      default:
        return ["2", "4", "8", "16"];
    }
  }

  return undefined;
}
