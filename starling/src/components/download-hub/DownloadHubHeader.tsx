"use client";

import { useSiteIds } from "@/data/downloadHub/useSiteIds";
import { fetchProductOrSiteDetail, getPackageCount } from "@/data/downloadHub/fetchers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Download } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { trackDatadogAction } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { cancelSiteLoad, startSiteLoad } from "@/data/downloadHub/siteLoadMonitoring";
import { Badge } from "../ui/Badge/Badge";
import { Select } from "../ui/Select/Select";

export default function DownloadHubHeader() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const siteId = searchParams?.get("siteId") ?? undefined;
  const queryClient = useQueryClient();

  const { data: siteIds, isLoading: siteIdsLoading } = useSiteIds();

useEffect(() => {
  return () => {
    cancelSiteLoad();
  };
}, []);

  const { data: packageCount = 0 } = useQuery<number>({
    queryKey: ["sitePackageCount", siteId || ""],
    queryFn: async ({ signal }) => {
      const detail = await fetchProductOrSiteDetail(
        siteId || "",
        siteId,
        (partial) => {
          queryClient.setQueryData(
            ["sitePackageCount", siteId || ""],
            getPackageCount(partial),
          );
        },
        signal,
      );
      return getPackageCount(detail);
    },
    enabled: Boolean(siteId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const handleSiteChange = (selectedSiteId: string) => {
    if (selectedSiteId) {
      if (selectedSiteId !== siteId || pathname !== "/download-hub") {
        startSiteLoad(selectedSiteId);
      } else {
        cancelSiteLoad();
      }
      const siteName = Array.isArray(siteIds)
        ? siteIds.find((s) => s.id === selectedSiteId)?.name
        : undefined;
      trackDatadogAction(RUM_ACTION_EVENTS.DOWNLOAD_HUB_SITE_VISITED, {
        site_id: selectedSiteId,
        site_name: siteName ?? selectedSiteId,
      });
    } else {
      cancelSiteLoad();
    }
    const paramsObject = new URLSearchParams();
    if (selectedSiteId) {
      paramsObject.set("siteId", selectedSiteId);
    }
    const nextSearch = paramsObject.toString();
    const nextUrl = nextSearch ? `/download-hub?${nextSearch}` : "/download-hub";
    router.push(nextUrl);
  };

  return (
    <div className="w-full bg-card border border-border rounded-xl px-4 py-2.5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
      {/* Left side: Logo and Site Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1 min-w-0">
        <Link href="/download-hub" className="flex items-center gap-2 font-semibold text-lg text-neutral-800 shrink-0">
          <Download className="w-5 h-5 text-brand-primary" />
          <span>DownloadHub</span>
        </Link>

        {/* Separator line on larger screens */}
        <div className="hidden sm:block h-6 w-px bg-border shrink-0" />

        {/* Site Selector dropdown */}
        <div className="w-full sm:max-w-xs md:max-w-sm">
          <Select
            id="download-hub-site-selector-header"
            value={siteId ?? ""}
            onValueChange={handleSiteChange}
            placeholder="Choose a site"
            options={Array.isArray(siteIds)
              ? siteIds.map((item) => ({ value: item.id, label: item.name }))
              : []}
            icon={Globe}
            loading={siteIdsLoading}
            clearable={false}
            searchable={true}
            variant="compact"
            className="w-full font-medium !-mt-0.5"
          />
        </div>

        {siteId && packageCount > 0 && (
          <Badge variant="info-light" size="sm" className="shrink-0 self-start sm:self-center">
            {packageCount} {packageCount === 1 ? "package" : "packages"}
          </Badge>
        )}
      </div>
    </div>
  );
}
