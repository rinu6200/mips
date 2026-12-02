"use client";

import React from "react";
import Link from "next/link";
import { FileText } from "lucide-react";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import { Badge } from "@/components/ui/Badge/Badge";
import { trackDatadogAction } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { DocumentItem, ArticlesPaginationProps } from "@/types/articles";
import { getDocumentTypeVariant } from "./articleFormat";

interface DocumentsTableProps {
  data: DocumentItem[];
  loading?: boolean;
  sortConfig: { key: keyof DocumentItem; direction: "asc" | "desc" } | null;
  onSort: (key: keyof DocumentItem) => void;
  pagination: ArticlesPaginationProps;
}

export function DocumentsTable({ data, loading, sortConfig, onSort, pagination }: DocumentsTableProps) {
  const columns: Column<DocumentItem>[] = [
    {
      label: "Title",
      key: "title",
      sortable: true,
      render: (item) => (
        <Link
          href={`/knowledge-base/documents/${item.view_id}`}
          className="hover:text-brand-primary hover:underline font-medium flex items-center h-full"
          onClick={() => {
            trackDatadogAction(RUM_ACTION_EVENTS.DOCUMENT_VIEWED, {
              page: window.location.pathname,
              feature: "documents",
              document_id: item.id,
              document_title: item.title,
              document_product: item.product,
              document_release: item.release,
              document_type: item.document_type,
            });
          }}
        >
          <span>{item.title}</span>
        </Link>
      ),
    },
    { label: "Product", key: "product", sortable: true, render: (item) => <span>{item.product ?? "—"}</span> },
    {
      label: "Release",
      key: "release",
      sortable: true,
      render: (item) => <span className="whitespace-nowrap">{item.release ?? "—"}</span>,
    },
    {
      label: "Type",
      key: "document_type",
      sortable: true,
      render: (item) =>
        item.document_type ? (
          <Badge variant={getDocumentTypeVariant(item.document_type)}>
            <span>{item.document_type}</span>
          </Badge>
        ) : (
          <span>—</span>
        ),
    },
  ];

  return (
    <div className="mb-4">
      <DataTable
        data={data}
        loading={loading}
        columns={columns}
        sortConfig={sortConfig ? { key: sortConfig.key as string, direction: sortConfig.direction } : null}
        onSort={(key) => onSort(key as keyof DocumentItem)}
        pagination={pagination}
        fixedHeader={false}
        actions={null}
        emptyState={{
          icon: FileText,
          heading: "No Documents Found",
          message: "No documents match your search.",
        }}
      />
    </div>
  );
}
