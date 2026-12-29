import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import { unmarshalDynamoDB } from "@/data/downloadHub/fetchers";

type ProductCursor = Record<string, unknown> | null;

export type ProductExplorerLmd = "" | "MIPS" | "SNPS";

export interface ProductExplorerProduct {
  productId: string;
  name: string;
  productLine: string;
  productFamily: string;
  componentIds: string[];
  componentCount: number;
  componentsMapped?: Array<{
    componentId: string;
    componentName: string;
  }>;
}

export interface ProductExplorerComponent {
  id: string;
  componentId?: string;
  name: string;
  artifactPaths: string[];
}

export interface ProductExplorerBofFeature {
  name: string;
  versions: string;
  versionDescription: string;
  status: string;
  primaryDaemon: string;
  primaryFeature: string;
}
interface ProductPage {
  products: ProductExplorerProduct[];
  lastEvaluatedKey?: ProductCursor;
}

interface ProductDetailComponent {
  componentId?: string;
  componentName?: string;
  componentFriendlyName?: string;
  component_friendly_name?: string;
  name?: string;
  artifactPaths?: string[];
}

interface ProductDetailResponse {
  product?: { components?: ProductDetailComponent[] };
  data?: { components?: ProductDetailComponent[] };
  components?: ProductDetailComponent[];
}

interface BofFeaturesResponse {
  success: boolean;
  material: string;
  count: number;
  features: ProductExplorerBofFeature[];
}

const PRODUCT_PAGE_SIZE = 50;

const asString = (value: unknown): string => {
  const unwrapped = unmarshalDynamoDB(value);
  return unwrapped == null ? "" : String(unwrapped);
};

const asStringList = (value: unknown): string[] => {
  const unwrapped = unmarshalDynamoDB(value);
  if (Array.isArray(unwrapped)) {
    return unwrapped
      .map((entry) => asString(entry))
      .filter((entry) => entry.length > 0);
  }
  const single = asString(unwrapped);
  return single ? [single] : [];
};

const normalizeProduct = (raw: unknown): ProductExplorerProduct | null => {
  const product = unmarshalDynamoDB(raw) as Record<string, unknown> | null;
  if (!product || typeof product !== "object") return null;

  const productId = asString(product.productId ?? product.product_id);
  if (!productId) return null;

  const mapped = Array.isArray(product.componentsMapped)
    ? product.componentsMapped.map((entry) => {
        const mappedEntry = unmarshalDynamoDB(entry) as Record<string, unknown>;
        return {
          componentId: asString(mappedEntry?.componentId),
          componentName: asString(mappedEntry?.componentName),
        };
      })
    : undefined;

  const componentIds = asStringList(product.componentIds ?? product.components);
  return {
    productId,
    name: asString(product.name ?? product.product_name),
    productLine: asString(product.productLine ?? product.product_line),
    productFamily: asString(product.productFamily ?? product.product_family),
    componentIds,
    componentCount:
      typeof product.componentCount === "number"
        ? product.componentCount
        : componentIds.length,
    componentsMapped: mapped,
  };
};

const buildProductsUrl = (
  query: string,
  lmd: ProductExplorerLmd,
  lastKey: ProductCursor,
): string => {
  const params = new URLSearchParams({ limit: String(PRODUCT_PAGE_SIZE) });
  const backendQuery = query.trim();
  if (backendQuery) params.set("query", backendQuery);
  if (lmd) params.set("lmd", lmd);
  if (lastKey) params.set("last_key", JSON.stringify(lastKey));
  return `${API_ENDPOINTS.FNO_ATLAS_PRODUCTS}?${params.toString()}`;
};

const fetchProductsPage = async (
  query: string,
  lmd: ProductExplorerLmd,
  lastKey: ProductCursor,
  signal: AbortSignal,
): Promise<ProductPage> => {
  const response = await http.get(buildProductsUrl(query, lmd, lastKey), { signal });
  if (!response.ok) {
    throw new Error(`Failed to fetch products (${response.status}).`);
  }

  const page = unmarshalDynamoDB(await response.json()) as ProductPage;
  if (!Array.isArray(page.products)) {
    throw new Error("The product list response has an unexpected format.");
  }

  return {
    products: page.products
      .map((product) => normalizeProduct(product))
      .filter((product): product is ProductExplorerProduct => product != null),
    lastEvaluatedKey: page.lastEvaluatedKey ?? null,
  };
};

