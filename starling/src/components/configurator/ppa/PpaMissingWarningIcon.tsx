'use client';

import { AlertTriangle } from 'lucide-react';
import { Tooltip } from '@/components/ui/Tooltip/Tooltip';
import { PPA_QUERY_NOT_FOUND_MESSAGE } from '@/utils/configurator/ppa/api';
import { cn } from '@/lib/utils';

export function PpaMissingWarningIcon({ className }: { className?: string }) {
  return (
    <Tooltip
      content={PPA_QUERY_NOT_FOUND_MESSAGE}
      position="bottom"
      wrapperClassName="inline-flex shrink-0"
      className="!w-40 !whitespace-normal text-left font-semibold normal-case"
    >
      <AlertTriangle
        className={cn('h-3.5 w-3.5 text-amber-600 dark:text-amber-400', className)}
        aria-label={PPA_QUERY_NOT_FOUND_MESSAGE}
      />
    </Tooltip>
  );
}
