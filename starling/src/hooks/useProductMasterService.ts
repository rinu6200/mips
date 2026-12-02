import { useInfiniteQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { MASTER_PRODUCT_COLUMNS } from "@/types/productData";
import type { MasterProduct, BomDetail } from "@/types/productData";
import { http } from "@/lib/http";

function buildUrl(base: string, query?: string, lastKey?: Record<string, any> | null): string {
  const params = new URLSearchParams();
  if (query) params.set("query", query);
  if (lastKey) params.set("last_key", JSON.stringify(lastKey));
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function useProductMasterService(searchQuery?: string) {
  const masterQuery = useInfiniteQuery({
    queryKey: ["product-master", searchQuery ?? ""],
    queryFn: async ({ pageParam, signal }) => {
      const url = buildUrl(API_ENDPOINTS.PRODUCT_MASTER, searchQuery, pageParam as Record<string, any> | null);
      const res = await http.get(url, { signal });
      if (!res.ok) throw new Error(`Failed to fetch master products (${res.status})`);
      return res.json();
    },
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.lastEvaluatedKey ?? undefined,
  });

  const bomQuery = useInfiniteQuery({
    queryKey: ["product-bom", searchQuery ?? ""],
    queryFn: async ({ pageParam, signal }) => {
      const url = buildUrl(API_ENDPOINTS.PRODUCT_BOM, searchQuery, pageParam as Record<string, any> | null);
      const res = await http.get(url, { signal });
      if (!res.ok) throw new Error(`Failed to fetch BOM details (${res.status})`);
      return res.json();
    },
    initialPageParam: null,
    getNextPageParam: (lastPage) => lastPage.lastEvaluatedKey ?? undefined,
  });

  const masterAllRecords: MasterProduct[] = (masterQuery.data?.pages ?? []).flatMap(
    (page) => (page.products ?? []).map((p: any) => {
      const record = { id: p.ProductId } as MasterProduct;
      for (const column of MASTER_PRODUCT_COLUMNS) {
        record[column] = p[column] != null ? String(p[column]) : "";
      }
      return record;
    })
  );

  const bomAllRecords: BomDetail[] = (bomQuery.data?.pages ?? []).flatMap(
    (page) => (page.products ?? []).map((b: any) => ({
      id: `${b.ParentProductId}-${b.ComponentProductId}`,
      parentProductId: b.ParentProductId,
      itemNumber: b.Item_Number ?? "",
      componentProductId: b.ComponentProductId,
      componentProductQty: b.ComponentProductQty != null ? String(b.ComponentProductQty) : "",
      recStatus: b.RecStatus ?? "",
      isDeleted: b.IsDeleted ?? "",
      componentDescription: b.ComponentDescription ?? "",
      modified: b.Modified ?? "",
    }))
  );

  return {
    masterAllRecords,
    masterHasMore: masterQuery.hasNextPage,
    masterLoading: masterQuery.isFetching,
    masterError: masterQuery.error?.message ?? null,
    fetchMoreMaster: masterQuery.fetchNextPage,

    bomAllRecords,
    bomHasMore: bomQuery.hasNextPage,
    bomLoading: bomQuery.isFetching,
    bomError: bomQuery.error?.message ?? null,
    fetchMoreBom: bomQuery.fetchNextPage,
  };
}