const fetchTotalProducts = async (signal: AbortSignal): Promise<number> => {
  const response = await http.get(API_ENDPOINTS.FNO_ATLAS_PRODUCTS_COUNT, { signal });
  if (!response.ok) {
    throw new Error(`Failed to fetch product count (${response.status}).`);
  }

  const { totalCount } = (await response.json()) as { totalCount?: number };
  if (typeof totalCount !== "number") {
    throw new Error("The product count response has an unexpected format.");
  }

  return totalCount;
};

const fetchProductComponents = async (
  productId: string,
  signal: AbortSignal,
): Promise<ProductExplorerComponent[]> => {
  const response = await http.get(
    `${API_ENDPOINTS.PRODUCT_BY_ID}/${encodeURIComponent(productId)}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch components (${response.status}).`);
  }

  const data = unmarshalDynamoDB(await response.json()) as ProductDetailResponse;
  const rawComponents =
    data.product?.components ?? data.data?.components ?? data.components;
  if (!Array.isArray(rawComponents)) {
    throw new Error("The component response has an unexpected format.");
  }

  return rawComponents.map((component, index) => {
    const normalized = unmarshalDynamoDB(component) as ProductDetailComponent;
    const componentId = asString(normalized.componentId) || undefined;
    return {
      id: componentId || `${productId}-${index}`,
      componentId,
      name:
        asString(normalized.componentName) ||
        asString(normalized.componentFriendlyName) ||
        asString(normalized.component_friendly_name) ||
        asString(normalized.name) ||
        componentId ||
        `Component ${index + 1}`,
      artifactPaths: asStringList(normalized.artifactPaths),
    };
  });
};

const fetchBofFeatures = async (
  material: string,
  signal: AbortSignal,
): Promise<ProductExplorerBofFeature[]> => {
  const response = await http.get(
    API_ENDPOINTS.PRODUCT_BOF_BY_MATERIAL(material),
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch BOF features (${response.status}).`);
  }

  const data = (await response.json()) as BofFeaturesResponse;
  if (!Array.isArray(data.features)) {
    throw new Error("The BOF response has an unexpected format.");
  }
  return data.features;
};

const getBofMaterial = (productId:string): string =>
    productId.replace(/-1$/ , "-0")

export function useProductComponentExplorer(
  searchQuery: string,
  selectedProductId: string,
  lmd: ProductExplorerLmd = "",
) {
  const productsQuery = useInfiniteQuery({
    queryKey: ["product-component-explorer", searchQuery, lmd],
    queryFn: ({ pageParam, signal }) =>
      fetchProductsPage(searchQuery, lmd, pageParam, signal),
    initialPageParam: null as ProductCursor,
    getNextPageParam: (lastPage) => lastPage.lastEvaluatedKey ?? undefined,
    // Always re-sync with the database when the page is (re)opened.
    staleTime: 0,
  });

  // Total records in the table: independent of the search, so it is fetched once
  // per page load/refetch rather than on every keystroke. It is pinned to
  // mount/refresh only — never on window focus or a poll interval — so loading
  // more product pages never re-runs the expensive count scan.
  const totalQuery = useQuery({
    queryKey: ["product-component-explorer-total"],
    queryFn: ({ signal }) => fetchTotalProducts(signal),
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  // Pagination is on-demand only: the first page loads on open/search, and each
  // subsequent page loads only when the user scrolls near the bottom (see
  // ProductExplorer's scroll handler). Nothing auto-fetches further pages here.
  const componentsQuery = useQuery({
    queryKey: ["product-component-explorer-components", selectedProductId],
    queryFn: ({ signal }) =>
      fetchProductComponents(selectedProductId, signal),
    enabled: Boolean(selectedProductId),
    staleTime: 0,
  });

  const bofFeaturesQuery = useQuery({
    queryKey: ["product-component-explorer-bof", getBofMaterial(selectedProductId)],
    queryFn: ({ signal }) =>
      fetchBofFeatures(getBofMaterial(selectedProductId), signal),
    enabled: Boolean(selectedProductId),
    staleTime: 0,
  });

  const products = useMemo(
    () =>
      Array.from(
        new Map(
          (productsQuery.data?.pages.flatMap((page) => page.products) ?? []).map(
            (product) => [product.productId, product],
          ),
        ).values(),
      ),
    [productsQuery.data],
  );

  const loadedCount = products.length;
  const totalRecords = totalQuery.data ?? null;

  return {
    products,
    loadedCount,
    totalRecords,
    productsQuery,
    components: componentsQuery.data ?? [],
    componentsQuery,
    bofFeatures: bofFeaturesQuery.data ?? [],
    bofFeaturesQuery,
  };
}
