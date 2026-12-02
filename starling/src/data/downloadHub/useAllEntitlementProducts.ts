"use client";

import { useQuery } from "@tanstack/react-query";
import type {
  DownloadProductHierarchy,
  DownloadTreeProduct,
  ProductItem,
  EntitlementProductsPage,
} from "@/types/downloadHub";
import { fetchAllPagesSequential } from "./fetchers";

function buildTree(items: ProductItem[]): DownloadProductHierarchy {
  const lineMap = new Map<string, Map<string, DownloadTreeProduct[]>>();

  for (const item of items) {
    const lineName = item.productLine ?? "Unknown Line";
    const familyName = item.productFamily ?? "General";

    let familyMap = lineMap.get(lineName);
    if (!familyMap) {
      familyMap = new Map<string, DownloadTreeProduct[]>();
      lineMap.set(lineName, familyMap);
    }

    let products = familyMap.get(familyName);
    
    if (!products) {
      products = [];
      familyMap.set(familyName, products);
    }

    products.push({
      name: item.name,
      productId: item.productId,
      productDescription: "",
      download: "",
    });
  }

  const tree = Array.from(lineMap.entries()).map(([lineName, familyMap]) => ({
    name: lineName,
    family: Array.from(familyMap.entries()).map(([familyName, products]) => ({
      name: familyName,
      products: [...products].sort((a, b) =>
        (a.name || "").localeCompare(b.name || "", undefined, {
          sensitivity: "base",
          numeric: true,
        })
      ),
    })),
  })) as DownloadProductHierarchy;

  return tree;
}

export function useAllEntitlementProducts(
  siteId?: string,
  enabled: boolean = true,
) {
  return useQuery<DownloadProductHierarchy, Error>({
    queryKey: ["entitlementProducts", "all", siteId],
    queryFn: async () => {
      const items = await fetchAllPagesSequential(siteId);
      return buildTree(items);
    },
    enabled: enabled && Boolean(siteId),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 0,
  });
}
