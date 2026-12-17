"use client";

import { useEffect, useState, useRef } from "react";
import { fetchProductOrSiteDetail, getPackageCount, SiteDetailProgressCallback } from "@/data/downloadHub/fetchers";
import { ProductDetail } from "@/types/downloadHub";
import { useQueryClient } from "@tanstack/react-query";

interface UseProgressiveProductDetailResult {
  data: ProductDetail | null;
  isLoading: boolean;
  isStreaming: boolean;
  streamingPage: number;
  error: Error | null;
  isCurrentTarget: boolean;
}

export function useProgressiveProductDetail(
  targetId: string,
  siteId?: string,
): UseProgressiveProductDetailResult {
  const queryClient = useQueryClient();
  const [data, setData] = useState<ProductDetail | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(targetId));
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamingPage, setStreamingPage] = useState<number>(1);
  const [error, setError] = useState<Error | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);

  // Keep track of current target to ignore stale async events
  const currentKeyRef = useRef<string>(`${targetId}__${siteId || ""}`);

  useEffect(() => {
    const key = `${targetId}__${siteId || ""}`;
    currentKeyRef.current = key;

    if (!targetId) {
      setData(null);
      setIsLoading(false);
      setIsStreaming(false);
      setError(null);
      setResultKey(null);
      return;
    }

    // Check if React Query already has cached data
    const queryKey = ["productOrSite", targetId, siteId];
    const cachedData = queryClient.getQueryData<ProductDetail>(queryKey);

    if (cachedData && cachedData.components && cachedData.components.length > 0 && !cachedData.isStreaming) {
      setData(cachedData);
      setIsLoading(false);
      setIsStreaming(false);
      setError(null);
      setResultKey(key);
      return;
    }

    setIsLoading(true);
    setIsStreaming(false);
    setError(null);

    let isSubscribed = true;
    const abortController = new AbortController();

    const handleProgress: SiteDetailProgressCallback = (partialDetail, meta) => {
      if (!isSubscribed || currentKeyRef.current !== key || abortController.signal.aborted) return;

      // The moment first page components arrive, unmount skeleton!
      setIsLoading(false);
      setIsStreaming(!meta.isDone);
      setStreamingPage(meta.page);
      setData(partialDetail);
      setResultKey(key);
      queryClient.setQueryData(queryKey, partialDetail);
      if (siteId) {
        queryClient.setQueryData(["sitePackageCount", siteId], getPackageCount(partialDetail));
      }
    };

    fetchProductOrSiteDetail(targetId, siteId, handleProgress, abortController.signal)
      .then((finalDetail) => {
        if (!isSubscribed || currentKeyRef.current !== key || abortController.signal.aborted) return;
        setIsLoading(false);
        setIsStreaming(false);
        setData(finalDetail);
        setResultKey(key);
        queryClient.setQueryData(queryKey, finalDetail);
        if (siteId) {
          queryClient.setQueryData(["sitePackageCount", siteId], getPackageCount(finalDetail));
        }
      })
      .catch((err) => {
        if (!isSubscribed || currentKeyRef.current !== key || abortController.signal.aborted) return;
        setIsLoading(false);
        setIsStreaming(false);
        setError(err instanceof Error ? err : new Error(String(err)));
        setResultKey(key);
      });

    return () => {
      isSubscribed = false;
      abortController.abort();
    };
  }, [targetId, siteId, queryClient]);

  return {
    data,
    isLoading,
    isStreaming,
    streamingPage,
    error,
    isCurrentTarget: resultKey === `${targetId}__${siteId || ""}`,
  };
}
