'use client';

import { useId, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { ConfigQuantityStepper } from '@/components/configurator/ppa/comparison/ConfigQuantityStepper';
import { PpaMissingWarningIcon } from '@/components/configurator/ppa/PpaMissingWarningIcon';
import type { CompareSelectedConfig } from '@/utils/configurator/ppa/compareColumns';
import { cn } from '@/lib/utils';

type PpaCompareSelectionSummaryProps = {
  selected: CompareSelectedConfig[];
  onRemove: (id: string) => void;
  onQuantityChange: (id: string, quantity: number) => void;
  baseConfigId?: string;
  missingPpaIds?: ReadonlySet<string>;
};

export function PpaCompareSelectionSummary({
  selected,
  onRemove,
  onQuantityChange,
  baseConfigId,
  missingPpaIds,
}: PpaCompareSelectionSummaryProps) {
  const [open, setOpen] = useState(true);
  const detailsId = useId();

  if (selected.length === 0) return null;

  const total = selected.reduce((sum, item) => sum + item.quantity, 0);
  const countLabel = `${total} Config(s) selected`;

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
      >
        <span className="text-sm font-semibold text-foreground">{countLabel}</span>
        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
          {open ? 'Hide list' : 'Show list'}
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 transition-transform duration-200',
              open ? 'rotate-180' : 'rotate-0'
            )}
            aria-hidden
          />
        </span>
      </button>
      {open ? (
        <ul id={detailsId} className="mt-3 flex flex-wrap gap-2 overflow-visible" role="list">
          {selected.map((item) => {
            const isBase = Boolean(baseConfigId && item.id === baseConfigId);
            return (
            <li
              key={item.id}
              className={cn(
                'min-w-[12rem] max-w-xs rounded-lg border px-3 py-2',
                isBase
                  ? 'border-brand-primary bg-neutral-10'
                  : 'border-border bg-neutral-10'
              )}
            >
              <div className="flex items-center justify-between gap-2 leading-tight">
                <div className="flex min-w-0 items-center gap-1">
                  {missingPpaIds?.has(item.id) ? <PpaMissingWarningIcon /> : null}
                  <p className="min-w-0 truncate text-xs font-semibold text-foreground">{item.name}</p>
                </div>
                {isBase ? null : (
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-neutral-100 hover:text-foreground dark:hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                    aria-label={`Remove ${item.name}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </div>
              <div className="flex h-5 items-center gap-2 leading-none">
                {item.subtitle ? (
                  <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
                    {item.subtitle}
                  </p>
                ) : (
                  <span className="min-w-0 flex-1" />
                )}
                <div className="shrink-0">
                  <ConfigQuantityStepper
                    size="sm"
                    min={isBase ? 1 : 0}
                    value={item.quantity}
                    onChange={(quantity) => onQuantityChange(item.id, quantity)}
                  />
                </div>
              </div>
            </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
