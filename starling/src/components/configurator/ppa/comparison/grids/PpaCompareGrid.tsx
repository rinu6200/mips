'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import {
  PpaCompareRowCell,
  PpaCompareValueColumn,
  type PpaStudioConfigPayload,
} from '@/components/configurator/ppa/comparison/grids/PpaCompareValueColumn';
import {
  COMPARE_GRID_SHELL_CLASS,
  COMPARE_LABEL_BG,
  compareGridTemplateColumns,
  compareRowBg,
  PPA_COMPARE_ROW_LABELS,
  visiblePpaRowLabels,
} from '@/components/configurator/ppa/comparison/grids/ppaCompareRows';
import { CompareGridRowFill } from '@/components/configurator/ppa/comparison/grids/CompareGridRowFill';
import type { PpaCompareColumn } from '@/utils/configurator/ppa/compareColumns';
import type { UsePpaColumnResult } from '@/hooks/configurator/usePpaColumn';
import type { ConfigPpaResponse } from '@/types/configurator/ppa/ppaApiSchemas';
import { cn } from '@/lib/utils';

export function PpaCompareGridSkeleton() {
  const rowCount = PPA_COMPARE_ROW_LABELS.length;

  return (
    <div className={COMPARE_GRID_SHELL_CLASS} role="status" aria-label="Loading PPA analytics">
      <div
        className="grid w-full"
        style={{
          gridAutoFlow: 'column',
          gridTemplateRows: `repeat(${rowCount}, minmax(2.25rem, auto))`,
          gridTemplateColumns: compareGridTemplateColumns(1),
        }}
      >
        <div className="contents">
          {PPA_COMPARE_ROW_LABELS.map((label, rowIndex) => (
            <div
              key={label}
              className={cn(
                'sticky left-0 z-10 flex items-center px-3 py-2 text-xs font-semibold text-foreground',
                COMPARE_LABEL_BG,
                rowIndex < rowCount - 1 && 'border-b border-neutral-200',
                'border-r-[3px] border-r-border'
              )}
            >
              {label}
            </div>
          ))}
        </div>
        <div className="contents">
          {PPA_COMPARE_ROW_LABELS.map((label, rowIndex) => (
            <div
              key={label}
              className={cn(
                'flex items-center justify-end px-3 py-2',
                compareRowBg(rowIndex, true),
                'border-r-[3px] border-r-border',
                rowIndex === 0
                  ? 'border-b-2 border-b-brand-primary'
                  : rowIndex < rowCount - 1 && 'border-b border-b-border'
              )}
            >
              <ConfiguratorSkeletonBar className={rowIndex === 0 ? 'h-3 w-24' : 'h-3 w-14'} />
            </div>
          ))}
        </div>
        <CompareGridRowFill rowCount={rowCount} />
      </div>
    </div>
  );
}

type PpaCompareGridProps = {
  columns: PpaCompareColumn[];
  baseAnalytics: UsePpaColumnResult;
  studio: PpaStudioConfigPayload;
  isActive: boolean;
  compareToBaseline: boolean;
  showDifferences: boolean;
};

export function PpaCompareGrid({
  columns,
  baseAnalytics,
  studio,
  isActive,
  compareToBaseline,
  showDifferences,
}: PpaCompareGridProps) {
  const comparedKeysJoined = columns
    .filter((column) => !column.isBase)
    .map((column) => column.columnKey)
    .join('|');
  const comparedKeys = useMemo(
    () => (comparedKeysJoined ? comparedKeysJoined.split('|') : []),
    [comparedKeysJoined]
  );
  const [metricsByKey, setMetricsByKey] = useState<Record<string, ConfigPpaResponse | null>>({});

  const reportComparedMetrics = useCallback((columnKey: string, metrics: ConfigPpaResponse | null) => {
    setMetricsByKey((prev) => {
      if (Object.prototype.hasOwnProperty.call(prev, columnKey) && prev[columnKey] === metrics) {
        return prev;
      }
      return { ...prev, [columnKey]: metrics };
    });
  }, []);

  useEffect(() => {
    const allowed = new Set(comparedKeys);
    setMetricsByKey((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        if (!allowed.has(key)) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [comparedKeys]);

  const baselineMetrics = baseAnalytics.displayedMetrics ?? null;
  const comparedReady = comparedKeys.every((key) =>
    Object.prototype.hasOwnProperty.call(metricsByKey, key)
  );
  const rowLabels = visiblePpaRowLabels(
    showDifferences && comparedReady,
    baselineMetrics,
    comparedReady ? comparedKeys.map((key) => metricsByKey[key] ?? null) : []
  );
  const rowCount = rowLabels.length;

  const table = (
    <div className={COMPARE_GRID_SHELL_CLASS}>
      <table
        aria-label="PPA analytics comparison"
        className="w-full border-separate border-spacing-0"
        style={{
          tableLayout: 'fixed',
          minWidth: `calc(10rem + ${columns.length} * 16rem)`,
        }}
      >
        <colgroup>
          <col style={{ width: '10rem' }} />
          {columns.map((column) => (
            <col key={column.columnKey} style={{ width: '16rem' }} />
          ))}
          <col />
        </colgroup>
        <tbody>
          {rowLabels.map((label, rowIndex) => (
            <tr key={label}>
              <th
                scope="row"
                className={cn(
                  'sticky left-0 z-10 min-w-40 px-3 py-2 text-left text-xs font-semibold text-foreground',
                  COMPARE_LABEL_BG,
                  rowIndex < rowCount - 1 && 'border-b border-neutral-200',
                  'border-r-[3px] border-r-border'
                )}
              >
                {label}
              </th>
              {columns.map((column) => (
                <PpaCompareRowCell
                  key={column.columnKey}
                  columnKey={column.columnKey}
                  rowIndex={rowIndex}
                />
              ))}
              <td
                aria-hidden
                className={cn(
                  compareRowBg(rowIndex),
                  rowIndex < rowCount - 1 && 'border-b border-b-border'
                )}
              />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return columns.reduceRight<ReactNode>(
    (rows, column) => (
      <PpaCompareValueColumn
        key={column.columnKey}
        column={column}
        isActive={isActive}
        studio={studio}
        baseAnalytics={baseAnalytics}
        compareToBaseline={compareToBaseline}
        baselineMetrics={baselineMetrics}
        rowLabels={rowLabels}
        onComparedMetrics={column.isBase ? undefined : reportComparedMetrics}
      >
        {rows}
      </PpaCompareValueColumn>
    ),
    table
  );
}
