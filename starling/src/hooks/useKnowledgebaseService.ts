"use client";

import { useState, useCallback, useRef } from "react";
import { ArticleItem, ArticlesPageMeta, ArticlesResponse, DocumentItem, DocumentsResponse, UseKnowledgebaseServiceReturn } from "@/types/articles";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";

export function useKnowledgebaseService(): UseKnowledgebaseServiceReturn {
  const [articles, setArticles] = useState<ArticleItem[]>([]);
  const [articlesPageMeta, setArticlesPageMeta] = useState<ArticlesPageMeta>({ totalItems: 0, totalPages: 0 });
  // Ignore responses from superseded page requests (fast page/size clicks).
  const latestArticlesRequest = useRef(0);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [documentsPageMeta, setDocumentsPageMeta] = useState<ArticlesPageMeta>({ totalItems: 0, totalPages: 0 });
  const latestDocumentsRequest = useRef(0);
  const [loading, setLoading] = useState(false);
  const [hasAccess, setHasAccess] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const handleResponse = async <T,>(response: Response): Promise<T> => {
    if (!response.ok) {
      if (response.status === 401) {
        setHasAccess(false);
        throw new Error("Not authenticated");
      }
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.message || `Request failed: ${response.status}`,
      );
    }
    return response.json();
  };

  const fetchArticles = useCallback(async ({ page, pageSize, search }: { page: number; pageSize: number; search?: string }) => {
    const requestId = ++latestArticlesRequest.current;
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      // Backend matches title, product, or article number (case-insensitive) across all articles.
      if (search) params.set("search", search);
      const response = await http.get(`${API_ENDPOINTS.GET_ALL_ARTICLES}?${params.toString()}`);
      const data = await handleResponse<ArticlesResponse>(response);
      if (requestId !== latestArticlesRequest.current) return;

      const mappedItems = (data.items || []).map((item: any) => ({
        ...item,
        id: item.article_number || item.id,
      }));
      setArticles(mappedItems);
      setArticlesPageMeta({ totalItems: data.count ?? 0, totalPages: data.total_pages ?? 0 });
    } catch (err: any) {
      if (requestId !== latestArticlesRequest.current) return;
      setArticles([]);
      setArticlesPageMeta({ totalItems: 0, totalPages: 0 });
      setError(err.message || "Failed to fetch articles");
    } finally {
      if (requestId === latestArticlesRequest.current) setLoading(false);
    }
  }, []);

  const fetchDocuments = useCallback(async ({ page, pageSize, search }: { page: number; pageSize: number; search?: string }) => {
    const requestId = ++latestDocumentsRequest.current;
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams({
        prefer_content_pages: "true",
        page: String(page),
        page_size: String(pageSize),
      });
      // Backend matches product, release, or the file-name title (case-insensitive) across all documents.
      if (search) params.set("search", search);
      const response = await http.get(`${API_ENDPOINTS.KB_DOCUMENTS}?${params.toString()}`);
      const data = await handleResponse<DocumentsResponse>(response);
      if (requestId !== latestDocumentsRequest.current) return;

      setDocuments(
        (data.items || [])
          .filter((item) => item.view_id)
          .map((item) => ({ ...item, id: item.view_id, title: item.title || "Untitled Document" }))
      );
      setDocumentsPageMeta({ totalItems: data.count ?? 0, totalPages: data.total_pages ?? 0 });
    } catch (err: any) {
      if (requestId !== latestDocumentsRequest.current) return;
      setDocuments([]);
      setDocumentsPageMeta({ totalItems: 0, totalPages: 0 });
      setError(err.message || "Failed to load documents.");
    } finally {
      if (requestId === latestDocumentsRequest.current) setLoading(false);
    }
  }, []);

  return {
    articles,
    articlesPageMeta,
    documents,
    documentsPageMeta,
    loading,
    hasAccess,
    error,
    fetchArticles,
    fetchDocuments,
    clearError,
  };
}
