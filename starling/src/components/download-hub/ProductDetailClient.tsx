"use client";

import { useProgressiveProductDetail } from "@/data/downloadHub/useProgressiveProductDetail";
import { getPackageCount } from "@/data/downloadHub/fetchers";
import { finishSiteLoad } from "@/data/downloadHub/siteLoadMonitoring";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Card, useToast } from "../ui";
import ProductDetailCard from "./ProductDetail";
import FolderComponent from "./FolderComponent";
import { DownloadHubSkeleton } from "./DownloadHubSkeleton";
import { Loader2 } from "lucide-react";
import { useUserSession } from "@/hooks/useUserSession";
import { isCustomerAccount } from "@/lib/accountRole";

type Props = {
  productId: string;
};

export default function ProductDetailClient({ productId }: Props) {
  const searchParams = useSearchParams();
  const siteId = searchParams?.get("siteId") ?? undefined;

  const targetId = productId || siteId || "";

  const { data, isLoading, isStreaming, error, isCurrentTarget } =
    useProgressiveProductDetail(targetId, siteId);

  const { showToast } = useToast();
  const { user } = useUserSession();
  const isCustomer = isCustomerAccount(user?.accountType);

  useEffect(() => {
    if (error) {
      showToast("Error while fetching product Details", "error");
    }
  }, [error]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!siteId || targetId !== siteId || !isCurrentTarget || isLoading) return;
    if (error) {
      finishSiteLoad(siteId, "error");
    } else if (data && (getPackageCount(data) > 0 || !isStreaming)) {
      finishSiteLoad(siteId, "success");
    }
  }, [siteId, targetId, isCurrentTarget, isLoading, isStreaming, error, data]);

  // Skeleton only shows while Page 1 is loading! Unmounts as soon as Page 1 arrives.
  if (isLoading) {
    return <DownloadHubSkeleton />;
  }

  if (error) {
    return (
      <div className="text-sm space-y-8">
        <Card
          className={`rounded-2xl border-neutral-200 overflow-hidden`}
        >
          <div className="p-4" role="alert">
            <h3 className="tracking-wider uppercase font-semibold text-red-600">
              Failed to load product: {error?.message}
            </h3>
          </div>
        </Card>
      </div>
    );
  }

  if (!targetId) {
    return <FolderComponent />;
  }

  if (!data) {
    return (
      <div className="text-sm text-neutral-600 space-y-8">
        <Card
          className={`rounded-2xl border-neutral-200 overflow-hidden`}
        >
          <div className="p-4" role="alert">
            <h3 className="tracking-wider uppercase font-semibold text-neutral-600">
              Product not found.
            </h3>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="relative">
      {isStreaming && (
        <div className="mb-3 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-lg flex items-center justify-between text-xs text-blue-700 dark:text-blue-300 animate-fadeIn">
          <div className="flex items-center gap-2 font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Loading additional packages in the background...</span>
          </div>
          <span className="text-blue-500 text-[11px]">You can explore loaded packages now</span>
        </div>
      )}
      <ProductDetailCard product={data} isCustomer={isCustomer} />
    </div>
  );
}

