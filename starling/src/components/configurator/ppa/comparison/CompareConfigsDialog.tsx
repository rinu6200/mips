'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge/Badge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { Tabs } from '@/components/ui';
import { cn } from '@/lib/utils';
import { ConfigCard } from '@/components/configurator/ppa/comparison/ConfigCard';
import { PpaCompareSelectionSummary } from '@/components/configurator/ppa/comparison/PpaCompareSelectionSummary';
import {
  COMPARE_MAX_QUANTITY,
  type CompareSelectedConfig,
  type PpaCompareSource,
} from '@/utils/configurator/ppa/compareColumns';
import {
  ConfiguratorCompareConfigsSkeleton,
  ConfiguratorCompareConfigsToolbarSkeleton,
} from '@/components/configurator/ConfiguratorSkeleton';
import { fetchConfiguratorConfigurations, fetchIpAccess } from '@/utils/configurator/api';
import { allAllowedIpTypes } from '@/utils/configurator/logoAccess';
import { mapConfigurationReadToMyConfigRow } from '@/utils/configurator/myConfigsMapping';
import { mapIpFamilyConfigToMyConfigRow } from '@/utils/configurator/ppa/mapLibraryConfig';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import { getIpSocBadgeFromIpId } from '@/utils/configurator/ipSocLookup';
import { usePpaApi } from '@/hooks/configurator/usePpaApi';
import { IpdbAuthorizationRequiredError } from '@/utils/configurator/ppa/acquireIpdbToken';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';
import type { ConfiguratorIpBadgeVariant } from '@/types/configurator/configuratorIpSoc';

const SOURCE_TABS = ['My Configs', 'PPA Library'] as const;
type SourceTab = (typeof SOURCE_TABS)[number];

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
    saved.toLowerCase().includes(q)
  );
}

type CompareConfigsDialogProps = {
  open: boolean;
  onClose: () => void;
  initialSelection?: CompareSelectedConfig[];
  onCompare?: (selected: CompareSelectedConfig[]) => void;
  baseConfigId: string;
};

