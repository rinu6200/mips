"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchSiteIds } from "./fetchers";
import { AccountSite } from "@/types/downloadHub";

export function useSiteIds(enabled: boolean = true) {
  return useQuery<AccountSite[], Error>({
    queryKey: ["siteIds"],
    queryFn: async () => {
      try {
        return await fetchSiteIds();
      } catch (err) {
        throw err instanceof Error ? err : new Error("Failed to load site IDs");
      }
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 0,
    enabled,
  });
}
