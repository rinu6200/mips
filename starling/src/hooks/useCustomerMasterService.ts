import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import type { CustomerMasterResponse, CustomerMasterItem } from "@/types/customerMaster";
import { http } from "@/lib/http";

export function useCustomerMasterService() {
  const query = useQuery<CustomerMasterResponse>({
    queryKey: ["customer-master"],
    queryFn: async ({ signal }) => {
      const res = await http.get(API_ENDPOINTS.CUSTOMER_MASTER, { signal });

      let data: any;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (!res.ok || (data && data.success === false)) {
        const errorMsg = data?.error || `Failed to fetch Customer Master records (${res.status})`;
        throw new Error(errorMsg);
      }

      return data;
    },
    staleTime: 30 * 1000, // 30 seconds fresh
  });

  const rawItems = query.data?.items ?? [];
  const normalizedItems: CustomerMasterItem[] = rawItems.map((item, idx) => {
    const rawAccountId =
      item.accountID ??
      item.accountId ??
      item.AccountId ??
      item.AccountID ??
      item.id ??
      `row-${idx}`;

    return {
      ...item,
      id: String(rawAccountId),
    };
  });

  return {
    items: normalizedItems,
    count: query.data?.count ?? normalizedItems.length,
    tableName: query.data?.table,
    loading: query.isFetching,
    error: query.error ? (query.error as Error).message : null,
    refetch: query.refetch,
  };
}
