import { Card, CardHeader, Skeleton } from "../ui";

export function DownloadHubSkeleton() {
  const sidebarWidths = [
    "w-3/4",
    "w-5/6",
    "w-1/2",
    "w-4/5",
    "w-2/3",
    "w-full",
    "w-3/5",
    "w-4/5",
  ];

  const tableRows = [
    "w-64",
    "w-48",
    "w-72",
    "w-56",
    "w-60",
  ];

  return (
    <div className="flex flex-col md:flex-row gap-6 items-start">
      {/* ── Left Package Navigation Sidebar Skeleton ── */}
      <Card className="w-full md:w-64 lg:w-80 shrink-0 md:sticky md:top-4 overflow-hidden shadow-sm">
        {/* Header */}
        <CardHeader withBorder className="py-3 px-4 bg-neutral-50/60 dark:bg-neutral-800/40 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Skeleton className="w-4 h-4 rounded-md shrink-0" />
            <Skeleton className="h-4 w-20 rounded-md" />
          </div>
          <Skeleton className="h-4 w-8 rounded-full" />
        </CardHeader>

        {/* Search Input Placeholder */}
        <div className="p-3 border-b border-border bg-neutral-50/30 dark:bg-neutral-800/20">
          <Skeleton className="h-8 w-full rounded-lg" />
        </div>

        {/* Package Rows Skeleton */}
        <div className="p-3 space-y-3">
          {sidebarWidths.map((widthClass, idx) => (
            <div key={idx} className="flex items-center gap-2.5 px-2 py-1">
              <Skeleton className="w-6 h-6 rounded-md shrink-0" />
              <div className=" w-full">
                <Skeleton className={`h-4 ${widthClass} rounded-md`} />
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* ── Right Content Area Skeleton ── */}
      <div className="flex-1 min-w-0 w-full">
        <Card className="overflow-hidden">
          {/* Package Card Header Skeleton */}
          <CardHeader withBorder className="gap-3">
            <div className="flex items-center gap-3 w-full">
              <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
              <div className="space-y-1.5 min-w-0">
                <Skeleton className="h-5 w-48 sm:w-64 rounded-md" />
              </div>
              <div className="ml-auto">
                <Skeleton className="h-4 w-12 sm:w-24 rounded-md" />
              </div>
            </div>
          </CardHeader>

          {/* Release / Folder Header Skeleton */}
          <div className="py-3 px-4 bg-neutral-10/50 flex items-center justify-between border-b border-border">
            <div className="flex items-center gap-2">
              <Skeleton className="w-4 h-4 rounded-sm shrink-0" />
              <Skeleton className="w-4 h-4 rounded-sm shrink-0" />
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
            <Skeleton className="h-4 w-12 rounded-md" />
          </div>

          {/* File Table Rows Skeleton */}
          <div className="divide-y divide-neutral-10 border-b border-border">
            {tableRows.map((fileNameWidth, rowIdx) => (
              <div
                key={rowIdx}
                className="flex flex-col sm:flex-row sm:items-center p-4 sm:py-3 gap-2 sm:gap-4"
              >
                <div className="flex items-center gap-3 w-[350px]">
                  <Skeleton className="w-5 h-5 rounded-md shrink-0" />
                  <Skeleton className={`h-4 ${fileNameWidth} max-w-full rounded-md`} />
                </div>
                <div className="flex items-center gap-4 shrink-0 justify-between sm:justify-end">
                  <Skeleton className="h-5 w-14 rounded-full" />
                  <Skeleton className="h-8 w-24 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
