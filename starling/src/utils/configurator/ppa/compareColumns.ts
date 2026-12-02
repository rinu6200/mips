export type PpaCompareSource = 'studio' | 'library';

export type CompareSelectedConfig = {
  id: string;
  name: string;
  quantity: number;
  subtitle: string;
  source?: PpaCompareSource;
};

export const COMPARE_MAX_QUANTITY = 99;

export type PpaCompareColumn = {
  columnKey: string;
  configId: string;
  name: string;
  isBase: boolean;
  source: PpaCompareSource;
};

/** One table column per selected instance (base first, then quantity copies). */
export function expandCompareColumns(
  selected: CompareSelectedConfig[],
  baseConfigId: string
): PpaCompareColumn[] {
  const base = selected.find((item) => item.id === baseConfigId);
  const others = selected.filter((item) => item.id !== baseConfigId);
  const ordered = base
    ? [base, ...others]
    : [{ id: baseConfigId, name: '', quantity: 1, subtitle: '', source: 'studio' as const }, ...others];

  const columns: PpaCompareColumn[] = [];
  for (const item of ordered) {
    const quantity = Math.max(item.id === baseConfigId ? 1 : 0, item.quantity);
    const source: PpaCompareSource = item.source ?? 'studio';
    for (let i = 0; i < quantity; i++) {
      columns.push({
        columnKey: `${item.id}:${i}`,
        configId: item.id,
        name: item.name,
        isBase: item.id === baseConfigId && i === 0,
        source: item.id === baseConfigId ? 'studio' : source,
      });
    }
  }
  return columns;
}
