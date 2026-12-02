"use client";

import React from "react";
import Link from "next/link";
import { DataTable, Column } from "@/components/ui/DataTable/DataTable";
import { Badge } from "@/components/ui/Badge/Badge";
import { trackDatadogAction } from '@/lib/datadog';

import { ArticleItem, ArticlesTableProps } from "@/types/articles";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { formatPublishedDate, getArticleTypeVariant } from "./articleFormat";

// Article number and title both open the article view.
function ArticleViewLink({ item, children }: { item: ArticleItem; children: React.ReactNode }) {
  return (
    <Link
      href={`/knowledge-base/articles/${item.view_id}`}
      className="hover:text-brand-primary hover:underline font-medium flex items-center h-full"
      onClick={(e) => {
        e.stopPropagation()
        trackDatadogAction(RUM_ACTION_EVENTS.ARTICLE_VIEWED, {
          page: window.location.pathname,
          feature: 'articles',
          article_id: item.id,
          article_number: item.article_number,
          article_title: item.title,
          article_type: item.article_type,
        });
      }}
    >
      <span>{children}</span>
    </Link>
  );
}

export function ArticlesTable({ data, loading, sortConfig, onSort, pagination }: ArticlesTableProps) {

  const columns: Column<ArticleItem>[] = [
    {
      label: "Article Number",
      key: "article_number",
      sortable: true,
      render: (item) => <ArticleViewLink item={item}>{item.article_number}</ArticleViewLink>,
    },
    {
      label: "Title",
      key: "title",
      sortable: true,
      render: (item) => <ArticleViewLink item={item}>{item.title}</ArticleViewLink>,
    },
    { label: "Product", key: "product", sortable: true, render: (item) => <span>{item.product}</span> },
    {
      label: "Article Type",
      key: "article_type",
      sortable: true,
      render: (item) => (
        <Badge variant={getArticleTypeVariant(item.article_type)}>
          <span>{item.article_type}</span>
        </Badge>
      ),
    },
    {
      label: "Published",
      key: "published_date",
      sortable: true,
      render: (item) => <span className="whitespace-nowrap">{formatPublishedDate(item.published_date)}</span>,
    },
  ];

  return (
    <div className="mb-4">
      <DataTable
        data={data}
        loading={loading}
        columns={columns}
        sortConfig={sortConfig ? { key: sortConfig.key as string, direction: sortConfig.direction } : null}
        onSort={(key) => onSort(key as keyof ArticleItem)}
        pagination={pagination}
        fixedHeader={false}
        actions={null}
      />
    </div>
  );
}
