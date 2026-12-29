'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import { CompareDelta, BaselineDiffMark } from '@/components/configurator/ppa/comparison/grids/CompareDelta';
import { PpaMissingWarningIcon } from '@/components/configurator/ppa/PpaMissingWarningIcon';
import { PpaTranslationBadge } from '@/components/configurator/ppa/PpaTranslationBadge';
import { PvtCornerDisplay } from '@/components/configurator/ppa/PvtCornerDisplay';
import {
  PPA_COMPARE_ROW_LABELS,
  PPA_METRIC_SPECS,
  PPA_NA,
  compareRowBg,
  metricSpecValue,
} from '@/components/configurator/ppa/comparison/grids/ppaCompareRows';
import { useReportPpaMissing } from '@/components/configurator/ppa/comparison/PpaMissingContext';
import type { PpaCompareColumn } from '@/utils/configurator/ppa/compareColumns';
import { Button } from '@/components/ui/Button/Button';
import { Select } from '@/components/ui/Select/Select';
import { usePpaColumn, type UsePpaColumnResult } from '@/hooks/configurator/usePpaColumn';
import type { ConfigPpaResponse } from '@/types/configurator/ppa/ppaApiSchemas';
import type { ConfigurationRead } from '@/types/configurator/configuratorApiSchemas';
import { getConfiguration } from '@/utils/configurator/api';
import { formatConfiguratorDateTime } from '@/utils/configurator/format';
import type { FlatPpaModuleOption } from '@/utils/configurator/ppa/flattenPpaHierarchy';
import { valuesDiffer } from '@/utils/configurator/ppa/compareDelta';
import { cn } from '@/lib/utils';

export type PpaStudioConfigPayload = {
  ipId: string;
  configurationId: string;
  configData?: Record<string, unknown> | null;
  configUpdatedAt?: string | null;
  configStatus?: string | null;
};

const configurationCache = new Map<string, Promise<ConfigurationRead>>();

function getCachedConfiguration(id: string): Promise<ConfigurationRead> {
  const existing = configurationCache.get(id);
  if (existing) return existing;

  const request = getConfiguration(id).catch((error: unknown) => {
    configurationCache.delete(id);
    throw error;
  });
  configurationCache.set(id, request);
  return request;
}

function useConfiguration(configId: string | null) {
  const [data, setData] = useState<ConfigurationRead | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!configId) {
      setData(null);
      setError(false);
      return;
    }

    let cancelled = false;
    setError(false);

    getCachedConfiguration(configId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
      })
      .catch(() => {
        if (cancelled) return;
        setData(null);
        setError(true);
      });

    return () => {
      cancelled = true;
    };
  }, [configId]);

  return { data, error };
}

function moduleOptionLabel(module: FlatPpaModuleOption): string {
  return module.depth > 0 ? `${'  '.repeat(module.depth)}${module.name}` : module.name;
}

function NaCell() {
  return <span className="text-xs font-medium text-muted-foreground">{PPA_NA}</span>;
}

function CompareValueCell({
  rowIndex,
  rowCount,
  isBase,
  align = 'end',
  rowSpan = 1,
  children,
}: {
  rowIndex: number;
  rowCount: number;
  isBase: boolean;
  align?: 'end' | 'center';
  rowSpan?: number;
  children: ReactNode;
}) {
  const last = rowIndex + rowSpan - 1 >= rowCount - 1;
  const isBaseNameCell = isBase && rowIndex === 0;
  const spansRows = rowSpan > 1;
  return (
    <td
      rowSpan={spansRows ? rowSpan : undefined}
      className={cn(
        'min-w-[14rem] max-w-[16rem] px-3 py-2',
        spansRows ? 'bg-card align-top' : cn('align-baseline', compareRowBg(rowIndex, isBase)),
        'border-r-[3px] border-r-border',
        isBaseNameCell ? 'border-b-2 border-b-brand-primary' : !last && 'border-b border-b-border'
      )}
    >
      <div
        className={cn(
          'flex min-w-0 justify-end',
          spansRows || align === 'center' ? 'items-start' : 'items-baseline'
        )}
      >
        <div className="min-w-0 max-w-full text-right text-xs font-medium text-foreground">{children}</div>
      </div>
    </td>
  );
}

type ColumnRecoveryAction = {
  kind: 'needs_auth' | 'error';
  message: string | null;
  onAction: () => void;
};

