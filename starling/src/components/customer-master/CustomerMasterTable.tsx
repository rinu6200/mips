"use client";

import React, { useMemo, useState } from "react";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import type { CustomerMasterItem } from "@/types/customerMaster";

interface Props {
  data: CustomerMasterItem[];
  loading: boolean;
  searchQuery?: string;
  currentPage: number;
  itemsPerPage: number;
  setPage: (page: number) => void;
  setItemsPerPage: (limit: number) => void;
}

/** Check if key represents accountID (case-insensitive, ignoring underscores/dashes) */
function isAccountIdKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, "");
  return normalized === "accountid";
}

/** Convert camelCase, snake_case, or PascalCase to Title Case readable header */
function formatColumnLabel(key: string): string {
  if (isAccountIdKey(key)) return "Account ID";

  // Common known acronyms
  const acronyms: Record<string, string> = {
    fno: "FNO",
    id: "ID",
    hq: "HQ",
    us: "US",
    eda: "EDA",
    "r&d": "R&D",
    ip: "IP",
    api: "API",
  };

  // Insert space before capital letters and replace separators
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/);

  return words
    .map((word) => {
      const lower = word.toLowerCase();
      if (acronyms[lower]) return acronyms[lower];
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

/** Render cell values, formatting null values as "-" */
function renderCellValue(value: any): React.ReactNode {
  if (
    value === null ||
    value === undefined ||
    value === "" ||
    value === "null" ||
    value === "NULL" ||
    value === "None"
  ) {
    return <span className="text-muted-foreground/60 select-none">-</span>;
  }

  if (typeof value === "boolean") {
    return value ? (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
        True
      </span>
    ) : (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
        False
      </span>
    );
  }

  if (typeof value === "object") {
    try {
      return <span className="font-mono text-xs">{JSON.stringify(value)}</span>;
    } catch {
      return String(value);
    }
  }

  return String(value);
}

export function CustomerMasterTable({
  data,
  loading,
  searchQuery = "",
  currentPage,
  itemsPerPage,
  setPage,
  setItemsPerPage,
}: Props) {
  const [sortConfig, setSortConfig] = useState<{
    key: string;
    direction: "asc" | "desc";
  } | null>(null);

  // 1. Dynamically compute all columns from the dataset
  const columns: Column<CustomerMasterItem>[] = useMemo(() => {
    const keySet = new Set<string>();

    data.forEach((item) => {
      Object.keys(item).forEach((k) => {
        // Exclude internal client 'id' property if there is an accountID
        if (k !== "id") {
          keySet.add(k);
        }
      });
    });

    const allKeys = Array.from(keySet);

    // Sort keys so accountID is always FIRST
    allKeys.sort((a, b) => {
      const aIsAcc = isAccountIdKey(a);
      const bIsAcc = isAccountIdKey(b);
      if (aIsAcc && !bIsAcc) return -1;
      if (!aIsAcc && bIsAcc) return 1;

      // Keep accountName / name second if present
      const aIsName = a.toLowerCase().includes("name");
      const bIsName = b.toLowerCase().includes("name");
      if (aIsName && !bIsName) return -1;
      if (!aIsName && bIsName) return 1;

      return a.localeCompare(b);
    });

    return allKeys.map((k) => {
      const isAccount = isAccountIdKey(k);
      return {
        key: k,
        label: formatColumnLabel(k),
        sortable: true,
        sticky: isAccount, // Freeze accountID column
        width: isAccount ? 180 : 160,
        minWidth: isAccount ? 150 : 120,
        render: (item: CustomerMasterItem) => renderCellValue(item[k]),
      };
    });
  }, [data]);

  // 2. Client-side search filtering across ALL dynamic columns
  const filteredData = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data;

    return data.filter((item) => {
      return Object.entries(item).some(([key, val]) => {
        if (key === "id") return false;
        if (val === null || val === undefined) return false;

        if (typeof val === "object") {
          return JSON.stringify(val).toLowerCase().includes(q);
        }
        return String(val).toLowerCase().includes(q);
      });
    });
  }, [data, searchQuery]);

  // 3. Client-side sorting
  const sortedData = useMemo(() => {
    if (!sortConfig) return filteredData;

    const { key, direction } = sortConfig;
    const sorted = [...filteredData].sort((a, b) => {
      const valA = a[key];
      const valB = b[key];

      // Nulls always sort to the bottom
      if ((valA === null || valA === undefined || valA === "") && (valB !== null && valB !== undefined && valB !== "")) {
        return 1;
      }
      if ((valB === null || valB === undefined || valB === "") && (valA !== null && valA !== undefined && valA !== "")) {
        return -1;
      }
      if (valA === valB) return 0;

      if (typeof valA === "number" && typeof valB === "number") {
        return direction === "asc" ? valA - valB : valB - valA;
      }

      if (typeof valA === "boolean" && typeof valB === "boolean") {
        const numA = valA ? 1 : 0;
        const numB = valB ? 1 : 0;
        return direction === "asc" ? numA - numB : numB - numA;
      }

      const strA = String(valA ?? "").toLowerCase();
      const strB = String(valB ?? "").toLowerCase();

      return direction === "asc" ? strA.localeCompare(strB) : strB.localeCompare(strA);
    });

    return sorted;
  }, [filteredData, sortConfig]);

  const handleSort = (key: string) => {
    setSortConfig((prev) => {
      if (prev?.key === key) {
        if (prev.direction === "asc") {
          return { key, direction: "desc" };
        }
        return null; // Reset sort
      }
      return { key, direction: "asc" };
    });
  };

  // 4. Pagination slicing
  const totalItems = sortedData.length;
  const totalPages = Math.max(Math.ceil(totalItems / itemsPerPage) || 1, 1);
  const safeCurrentPage = Math.min(Math.max(currentPage, 1), totalPages);

  const displayData = useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * itemsPerPage;
    return sortedData.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedData, safeCurrentPage, itemsPerPage]);

  return (
    <DataTable
      data={displayData}
      columns={columns}
      loading={loading}
      fixedHeader={true}
      actions={null} // No actions column
      onSort={handleSort}
      sortConfig={sortConfig}
      pagination={{
        currentPage: safeCurrentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        setPage,
        setItemsPerPage,
      }}
      emptyState={{
        heading: searchQuery ? "No matching records found" : "No customer records",
        message: searchQuery
          ? `No records found matching "${searchQuery}". Try a different search term.`
          : "There are currently no items in this Customer Master table.",
      }}
    />
  );
}
