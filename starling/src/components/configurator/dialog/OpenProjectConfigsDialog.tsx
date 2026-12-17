'use client';

import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Select } from '@/components/ui/Select/Select';
import { Tabs } from '@/components/ui';
import { cn } from '@/lib/utils';
import { ConfigCard } from '@/components/configurator/ConfigCard';
import { ConfiguratorCompareConfigsSkeleton } from '@/components/configurator/ConfiguratorSkeleton';
import { fetchConfiguratorConfigurations, fetchConfiguratorProjectDetail, fetchIpAccess } from '@/utils/configurator/api';
import { listLogos } from '@/utils/configurator/logoAccess';
import { mapConfigurationReadToMyConfigRow } from '@/utils/configurator/myConfigsMapping';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import { getIpSocBadgeFromIpId } from '@/utils/configurator/ipSocLookup';
import { configuratorProjectConfigUrl } from '@/utils/configurator/urls';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';
import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';

const ALL_LOGOS = '';
const ALL_CONFIGS_TAB = 'all';

type IpFilterOption = {
  value: string;
  label: string;
  variant: ConfiguratorIpBadgeVariant;
};

function ipFilterKey(config: MyConfigRow): string {
  return config.ipId?.trim() || config.ipDisplayName;
}

function ipBadgeForConfig(config: MyConfigRow): { label: string; variant: ConfiguratorIpBadgeVariant } {
  const ipId = config.ipId?.trim() ?? '';
  if (ipId) return getIpSocBadgeFromIpId(ipId);
  return { label: config.ipDisplayName || '—', variant: 'neutral' };
}

function filterChipButtonClass(): string {
  return 'inline-flex rounded-full p-0 leading-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary';
}

function configMatchesQuery(config: MyConfigRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const saved =
    config.lastSaved && !Number.isNaN(new Date(config.lastSaved).getTime())
      ? formatConfiguratorShortDate(config.lastSaved)
      : '';
  return (
    config.configName.toLowerCase().includes(q) ||
    config.ipDisplayName.toLowerCase().includes(q) ||
    (config.ipId?.toLowerCase().includes(q) ?? false) ||
    config.author.toLowerCase().includes(q) ||
    config.project.toLowerCase().includes(q) ||
    (config.logoId?.toLowerCase().includes(q) ?? false) ||
    saved.toLowerCase().includes(q)
  );
}

export type OpenProjectConfigsDialogProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  currentConfigId: string | null;
  /** Logo of the configuration already open. The dropdown starts here. */
  currentLogoId?: string | null;
};