function ColumnRecoveryActionCell({
  action,
  configName,
}: {
  action: ColumnRecoveryAction;
  configName: string;
}) {
  const needsAuth = action.kind === 'needs_auth';
  return (
    <div className="flex flex-col items-end gap-2 py-1">
      <p className="text-xs font-medium text-muted-foreground">
        {needsAuth ? 'PPA authorization is required for this configuration.' : action.message || 'Could not load PPA data.'}
      </p>
      <Button
        type="button"
        size="sm"
        variant={needsAuth ? 'primary' : 'secondary'}
        onClick={action.onAction}
        aria-label={needsAuth ? `Connect to PPA for ${configName}` : `Try again for ${configName}`}
      >
        {needsAuth ? 'Connect to PPA' : 'Try again'}
      </Button>
    </div>
  );
}

function FallbackCell({ isLoading, failed, children }: { isLoading: boolean; failed: boolean; children: ReactNode }) {
  if (isLoading) return <ConfiguratorSkeletonBar className="ml-auto h-3 w-14" />;
  if (failed) return <NaCell />;
  return children;
}

const CompareColumnCellsContext = createContext<Record<string, Array<ReactNode | null>>>({});

/** One value cell for a logical row. Null when a rowspan from an earlier row covers it. */
export function PpaCompareRowCell({
  columnKey,
  rowIndex,
}: {
  columnKey: string;
  rowIndex: number;
}) {
  const cells = useContext(CompareColumnCellsContext);
  return cells[columnKey]?.[rowIndex] ?? null;
}

