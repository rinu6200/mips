"use client";

import React from "react";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import { MASTER_PRODUCT_COLUMNS } from "@/types/productData";
import type { MasterProduct, MasterProductColumn } from "@/types/productData";

const WIDE_COLUMNS: MasterProductColumn[] = ["Name", "Description", "SalesInstructions"];

// ProductId first and pinned so rows stay identifiable while scrolling; the rest keep source order.
const COLUMNS: Column<MasterProduct>[] = [
  "ProductId" as const,
  ...MASTER_PRODUCT_COLUMNS.filter((column) => column !== "ProductId"),
].map((column) => ({
  label: column,
  key: column,
  sortable: false,
  sticky: column === "ProductId",
  width: WIDE_COLUMNS.includes(column) ? 300 : undefined,
}));

interface Props {
  data: MasterProduct[];
  loading: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage: number;
  hasMore: boolean;
  setPage: (page: number) => void;
  setItemsPerPage: (limit: number) => void;
}

export function MasterProductsTable({ data, loading, currentPage, totalPages, totalItems, itemsPerPage, hasMore, setPage, setItemsPerPage }: Props) {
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
      emptyState={{ message: "No master products found." }}
    />
  );
}
