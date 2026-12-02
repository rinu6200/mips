'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from '@headlessui/react';
import { X } from 'lucide-react';
import { fetchConfiguratorProjectDetail } from '@/utils/configurator/api';
import { configuratorProjectConfigUrl } from '@/utils/configurator/urls';
import { formatConfiguratorShortDate } from '@/utils/configurator/format';
import { configurationStatusToMyConfigStatus } from '@/utils/configurator/myConfigsMapping';
import type { MyConfigStatus } from '@/types/configurator/configStudio/myConfigsTypes';
import { Tooltip } from '@/components/ui';
import { ConfiguratorDialogListSkeleton } from '@/components/configurator/ConfiguratorSkeleton';

const rowHighlightClass =
  'rounded-lg bg-brand-primary/10 ring-2 ring-brand-primary/35 shadow-sm';

export type ProjectConfigListEntry = {
  configId: string;
  name: string;
  /** IP/SoC label (same mapping as My Configs table). */
  ipDisplay: string;
  authorDisplayName: string;
  /** API `status` (raw). */
  statusRaw: string;
  statusLabel: MyConfigStatus;
  lastSavedAt: string;
};

function statusDotClass(label: MyConfigStatus): string {
  switch (label) {
    case 'Draft':
      return 'bg-neutral-500';
    case 'Requested':
      return 'bg-sky-500';
    case 'Complete':
      return 'bg-emerald-500';
    case 'N/A':
    default:
      return 'bg-neutral-400';
  }
}

function statusTooltipContent(statusLabel: MyConfigStatus, statusRaw: string): string {
  const raw = statusRaw.trim();
  if (!raw) return statusLabel;
  if (raw.toLowerCase() === statusLabel.toLowerCase()) return statusLabel;
  return `${statusLabel} (${raw})`;
}

export type OpenProjectConfigsDialogProps = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** Project display name (dialog title) */
  projectName: string;
  /** Display label for the in-progress draft row on `/new` (optional). */
  draftIpDisplay?: string | null;
  /** True on `/project/.../new` — shows the in-progress draft as current */
  isNewConfigRoute: boolean;
  /** Persisted config UUID when on saved route */
  currentConfigId: string | null;
  /** Header title — used for the draft row label on new route */
  currentTitle: string;
};

type ConfigRowLayoutProps = {
  name: string;
  ipDisplay: string;
  authorDisplay: string;
  lastSavedAt: string | null;
  statusLabel: MyConfigStatus;
  statusRaw: string;
  isCurrent: boolean;
  href?: string;
  onNavigate?: () => void;
};

