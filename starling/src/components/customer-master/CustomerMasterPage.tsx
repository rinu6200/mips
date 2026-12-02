"use client";

import React, { useState, useEffect } from "react";
import { Search, X, RefreshCw, Database, Shield, Loader2, AlertCircle } from "lucide-react";
import { PageHeader, TitleMain, ActionRight } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { Title } from "@/components/ui/Typography/Typography";
import { Input } from "@/components/ui/Input/Input";
import { Button } from "@/components/ui/Button/Button";
import { CustomerMasterTable } from "./CustomerMasterTable";
import { useCustomerMasterService } from "@/hooks/useCustomerMasterService";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";

export function CustomerMasterPage() {
  const [accessDenied, setAccessDenied] = useState(false);
  const [loadingContext, setLoadingContext] = useState(true);

  // Check admin authorization
  useEffect(() => {
    (async () => {
      try {
        const res = await http.post(API_ENDPOINTS.ADMIN_CONTEXT, {});
        if (res.status === 403 || !res.ok) setAccessDenied(true);
      } catch {
        setAccessDenied(true);
      } finally {
        setLoadingContext(false);
      }
    })();
  }, []);

  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const {
    items,
    loading,
    error,
    refetch,
  } = useCustomerMasterService();

  // Reset page when search query changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery]);

  // Compute detected column count
  const detectedColumnCount = React.useMemo(() => {
    const keys = new Set<string>();
    items.forEach((item) => {
      Object.keys(item).forEach((k) => {
        if (k !== "id") keys.add(k);
      });
    });
    return keys.size;
  }, [items]);

  if (loadingContext) {
    return (
      <div className="min-h-[calc(100vh-100px)] flex items-center justify-center">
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
              You do not have permission to access the Customer Master admin section.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-neutral-10">
      <PageHeader>
        <TitleMain>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-brand-primary/10 text-brand-primary">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <Title level={3} className="font-bold text-foreground">
                Customer Master
              </Title>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">
                  <strong className="text-foreground">{items.length}</strong> total records
                </span>
                <span className="text-muted-foreground">•</span>
                <span className="text-muted-foreground">
                  <strong className="text-foreground">{detectedColumnCount}</strong> columns
                </span>
              </div>
            </div>
          </div>
        </TitleMain>

        <ActionRight>
          <div className="w-full sm:w-72">
            <div className="relative">
              <Input
                placeholder="Search across all columns..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                icon={Search}
                size="sm"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          {/* Refresh Button */}
          <Button
            variant="default"
            size="sm"
            onClick={() => refetch()}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </ActionRight>
      </PageHeader>

      <PageContent className="space-y-4">
        {/* Error Banner */}
        {error && (
          <div className="flex items-center justify-between p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
            <Button size="xs" variant="danger" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        )}

        {/* Dynamic DataTable */}
        <CustomerMasterTable
          data={items}
          loading={loading}
          searchQuery={searchQuery}
          currentPage={currentPage}
          itemsPerPage={itemsPerPage}
          setPage={setCurrentPage}
          setItemsPerPage={setItemsPerPage}
        />
      </PageContent>
    </div>
  );
}
