'use client';

import { ConfiguratorSkeletonBar } from '@/components/configurator/ConfiguratorSkeleton';
import { PpaCompareGridSkeleton } from '@/components/configurator/ppa/comparison/grids/PpaCompareGrid';

export function PpaAnalyticsTabLoadingState() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading PPA analytics">
      <div className="rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <ConfiguratorSkeletonBar className="h-4 w-40" />
          <ConfiguratorSkeletonBar className="h-4 w-16" />
        </div>
        <div className="mt-3 min-w-[12rem] max-w-xs rounded-lg border border-brand-primary bg-neutral-10 px-3 py-2">
          <ConfiguratorSkeletonBar className="h-3 w-28" />
          <ConfiguratorSkeletonBar className="mt-2 h-3 w-16" />
        </div>
      </div>

      <div>
        <div className="flex items-end gap-6 border-b border-border">
          <span className="border-b-2 border-brand-primary pb-3 text-sm font-medium text-foreground">
            Analytics
          </span>
          <span className="pb-3 text-sm font-medium text-muted-foreground">Design Parameters</span>
        </div>
        <div className="mt-6">
          <PpaCompareGridSkeleton />
        </div>
      </div>
    </div>
  );
}
