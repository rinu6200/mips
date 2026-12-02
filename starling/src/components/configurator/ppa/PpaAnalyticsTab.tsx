'use client';

import { useEffect, useMemo, useState } from 'react';
import { GitCompare } from 'lucide-react';
import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import { Button } from '@/components/ui/Button/Button';
import { Tabs } from '@/components/ui';
import { Checkbox } from '@/components/ui/Checkbox/Checkbox';
import { DesignParametersGrid } from '@/components/configurator/ppa/comparison/grids/DesignParametersGrid';
import { CompareConfigsDialog } from '@/components/configurator/ppa/comparison/CompareConfigsDialog';
import { PpaCompareSelectionSummary } from '@/components/configurator/ppa/comparison/PpaCompareSelectionSummary';
import { PpaMissingProvider, usePpaMissingIds } from '@/components/configurator/ppa/comparison/PpaMissingContext';
import type { CompareSelectedConfig } from '@/utils/configurator/ppa/compareColumns';
import { PpaAnalyticsTabLoadingState } from '@/components/configurator/ppa/PpaAnalyticsTabLoadingState';
import { PpaCompareStatusPanel } from '@/components/configurator/ppa/comparison/PpaCompareStatusPanel';
import { usePpaColumn } from '@/hooks/configurator/usePpaColumn';
import { getIpSocDisplayNameFromIpId } from '@/utils/configurator/ipSocLookup';
import { PPA_QUERY_NOT_FOUND_MESSAGE } from '@/utils/configurator/ppa/api';

const PPA_SUBTABS = ['Analytics', 'Design Parameters'] as const;
type PpaSubTab = (typeof PPA_SUBTABS)[number];

type PpaAnalyticsTabProps = {
  ipId: string;
  studioConfigId: string;
  isActive: boolean;
  configData?: Record<string, unknown> | null;
  configUpdatedAt?: string | null;
  configStatus?: string | null;
};

