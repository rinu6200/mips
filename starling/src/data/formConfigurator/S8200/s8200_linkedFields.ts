const VLEN_FIELD = "vlen_width";
const DLEN_FIELD = "dlen_width";

function dlenForVlen(vlen: string): string | undefined {
  if (vlen === "512") return "256";
  if (vlen === "1024") return "512";
  return undefined;
}

function vlenForDlen(dlen: string): string | undefined {
  if (dlen === "256") return "512";
  if (dlen === "512") return "1024";
  return undefined;
}

function isPaired(vlen: string, dlen: string): boolean {
  return (vlen === "512" && dlen === "256") || (vlen === "1024" && dlen === "512");
}

/**
 * Vector length and datapath length are one choice. Changing either field
 * updates the other: 512↔256 and 1024↔512.
 * When both change at once (a saved config loading), vector length wins.
 */
export function linkedVectorFieldUpdates(
  formId: string,
  previous: Record<string, unknown> | null,
  values: Record<string, unknown>
): Record<string, string> | null {
  if (formId !== "S8200") return null;

  const vlen = String(values[VLEN_FIELD] ?? "");
  const dlen = String(values[DLEN_FIELD] ?? "");
  if (!vlen || !dlen || isPaired(vlen, dlen)) return null;

  const prevVlen = previous ? String(previous[VLEN_FIELD] ?? "") : "";
  const prevDlen = previous ? String(previous[DLEN_FIELD] ?? "") : "";
  const dlenChanged = Boolean(previous) && dlen !== prevDlen;
  const vlenChanged = Boolean(previous) && vlen !== prevVlen;

  if (dlenChanged && !vlenChanged) {
    const nextVlen = vlenForDlen(dlen);
    if (nextVlen && nextVlen !== vlen) return { [VLEN_FIELD]: nextVlen };
  }

  const nextDlen = dlenForVlen(vlen);
  if (nextDlen && nextDlen !== dlen) return { [DLEN_FIELD]: nextDlen };
  return null;
}
