'use client';

import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button/Button';
import { PpaCompareGrid } from '@/components/configurator/ppa/comparison/grids/PpaCompareGrid';
import type { PpaStudioConfigPayload } from '@/components/configurator/ppa/comparison/grids/PpaCompareValueColumn';
import {
  expandCompareColumns,
  type CompareSelectedConfig,
} from '@/utils/configurator/ppa/compareColumns';
import type { UsePpaColumnResult } from '@/hooks/configurator/usePpaColumn';

type PpaCompareStatusPanelProps = {
  analytics: UsePpaColumnResult;
  comparedConfigs: CompareSelectedConfig[];
  baseConfigId: string;
  studio: PpaStudioConfigPayload;
  isActive: boolean;
  compareToBaseline: boolean;
  showDifferences: boolean;
};

function RetryBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
      role="alert"
    >
      <p>{message}</p>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function PpaCompareStatusPanel({
  analytics,
  comparedConfigs,
  baseConfigId,
  studio,
  isActive,
  compareToBaseline,
  showDifferences,
}: PpaCompareStatusPanelProps) {
  const {
    status,
    displayedMetrics,
    showNoPpaData,
    metricsError,
    refetchMetrics,
    authorizePpa,
    hierarchyError,
    retryHierarchy,
    nodesError,
    retryNodes,
  } = analytics;

  if (status === 'needs_auth') {
    return (
      <div
        className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-muted/50 px-6 py-16 text-center"
        role="status"
      >
        <p className="text-sm font-medium text-foreground">Connect to PPA analytics</p>
        <p className="max-w-md text-sm text-muted-foreground">
          PPA data comes from the PPA API service, which needs a one-time approval. Allow popups if needed, then try again.
        </p>
        <Button type="button" size="sm" onClick={authorizePpa}>
          Connect to PPA
        </Button>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        role="alert"
      >
        <AlertTriangle
          className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
          aria-hidden
        />
        <div className="space-y-2">
          <p className="font-semibold">Could not load PPA data</p>
          <p>{metricsError}</p>
          <Button type="button" variant="secondary" size="sm" onClick={refetchMetrics}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (showNoPpaData || displayedMetrics) {
    const columns = expandCompareColumns(comparedConfigs, baseConfigId);

    return (
      <div className="flex flex-col gap-2">
        {hierarchyError ? <RetryBanner message={hierarchyError} onRetry={retryHierarchy} /> : null}
        {nodesError ? <RetryBanner message={nodesError} onRetry={retryNodes} /> : null}
        <PpaCompareGrid
          columns={columns}
          baseAnalytics={analytics}
          studio={studio}
          isActive={isActive}
          compareToBaseline={compareToBaseline}
          showDifferences={showDifferences}
        />
      </div>
    );
  }

  return null;
}
