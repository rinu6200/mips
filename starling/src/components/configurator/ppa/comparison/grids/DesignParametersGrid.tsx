'use client';

import { useMemo, type ReactNode } from 'react';
import { CompareDelta, BaselineDiffMark } from '@/components/configurator/ppa/comparison/grids/CompareDelta';
import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import type { PpaStudioConfigPayload } from '@/components/configurator/ppa/comparison/grids/PpaCompareValueColumn';
import {
  COMPARE_GRID_SHELL_CLASS,
  COMPARE_LABEL_BG,
  PPA_NA,
  compareGridTemplateColumns,
  compareRowBg,
} from '@/components/configurator/ppa/comparison/grids/ppaCompareRows';
import { CompareGridRowFill } from '@/components/configurator/ppa/comparison/grids/CompareGridRowFill';
import {
  expandCompareColumns,
  type CompareSelectedConfig,
  type PpaCompareColumn,
} from '@/utils/configurator/ppa/compareColumns';
import { Button } from '@/components/ui/Button/Button';
import { useDesignParameterPayloads } from '@/hooks/configurator/useDesignParameterPayloads';
import {
  formatParamValue,
  filterDesignParamDifferenceRows,
  type DesignParamRow,
} from '@/utils/configurator/ppa/designParameterRows';
import { valuesDiffer } from '@/utils/configurator/ppa/compareDelta';
import { cn } from '@/lib/utils';

type DesignParametersGridProps = {
  comparedConfigs: CompareSelectedConfig[];
  baseConfigId: string;
  studio: PpaStudioConfigPayload;
  isActive: boolean;
  compareToBaseline: boolean;
  showDifferences: boolean;
};

function NaCell() {
  return <span className="text-xs font-medium text-muted-foreground">{PPA_NA}</span>;
}

function CompareCell({
  rowIndex,
  rowCount,
  isBase,
  isNameRow,
  isGroup,
  children,
}: {
  rowIndex: number;
  rowCount: number;
  isBase: boolean;
  isNameRow: boolean;
  isGroup: boolean;
  children?: ReactNode;
}) {
  const last = rowIndex === rowCount - 1;
  const isBaseNameCell = isBase && isNameRow;
  return (
    <div
      role="cell"
      className={cn(
        'flex min-w-0 px-3 py-2',
        isGroup ? 'items-center' : 'items-baseline justify-end',
        compareRowBg(rowIndex, isBase),
        'border-r-[3px] border-r-border',
        isBaseNameCell ? 'border-b-2 border-b-brand-primary' : !last && 'border-b border-b-border'
      )}
    >
      {isGroup ? null : (
        <div className="min-w-0 max-w-full text-right text-xs font-medium text-foreground">
          {children}
        </div>
      )}
    </div>
  );
}

function DesignParameterValueColumn({
  column,
  rows,
  flattened,
  isLoading,
  failed,
  compareToBaseline,
  baselineFlattened,
}: {
  column: PpaCompareColumn;
  rows: DesignParamRow[];
  flattened: Record<string, unknown>;
  isLoading: boolean;
  failed: boolean;
  compareToBaseline: boolean;
  baselineFlattened: Record<string, unknown> | null;
}) {
  const configName = column.name.trim() || PPA_NA;
  const rowCount = rows.length;

  return (
    <div className="contents">
      {rows.map((row, rowIndex) => {
        if (row.type === 'group') {
          return (
            <CompareCell
              key={row.id}
              rowIndex={rowIndex}
              rowCount={rowCount}
              isBase={column.isBase}
              isNameRow={false}
              isGroup
            />
          );
        }

        if (row.type === 'name') {
          return (
            <CompareCell
              key="config-name"
              rowIndex={rowIndex}
              rowCount={rowCount}
              isBase={column.isBase}
              isNameRow
              isGroup={false}
            >
              <span className="block truncate" title={configName}>
                {configName}
              </span>
            </CompareCell>
          );
        }

        const display = formatParamValue(flattened[row.key]);
        const differs =
          !column.isBase &&
          Boolean(baselineFlattened) &&
          valuesDiffer(flattened[row.key], baselineFlattened?.[row.key]);
        return (
          <CompareCell
            key={row.key}
            rowIndex={rowIndex}
            rowCount={rowCount}
            isBase={column.isBase}
            isNameRow={false}
            isGroup={false}
          >
            {isLoading ? (
              <ConfiguratorSkeletonBar className="ml-auto h-3 w-14" />
            ) : failed ? (
              <NaCell />
            ) : (
              <span className="flex flex-col items-end gap-0.5">
                <BaselineDiffMark differs={differs}>
                  {display === null ? <NaCell /> : <span className="break-all">{display}</span>}
                </BaselineDiffMark>
                {compareToBaseline && !column.isBase && baselineFlattened ? (
                  <CompareDelta
                    current={flattened[row.key]}
                    baseline={baselineFlattened[row.key]}
                    baselineLabel={formatParamValue(baselineFlattened[row.key]) ?? PPA_NA}
                  />
                ) : null}
              </span>
            )}
          </CompareCell>
        );
      })}
    </div>
  );
}

