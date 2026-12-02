export interface ArticleItem {
  id: string;
  article_number: string;
  title: string;
  product: string;
  article_type: string;
  view_id: string;
  path: string;
  published_date?: string | null;
  attachments?: string[];
  bookmarked?: string;
  recent?: string;
  trending?: string;
}

/** GET /api/articles/{article_number}: one list row's metadata for the article view page. */
export type ArticleDetails = Omit<ArticleItem, "id" | "bookmarked" | "recent" | "trending">;

export interface ArticlesTableProps {
  data: ArticleItem[];
  loading?: boolean;
  sortConfig: { key: keyof ArticleItem; direction: "asc" | "desc" } | null;
  onSort: (key: keyof ArticleItem) => void;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
    setPage: (page: number) => void;
    setItemsPerPage: (count: number) => void;
  };
}

export interface ArticlesPaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  itemsPerPage: number;
  setPage: (page: number) => void;
  setItemsPerPage: (count: number) => void;
}

export interface ArticlesResponse {
  prefix: string;
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  source?: string | null;
  items: ArticleItem[];
}

/** Server-side pagination meta from GET /api/articles/index. */
export interface ArticlesPageMeta {
  totalItems: number;
  totalPages: number;
}

/** One row of GET /api/documents (migrated Knowledgebase/Documents). */
export interface DocumentItem {
  id: string;
  view_id: string;
  path: string;
  title: string;
  /** Page metadata when present, otherwise the <Product> path segment. */
  product: string | null;
  /** The <Release> path segment, e.g. "X-2025.12". */
  release: string | null;
  /** "PDF" or "HTML". */
  document_type: string | null;
}

/** GET /api/documents/{view_id}: one document's metadata for the document view page. */
export type DocumentDetails = Omit<DocumentItem, "id">;

export interface DocumentsResponse {
  prefix: string;
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  items: Omit<DocumentItem, "id">[];
}

export interface UseKnowledgebaseServiceReturn {
  articles: ArticleItem[];
  articlesPageMeta: ArticlesPageMeta;
  loading: boolean;
  hasAccess: boolean;
  error: string | null;
  fetchArticles: (params: { page: number; pageSize: number; search?: string }) => Promise<void>;
  clearError: () => void;
  documents: DocumentItem[];
  documentsPageMeta: ArticlesPageMeta;
  fetchDocuments: (params: { page: number; pageSize: number; search?: string }) => Promise<void>;
}


export interface ArticleLink {
  text: string;
  href: string;
  source_anchor: string | null;
  target_view_id: string | null;
  target_path: string | null;
  target_article_number: string | null;
  target_article_type: string | null;
  target_title: string | null;
}

export interface ArticleData {
  view_id: string;
  path: string;
  article_number: string;
  article_type: string;
  title: string;
  count: number;
  links: ArticleLink[];
}