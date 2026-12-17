'use client';

import Link from 'next/link';
import { Badge } from '@/components/ui/Badge/Badge';
import { getIpSocBadgeFromIpId } from '@/utils/configurator/ipSocLookup';
import type { MyConfigRow } from '@/types/configurator/configStudio/myConfigsTypes';

type ConfigCardProps = {
  config: MyConfigRow;
  /** Marks the configuration the user already has open. */
  selected?: boolean;
  href?: string;
  onNavigate?: () => void;
};

function radioClass(selected: boolean): string {
  return [
    'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border bg-card',
    selected ? 'border-brand-primary' : 'border-neutral-300',
  ].join(' ');
}

/** "Oct 8 2026", matching the config card design. */
function formatCardSavedDate(iso: string): string {
  return new Date(iso)
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .replace(',', '');
}

export function ConfigCard({ config, selected = false, href, onNavigate }: ConfigCardProps) {
  const savedLine =
    config.lastSaved && !Number.isNaN(new Date(config.lastSaved).getTime())
      ? `${formatCardSavedDate(config.lastSaved)}`
      : 'Not saved yet';
  const ipId = config.ipId?.trim() ?? '';
  const ipBadge = ipId
    ? getIpSocBadgeFromIpId(ipId)
    : { label: config.ipDisplayName || '—', variant: 'neutral' as const };
  const logo = config.logoId?.trim() || '—';
  const project = config.project?.trim() || 'Project';
  const author = config.author?.trim() || '—';

  const body = (
    <>
      <span className={radioClass(selected)} aria-hidden>
        {selected ? <span className="h-2 w-2 rounded-full bg-brand-primary" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">{config.configName}</span>
          <Badge variant={ipBadge.variant} size="sm" className="max-w-[9.5rem] shrink-0 truncate">
            {ipBadge.label}
          </Badge>
        </span>
        <span className="mt-1 flex items-baseline justify-between gap-4 text-xs">
          <span className="min-w-0 truncate font-medium text-foreground">
            {logo}
            <span className="mx-1.5 font-normal text-muted-foreground" aria-hidden>
              &gt;
            </span>
            {project}
          </span>
          <span className="shrink-0 font-medium text-muted-foreground">
            {author}
            <span className="mx-1.5" aria-hidden>
              ·
            </span>
            {savedLine}
          </span>
        </span>
      </span>
    </>
  );

  const cardClass =
    'flex h-full items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left shadow-sm transition-colors hover:border-neutral-300';

  return href ? (
    <Link href={href} onClick={onNavigate} className={cardClass} aria-current={selected ? 'page' : undefined}>
      {body}
    </Link>
  ) : (
    <div className={cardClass} aria-current={selected ? 'page' : undefined}>
      {body}
    </div>
  );
}
