import { valuesDiffer } from '@/utils/configurator/ppa/compareDelta';

const PARAM_WRAPPER_KEYS = ['params', 'configData', 'config_data'] as const;
const PARAM_METADATA_KEYS = new Set([
  'config_id',
  'ipdb_config_id',
  'id',
  'display_name',
  'name',
  'ip',
  'ip_type',
  'updated_at',
  'last_updated',
  'ppa_generated_at',
]);

export type DesignParamRow =
  | { type: 'name'; label: string }
  | { type: 'group'; id: string; label: string }
  | { type: 'field'; key: string; label: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

/** Prefer a nested params payload when the response is wrapped in metadata. */
export function unwrapParams(raw: unknown): Record<string, unknown> {
  const record = asRecord(raw);
  if (!record) return {};

  for (const key of PARAM_WRAPPER_KEYS) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    const rest = Object.keys(record).filter((entry) => entry !== key);
    if (rest.length === 0 || rest.every((entry) => PARAM_METADATA_KEYS.has(entry))) {
      return nested;
    }
  }

  return record;
}

export function flattenParams(
  obj: Record<string, unknown>,
  prefix = ''
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const nested = asRecord(value);
    if (nested) {
      Object.assign(out, flattenParams(nested, path));
    } else {
      out[path] = value;
    }
  }
  return out;
}

export function unionParamKeys(
  base: Record<string, unknown>,
  others: Record<string, unknown>[]
): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();

  const add = (record: Record<string, unknown>) => {
    for (const key of Object.keys(record)) {
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  };

  add(base);
  for (const extra of others) add(extra);
  return keys;
}

export function prettyParamLabel(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function fieldLabel(key: string): string {
  const dot = key.indexOf('.');
  const rest = dot === -1 ? key : key.slice(dot + 1);
  return prettyParamLabel(rest.replace(/\./g, '_'));
}

export function filterDesignParamDifferenceRows(
  rows: DesignParamRow[],
  baseline: Record<string, unknown> | null,
  others: Array<Record<string, unknown>>
): DesignParamRow[] {
  if (others.length === 0) return rows;

  const kept: DesignParamRow[] = [];
  for (const row of rows) {
    if (row.type !== 'field') {
      kept.push(row);
      continue;
    }
    const baseVal = baseline?.[row.key];
    if (others.some((flat) => valuesDiffer(flat[row.key], baseVal))) {
      kept.push(row);
    }
  }

  return kept.filter((row, index, list) => {
    if (row.type !== 'group') return true;
    return list[index + 1]?.type === 'field';
  });
}

export function buildDesignParamRows(keys: string[]): DesignParamRow[] {
  const rows: DesignParamRow[] = [{ type: 'name', label: 'Config name' }];
  const ungrouped: string[] = [];
  const groups = new Map<string, string[]>();
  const groupOrder: string[] = [];

  for (const key of keys) {
    const dot = key.indexOf('.');
    if (dot === -1) {
      ungrouped.push(key);
      continue;
    }
    const group = key.slice(0, dot);
    const existing = groups.get(group);
    if (!existing) {
      groups.set(group, [key]);
      groupOrder.push(group);
    } else {
      existing.push(key);
    }
  }

  for (const key of ungrouped) {
    rows.push({ type: 'field', key, label: fieldLabel(key) });
  }
  for (const group of groupOrder) {
    rows.push({ type: 'group', id: group, label: prettyParamLabel(group) });
    for (const key of groups.get(group) ?? []) {
      rows.push({ type: 'field', key, label: fieldLabel(key) });
    }
  }

  return rows;
}

export function formatParamValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