export function CompareConfigsDialog({
  open,
  onClose,
  initialSelection = [],
  onCompare,
  baseConfigId,
}: CompareConfigsDialogProps) {
  const ipdbApi = usePpaApi();
  const ipdbApiRef = useRef(ipdbApi);
  ipdbApiRef.current = ipdbApi;

  const [activeTab, setActiveTab] = useState<SourceTab>('My Configs');
  const [configs, setConfigs] = useState<MyConfigRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [libraryConfigs, setLibraryConfigs] = useState<MyConfigRow[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryNeedsAuth, setLibraryNeedsAuth] = useState(false);
  const [libraryFetchKey, setLibraryFetchKey] = useState(0);
  const libraryLoadedRef = useRef(false);
  const [selection, setSelection] = useState<Record<string, CompareSelectedConfig>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [ipFilter, setIpFilter] = useState<'all' | string>('all');
  const initialSelectionRef = useRef(initialSelection);
  initialSelectionRef.current = initialSelection;

  useEffect(() => {
    if (!open) {
      setActiveTab('My Configs');
      setSelection({});
      setSearchQuery('');
      setIpFilter('all');
      setLoadError(null);
      setLibraryConfigs([]);
      setLibraryError(null);
      setLibraryNeedsAuth(false);
      setLibraryLoading(false);
      setLibraryFetchKey(0);
      libraryLoadedRef.current = false;
      return;
    }

    setSelection(() => {
      const next = Object.fromEntries(initialSelectionRef.current.map((item) => [item.id, item]));
      const base = next[baseConfigId];
      if (base) {
        next[baseConfigId] = { ...base, quantity: Math.max(1, base.quantity) };
      }
      return next;
    });

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    void (async () => {
      try {
        const rows = await fetchConfiguratorConfigurations();
        if (cancelled) return;
        const mapped = rows.map((row) =>
          mapConfigurationReadToMyConfigRow(row, row.projectNameSnapshot ?? row.projectId)
        );
        setConfigs(mapped);
        const baseRow = mapped.find((row) => row.id === baseConfigId);
        if (baseRow) {
          setSelection((prev) => ({
            ...prev,
            [baseConfigId]: {
              id: baseConfigId,
              name: baseRow.configName,
              quantity: Math.max(1, prev[baseConfigId]?.quantity ?? 1),
              subtitle: baseRow.ipDisplayName,
              source: 'studio',
            },
          }));
        }
      } catch (err: unknown) {
        if (cancelled) return;
        setConfigs([]);
        setLoadError(err instanceof Error ? err.message : 'Failed to load configs');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, baseConfigId]);

  useEffect(() => {
    if (!open || activeTab !== 'PPA Library' || libraryLoadedRef.current) return;

    let cancelled = false;
    setLibraryLoading(true);
    setLibraryError(null);
    setLibraryNeedsAuth(false);

    void (async () => {
      try {
        const access = await fetchIpAccess();
        const ips = allAllowedIpTypes(access)
          .map((entry) => entry.ipId.trim())
          .filter(Boolean);
        const results = await Promise.allSettled(
          ips.map(async (ip) => {
            const family = await ipdbApiRef.current.getPpaConfigsByIp(ip);
            return family.map((config) => mapIpFamilyConfigToMyConfigRow(config, ip));
          })
        );

        if (cancelled) return;

        const rows: MyConfigRow[] = [];
        const seen = new Set<string>();
        let authRequired = false;
        let rejectedCount = 0;
        for (const result of results) {
          if (result.status === 'fulfilled') {
            for (const row of result.value) {
              if (seen.has(row.id)) continue;
              seen.add(row.id);
              rows.push(row);
            }
            continue;
          }
          rejectedCount += 1;
          if (result.reason instanceof IpdbAuthorizationRequiredError) {
            authRequired = true;
          }
        }

        if (authRequired && rows.length === 0) {
          setLibraryNeedsAuth(true);
          setLibraryConfigs([]);
          return;
        }

        if (rejectedCount === results.length && results.length > 0 && rows.length === 0) {
          const first = results.find((result) => result.status === 'rejected');
          const message =
            first && first.status === 'rejected' && first.reason instanceof Error
              ? first.reason.message
              : 'Failed to load PPA library configs';
          setLibraryError(message);
          setLibraryConfigs([]);
          return;
        }

        libraryLoadedRef.current = true;
        setLibraryConfigs(rows);
      } catch (err: unknown) {
        if (cancelled) return;
        if (err instanceof IpdbAuthorizationRequiredError) {
          setLibraryNeedsAuth(true);
          setLibraryConfigs([]);
          return;
        }
        setLibraryConfigs([]);
        setLibraryError(err instanceof Error ? err.message : 'Failed to load PPA library configs');
      } finally {
        if (!cancelled) setLibraryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, activeTab, libraryFetchKey]);

  const isLibraryTab = activeTab === 'PPA Library';
  const activeConfigs = isLibraryTab ? libraryConfigs : configs;
  const listLoading = isLibraryTab ? libraryLoading : loading;
  const listError = isLibraryTab ? libraryError : loadError;

  const selectedList = useMemo(() => {
    const values = Object.values(selection);
    return values.sort((a, b) => {
      if (a.id === baseConfigId) return -1;
      if (b.id === baseConfigId) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [selection, baseConfigId]);

  const ipFilterOptions = useMemo(() => {
    const byKey = new Map<string, IpFilterOption>();
    for (const config of activeConfigs) {
      const value = ipFilterKey(config);
      if (!value || byKey.has(value)) continue;
      const badge = ipBadgeForConfig(config);
      byKey.set(value, { value, label: badge.label, variant: badge.variant });
    }
    return Array.from(byKey.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    );
  }, [activeConfigs]);

  const filteredConfigs = useMemo(() => {
    const matches = activeConfigs.filter((config) => {
      if (ipFilter !== 'all' && ipFilterKey(config) !== ipFilter) return false;
      return configMatchesQuery(config, searchQuery);
    });
    if (isLibraryTab) return matches;
    const base = activeConfigs.find((config) => config.id === baseConfigId);
    if (!base) return matches;
    return [base, ...matches.filter((config) => config.id !== baseConfigId)];
  }, [activeConfigs, ipFilter, searchQuery, baseConfigId, isLibraryTab]);

  const hasListFilters = Boolean(searchQuery.trim()) || ipFilter !== 'all';
  const showListToolbar =
    !listLoading &&
    !listError &&
    !(isLibraryTab && libraryNeedsAuth) &&
    activeConfigs.length > 0;

  const clearListFilters = () => {
    setSearchQuery('');
    setIpFilter('all');
  };

  const setQuantity = useCallback(
    (
      id: string,
      name: string,
      quantity: number,
      extras?: { subtitle?: string; source?: PpaCompareSource }
    ) => {
      setSelection((prev) => {
        const minQuantity = id === baseConfigId ? 1 : 0;
        if (quantity < minQuantity) {
          if (minQuantity > 0) {
            const previous = prev[id];
            return {
              ...prev,
              [id]: {
                id,
                name: previous?.name ?? name,
                quantity: minQuantity,
                subtitle: extras?.subtitle ?? previous?.subtitle ?? '',
                source: extras?.source ?? previous?.source ?? 'studio',
              },
            };
          }
          if (!(id in prev)) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        }
        const nextQuantity = Math.min(quantity, COMPARE_MAX_QUANTITY);
        const previous = prev[id];
        return {
          ...prev,
          [id]: {
            id,
            name,
            quantity: nextQuantity,
            subtitle: extras?.subtitle ?? previous?.subtitle ?? '',
            source: extras?.source ?? previous?.source ?? 'studio',
          },
        };
      });
    },
    [baseConfigId]
  );

  const handleCompare = () => {
    onCompare?.(selectedList);
    onClose();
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
            <DialogTitle className="pr-10 text-xl font-bold leading-7 text-foreground">
              Select Configs to Compare
            </DialogTitle>
            <div className="mt-4">
              <Tabs
                tabs={[...SOURCE_TABS]}
                activeTab={activeTab}
                onTabChange={(tab) => {
                  const next = tab as SourceTab;
                  setActiveTab(next);
                  setIpFilter('all');
                  if (next === 'PPA Library' && !libraryLoadedRef.current) {
                    setLibraryLoading(true);
                  }
                }}
                variant="underline"
                containerClassName="!mt-0 !mb-0"
              />
            </div>
          </div>

          {listLoading ? (
            <ConfiguratorCompareConfigsToolbarSkeleton />
          ) : showListToolbar ? (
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
                    className={cn(
                      'whitespace-nowrap',
                      ipFilter === 'all' && 'ring-2 ring-neutral-500'
                    )}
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
            {isLibraryTab && libraryNeedsAuth ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
                <p className="text-sm font-medium text-foreground">Connect to PPA analytics</p>
                <p className="max-w-md text-sm text-muted-foreground">
                  PPA library configs come from the PPA API service, which needs a one-time approval. Allow
                  popups if needed, then try again.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    void ipdbApi
                      .authorize()
                      .then(() => {
                        libraryLoadedRef.current = false;
                        setLibraryNeedsAuth(false);
                        setLibraryError(null);
                        setLibraryFetchKey((key) => key + 1);
                      })
                      .catch((error: unknown) => {
                        setLibraryError(
                          error instanceof Error ? error.message : 'PPA authorization failed'
                        );
                      });
                  }}
                >
                  Connect to PPA
                </Button>
              </div>
            ) : listLoading ? (
              <ConfiguratorCompareConfigsSkeleton />
            ) : listError ? (
              <p className="px-3 py-6 text-center text-sm font-medium text-destructive">{listError}</p>
            ) : activeConfigs.length === 0 ? (
              <p className="px-3 py-10 text-center text-sm text-muted-foreground">
                {isLibraryTab ? 'No PPA library configs are available.' : 'No configs are available.'}
              </p>
            ) : filteredConfigs.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-3 py-10 text-center">
                <p className="text-sm text-muted-foreground">No configs match your search.</p>
                <Button type="button" variant="ghost" size="sm" onClick={clearListFilters}>
                  Clear filters
                </Button>
              </div>
            ) : (
              <ul className="grid grid-cols-2 gap-2" role="list">
                {filteredConfigs.map((config) => (
                  <li key={config.id} className="min-w-0">
                    <ConfigCard
                      config={config}
                      quantity={selection[config.id]?.quantity ?? 0}
                      isBase={!isLibraryTab && config.id === baseConfigId}
                      onQuantityChange={(quantity) =>
                        setQuantity(config.id, config.configName, quantity, {
                          subtitle: config.ipDisplayName,
                          source: isLibraryTab ? 'library' : 'studio',
                        })
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-3 border-t border-border px-6 py-4">
            <PpaCompareSelectionSummary
              key={open ? 'open' : 'closed'}
              selected={selectedList}
              baseConfigId={baseConfigId}
              onQuantityChange={(id, quantity) => {
                const current = selection[id];
                if (!current) return;
                setQuantity(id, current.name, quantity);
              }}
              onRemove={(id) => {
                const current = selection[id];
                if (!current) return;
                setQuantity(id, current.name, 0);
              }}
            />
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={selectedList.length === 0}
                onClick={handleCompare}
              >
                Compare configs
              </Button>
            </div>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
