export function toComparableNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function valuesDiffer(current: unknown, baseline: unknown): boolean {
  const currentNum = toComparableNumber(current);
  const baselineNum = toComparableNumber(baseline);
  if (currentNum !== null && baselineNum !== null) return currentNum !== baselineNum;

  const asText = (value: unknown) => {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
     if (typeof value === 'object') {
       try {
         return JSON.stringify(value) ?? String(value).trim();
       } catch {
         return String(value).trim();
       }
     }
    return String(value).trim();
  };
  return asText(current) !== asText(baseline);
}

export function formatVsBaseline(
  current: unknown,
  baseline: unknown,
  baselineLabel: string
): string | null {
  if (toComparableNumber(current) !== null && toComparableNumber(baseline) !== null) return null;
  if (!valuesDiffer(current, baseline)) return null;
  const label = baselineLabel.trim();
  if (!label) return null;
  return `vs ${label}`;
}

export type CompareDeltaValues = {
  amount: string;
  percent: string | null;
  direction: 'up' | 'down';
};

function formatDeltaAmount(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  if (Number.isInteger(delta)) return `${sign}${delta}`;
  const formatted = Math.abs(delta).toLocaleString(undefined, { maximumFractionDigits: 4 });
  return `${sign}${delta < 0 ? '-' : ''}${formatted}`;
}

export function formatCompareDelta(
  current: number | null,
  baseline: number | null
): CompareDeltaValues | null {
  if (current === null || baseline === null) return null;
  const delta = current - baseline;
  if (delta === 0 || Number.isNaN(delta)) return null;
  const percent =
    baseline === 0
      ? null
      : `${delta > 0 ? '+' : ''}${((delta / Math.abs(baseline)) * 100).toLocaleString(undefined, {
          maximumFractionDigits: 1,
        })}%`;
  return {
    amount: formatDeltaAmount(delta),
    percent,
    direction: delta > 0 ? 'up' : 'down',
  };
}