function PpaCompareColumnCells({
  column,
  analytics,
  isLoading,
  loadFailed,
  compareToBaseline,
  baselineMetrics,
  rowLabels,
  onComparedMetrics,
  columnAction = null,
  children,
}: {
  column: PpaCompareColumn;
  analytics: UsePpaColumnResult | null;
  isLoading: boolean;
  loadFailed: boolean;
  compareToBaseline: boolean;
  baselineMetrics: ConfigPpaResponse | null;
  rowLabels: string[];
  onComparedMetrics?: (columnKey: string, metrics: ConfigPpaResponse | null) => void;
  columnAction?: ColumnRecoveryAction | null;
  children?: ReactNode;
}) {
  const configName = column.name.trim() || analytics?.configName.trim() || PPA_NA;
  const data = !loadFailed ? analytics?.displayedMetrics ?? null : null;
  const showMetrics = Boolean(data) && !analytics?.showNoPpaData;
  const moduleOptions = analytics?.moduleOptions ?? [];
  const hasTopModule = !loadFailed && moduleOptions.length > 1;
  const nodeOptions = analytics?.nodeOptions ?? [];
  const techNode = !loadFailed ? analytics?.techNode ?? null : null;
  const ppaMissing = !isLoading && analytics?.status === 'not_found';
  const ppaGeneratedAt = data?.ppa_generated_at?.trim();
  const updatedDisplay = formatConfiguratorDateTime(ppaGeneratedAt);
  const ppaReferenceName = data?.display_name?.trim() ? data.display_name : null;

  useEffect(() => {
    if (!onComparedMetrics || isLoading) return;
    onComparedMetrics(column.columnKey, data);
  }, [onComparedMetrics, isLoading, column.columnKey, data]);

  const cells: { align?: 'end' | 'center'; content: ReactNode }[] = [
    {
      content: (
        <span className="flex min-w-0 items-center justify-end gap-1">
          {ppaMissing ? <PpaMissingWarningIcon /> : null}
          <span className="min-w-0 truncate" title={configName}>
            {configName}
          </span>
        </span>
      ),
    },
    {
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !ppaReferenceName}>
          {ppaReferenceName}
        </FallbackCell>
      ),
    },
    {
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !ppaGeneratedAt || updatedDisplay === '—'}>
          <time dateTime={ppaGeneratedAt ?? undefined} className="tabular-nums">
            {updatedDisplay}
          </time>
        </FallbackCell>
      ),
    },
    {
      align: 'center',
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !hasTopModule || !analytics}>
          <Select
            variant="compact"
            searchable={false}
            clearable={false}
            additionalClassName="w-full max-w-[11rem]"
            value={analytics?.selectedModuleId}
            options={moduleOptions.map((module) => ({
              value: module.id,
              label: moduleOptionLabel(module),
            }))}
            onValueChange={(id) => analytics?.setSelectedModuleId(id)}
            aria-label={`Top Module for ${configName}`}
          />
        </FallbackCell>
      ),
    },
    {
      align: 'center',
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !analytics || (!nodeOptions.length && !techNode?.name?.trim())}>
          {nodeOptions.length > 0 ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Select
                variant="compact"
                searchable={false}
                clearable={false}
                additionalClassName="w-full max-w-[11rem]"
                value={techNode?.name ?? ''}
                options={nodeOptions.map((node) => ({ value: node.name, label: node.name }))}
                onValueChange={(value) => {
                  const selected = nodeOptions.find((node) => node.name === value);
                  if (selected) analytics?.setTechNodeFromOption(selected);
                }}
                aria-label={`Tech Node for ${configName}`}
              />
              <PpaTranslationBadge techNodeTranslated={analytics?.techNodeTranslated ?? null} />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span>{techNode?.name}</span>
              <PpaTranslationBadge techNodeTranslated={analytics?.techNodeTranslated ?? null} />
            </div>
          )}
        </FallbackCell>
      ),
    },
    {
      align: 'center',
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !techNode?.timing}>
          <PvtCornerDisplay value={techNode?.timing} />
        </FallbackCell>
      ),
    },
    {
      align: 'center',
      content: (
        <FallbackCell isLoading={isLoading} failed={loadFailed || !techNode?.power}>
          <PvtCornerDisplay value={techNode?.power} />
        </FallbackCell>
      ),
    },
    ...PPA_METRIC_SPECS.map((spec) => {
      const differs =
        !column.isBase &&
        Boolean(data && baselineMetrics) &&
        valuesDiffer(
          spec.numeric && data && baselineMetrics
            ? spec.numeric(data)
            : data
              ? spec.value(data)
              : null,
          spec.numeric && baselineMetrics
            ? spec.numeric(baselineMetrics)
            : baselineMetrics
              ? spec.value(baselineMetrics)
              : null
        );
      return {
        content: (
          <FallbackCell isLoading={isLoading} failed={!showMetrics || !data}>
            <span className="flex flex-col items-end gap-0.5">
              <BaselineDiffMark differs={differs}>
                <span className="tabular-nums">{data ? spec.value(data) : PPA_NA}</span>
              </BaselineDiffMark>
              {compareToBaseline && !column.isBase && baselineMetrics ? (
                <CompareDelta
                  current={metricSpecValue(spec, data)}
                  baseline={metricSpecValue(spec, baselineMetrics)}
                  baselineLabel={spec.value(baselineMetrics)}
                />
              ) : null}
            </span>
          </FallbackCell>
        ),
      };
    }),
  ];

  const visibleCells = rowLabels.flatMap((label) => {
    const cell = cells[PPA_COMPARE_ROW_LABELS.indexOf(label)];
    return cell ? [{ label, cell }] : [];
  });
  const rowCount = visibleCells.length;

  const nodes: Array<ReactNode | null> =
    columnAction && rowCount > 0
      ? [
          <CompareValueCell
            key={`${column.columnKey}-name`}
            rowIndex={0}
            rowCount={rowCount}
            isBase={column.isBase}
          >
            <span className="min-w-0 truncate" title={configName}>
              {configName}
            </span>
          </CompareValueCell>,
          ...(rowCount > 1
            ? [
                <CompareValueCell
                  key={`${column.columnKey}-action`}
                  rowIndex={1}
                  rowCount={rowCount}
                  isBase={column.isBase}
                  rowSpan={rowCount - 1}
                >
                  <ColumnRecoveryActionCell action={columnAction} configName={configName} />
                </CompareValueCell>,
                ...Array.from({ length: rowCount - 2 }, () => null),
              ]
            : []),
        ]
      : visibleCells.map(({ label, cell }, rowIndex) => (
          <CompareValueCell
            key={label}
            rowIndex={rowIndex}
            rowCount={rowCount}
            isBase={column.isBase}
            align={cell.align}
          >
            {cell.content}
          </CompareValueCell>
        ));

  const parent = useContext(CompareColumnCellsContext);
  return (
    <CompareColumnCellsContext.Provider value={{ ...parent, [column.columnKey]: nodes }}>
      {children}
    </CompareColumnCellsContext.Provider>
  );
}

