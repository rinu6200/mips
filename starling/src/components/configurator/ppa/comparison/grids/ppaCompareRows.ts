import type { ConfigPpaResponse } from '@/types/configurator/ppa/ppaApiSchemas';
import { valuesDiffer } from '@/utils/configurator/ppa/compareDelta';

export const PPA_NA = 'N/A';

/** Data cells: gray stripe, or a darker gray stripe for the baseline column. */
export function compareRowBg(index: number, isBase = false): string {
  if (isBase) {
    return index % 2 === 0
      ? 'bg-neutral-20'
      : 'bg-neutral-10';
  }
  return index % 2 === 0 ? 'bg-card' : 'bg-neutral-10';
}

/** Sticky label column: flat darker fill, no stripe. */
export const COMPARE_LABEL_BG = 'bg-neutral-20';

/** Shared compare-grid chrome. Row bands fill the shell; value columns stay compact. */
export const COMPARE_GRID_SHELL_CLASS =
  'w-full max-h-[90vh] overflow-auto rounded-xl border border-border bg-card shadow-sm';

const COMPARE_GRID_LABEL_COLUMNS = '10rem';
const COMPARE_GRID_AUTO_COLUMNS = 'minmax(14rem, 16rem)';

export function compareGridTemplateColumns(columnCount: number): string {
  return `${COMPARE_GRID_LABEL_COLUMNS} repeat(${columnCount}, ${COMPARE_GRID_AUTO_COLUMNS}) minmax(0, 1fr)`;
}

export function formatPpaMetric(value: number | null | undefined, unit?: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return PPA_NA;
  const formatted = Number.isInteger(value)
    ? String(value)
    : value.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return unit ? `${formatted} ${unit}` : formatted;
}

export const PPA_COMPARE_META_LABELS = [
  'Config name',
  'PPA reference config',
  'Updated at',
  'Top Module',
  'Tech Node',
  'Timing',
  'Power',
] as const;

export const PPA_METRIC_SPECS: {
  label: string;
  value: (data: ConfigPpaResponse) => string;
  numeric?: (data: ConfigPpaResponse) => number | null;
}[] = [
  { label: 'Benchmark', value: (data) => (data.benchmark?.trim() ? data.benchmark : PPA_NA) },
  {
    label: 'Logic area',
    value: (data) => formatPpaMetric(data.logic_area, 'µm²'),
    numeric: (data) => (typeof data.logic_area === 'number' ? data.logic_area : null),
  },
  {
    label: 'Logic gate count',
    value: (data) => formatPpaMetric(data.logic_gate_count),
    numeric: (data) => (typeof data.logic_gate_count === 'number' ? data.logic_gate_count : null),
  },
  {
    label: 'Memory area',
    value: (data) => formatPpaMetric(data.memory_area, 'µm²'),
    numeric: (data) => (typeof data.memory_area === 'number' ? data.memory_area : null),
  },
  {
    label: 'Total area',
    value: (data) => formatPpaMetric(data.total_area, 'µm²'),
    numeric: (data) => (typeof data.total_area === 'number' ? data.total_area : null),
  },
  {
    label: 'Other macros',
    value: (data) => formatPpaMetric(data.other_macros, 'µm²'),
    numeric: (data) => (typeof data.other_macros === 'number' ? data.other_macros : null),
  },
  {
    label: 'Fmax',
    value: (data) => formatPpaMetric(data.fmax, 'GHz'),
    numeric: (data) => (typeof data.fmax === 'number' ? data.fmax : null),
  },
  {
    label: 'Logic leakage',
    value: (data) => formatPpaMetric(data.logic_leakage, 'mW'),
    numeric: (data) => (typeof data.logic_leakage === 'number' ? data.logic_leakage : null),
  },
  {
    label: 'Memory leakage',
    value: (data) => formatPpaMetric(data.memory_leakage, 'mW'),
    numeric: (data) => (typeof data.memory_leakage === 'number' ? data.memory_leakage : null),
  },
  {
    label: 'Logic dynamic',
    value: (data) => formatPpaMetric(data.logic_dynamic, 'mW/GHz'),
    numeric: (data) => (typeof data.logic_dynamic === 'number' ? data.logic_dynamic : null),
  },
  {
    label: 'Memory dynamic',
    value: (data) => formatPpaMetric(data.memory_dynamic, 'mW/GHz'),
    numeric: (data) => (typeof data.memory_dynamic === 'number' ? data.memory_dynamic : null),
  },
];

export function metricSpecValue(
  spec: (typeof PPA_METRIC_SPECS)[number],
  data: ConfigPpaResponse | null
): unknown {
  if (!data) return null;
  if (spec.numeric) return spec.numeric(data);
  const text = spec.value(data);
  return text === PPA_NA ? null : text;
}

export const PPA_COMPARE_ROW_LABELS = [
  ...PPA_COMPARE_META_LABELS,
  ...PPA_METRIC_SPECS.map((spec) => spec.label),
];

export function visiblePpaRowLabels(
  showDifferences: boolean,
  baseline: ConfigPpaResponse | null,
  comparedMetrics: Array<ConfigPpaResponse | null>
): string[] {
  if (!showDifferences || comparedMetrics.length === 0) return [...PPA_COMPARE_ROW_LABELS];
  const metricLabels = PPA_METRIC_SPECS.filter((spec) => {
    const baseVal = metricSpecValue(spec, baseline);
    return comparedMetrics.some((metrics) => valuesDiffer(metricSpecValue(spec, metrics), baseVal));
  }).map((spec) => spec.label);
  return [...PPA_COMPARE_META_LABELS, ...metricLabels];
}
