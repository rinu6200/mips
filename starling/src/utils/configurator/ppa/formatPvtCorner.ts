/**
 * PVT corner strings from IPDB (e.g. `TT0P75V85C`) encode process, voltage, and temperature.
 * `P` in the voltage segment is a decimal point; segments end with `V` and `C` respectively.
 */

export type PvtCornerParts = {
  process: string;
  voltage: string;
  temperature: string;
};

/** Encoded PVT corner, e.g. `TT0P75V85C`. */
const PVT_CORNER_PATTERN = /^([A-Z]{2})(\d+P\d+V)(\d+C)$/i;

function formatEncodedVoltage(segment: string): string {
  const match = segment.match(/^(\d+)P(\d+)V$/i);
  /* istanbul ignore next */
  if (!match) return segment;
  return `${match[1]}.${match[2]} V`;
}

function formatEncodedTemperature(segment: string): string {
  const match = segment.match(/^(\d+)C$/i);
  /* istanbul ignore next */
  if (!match) return segment;
  return `${match[1]} °C`;
}

/**
 * Parse a PVT corner string into process, voltage, and temperature.
 * Returns `null` when the value is empty or does not match the expected encoding.
 */
export function parsePvtCorner(value: string | null | undefined): PvtCornerParts | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  const match = trimmed.match(PVT_CORNER_PATTERN);
  if (!match) return null;

  return {
    process: match[1].toUpperCase(),
    voltage: formatEncodedVoltage(match[2]),
    temperature: formatEncodedTemperature(match[3]),
  };
}
