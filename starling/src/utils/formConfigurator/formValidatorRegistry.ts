const HEX_ERROR = "Enter a valid hex value (e.g. 80000000 or 0x80000000)";

/** Strip optional 0x; return hex digits or null. */
function parseHex(value: unknown): string | null {
  const raw = String(value ?? "").trim().replace(/^0x/i, "");
  return /^[0-9a-fA-F]+$/.test(raw) ? raw : null;
}

/**
 * Hex mid-digits for 0x [input] + zero-suffix address UIs.
 * Rebuilds the full address and checks it is a multiple of `alignment`.
 */
function alignedHexMid(
  value: unknown,
  maxDigits: number,
  zeroSuffixDigits: number,
  alignment: number,
  example: string,
  alignmentLabel: string,
): boolean | string {
  const raw = parseHex(value);
  if (raw === null || raw.length < 1 || raw.length > maxDigits) {
    return `Enter 1–${maxDigits} hex digits (e.g. ${example})`;
  }
  const addr = Number.parseInt(
    `${raw.padStart(maxDigits, "0")}${"0".repeat(zeroSuffixDigits)}`,
    16,
  );
  return addr % alignment === 0 || `Must be ${alignmentLabel}-aligned`;
}

export const customValidators: Record<
  string,
  (value: any, allValues?: any) => boolean | string
> = {
  coreIocuSum: (value, allValues) => {
    const numCores = Number(allValues.num_cores || 0);
    const numIOCUs = Number(allValues.num_iocus || 0);
    const total = numCores + numIOCUs;
    return total > 0 && total <= 8 || "The sum of Cores + IOCUs must be between 1 and 8";
  },

  /** M8500: CLIC mix ≤ 52; Corvi external IRQ total ≤ 96. */
  clicCorviIrqLimit: (_value, allValues) => {
    const harts = Number(_value ?? allValues?.num_harts ?? 0);
    const cores = Number(allValues?.num_cores_per_corvi ?? 2);
    const perHart = Number(allValues?.num_clic_per_hart_irqs ?? 4);
    const perCore = Number(allValues?.num_clic_per_core_irqs ?? 16);
    const global = Number(allValues?.num_clic_global_corvi_irqs ?? 32);
    const mix = perHart + perCore + global;
    if (mix > 52) {
      return `CLIC IRQ mix is ${mix} (max 52). Lower per-hart, per-core, or global CLIC IRQs.`;
    }
    const total = harts * cores * perHart + cores * perCore + global;
    return total <= 96 || `Corvi external IRQs are ${total} (max 96). Reduce Harts per Core or CLIC IRQ counts (over by ${total - 96}).`;
  },

  evenNumberOnly: (value) => {
    return Number(value) % 2 === 0 || "Value must be even";
  },

  integersOnly: (value) => {
    return Number.isInteger(Number(value)) || "Value must be an integer";
  },

  /** Optional leading 0x; remaining chars must be hex digits. */
  hexValue: (value) => parseHex(value) !== null || HEX_ERROR,

  /** Mid digits for 64KB UI (0x [input] 0000); full addr % 0x10000 === 0. */
  aligned64kb: (value) => alignedHexMid(value, 4, 4, 0x10000, "8000", "64KB"),

  /** Mid digits for 4MB UI (0x [input] 000000); full addr % 0x400000 === 0. */
  aligned4mb: (value) => alignedHexMid(value, 2, 6, 0x400000, "80", "4MB"),
};
