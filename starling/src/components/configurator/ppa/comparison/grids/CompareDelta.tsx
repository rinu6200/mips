import {
  formatCompareDelta,
  formatVsBaseline,
  toComparableNumber,
} from '@/utils/configurator/ppa/compareDelta';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';

export function BaselineDiffMark({
  differs,
  children,
}: {
  differs: boolean;
  children: ReactNode;
}) {
  return (
    <span className={cn('inline-flex items-center justify-end gap-1.5', differs && 'font-bold')}>
      {differs ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-foreground" aria-hidden />
      ) : null}
      {children}
    </span>
  );
}

export function CompareDelta({
  current,
  baseline,
  baselineLabel,
}: {
  current: unknown;
  baseline: unknown;
  baselineLabel?: string | null;
}) {
  const delta = formatCompareDelta(toComparableNumber(current), toComparableNumber(baseline));
  if (!delta) {
    const vs = formatVsBaseline(current, baseline, baselineLabel ?? '');
    if (!vs) return null;
    return <span className="text-xs font-semibold text-muted-foreground">{vs}</span>;
  }

  const isUp = delta.direction === 'up';
  const tone = isUp
    ? 'text-emerald-700 dark:text-emerald-400'
    : 'text-orange-700 dark:text-orange-400';

  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums">
      <span className={tone}>{delta.amount}</span>
      {delta.percent ? (
        <span
          className={cn(
            'rounded-full px-1.5 py-0.5',
            tone,
            isUp ? 'bg-emerald-100 dark:bg-emerald-950/50' : 'bg-orange-100 dark:bg-orange-950/50'
          )}
        >
          {delta.percent}
        </span>
      ) : null}
    </span>
  );
}