export function DesignParametersGrid({
  comparedConfigs,
  baseConfigId,
  studio,
  isActive,
  compareToBaseline,
  showDifferences,
}: DesignParametersGridProps) {
  const columns = useMemo(
    () => expandCompareColumns(comparedConfigs, baseConfigId),
    [comparedConfigs, baseConfigId]
  );
  const { rows, getPayload, needsAuth, authorizing, authorize } =
    useDesignParameterPayloads({
      columns,
      studio,
      isActive,
    });
  const baseColumn = columns.find((column) => column.isBase) ?? columns[0];
  const baselineFlattened = baseColumn ? getPayload(baseColumn).flattened : null;
  const visibleRows = useMemo(() => {
    if (!showDifferences) return rows;
    const others = columns.filter((column) => !column.isBase);
    if (others.length === 0) return rows;
    const payloads = others.map((column) => getPayload(column));
    if (payloads.some((payload) => payload.isLoading)) return rows;
    return filterDesignParamDifferenceRows(
      rows,
      baselineFlattened,
      payloads.map((payload) => payload.flattened)
    );
  }, [showDifferences, rows, columns, getPayload, baselineFlattened]);
  const rowCount = visibleRows.length;

  return (
    <div className="flex flex-col gap-2">
      {needsAuth ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          role="alert"
        >
          <p>Connect to PPA to load design parameters for library configs.</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={authorizing}
            onClick={authorize}
          >
            Connect to PPA
          </Button>
        </div>
      ) : null}

      <div className={COMPARE_GRID_SHELL_CLASS}>
        <div
          role="table"
          aria-label="Design parameters comparison"
          className="grid w-full"
          style={{
            gridAutoFlow: 'column',
            gridTemplateRows: `repeat(${rowCount}, minmax(2.25rem, auto))`,
            gridTemplateColumns: compareGridTemplateColumns(columns.length),
          }}
        >
          <div className="contents" role="rowgroup">
            {visibleRows.map((row, rowIndex) => (
              <div
                key={row.type === 'field' ? row.key : row.type === 'group' ? row.id : row.type}
                role="rowheader"
                className={cn(
                  'sticky left-0 z-10 flex items-center px-3 py-2 text-xs text-foreground',
                  COMPARE_LABEL_BG,
                  row.type === 'group' ? 'font-bold' : 'font-semibold',
                  rowIndex < rowCount - 1 && 'border-b border-neutral-200',
                  'border-r-[3px] border-r-border'
                )}
              >
                {row.label}
              </div>
            ))}
          </div>
          {columns.map((column) => {
            const payload = getPayload(column);
            return (
              <DesignParameterValueColumn
                key={column.columnKey}
                column={column}
                rows={visibleRows}
                flattened={payload.flattened}
                isLoading={payload.isLoading}
                failed={payload.failed}
                compareToBaseline={compareToBaseline}
                baselineFlattened={baselineFlattened}
              />
            );
          })}
          <CompareGridRowFill rowCount={rowCount} />
        </div>
      </div>
    </div>
  );
}
