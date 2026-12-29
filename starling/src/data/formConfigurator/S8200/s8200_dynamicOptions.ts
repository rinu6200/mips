/**
 * Datapath length is fixed by vector length:
 * vlen 512 → dlen 256, vlen 1024 → dlen 512.
 */
const DLEN_FOR_VLEN_512 = ["256"];
const DLEN_FOR_VLEN_1024 = ["512"];

export const dynamicDependsOn: Record<string, string[]> = {
  dlen_width: ["vlen_width"],
};

export function getDynamicOptions(
  questionId: string,
  values: Record<string, unknown>
): string[] | undefined {
  if (questionId !== "dlen_width") return undefined;

  const vlen = String(values.vlen_width ?? "");
  if (vlen === "1024") return DLEN_FOR_VLEN_1024;
  return DLEN_FOR_VLEN_512;
}