export function OpenProjectConfigsDialog({
  open,
  onClose,
  projectId,
  projectName,
  currentConfigId,
  currentLogoId,
}: OpenProjectConfigsDialogProps) {
  const [configs, setConfigs] = useState<MyConfigRow[]>([]);
  const [logoChoices, setLogoChoices] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedLogoId, setSelectedLogoId] = useState(ALL_LOGOS);
  const [sourceLogoId, setSourceLogoId] = useState('');
  const [projectTab, setProjectTab] = useState(projectId);
  const [searchQuery, setSearchQuery] = useState('');
  const [ipFilter, setIpFilter] = useState<'all' | string>('all');

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    const startingLogo = currentLogoId?.trim() ?? '';
    setLoading(true);
    setLoadError(null);
    setSearchQuery('');
    setIpFilter('all');
    setProjectTab(projectId);
    setSelectedLogoId(startingLogo);
    setSourceLogoId(startingLogo);
    setConfigs([]);

    void (async () => {
      try {
        const [rows, access] = await Promise.all([
          fetchConfiguratorConfigurations(),
          fetchIpAccess(),
        ]);
        if (cancelled) return;

        const mapped = rows.map((row) =>
          mapConfigurationReadToMyConfigRow(row, row.projectNameSnapshot?.trim() || 'Project')
        );
        mapped.sort((a, b) => new Date(b.lastSaved).getTime() - new Date(a.lastSaved).getTime());
        setConfigs(mapped);
        setLogoChoices(
          listLogos(access).map((logo) => ({ value: logo.logoId, label: logo.logoName }))
        );

        const fromRow = currentConfigId
          ? mapped.find((row) => row.id === currentConfigId)?.logoId?.trim() ?? ''
          : '';
        let logo = startingLogo || fromRow;
        if (!logo) {
          try {
            const detail = await fetchConfiguratorProjectDetail(projectId);
            logo = detail.project.logoId?.trim() ?? '';
          } catch {
            logo = '';
          }
        }
        if (!cancelled && logo) {
          setSelectedLogoId(logo);
          setSourceLogoId(logo);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setConfigs([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load configurations');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, projectId, currentConfigId, currentLogoId]);

  const logoOptions = useMemo(() => {
    const options = [{ value: ALL_LOGOS, label: 'All customers' }, ...logoChoices];
    if (selectedLogoId && !options.some((option) => option.value === selectedLogoId)) {
      options.splice(1, 0, { value: selectedLogoId, label: selectedLogoId });
    }
    return options;
  }, [logoChoices, selectedLogoId]);

  const currentProjectLabel = useMemo(() => {
    return configs.find((row) => row.projectId === projectId)?.project || projectName || 'Project';
  }, [configs, projectId, projectName]);

  const projectTabs = useMemo(() => {
    const inLogo = selectedLogoId
      ? configs.filter((row) => row.logoId === selectedLogoId)
      : configs;
    const names = new Map<string, string>();
    for (const row of inLogo) {
      if (!names.has(row.projectId)) names.set(row.projectId, row.project?.trim() || 'Project');
    }
    const showCurrent = !selectedLogoId || !sourceLogoId || selectedLogoId === sourceLogoId;
    if (showCurrent && projectId && !names.has(projectId)) {
      names.set(projectId, currentProjectLabel);
    }

    const others = [...names.entries()]
      .filter(([id]) => id !== projectId)
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));

    const selectedLogoName = selectedLogoId
      ? logoChoices.find((option) => option.value === selectedLogoId)?.label || selectedLogoId
      : '';
    const tabs = [
      {
        id: ALL_CONFIGS_TAB,
        label: selectedLogoName ? `All ${selectedLogoName} Configs` : 'All Configs',
      },
    ];
    if (showCurrent && projectId && names.has(projectId)) {
      tabs.push({ id: projectId, label: names.get(projectId) ?? currentProjectLabel });
    }
    for (const [id, label] of others) tabs.push({ id, label });
    return tabs;
  }, [configs, logoChoices, selectedLogoId, sourceLogoId, projectId, currentProjectLabel]);

  useEffect(() => {
    if (projectTab !== ALL_CONFIGS_TAB && !projectTabs.some((tab) => tab.id === projectTab)) {
      setProjectTab(ALL_CONFIGS_TAB);
    }
  }, [projectTabs, projectTab]);

  const tabConfigs = useMemo(() => {
    return configs.filter((row) => {
      if (selectedLogoId && row.logoId !== selectedLogoId) return false;
      if (projectTab !== ALL_CONFIGS_TAB && row.projectId !== projectTab) return false;
      return true;
    });
  }, [configs, selectedLogoId, projectTab]);

  const ipFilterOptions = useMemo(() => {
    const byKey = new Map<string, IpFilterOption>();
    for (const config of tabConfigs) {
      const value = ipFilterKey(config);
      if (!value || byKey.has(value)) continue;
      const badge = ipBadgeForConfig(config);
      byKey.set(value, { value, label: badge.label, variant: badge.variant });
    }
    return [...byKey.values()].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    );
  }, [tabConfigs]);

  useEffect(() => {
    if (ipFilter !== 'all' && !ipFilterOptions.some((option) => option.value === ipFilter)) {
      setIpFilter('all');
    }
  }, [ipFilter, ipFilterOptions]);

  const filteredConfigs = useMemo(() => {
    return tabConfigs.filter((config) => {
      if (ipFilter !== 'all' && ipFilterKey(config) !== ipFilter) return false;
      return configMatchesQuery(config, searchQuery);
    });
  }, [tabConfigs, ipFilter, searchQuery]);

  const hasListFilters = Boolean(searchQuery.trim()) || ipFilter !== 'all';
  const showListToolbar = !loading && !loadError && configs.length > 0;

  const clearListFilters = () => {
    setSearchQuery('');
    setIpFilter('all');
  };

  return (
    <Dialog open={open} onClose={onClose} className="relative z-[100]">
      <DialogBackdrop className="fixed inset-0 bg-black/40 transition-opacity" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="relative flex h-[min(800px,90vh)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-neutral-10 shadow-xl dark:bg-background">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 z-10 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200"
            aria-label="Close"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>

          <div className="shrink-0 px-6 pt-6">
            <div className="flex items-center justify-between gap-4 pr-10">
              <DialogTitle className="text-xl font-bold leading-7 text-foreground">
                Open Another Configuration
              </DialogTitle>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-sm font-medium text-neutral-500">Customer</span>
                <Select
                  options={logoOptions}
                  value={selectedLogoId}
                  onValueChange={setSelectedLogoId}
                  clearable={false}
                  searchable={logoOptions.length > 8}
                  disabled={loading}
                  additionalClassName="inline-block w-56"
                  aria-label="Customer"
                />
              </div>
            </div>
            <div className="mt-4">
              <Tabs
                tabs={projectTabs}
                activeTab={projectTab}
                onTabChange={setProjectTab}
                variant="underline"
                containerClassName="!mt-0 !mb-0"
              />
            </div>
          </div>

          {showListToolbar ? (
            <div className="shrink-0 space-y-3 border-b border-border px-6 pb-3 pt-3">
              <Input
                icon={Search}
                size="sm"
                type="search"
                placeholder="Search configs"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                containerClassName="w-full"
                aria-label="Search configs"
              />
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by IP type">
                <button
                  type="button"
                  onClick={() => setIpFilter('all')}
                  className={filterChipButtonClass()}
                  aria-pressed={ipFilter === 'all'}
                >
                  <Badge
                    variant="neutral"
                    size="sm"
                    className={cn('whitespace-nowrap', ipFilter === 'all' && 'ring-2 ring-neutral-500')}
                  >
                    All
                  </Badge>
                </button>
                {ipFilterOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setIpFilter(option.value)}
                    className={filterChipButtonClass()}
                    aria-pressed={ipFilter === option.value}
                  >
                    <Badge
                      variant={option.variant}
                      size="sm"
                      className={cn(
                        'whitespace-nowrap',
                        ipFilter === option.value && 'ring-2 ring-neutral-500'
                      )}
                    >
                      {option.label}
                    </Badge>
                  </button>
                ))}
                {hasListFilters ? (
                  <button
                    type="button"
                    onClick={clearListFilters}
                    className="ml-auto text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {loading ? (
              <ConfiguratorCompareConfigsSkeleton />
            ) : loadError ? (
              <p className="px-3 py-6 text-center text-sm font-medium text-destructive">{loadError}</p>
            ) : configs.length === 0 ? (
              <p className="px-3 py-10 text-center text-sm text-muted-foreground">No configs are available.</p>
            ) : filteredConfigs.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-3 py-10 text-center">
                <p className="text-sm text-muted-foreground">
                  {hasListFilters ? 'No configs match your search.' : 'No saved configurations in this project.'}
                </p>
                {hasListFilters ? (
                  <Button type="button" variant="ghost" size="sm" onClick={clearListFilters}>
                    Clear filters
                  </Button>
                ) : null}
              </div>
            ) : (
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="list">
                {filteredConfigs.map((config) => {
                  const selected = currentConfigId !== null && config.id === currentConfigId;
                  return (
                    <li key={config.id} className="min-w-0">
                      <ConfigCard
                        config={config}
                        selected={selected}
                        href={selected ? undefined : configuratorProjectConfigUrl(config.projectId, config.id)}
                        onNavigate={onClose}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
