'use client';

import { cn } from '@/lib/utils';

/** Shared pulse bar used by all configurator page loaders. */
export function ConfiguratorSkeletonBar({ className }: { className?: string }) {
  return <div className={cn('rounded-lg bg-muted animate-pulse', className)} aria-hidden />;
}

/** Filters + table placeholder for My Configs / Saved Configs. */
export function ConfiguratorConfigsSkeleton({
  hideProjectFilter = false,
}: {
  hideProjectFilter?: boolean;
}) {
  const filterCount = hideProjectFilter ? 3 : 4;
  const filterGridClass = hideProjectFilter
    ? 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:flex-1'
    : 'grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 xl:flex-1';

  return (
    <div className="animate-pulse" role="status" aria-label="Loading configurations">
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="w-full min-w-0 lg:max-w-sm lg:shrink-0">
          <ConfiguratorSkeletonBar className="h-10 w-full" />
        </div>
        <div className="flex w-full min-w-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-end xl:gap-3 lg:flex-1">
          <div className={filterGridClass}>
            {Array.from({ length: filterCount }).map((_, i) => (
              <ConfiguratorSkeletonBar key={i} className="h-10 w-full" />
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border">
        <div className="h-12 bg-muted" />
        <div className="divide-y divide-border">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 bg-card" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Project card grid placeholder for My Projects. */
export function ConfiguratorProjectsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      role="status"
      aria-label="Loading projects"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex min-h-[4.5rem] w-full animate-pulse items-start gap-3 rounded-lg border border-transparent bg-muted p-4"
        >
          <div className="h-10 w-10 shrink-0 rounded-lg bg-muted-foreground/15" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 pt-1">
            <div className="h-4 max-w-[70%] rounded bg-muted-foreground/15" aria-hidden />
            <div className="h-3 max-w-[90%] rounded bg-muted-foreground/10" aria-hidden />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Search + IP filter placeholder for the compare-configs dialog. */
export function ConfiguratorCompareConfigsToolbarSkeleton() {
  return (
    <div
      className="shrink-0 space-y-3 border-b border-border px-6 pb-3 pt-3"
      role="status"
      aria-label="Loading filters"
    >
      <ConfiguratorSkeletonBar className="h-9 w-full" />
      <div className="flex flex-wrap items-center gap-2">
        <ConfiguratorSkeletonBar className="h-6 w-10 rounded-full" />
        <ConfiguratorSkeletonBar className="h-6 w-16 rounded-full" />
        <ConfiguratorSkeletonBar className="h-6 w-20 rounded-full" />
        <ConfiguratorSkeletonBar className="h-6 w-14 rounded-full" />
      </div>
    </div>
  );
}

/** Two-column ConfigCard placeholders for the compare-configs dialog. */
export function ConfiguratorCompareConfigsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-2" role="status" aria-label="Loading configurations">
      {Array.from({ length: count }).map((_, i) => (
        <li
          key={i}
          className="flex items-start gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
        >
          <ConfiguratorSkeletonBar className="mt-0.5 h-4 w-4 shrink-0 rounded" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <ConfiguratorSkeletonBar className="h-4 w-32 max-w-[55%]" />
              <ConfiguratorSkeletonBar className="h-5 w-14 shrink-0 rounded-full" />
            </div>
            <ConfiguratorSkeletonBar className="mt-2 h-3 w-44 max-w-[75%]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Row list placeholder for Open Another Config dialog. */
export function ConfiguratorDialogListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="flex flex-col gap-2 pt-2" role="status" aria-label="Loading configurations">
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="rounded-lg border border-border px-3 py-2.5">
          <div className="flex animate-pulse gap-3">
            <ConfiguratorSkeletonBar className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <ConfiguratorSkeletonBar className="h-4 w-40 max-w-full" />
              <ConfiguratorSkeletonBar className="h-3 w-56 max-w-full" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Full-width panel placeholder (e.g. DV submission while fetching). */
export function ConfiguratorPanelSkeleton({
  className,
  label = 'Loading',
}: {
  className?: string;
  label?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-muted/80 px-6 py-16',
        className
      )}
      role="status"
      aria-label={label}
    >
      <div className="mx-auto flex w-full max-w-md flex-col gap-4 animate-pulse">
        <ConfiguratorSkeletonBar className="mx-auto h-5 w-40" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <ConfiguratorSkeletonBar key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Studio form layout placeholder (sidebar + sections + preview).
 * Used while resolving IP / fetching a saved configuration.
 */
export function ConfiguratorStudioSkeleton() {
  return (
    <div
      className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-12 gap-8 transition-all"
      role="status"
      aria-label="Loading configuration editor"
    >
      <aside className="hidden md:block md:col-span-1 lg:col-span-3">
        <div className="sticky top-6 rounded-2xl border border-border bg-card p-4 shadow-md ring-2 ring-black/5 dark:ring-white/10">
          <ConfiguratorSkeletonBar className="mb-3 h-5 w-24" />
          <div className="flex flex-col gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <ConfiguratorSkeletonBar key={i} className="h-8 w-full" />
            ))}
          </div>
        </div>
      </aside>
      <main className="col-span-1 md:col-span-2 lg:col-span-5 space-y-6">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-border bg-card p-4 shadow-md ring-1 ring-black/5 dark:ring-white/10"
          >
            <ConfiguratorSkeletonBar className="mb-4 h-6 w-64 max-w-full" />
            <div className="space-y-3">
              <ConfiguratorSkeletonBar className="h-10 w-full rounded-xl" />
              <ConfiguratorSkeletonBar className="h-10 w-full rounded-xl" />
              <ConfiguratorSkeletonBar className="h-24 w-full rounded-xl" />
            </div>
          </div>
        ))}
        <div className="mt-10 flex justify-end gap-3 border-t border-border pt-6">
          <ConfiguratorSkeletonBar className="h-11 w-36" />
          <ConfiguratorSkeletonBar className="h-11 w-44" />
        </div>
      </main>
      <aside className="hidden lg:block lg:col-span-4">
        <ConfiguratorSkeletonBar className="sticky top-6 h-[80vh] w-full rounded-lg" />
      </aside>
    </div>
  );
}
