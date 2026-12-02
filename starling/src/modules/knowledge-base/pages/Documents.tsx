"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Search, X, FileWarning } from "lucide-react";
import { DocumentItem } from "@/types/articles";
import { useKnowledgebaseService } from "@/hooks/useKnowledgebaseService";
import { TitleMain } from "@/components/layout/PageHeader";
import { Button, Empty, Input, Spin, Title } from "@/components/ui";
import { PageContent } from "@/components/layout/PageContent";
import ArticlesHero from "@/components/knowledge-base/ArticlesHero";
import { DocumentsTable } from "@/components/knowledge-base/DocumentsTable";

type SortConfig = { key: keyof DocumentItem; direction: "asc" | "desc" } | null;

export default function DocumentsPage() {
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    // Search and pagination are server-side: each page/size/search change is one /api/documents call.
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(20);
    const [sortConfig, setSortConfig] = useState<SortConfig>(null);
    const { documents, documentsPageMeta, loading, hasAccess, error, fetchDocuments } = useKnowledgebaseService();

    // Debounce typing; a new search always starts from page 1.
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchQuery.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const loadPage = useCallback(
        () => fetchDocuments({ page, pageSize, search: debouncedSearch }),
        [fetchDocuments, page, pageSize, debouncedSearch]
    );

    useEffect(() => {
        loadPage();
    }, [loadPage]);

    // `documents` is one server page; column sort applies to that page only.
    const sortedDocuments = useMemo(() => {
        if (!sortConfig) return documents;
        return [...documents].sort((a, b) => {
            const aVal = String(a[sortConfig.key] ?? "").toLowerCase();
            const bVal = String(b[sortConfig.key] ?? "").toLowerCase();
            if (aVal < bVal) return sortConfig.direction === "asc" ? -1 : 1;
            if (aVal > bVal) return sortConfig.direction === "asc" ? 1 : -1;
            return 0;
        });
    }, [documents, sortConfig]);

    const handleSort = (key: keyof DocumentItem) => {
        setSortConfig((prev) =>
            prev?.key === key ? { key, direction: prev.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }
        );
    };

    let body: React.ReactNode;
    // Full spinner only for the initial unfiltered load: during a search the
    // input must stay mounted even when a query returns no rows.
    if (loading && !documents.length && !searchQuery) {
        body = (
            <div className="flex justify-center py-20">
                <Spin size="lg" />
            </div>
        );
    } else if (!hasAccess && !loading) {
        body = (
            <Empty
                icon={FileWarning}
                heading="Access Restricted"
                message="You do not have permission to view documents."
                containerClassName="py-10"
            />
        );
    } else if (error && !loading) {
        body = (
            <Empty
                icon={FileWarning}
                heading="Couldn't Load Documents"
                message="Something went wrong while loading documents. Please try again."
                containerClassName="py-10"
                action={<Button variant="primary" onClick={loadPage}>Try Again</Button>}
            />
        );
    } else {
        body = (
            <DocumentsTable
                data={sortedDocuments}
                loading={loading}
                sortConfig={sortConfig}
                onSort={handleSort}
                pagination={{
                    currentPage: page,
                    totalPages: documentsPageMeta.totalPages,
                    totalItems: documentsPageMeta.totalItems,
                    itemsPerPage: pageSize,
                    setPage,
                    setItemsPerPage: (count) => {
                        setPageSize(count);
                        setPage(1);
                    },
                }}
            />
        );
    }

    return (
        <PageContent className="px-4 md:px-8 py-8 w-full flex justify-center">
            <div className="w-full relative bg-card rounded-2xl shadow-sm border border-border overflow-hidden min-h-[800px]">
                <ArticlesHero />
                <div className="px-10 pb-12">
                    {/* Title + search */}
                    <div className="flex items-center justify-between gap-6 mt-20 mb-8">
                        <TitleMain>
                            <Title level={1}>Documents</Title>
                        </TitleMain>
                        <div className="relative w-[260px] shrink-0">
                            <Input
                                type="text"
                                placeholder="Search title, product, release..."
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                icon={Search}
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 transition-colors"
                                    aria-label="Clear search"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="w-full pb-4">{body}</div>
                </div>
            </div>
        </PageContent>
    );
}
