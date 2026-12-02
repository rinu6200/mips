"use client";

import React, { useState, useMemo, useEffect } from "react";
import { Search, X } from "lucide-react";
import { useKnowledgebaseService } from "@/hooks/useKnowledgebaseService";
// import { Tabs } from "@/components/ui/Tabs/Tabs"; // tabs commented out for now — only "All Articles" has content
import { TitleMain } from "@/components/layout/PageHeader";
import { Input, Spin, Title } from "@/components/ui";
import { PageContent } from "@/components/layout/PageContent";
import { ArticlesTab } from "./ArticlesTab";
import ArticlesHero from "./ArticlesHero";

export default function ArticlesPage() {
  const [activeTab, setActiveTab] = useState("All Articles");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  // Search and pagination are server-side: each page/size/search change is one /api/articles/index call.
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { articles, articlesPageMeta, loading, hasAccess, fetchArticles } = useKnowledgebaseService();

  // Debounce typing; a new search always starts from page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    fetchArticles({ page, pageSize, search: debouncedSearch });
  }, [fetchArticles, page, pageSize, debouncedSearch]);

  const currentData = useMemo(() => {
    switch (activeTab) {
      // Other tabs have no content yet — see TABS below.
      // case "Bookmarked Articles":
      //   return articles.filter((item) => item.bookmarked === "true");
      // case "Trending Articles":
      //   return articles.filter((item) => item.trending === "true");
      // case "Recently Published Articles":
      //   return articles.filter((item) => item.recent === "true");
      case "All Articles":
      default:
        return articles;
    }
  }, [activeTab, articles]);

  // Tabs are commented out for now — only "All Articles" has content, and a tab
  // strip with a single item doesn't make sense. The count is shown below the
  // table instead. Re-enable by restoring this array and the <Tabs> block below
  // once "Bookmarked"/"Trending"/"Recently Published" have real data.
  // const TABS = [
  //   { id: "Bookmarked Articles", label: "Bookmarked Articles", count: articles.filter((item) => item.bookmarked === "true").length },
  //   { id: "All Articles", label: "All Articles", count: articles.length },
  //   { id: "Trending Articles", label: "Trending Articles", count: articles.filter((item) => item.trending === "true").length },
  //   { id: "Recently Published Articles", label: "Recently Published Articles", count: articles.filter((item) => item.recent === "true").length },
  // ];

  let content = null;

  // Full-page spinner only for the initial unfiltered load: during a search the
  // input must stay mounted even when a query returns no rows.
  if (loading && !articles.length && !searchQuery) {
    content = (
      <div className="w-full relative bg-card rounded-2xl shadow-sm border border-border overflow-hidden min-h-[800px]">
        <ArticlesHero />
        <div className="pt-[20%] text-center">
          <Spin size="lg" />
        </div>
      </div>
    );
  } else if (!hasAccess && !loading) {
    content = (
      <div className="flex flex-col items-center justify-center p-20 text-center">
        <h2 className="text-2xl font-bold mb-4">Access Restricted</h2>
        <p className="text-muted-foreground">You do not have permission to view articles.</p>
      </div>
    );
  } else {
    content = (
      <div className="w-full relative bg-card rounded-2xl shadow-sm border border-border overflow-hidden min-h-[800px]">
        <ArticlesHero />
        <div className="px-10 pb-12">
          {/* Title + search */}
          <div className="flex items-center justify-between gap-6 mt-20 mb-8">
            <TitleMain>
              <Title level={1}>Articles</Title>
            </TitleMain>
            <div className="relative w-[260px] shrink-0">
              <Input
                type="text"
                placeholder="Search title, product, number..."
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

          {/* Tabs — commented out for now, see TABS above */}
          {/* <div className="flex items-end justify-between gap-6 mb-8">
            <Tabs
              tabs={TABS}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              variant="underline"
              containerClassName="!gap-10 !mb-0 border-b border-gray-200 pb-[1px]"
            />
          </div> */}

          <div className="w-full flex justify-center pb-4">
            <ArticlesTab
              key={activeTab}
              data={currentData}
              loading={loading}
              pagination={{
                currentPage: page,
                totalPages: articlesPageMeta.totalPages,
                totalItems: articlesPageMeta.totalItems,
                itemsPerPage: pageSize,
                setPage,
                setItemsPerPage: (count) => {
                  setPageSize(count);
                  setPage(1);
                },
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <PageContent className="px-4 md:px-8 py-8 w-full flex justify-center">
      {content}
    </PageContent>
  );
}
