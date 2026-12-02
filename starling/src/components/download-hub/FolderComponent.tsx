"use client";

import { useSiteIds } from "@/data/downloadHub/useSiteIds";
import {
  DownloadProductHierarchy,
  PRODUCTS_HIERARCHY,
} from "@/types/downloadHub";
import { FolderOpen, Mail, ShieldOff, Search, CopyPlus, CopyMinus, Globe } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Card } from "../ui/Card/Card";
import { useToast } from "../ui/Toast/Toast";
import { normalizePathname, normalize } from "./Utils";
import { useAllEntitlementProducts } from "@/data/downloadHub/useAllEntitlementProducts";
import RenderFolders from "../ui/FolderStructure/RenderFolders";
import { Empty, Skeleton, Tooltip } from "../ui";
import HomeNode from "../ui/FolderStructure/HomeNode";


const FolderComponent = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams();
  const currentSlug = Array.isArray(params.slug) ? params.slug : [];
  const slugFromPath = useMemo(() => {
    if (!pathname) return [] as string[];
    const base = "/download-hub";
    if (!pathname.startsWith(base)) return [] as string[];
    return pathname
      .slice(base.length)
      .split("/")
      .filter(Boolean)
      .map((p) => decodeURIComponent(p));
  }, [pathname]);

  const effectiveSlug =
    currentSlug && currentSlug.length > 0 ? currentSlug : slugFromPath;
  const pathNorm = normalizePathname(pathname || "");
  const { showToast } = useToast();
  const siteId = searchParams?.get("siteId") ?? undefined;

  const {
    data: siteIds,
    isLoading: siteIdsLoading,
    error: siteIdsError,
  } = useSiteIds();

  const {
    data: treeData,
    isLoading,
    isFetching,
    error: queryError,
  } = useAllEntitlementProducts(siteId, true);

  const [mounted, setMounted] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setMounted(true);
  }, []);

  const dataSource: DownloadProductHierarchy | null = treeData || null;
  const loading = isLoading || isFetching;
  const errorMessage = queryError ? (queryError as Error).message : null;
  const hasData = Array.isArray(dataSource) && dataSource.length > 0;
  const blockForMount = !mounted;
  const siteSelected = Boolean(siteId);

  useEffect(() => {
    if (siteIdsError) {
      showToast("Error while fetching site IDs", "error");
    }
  }, [siteIdsError, showToast]);

  useEffect(() => {
    if (
      errorMessage !== null &&
      !(errorMessage?.toLowerCase() || "").includes(
        "no fno account found for this user",
      )
    ) {
      showToast("Error while fetching Products", "error");
    }
  }, [errorMessage, showToast]);

  // Gather all folder keys in data source
  const getAllFolderKeys = (data: DownloadProductHierarchy): string[] => {
    const keys: string[] = [];
    if (!Array.isArray(data)) return keys;
    data.forEach((line) => {
      keys.push(normalize(line.name));
      if (Array.isArray(line.family)) {
        line.family.forEach((fam) => {
          keys.push(normalize(fam.name));
        });
      }
    });
    return keys;
  };

  const handleExpandAll = () => {
    const keys = getAllFolderKeys(dataSource || []);
    const newExpanded: Record<string, boolean> = {};
    keys.forEach((k) => {
      newExpanded[k] = true;
    });
    setExpanded(newExpanded);
  };

  const handleCollapseAll = () => {
    setExpanded({});
  };

  const allExpanded = useMemo(() => {
    if (!dataSource) return false;
    const keys = getAllFolderKeys(dataSource);
    return keys.length > 0 && keys.every((k) => expanded[k]);
  }, [expanded, dataSource]);

  // Helper to traverse and expand matches
  const getExpandedFoldersForTree = (tree: DownloadProductHierarchy): Record<string, boolean> => {
    const newExpanded: Record<string, boolean> = {};
    const traverse = (items: any[]) => {
      if (!Array.isArray(items)) return;
      items.forEach((item) => {
        if (item.name) {
          newExpanded[normalize(item.name)] = true;
        }
        if (Array.isArray(item.family)) {
          traverse(item.family);
        }
        if (Array.isArray(item.products)) {
          traverse(item.products);
        }
      });
    };
    traverse(tree);
    return newExpanded;
  };

  // Search filtering logic
  const filteredData = useMemo(() => {
    if (!dataSource) return null;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return dataSource;

    return dataSource
      .map((line) => {
        const lineMatches = line.name.toLowerCase().includes(q);
        const filteredFamilies = line.family
          .map((fam) => {
            const famMatches = fam.name.toLowerCase().includes(q);
            const filteredProducts = fam.products.filter((prod) => {
              return (
                famMatches ||
                lineMatches ||
                prod.name.toLowerCase().includes(q) ||
                prod.productId.toLowerCase().includes(q)
              );
            });
            if (filteredProducts.length > 0 || famMatches) {
              return {
                ...fam,
                products: famMatches ? fam.products : filteredProducts,
              };
            }
            return null;
          })
          .filter((fam): fam is NonNullable<typeof fam> => fam !== null);

        if (filteredFamilies.length > 0 || lineMatches) {
          return {
            ...line,
            family: lineMatches ? line.family : filteredFamilies,
          };
        }
        return null;
      })
      .filter((line): line is NonNullable<typeof line> => line !== null);
  }, [dataSource, searchQuery]);

  // Auto expand on search
  useEffect(() => {
    if (searchQuery.trim().length > 0 && filteredData) {
      const expandedForSearch = getExpandedFoldersForTree(filteredData);
      setExpanded(expandedForSearch);
    }
  }, [searchQuery, filteredData]);

  const getContent = () => {
    if (siteIdsLoading) {
      return (
        <Card className="sm:w-full md:w-[30%] p-4">
          <div className="text-sm text-neutral-600">
            Loading sites…
          </div>
        </Card>
      );
    }

    if (!siteSelected) {
      if (Array.isArray(siteIds) && siteIds.length === 0 && !siteIdsLoading) {
        return (
          <Empty
            icon={FolderOpen}
            heading="No Downloads Available"
            message="There are no download sites assigned to your account yet."
          />
        );
      }

      return (
        <Empty
          icon={Globe}
          heading="Select a Site"
          message="Choose a site from the dropdown in the header to view your available downloads."
        />
      );
    }

    if (blockForMount || loading) {
      const sidebarWidths = ["w-3/4", "w-5/6", "w-1/2", "w-4/5", "w-2/3", "w-full", "w-3/5", "w-4/5"];
      return (
        <Card className="sm:w-full md:w-[30%] p-4 flex flex-col gap-1">
          {/* Header row skeleton */}
          <div className="flex items-center justify-between mb-3">
            <Skeleton className="h-3 w-36 rounded-md" />
            <Skeleton className="h-6 w-6 rounded-md" />
          </div>
          {/* Search skeleton */}
          <Skeleton className="h-8 w-full rounded-lg mb-3" />
          {/* Tree rows skeleton */}
          <div className="space-y-2">
            {sidebarWidths.map((widthClass, idx) => (
              <div key={idx} className="flex items-center gap-2.5 px-2 py-1">
                <Skeleton className="w-4 h-4 rounded-sm shrink-0" />
                <Skeleton className={`h-3.5 ${widthClass} rounded-md`} />
              </div>
            ))}
          </div>
        </Card>
      );
    }

    if (errorMessage) {
      if (
        (errorMessage?.toLowerCase() || "").includes(
          "no fno account found for this user",
        )
      ) {
        return (
          <Card className="mx-auto w-full min-h-[20rem] bg-card border border-border rounded-xl shadow-lg overflow-hidden flex items-center justify-center p-0">
            <div className="w-full max-w-2xl p-8 text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-100 mb-4">
                <ShieldOff className="w-8 h-8 text-red-600" />
              </div>
              <h1 className="text-2xl font-bold text-neutral-900 mb-2">
                No Access to Downloads
              </h1>
              <p className="text-neutral-600 mb-6">
                You do not have permissions to download Products.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Link
                  href="/tickets/new"
                  className="inline-flex items-center justify-center gap-2 px-6 py-2 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
                >
                  <Mail className="w-4 h-4 text-white" />
                  <span>Request Access</span>
                </Link>
              </div>
            </div>
          </Card>
        );
      }

      return (
        <Card className="sm:w-full md:w-[30%] p-4">
          <div className="text-sm text-red-600">
            Failed to load downloads: {errorMessage}
          </div>
        </Card>
      );
    }

    if (hasData && filteredData) {
      return (
        <Card className="sm:w-full md:w-[30%] max-h-[80vh] overflow-auto p-4 flex flex-col gap-1">
          <HomeNode />

          {/* Header Row: Title and Expand/Collapse */}
          <div className="flex items-center justify-between mb-3 shrink-0">
            <h2 className="text-xs font-bold text-neutral-500 tracking-wider uppercase">
              Downloadable Products
            </h2>
            <Tooltip content={allExpanded ? "Collapse all" : "Expand all"} position="left">
              <button
                onClick={allExpanded ? handleCollapseAll : handleExpandAll}
                className="p-1.5 rounded-md text-neutral-400 hover:text-brand-primary hover:bg-neutral-10 transition-colors cursor-pointer"
              >
                {allExpanded
                  ? <CopyMinus className="w-4 h-4" />
                  : <CopyPlus className="w-4 h-4" />}
              </button>
            </Tooltip>
          </div>

          {/* Search Box */}
          <div className="relative mb-3 shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products..."
              className="w-full pl-9 pr-4 py-1.5 text-sm border border-border bg-card rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-primary transition-all text-foreground placeholder-neutral-400"
            />
          </div>

          {/* Render tree folders */}
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {filteredData.length > 0 ? (
              <RenderFolders
                data={filteredData}
                keys={PRODUCTS_HIERARCHY}
                slugOverride={effectiveSlug}
                siteId={siteId}
                expanded={expanded}
                setExpanded={setExpanded}
              />
            ) : (
              <div className="text-sm text-neutral-500 italic py-2">
                No matching products found.
              </div>
            )}
          </div>
        </Card>
      );
    }

    return (
      <Empty
        icon={FolderOpen}
        heading="No Downloads Available"
        message="It looks like there are no downloads assigned to your account yet."
        action={
          <Link
            href="/tickets/new"
            className="inline-flex items-center justify-center gap-2 px-6 py-2 bg-brand-primary text-white rounded-md hover:bg-brand-primary/90 transition-colors"
          >
            <Mail className="w-4 h-4 text-white" />
            <span>Contact Support</span>
          </Link>
        }
      />
    );
  };

  return <>{getContent()}</>;
};

export default FolderComponent;
