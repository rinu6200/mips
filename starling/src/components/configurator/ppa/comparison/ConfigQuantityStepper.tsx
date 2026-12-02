'use client';

import { Minus, Plus } from 'lucide-react';
import { COMPARE_MAX_QUANTITY } from '@/utils/configurator/ppa/compareColumns';
import { cn } from '@/lib/utils';

type ConfigQuantityStepperProps = {
  value: number;
  onChange: (next: number) => void;
  labelledBy?: string;
  size?: 'sm' | 'md';
  className?: string;
  min?: number;
};

export function ConfigQuantityStepper({
  value,
  onChange,
  labelledBy,
  size = 'md',
  className,
  min = 0,
}: ConfigQuantityStepperProps) {
  const compact = size === 'sm';

  return (
    <div
      className={cn(
        'inline-flex shrink-0 items-center rounded-md border border-border bg-card',
        compact ? 'h-5' : 'h-8 rounded-lg',
        className
      )}
      role="group"
      aria-labelledby={labelledBy}
    >
      <button
        type="button"
        className={cn(
          'flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary',
          compact ? 'h-5 w-5' : 'h-8 w-8'
        )}
        aria-label="Decrease quantity"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus className={compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} aria-hidden />
      </button>
      <span
        className={cn(
          'text-center font-semibold tabular-nums text-foreground',
          compact ? 'min-w-[1.125rem] text-[11px]' : 'min-w-[1.5rem] text-sm'
        )}
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className={cn(
          'flex items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary',
          compact ? 'h-5 w-5' : 'h-8 w-8'
        )}
        aria-label="Increase quantity"
        disabled={value >= COMPARE_MAX_QUANTITY}
        onClick={() => onChange(Math.min(COMPARE_MAX_QUANTITY, value + 1))}
      >
        <Plus className={compact ? 'h-2.5 w-2.5' : 'h-3.5 w-3.5'} aria-hidden />
      </button>
    </div>
  );
}