export function PpaAnalyticsTab({
  ipId,
  studioConfigId,
  isActive,
  configData,
  configUpdatedAt,
  configStatus,
}: PpaAnalyticsTabProps) {
  const analytics = usePpaColumn({
    ipId,
    studioConfigId,
    isActive,
    configData,
    configUpdatedAt,
    configStatus,
  });
  const { configName } = analytics;

  const [compareOpen, setCompareOpen] = useState(false);
  const [comparedConfigs, setComparedConfigs] = useState<CompareSelectedConfig[]>([]);
  const [activeSubTab, setActiveSubTab] = useState<PpaSubTab>('Analytics');
  const [compareToBaseline, setCompareToBaseline] = useState(true);
  const [showDifferences, setShowDifferences] = useState(false);

  useEffect(() => {
    const subtitle = ipId.trim() ? getIpSocDisplayNameFromIpId(ipId) : '';
    setComparedConfigs((current) => {
      const others = current.filter((item) => item.id !== studioConfigId);
      const previous = current.find((item) => item.id === studioConfigId);
      return [
        {
          id: studioConfigId,
          name: configName,
          quantity: Math.max(1, previous?.quantity ?? 1),
          subtitle: previous?.subtitle || subtitle,
          source: 'studio',
        },
        ...others,
      ];
    });
  }, [studioConfigId, configName, ipId]);

  const selectedIds = useMemo(
    () => comparedConfigs.map((item) => item.id),
    [comparedConfigs]
  );

  if (!isActive) return null;

  const noPpa = analytics.status === 'not_found';
  const isLoading = analytics.status === 'loading';

  return (
    <PpaMissingProvider selectedIds={selectedIds}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-foreground">PPA Analytics</h2>
            <p className="text-sm text-muted-foreground">
              Analyze performance, power, and area metrics for the current IP configuration.
            </p>
          </div>
          {!noPpa &&
            (isLoading ? (
              <ConfiguratorSkeletonBar className="h-9 w-36 shrink-0" />
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={GitCompare}
                className="shrink-0"
                onClick={() => setCompareOpen(true)}
              >
                Compare configs
              </Button>
            ))}
        </div>

        {noPpa ? (
          <PpaNotFoundState />
        ) : isLoading ? (
          <PpaAnalyticsTabLoadingState />
        ) : (
          <>
            <CompareConfigsDialog
              open={compareOpen}
              onClose={() => setCompareOpen(false)}
              initialSelection={comparedConfigs}
              onCompare={setComparedConfigs}
              baseConfigId={studioConfigId}
            />

            <PageCompareSelectionSummary
              selected={comparedConfigs}
              baseConfigId={studioConfigId}
              onRemove={(id) => {
                if (id === studioConfigId) return;
                setComparedConfigs((current) => current.filter((item) => item.id !== id));
              }}
              onQuantityChange={(id, quantity) => {
                const minQuantity = id === studioConfigId ? 1 : 0;
                if (quantity < minQuantity) {
                  if (minQuantity > 0) return;
                  setComparedConfigs((current) => current.filter((item) => item.id !== id));
                  return;
                }
                setComparedConfigs((current) =>
                  current.map((item) => (item.id === id ? { ...item, quantity } : item))
                );
              }}
            />

            <div>
              <div className="flex items-end justify-between gap-4 border-b border-border">
                <Tabs
                  tabs={[...PPA_SUBTABS]}
                  activeTab={activeSubTab}
                  onTabChange={(tab) => setActiveSubTab(tab as PpaSubTab)}
                  variant="underline"
                  containerClassName="!mt-0 !mb-0 !border-b-0 min-w-0 flex-1"
                />
                <div className="flex shrink-0 flex-wrap items-end justify-end gap-4 pb-3">
                  <Checkbox
                    id="show-all-baseline-differences"
                    label="Show All Baseline Differences"
                    checked={compareToBaseline}
                    onChange={setCompareToBaseline}
                  />
                  <Checkbox
                    id="show-differing-rows-only"
                    label="Show Differing Rows Only"
                    checked={showDifferences}
                    onChange={setShowDifferences}
                  />
                </div>
              </div>
              <div className="mt-6">
                {activeSubTab === 'Analytics' ? (
                  <PpaCompareStatusPanel
                    analytics={analytics}
                    comparedConfigs={comparedConfigs}
                    baseConfigId={studioConfigId}
                    studio={{
                      ipId,
                      configurationId: studioConfigId,
                      configData,
                      configUpdatedAt,
                      configStatus,
                    }}
                    isActive={isActive}
                    compareToBaseline={compareToBaseline}
                    showDifferences={showDifferences}
                  />
                ) : (
                  <DesignParametersGrid
                    comparedConfigs={comparedConfigs}
                    baseConfigId={studioConfigId}
                    studio={{
                      ipId,
                      configurationId: studioConfigId,
                      configData,
                      configUpdatedAt,
                      configStatus,
                    }}
                    isActive={isActive}
                    compareToBaseline={compareToBaseline}
                    showDifferences={showDifferences}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </PpaMissingProvider>
  );
}

function PpaNotFoundState() {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted/50 px-6 py-16 text-center"
      role="status"
    >
      <p className="text-sm font-medium text-foreground">{PPA_QUERY_NOT_FOUND_MESSAGE}</p>
    </div>
  );
}

function PageCompareSelectionSummary({
  selected,
  baseConfigId,
  onRemove,
  onQuantityChange,
}: {
  selected: CompareSelectedConfig[];
  baseConfigId: string;
  onRemove: (id: string) => void;
  onQuantityChange: (id: string, quantity: number) => void;
}) {
  const missingPpaIds = usePpaMissingIds();
  return (
    <PpaCompareSelectionSummary
      selected={selected}
      baseConfigId={baseConfigId}
      missingPpaIds={missingPpaIds}
      onRemove={onRemove}
      onQuantityChange={onQuantityChange}
    />
  );
}
