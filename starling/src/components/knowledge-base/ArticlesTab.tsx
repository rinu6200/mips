"use client";

import React, { useState, useMemo } from "react";
import { ArticleItem, ArticlesPaginationProps } from "@/types/articles";
import { ArticlesTable } from "./ArticlesTable";

interface ArticlesTabProps {
  data: ArticleItem[];
  loading?: boolean;
  pagination: ArticlesPaginationProps;
}

// `data` is one server page (already searched server-side); column sort applies to that page only.
export function ArticlesTab({ data, loading = false, pagination }: ArticlesTabProps) {
  const [sortConfig, setSortConfig] = useState<{ key: keyof ArticleItem; direction: "asc" | "desc" } | null>(null);

  const sortedData = useMemo(() => {
    const result = [...data];

    if (sortConfig) {
      result.sort((a, b) => {
        const aVal = String(a[sortConfig.key]).toLowerCase();
        const bVal = String(b[sortConfig.key]).toLowerCase();
        if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
        return 0;
      });
    }
    return result;
  }, [sortConfig, data]);

  const handleSort = (key: keyof ArticleItem) => {
    setSortConfig(prev => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: "asc" };
    });
  };

  return (
    <div className="w-full">
      <ArticlesTable
        data={sortedData}
        loading={loading}
        sortConfig={sortConfig}
        onSort={handleSort}
        pagination={pagination}
      />
    </div>
  );
}