function PpaFetchedCompareValueColumn({
  column,
  isActive,
  studio,
  compareToBaseline,
  baselineMetrics,
  rowLabels,
  onComparedMetrics,
  children,
}: {
  column: PpaCompareColumn;
  isActive: boolean;
  studio: PpaStudioConfigPayload;
  compareToBaseline: boolean;
  baselineMetrics: ConfigPpaResponse | null;
  rowLabels: string[];
  onComparedMetrics?: (columnKey: string, metrics: ConfigPpaResponse | null) => void;
  children?: ReactNode;
}) {
  const isLibrary = column.source === 'library';
  const isStudioCopy = !isLibrary && column.configId === studio.configurationId;
  const fetched = useConfiguration(isLibrary || isStudioCopy ? null : column.configId);

  const payload = isLibrary
    ? null
    : isStudioCopy
      ? studio
      : fetched.data
        ? {
            ipId: fetched.data.ipId,
            configurationId: fetched.data.configurationId,
            configData: fetched.data.configData,
            configUpdatedAt: fetched.data.updatedAt,
            configStatus: fetched.data.status,
          }
        : null;

  const analytics = usePpaColumn({
    ipId: isLibrary ? '' : (payload?.ipId ?? ''),
    studioConfigId: column.configId,
    isActive: isLibrary ? isActive : isActive && payload != null,
    source: isLibrary ? 'library' : 'studio',
    configData: payload?.configData,
    configUpdatedAt: payload?.configUpdatedAt,
    configStatus: payload?.configStatus,
  });

  const reportPpaMissing = useReportPpaMissing();
  const loadFailed = !isLibrary && !isStudioCopy && fetched.error;
  const waitingForConfig = !isLibrary && !isStudioCopy && !fetched.data && !fetched.error;
  const ppaLoading = (isLibrary || payload != null) && analytics.status === 'loading';
  const ppaReadyToResolve = (isLibrary || payload != null) && !ppaLoading && !analytics.displayedMetrics;
  const ppaNotFound = ppaReadyToResolve && analytics.status === 'not_found';
  const columnAction: ColumnRecoveryAction | null =
    ppaReadyToResolve && (analytics.status === 'needs_auth' || analytics.status === 'error')
      ? {
          kind: analytics.status,
          message: analytics.metricsError,
          onAction: analytics.status === 'needs_auth' ? analytics.authorizePpa : analytics.refetchMetrics,
        }
      : null;

  useEffect(() => {
    if (!reportPpaMissing || waitingForConfig || ppaLoading || loadFailed) return;
    reportPpaMissing(column.configId, analytics.status === 'not_found');
  }, [
    reportPpaMissing,
    waitingForConfig,
    ppaLoading,
    loadFailed,
    column.configId,
    analytics.status,
  ]);

  return (
    <PpaCompareColumnCells
      column={column}
      analytics={loadFailed || waitingForConfig ? null : analytics}
      isLoading={waitingForConfig || ppaLoading}
      loadFailed={loadFailed || ppaNotFound}
      compareToBaseline={compareToBaseline}
      baselineMetrics={baselineMetrics}
      rowLabels={rowLabels}
      onComparedMetrics={onComparedMetrics}
      columnAction={columnAction}
    >
      {children}
    </PpaCompareColumnCells>
  );
}

export function PpaCompareValueColumn({
  column,
  isActive,
  studio,
  baseAnalytics,
  compareToBaseline,
  baselineMetrics,
  rowLabels,
  onComparedMetrics,
  children,
}: {
  column: PpaCompareColumn;
  isActive: boolean;
  studio: PpaStudioConfigPayload;
  baseAnalytics: UsePpaColumnResult;
  compareToBaseline: boolean;
  baselineMetrics: ConfigPpaResponse | null;
  rowLabels: string[];
  onComparedMetrics?: (columnKey: string, metrics: ConfigPpaResponse | null) => void;
  children?: ReactNode;
}) {
  if (column.isBase) {
    return (
      <PpaCompareColumnCells
        column={column}
        analytics={baseAnalytics}
        isLoading={false}
        loadFailed={false}
        compareToBaseline={compareToBaseline}
        baselineMetrics={baselineMetrics}
        rowLabels={rowLabels}
      >
        {children}
      </PpaCompareColumnCells>
    );
  }

  return (
    <PpaFetchedCompareValueColumn
      column={column}
      isActive={isActive}
      studio={studio}
      compareToBaseline={compareToBaseline}
      baselineMetrics={baselineMetrics}
      rowLabels={rowLabels}
      onComparedMetrics={onComparedMetrics}
    >
      {children}
    </PpaFetchedCompareValueColumn>
  );
}
