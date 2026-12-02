"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Search, X, Database, Shield, Loader2 } from "lucide-react";
import { PageHeader, TitleMain, ActionRight } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { Tabs } from "@/components/ui/Tabs/Tabs";
import { Input } from "@/components/ui/Input/Input";
import { Button } from "@/components/ui/Button/Button";
import { Title } from "@/components/ui/Typography/Typography";
import { Icon } from "@/components/ui/Icon/Icon";
import { MasterProductsTable } from "./MasterProductsTable";
import { BomDetailsTable } from "./BomDetailsTable";
import { BofDetailsTable } from "./BofDetailsTable";
import { useProductMasterService } from "@/hooks/useProductMasterService";
import { useBofData } from "@/hooks/useBofData";
import { useToast } from "@/components/ui/Toast/Toast";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import { BOF_SEARCH_COLUMNS } from "@/types/productData";
import type { ProductDataTab } from "@/types/productData";

const TABS: ProductDataTab[] = ["Master Products", "BOM Details", "BOF Details"];
const MIN_SEARCH_LENGTH = 4;

export function ProductMasterPage() {
  const [accessDenied, setAccessDenied] = useState(false);
  const [loadingContext, setLoadingContext] = useState(process.env.NODE_ENV === 'test' ? false : true);

  const [activeTab, setActiveTab] = useState<ProductDataTab>("Master Products");
  const [inputValue, setInputValue] = useState("");
  const [appliedSearch, setAppliedSearch] = useState<string | undefined>(undefined);
  const { showToast } = useToast();

  useEffect(() => {
    (async () => {
      try {
        const res = await http.post(API_ENDPOINTS.ADMIN_CONTEXT, {});
        if (res.status === 403) setAccessDenied(true);
      } catch {
        setAccessDenied(true);
      } finally {
        setLoadingContext(false);
      }
    })();
  }, []);

  const [masterPage, setMasterPage] = useState(1);
  const [bomPage, setBomPage] = useState(1);
  const [bofPage, setBofPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const {
    masterAllRecords, masterHasMore, masterLoading, masterError, fetchMoreMaster,
    bomAllRecords, bomHasMore, bomLoading, bomError, fetchMoreBom,
  } = useProductMasterService(appliedSearch);

  const { allRecords: bofAllRecords, loading: bofLoading, error: bofError } = useBofData();

  // Reset pages whenever the search query changes
  useEffect(() => {
    setMasterPage(1);
    setBomPage(1);
    setBofPage(1);
  }, [appliedSearch]);

  useEffect(() => { if (masterError && !masterLoading) showToast("Failed to load Master Products.", "error"); }, [masterError, masterLoading]);
  useEffect(() => { if (bomError && !bomLoading) showToast("Failed to load BOM Details.", "error"); }, [bomError, bomLoading]);
  useEffect(() => { if (bofError) showToast("Failed to load BOF Details.", "error"); }, [bofError]);

  // Client-side search filter for BOF (all records are in memory)
  const bofFilteredRecords = useMemo(() => {
    if (!appliedSearch) return bofAllRecords;
    const q = appliedSearch.toLowerCase();
    return bofAllRecords.filter((r) =>
      BOF_SEARCH_COLUMNS.some((column) => r[column]?.toLowerCase().includes(q))
    );
  }, [bofAllRecords, appliedSearch]);

  // Client-side slicing
  const masterDisplayData = masterAllRecords.slice((masterPage - 1) * itemsPerPage, masterPage * itemsPerPage);
  const bomDisplayData = bomAllRecords.slice((bomPage - 1) * itemsPerPage, bomPage * itemsPerPage);
  const bofDisplayData = bofFilteredRecords.slice((bofPage - 1) * itemsPerPage, bofPage * itemsPerPage);

  const masterTotalPages = Math.max(Math.ceil(masterAllRecords.length / itemsPerPage) || 1, masterPage);
  const bomTotalPages = Math.max(Math.ceil(bomAllRecords.length / itemsPerPage) || 1, bomPage);
  // BOF: all records are in memory, so totalPages is exact — no sentinel needed
  const bofTotalPages = Math.ceil(bofFilteredRecords.length / itemsPerPage) || 1;

  // Clamp bofPage when a background refresh reduces the filtered record count
  useEffect(() => {
    if (bofPage > bofTotalPages) setBofPage(bofTotalPages);
  }, [bofTotalPages]);

  // Early returns after all hooks
  if (loadingContext) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 py-6">
        <div className="min-h-[calc(100vh-200px)] flex items-center justify-center">
          <div className="max-w-md w-full bg-card shadow-lg rounded-xl border border-border p-8 text-center">
            <Shield className="mx-auto h-12 w-12 text-red-500 mb-4" />
            <h1 className="text-2xl font-bold text-foreground mb-2">Access Denied</h1>
            <p className="text-muted-foreground mb-6">
              You do not have permission to access the admin panel.
            </p>
            <a
              href="/dashboard"
              className="inline-block px-6 py-2 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
            >
              Return to Dashboard
            </a>
          </div>
        </div>
      </div>
    );
  }

  const handleSearch = () => {
    const trimmed = inputValue.trim();
    if (trimmed.length === 0) {
      setAppliedSearch(undefined);
      return;
    }
    if (trimmed.length < MIN_SEARCH_LENGTH) {
      showToast(`Enter at least ${ MIN_SEARCH_LENGTH } characters to search.`, "error");
      return;
    }
    setAppliedSearch(trimmed);
  };

  const handleClear = () => {
    setInputValue("");
    setAppliedSearch(undefined);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") handleSearch();
  };

  const handleMasterPageChange = (page: number) => {
    if (page * itemsPerPage > masterAllRecords.length && masterHasMore) {
      fetchMoreMaster();
    }
    setMasterPage(page);
  };

  const handleBomPageChange = (page: number) => {
    if (page * itemsPerPage > bomAllRecords.length && bomHasMore) {
      fetchMoreBom();
    }
    setBomPage(page);
  };

  const handleBofPageChange = (page: number) => setBofPage(page);

  const handleItemsPerPageChange = (limit: number) => {
    setItemsPerPage(limit);
    setMasterPage(1);
    setBomPage(1);
    setBofPage(1);
  };

  return (
    <>
      <PageHeader>
        <TitleMain>
          <div className="flex items-center gap-3">
            <Icon variant="orange" icon={Database} />
            <Title level={3}>Product Master</Title>
          </div>
        </TitleMain>
        <ActionRight>
          <div className="flex items-center gap-2">
            <div className="relative w-72">
              <Input
                type="text"
                placeholder="Search across all tabs..."
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                icon={Search}
              />
              {inputValue && (
                <button
                  onClick={handleClear}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 transition-colors"
                  aria-label="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <Button variant="primary" size="sm" onClick={handleSearch} icon={Search}>
              Search
            </Button>
          </div>
        </ActionRight>
      </PageHeader>

      <PageContent>
        <div className="pt-8">
          <Tabs
            tabs={TABS}
            activeTab={activeTab}
            onTabChange={(tab) => setActiveTab(tab as ProductDataTab)}
            variant="underline"
          />

          {appliedSearch && (
            <div className="flex items-center gap-2 mb-4">
              <span className="text-sm text-neutral-500">
                Showing results for <span className="font-semibold text-neutral-700">&ldquo;{appliedSearch}&rdquo;</span>
              </span>
              <button onClick={handleClear} className="text-xs text-brand-primary hover:underline">
                Clear
              </button>
            </div>
          )}

          {activeTab === "Master Products" && (
            <MasterProductsTable
              data={masterDisplayData}
              loading={masterLoading}
              currentPage={masterPage}
              totalPages={masterTotalPages}
              totalItems={masterAllRecords.length}
              itemsPerPage={itemsPerPage}
              hasMore={masterHasMore}
              setPage={handleMasterPageChange}
              setItemsPerPage={handleItemsPerPageChange}
            />
          )}
          {activeTab === "BOM Details" && (
            <BomDetailsTable
              data={bomDisplayData}
              loading={bomLoading}
              currentPage={bomPage}
              totalPages={bomTotalPages}
              totalItems={bomAllRecords.length}
              itemsPerPage={itemsPerPage}
              hasMore={bomHasMore}
              setPage={handleBomPageChange}
              setItemsPerPage={handleItemsPerPageChange}
            />
          )}
          {activeTab === "BOF Details" && (
            <BofDetailsTable
              data={bofDisplayData}
              loading={bofLoading}
              currentPage={bofPage}
              totalPages={bofTotalPages}
              totalItems={bofFilteredRecords.length}
              itemsPerPage={itemsPerPage}
              hasMore={false}
              setPage={handleBofPageChange}
              setItemsPerPage={handleItemsPerPageChange}
            />
          )}
        </div>
      </PageContent>
    </>
  );
}