function ConfigRowLayout({
  name,
  ipDisplay,
  authorDisplay,
  lastSavedAt,
  statusLabel,
  statusRaw,
  isCurrent,
  href,
  onNavigate,
}: ConfigRowLayoutProps) {
  const dotClass = statusDotClass(statusLabel);
  const savedLine =
    lastSavedAt && !Number.isNaN(new Date(lastSavedAt).getTime())
      ? `Last saved ${formatConfiguratorShortDate(lastSavedAt)}`
      : 'Not saved yet';

  const body = (
    <div className="flex gap-3 px-3 py-2.5 text-left">
      <Tooltip
        content={statusTooltipContent(statusLabel, statusRaw)}
        position="top"
        wrapperClassName="inline-flex shrink-0 self-start pt-1"
      >
        <span
          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
          aria-label={`Status: ${statusTooltipContent(statusLabel, statusRaw)}`}
        />
      </Tooltip>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">{name}</span>
          {isCurrent ? (
            <span className="shrink-0 rounded-md bg-brand-primary/15 px-2 py-0.5 text-xs font-semibold text-brand-primary">
              Current
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs font-medium text-muted-foreground">
          <span className="text-foreground">{ipDisplay}</span>
          <span className="mx-1.5 text-border" aria-hidden>
            ·
          </span>
          <span className="text-foreground">{authorDisplay}</span>
          <span className="mx-1.5 text-border" aria-hidden>
            ·
          </span>
          <span>{savedLine}</span>
        </p>
      </div>
    </div>
  );

  const shellClass = [
    'block w-full rounded-lg border border-border text-foreground transition-colors',
    isCurrent ? rowHighlightClass : 'hover:bg-neutral-100 dark:hover:bg-neutral-200',
  ].join(' ');

  if (href) {
    return (
      <Link href={href} onClick={onNavigate} className={shellClass} aria-current={isCurrent ? 'true' : undefined}>
        {body}
      </Link>
    );
  }

  return (
    <div className={shellClass} aria-current={isCurrent ? 'true' : undefined}>
      {body}
    </div>
  );
}

export function OpenProjectConfigsDialog({
  open,
  onClose,
  projectId,
  projectName,
  draftIpDisplay = '—',
  isNewConfigRoute,
  currentConfigId,
  currentTitle,
}: OpenProjectConfigsDialogProps) {
  const [entries, setEntries] = useState<ProjectConfigListEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ipFilter, setIpFilter] = useState<'all' | string>('all');

  useEffect(() => {
    if (!open) return;
    setIpFilter('all');
  }, [open, projectId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setEntries([]);

    void (async () => {
      try {
        const data = await fetchConfiguratorProjectDetail(projectId);
        if (cancelled) return;
        const list: ProjectConfigListEntry[] = (data.configurations ?? []).map((c) => ({
          configId: c.configurationId,
          name: c.name,
          ipDisplay: c.ipDisplayName?.trim() || '—',
          authorDisplayName: c.authorDisplayName?.trim() || '—',
          statusRaw: c.status,
          statusLabel: configurationStatusToMyConfigStatus(c.status),
          lastSavedAt: c.updatedAt,
        }));
        list.sort((a, b) => new Date(b.lastSavedAt).getTime() - new Date(a.lastSavedAt).getTime());
        setEntries(list);
      } catch (e: unknown) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? e.message : 'Failed to load configurations');
        setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, projectId]);

  const draftLabel = draftIpDisplay?.trim() || '—';
  const draftAuthorDisplay = '—';

  const currentInList = useMemo(
    () =>
      currentConfigId !== null && entries.some((e) => e.configId === currentConfigId),
    [currentConfigId, entries]
  );

  const ipFilterOptions = useMemo(() => {
    const labels = new Set(entries.map((e) => e.ipDisplay));
    return Array.from(labels).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (ipFilter === 'all') return entries;
    return entries.filter((e) => e.ipDisplay === ipFilter);
  }, [entries, ipFilter]);

  const showPinnedDraftRow = isNewConfigRoute && (ipFilter === 'all' || draftLabel === ipFilter);
  const showPinnedOrphanRow =
    !isNewConfigRoute &&
    Boolean(currentConfigId && !currentInList) &&
    (ipFilter === 'all' || draftLabel === ipFilter);

  return (
    <Dialog open={open} onClose={onClose} className="relative z-[100]">
      <DialogBackdrop className="fixed inset-0 bg-black/40 transition-opacity" />

      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel className="relative flex max-h-[min(560px,85vh)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 z-10 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200"
            aria-label="Close"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>

          <div className="border-b border-border px-6 pb-4 pt-6">
            <DialogTitle className="pr-10 text-xl font-bold leading-7 text-foreground">
              Open Another Configuration
            </DialogTitle>
            <p className="mt-1 text-sm font-medium text-muted-foreground">Configurations in {projectName}</p>

            {!loading && !loadError && entries.length > 0 ? (
              <div className="mt-3" role="group" aria-label="Filter by IP type">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  IP type
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setIpFilter('all')}
                    className={[
                      'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                      ipFilter === 'all'
                        ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                        : 'border-border bg-card text-muted-foreground hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200',
                    ].join(' ')}
                    aria-pressed={ipFilter === 'all'}
                  >
                    All
                  </button>
                  {ipFilterOptions.map((label) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setIpFilter(label)}
                      className={[
                        'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                        ipFilter === label
                          ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200',
                      ].join(' ')}
                      aria-pressed={ipFilter === label}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-0">
            {loading ? (
              <ConfiguratorDialogListSkeleton />
            ) : loadError ? (
              <p className="px-3 py-6 text-center text-sm font-medium text-destructive">{loadError}</p>
            ) : (
              <>
                <ul className="flex flex-col gap-2 pt-2" role="list">
                  {showPinnedDraftRow ? (
                    <li>
                      <ConfigRowLayout
                        name={currentTitle}
                        ipDisplay={draftLabel}
                        authorDisplay={draftAuthorDisplay}
                        lastSavedAt={null}
                        statusLabel="Draft"
                        statusRaw="Draft"
                        isCurrent
                      />
                    </li>
                  ) : null}

                  {showPinnedOrphanRow ? (
                    <li>
                      <ConfigRowLayout
                        name={currentTitle}
                        ipDisplay={draftLabel}
                        authorDisplay={draftAuthorDisplay}
                        lastSavedAt={null}
                        statusLabel="N/A"
                        statusRaw="Current"
                        isCurrent
                      />
                    </li>
                  ) : null}

                  {filteredEntries.map((entry) => {
                    const isCurrent =
                      currentConfigId !== null && entry.configId === currentConfigId && currentInList;
                    const href = configuratorProjectConfigUrl(projectId, entry.configId);
                    return (
                      <li key={entry.configId}>
                        <ConfigRowLayout
                          name={entry.name}
                          ipDisplay={entry.ipDisplay}
                          authorDisplay={entry.authorDisplayName}
                          lastSavedAt={entry.lastSavedAt}
                          statusLabel={entry.statusLabel}
                          statusRaw={entry.statusRaw}
                          isCurrent={isCurrent}
                          href={href}
                          onNavigate={onClose}
                        />
                      </li>
                    );
                  })}
                </ul>

                {!loading &&
                !loadError &&
                entries.length > 0 &&
                filteredEntries.length === 0 &&
                !showPinnedDraftRow &&
                !showPinnedOrphanRow ? (
                  <p className="px-1 py-6 text-center text-sm text-muted-foreground">
                    No configurations match this IP type.
                  </p>
                ) : null}
              </>
            )}

            {!loading && !loadError && entries.length === 0 && !isNewConfigRoute && !currentConfigId ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                No saved configurations yet for this project.
              </p>
            ) : null}
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
