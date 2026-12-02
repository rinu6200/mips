"use client";

import React from "react";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import type { BomDetail } from "@/types/productData";

const COLUMNS: Column<BomDetail>[] = [
  { label: "Parent Product Id", key: "parentProductId", sortable: false },
  { label: "Item Number", key: "itemNumber", sortable: false },
  { label: "Component Product Id", key: "componentProductId", sortable: false },
  { label: "Component Product Qty", key: "componentProductQty", sortable: false },
  { label: "Rec Status", key: "recStatus", sortable: false },
  { label: "Is Deleted", key: "isDeleted", sortable: false },
  { label: "Component Description", key: "componentDescription", sortable: false },
  { label: "Modified", key: "modified", sortable: false },
];

interface Props {
  data: BomDetail[];
  loading: boolean;
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage: number;
  hasMore: boolean;
  setPage: (page: number) => void;
  setItemsPerPage: (limit: number) => void;
}

export function BomDetailsTable({ data, loading, currentPage, totalPages, totalItems, itemsPerPage, hasMore, setPage, setItemsPerPage }: Props) {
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
      emptyState={{ message: "No BOM details found." }}
    />
  );
}
