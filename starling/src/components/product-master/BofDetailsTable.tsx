"use client";

import React from "react";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import { BOF_COLUMNS } from "@/types/productData";
import type { BofDetail, BofColumn } from "@/types/productData";

const WIDE_COLUMNS: BofColumn[] = ["Version_Description", "Feature_Name"];

// Material is pinned so rows stay identifiable while scrolling; columns keep source order.
const COLUMNS: Column<BofDetail>[] = BOF_COLUMNS.map((column) => ({
  label: column,
  key: column,
  sortable: false,
  sticky: column === "Material",
  width: WIDE_COLUMNS.includes(column) ? 260 : undefined,
}));

interface Props {
  data: BofDetail[];
  loading: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage: number;
  hasMore: boolean;
  setPage: (page: number) => void;
  setItemsPerPage: (limit: number) => void;
}

export function BofDetailsTable({
  data, loading, currentPage, totalPages, totalItems,
  itemsPerPage, hasMore, setPage, setItemsPerPage,
}: Props) {
  return (
    <DataTable
      data={data}
      columns={COLUMNS}
      loading={loading}
      fixedHeader={false}
      actions={null}
      pagination={{
        currentPage,
        totalPages,
        totalItems,
        itemsPerPage,
        hasMore,
        setPage,
        setItemsPerPage,
      }}
      emptyState={{ message: "No BOF details found." }}
    />
  );
}
