"use client";

import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";

type AdminContext = {
  role: "super_admin" | "group_admin" | "read_only_admin";
  managedGroupIds?: string[];
};

/** Navigation only: backend endpoints still authorize every admin operation. */
export function useAdminAccess(email?: string, enabled = true) {
  const active = enabled && Boolean(email);
  const query = useQuery<AdminContext | null>({
    // Never reuse another signed-in user's role.
    queryKey: ["admin-context", email?.trim().toLowerCase()],
    enabled: active,
    queryFn: async ({ signal }) => {
      const response = await fetch(API_ENDPOINTS.ADMIN_CONTEXT, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
        signal,
      });
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok) throw new Error("Unable to resolve admin access");
      return response.json();
    },
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
    retry: false,
  });

  const role = active && !query.isError ? query.data?.role : undefined;
  return {
    canAccessAdminPanel: role === "super_admin" || role === "group_admin" || role === "read_only_admin",
    // Group assignments must not broaden access to global admin tools.
    canAccessAdminTools: role === "super_admin" || role === "read_only_admin",
  };
}