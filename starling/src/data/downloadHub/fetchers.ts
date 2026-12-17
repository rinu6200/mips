import type {
  ProductDetail,
  ProductComponent,
  ComponentFolder,
  ComponentFile,
  EntitlementProductsPage,
  AccountSite,
  ProductItem,
  PartnerShareResponse,
} from "@/types/downloadHub";
import { API_ENDPOINTS } from "@/config/api";
import { BACKEND_USER_SESSION_KEY } from "@/config/constants";
import { httpRequest } from "@/lib/http";
import { isCustomerAccount } from "@/lib/accountRole";

const DEFAULT_TIMEOUT_MS = 90000;

const ENTITLEMENT_ORDERS_BATCH_SIZE = (() => {
  const raw = process.env.NEXT_PUBLIC_ENTITLEMENT_ORDERS_BATCH_SIZE;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
})();

async function fetchJSONWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
  userSignal?: AbortSignal,
) {
  if (userSignal?.aborted) {
    throw new Error("Request aborted");
  }
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);

  const onUserAbort = () => controller.abort();
  if (userSignal) {
    userSignal.addEventListener("abort", onUserAbort, { once: true });
  }

  try {
    const res = await httpRequest(String(input), {
      ...(init || {}),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const detail =
        (json as any)?.detail || res.statusText || "Request failed";
      throw new Error(detail);
    }
    return json;
  } catch (err: any) {
    if (userSignal?.aborted) {
      throw new Error("Request aborted");
    }
    if (err?.name === "AbortError") {
      throw new Error("Request timed out");
    }
    throw err;
  } finally {
    clearTimeout(id);
    if (userSignal) {
      userSignal.removeEventListener("abort", onUserAbort);
    }
  }
}

export async function fetchSiteIds(): Promise<AccountSite[]> {
  const jsonResponse = await fetchJSONWithTimeout(`${API_ENDPOINTS.SITE_IDS}`, {
    method: "GET",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    credentials: "include",
  });

  const accountIds =
    jsonResponse && typeof jsonResponse === "object"
      ? (jsonResponse as any).accountIds || (jsonResponse as any).account_ids
      : undefined;

  // If accountIds is not an array or is empty, return empty list (no sites)
  if (!Array.isArray(accountIds) || accountIds.length === 0) return [];

  return (accountIds as Array<{ id: string; name: string }>).map((item) => {
    const id = String(item.id).trim();
    let name = String(item.name || id).trim();
    if (name && !name.startsWith(`${id}-`) && name !== id) {
      name = `${id}-${name}`;
    }
    return {
      id,
      name,
    };
  });
}

export function unmarshalDynamoDB(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val !== "object") return val;

  const keys = Object.keys(val);
  if (keys.length === 1) {
    const key = keys[0];
    if (key === "S" && typeof val.S === "string") return val.S;
    if (key === "N") return typeof val.N === "number" ? val.N : String(val.N);
    if (key === "BOOL" && typeof val.BOOL === "boolean") return val.BOOL;
    if (key === "NULL") return null;
    if (key === "M" && typeof val.M === "object") return unmarshalDynamoDB(val.M);
    if (key === "L" && Array.isArray(val.L)) return val.L.map(unmarshalDynamoDB);
    if (key === "SS" && Array.isArray(val.SS)) return val.SS;
    if (key === "NS" && Array.isArray(val.NS)) return val.NS;
  }

  if (Array.isArray(val)) {
    return val.map(unmarshalDynamoDB);
  }

  const res: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    res[k] = unmarshalDynamoDB(v);
  }
  return res;
}

const productDetailPromiseCache = new Map<string, Promise<ProductDetail>>();

export const findProductById = (
  productId: string,
  signal?: AbortSignal,
): Promise<ProductDetail> => {
  if (!productId || productId.trim() === "") {
    return Promise.resolve({ name: "", productId: "", productDescription: "", components: [] });
  }
  const cleanId = productId.trim();
  const cached = productDetailPromiseCache.get(cleanId);
  if (cached) return cached;

  const promise = (async () => {
    try {
      const jsonResponse = await fetchJSONWithTimeout(
        `${API_ENDPOINTS.PRODUCT_BY_ID}/${cleanId}`,
        {
          method: "GET",
          headers: { "content-type": "application/json" },
          credentials: "include",
        },
        DEFAULT_TIMEOUT_MS,
        signal,
      );

      const rawUnmarshaled: any = unmarshalDynamoDB(
        (jsonResponse as any)?.product || (jsonResponse as any)?.data || jsonResponse || {},
      );
      const raw: any = rawUnmarshaled || {};

      // Resolve list of components/deliverables across various API shapes
      let componentsArr: any[] = [];
      if (Array.isArray(raw.components)) {
        componentsArr = raw.components;
      } else if (Array.isArray(raw.deliverables)) {
        componentsArr = raw.deliverables;
      } else if (Array.isArray(raw.items)) {
        componentsArr = raw.items;
      } else if (Array.isArray(raw)) {
        componentsArr = raw;
      } else if (Array.isArray((jsonResponse as any)?.items)) {
        componentsArr = unmarshalDynamoDB((jsonResponse as any).items);
      } else if (Array.isArray((jsonResponse as any)?.deliverables)) {
        componentsArr = unmarshalDynamoDB((jsonResponse as any).deliverables);
        /* istanbul ignore next -- fallback when jsonResponse is direct array without raw */
      } else if (Array.isArray(jsonResponse)) {
        /* istanbul ignore next */
        componentsArr = unmarshalDynamoDB(jsonResponse);
      } else if (
        raw &&
        typeof raw === "object" &&
        (raw.componentId || raw.DeliverableId || raw.component_friendly_name)
      ) {
        componentsArr = [raw];
      }

      const extractDate = (obj: any): string | undefined => {
        if (!obj || typeof obj !== "object") return undefined;

        const unpack = (val: any): string | undefined => {
          if (val === undefined || val === null) return undefined;
          if (typeof val === "string") {
            const trimmed = val.trim();
            return trimmed.length > 0 ? trimmed : undefined;
          }
          if (typeof val === "number") {
            return String(val);
          }
          if (typeof val === "object") {
            // DynamoDB AttributeValue format: { S: "2026-..." } or { N: "172..." }
            if (typeof val.S === "string" && val.S.trim().length > 0) return val.S.trim();
            if (typeof val.N === "string" && val.N.trim().length > 0) return val.N.trim();
            if (typeof val.N === "number") return String(val.N);
          }
          return undefined;
        };

        const candidateKeys = [
          "DeliverablePostedDate",
          "deliverablePostedDate",
          "deliverable_posted_date",
          "Deliverable_Posted_Date",
          "DeliverablePosteddate",
          "deliverableposteddate",
          "PostedDate",
          "postedDate",
          "posted_date",
          "DeliverableDate",
          "deliverableDate",
          "deliverable_date",
          "ReleaseDate",
          "releaseDate",
          "release_date",
          "CreationDate",
          "creationDate",
          "creation_date",
          "CreatedDate",
          "createdDate",
          "created_date",
          "CreatedAt",
          "createdAt",
          "created_at",
          "DeliveryDate",
          "deliveryDate",
          "delivery_date",
          "LastModifiedDate",
          "lastModifiedDate",
          "last_modified_date",
          "LastModified",
          "lastModified",
          "PublishDate",
          "publishDate",
          "publish_date",
          "Date",
          "date",
        ];

        for (const key of candidateKeys) {
          const extracted = unpack(obj[key]);
          if (extracted) return extracted;
        }

        return undefined;
      };

      const productDate = extractDate(raw);

      // Added normalisation to handle cases where arrays empty or no response
      const normalizedComponents: ProductComponent[] = (componentsArr as any[]).map(
        (itemRaw: any) => {
          const c: any = unmarshalDynamoDB(itemRaw) || {};
          let compDate = extractDate(c) || productDate;
          const normalizedFolders: ComponentFolder[] = [];

          // 1. If folders is already an array of ComponentFolder
          if (Array.isArray(c?.folders)) {
            for (const f of c.folders) {
              const version = typeof f?.version === "string" ? f.version : "";
              const folderDate = extractDate(f) || compDate;
              const filesArr = Array.isArray(f?.files) ? f.files : [];
              const files: ComponentFile[] = filesArr
                .filter((x: any) => x && typeof x === "object")
                .map((x: any) => {
                  const name = typeof x?.name === "string" ? x.name : "";
                  const url =
                    typeof x?.url === "string"
                      ? x.url
                      : typeof x?.path === "string"
                        ? x.path
                        : "";
                  const fileDate = extractDate(x) || folderDate || compDate;
                  if (!compDate && fileDate) {
                    compDate = fileDate;
                  }
                  const fileObj: ComponentFile = { name, url };
                  if (fileDate) {
                    fileObj.date = fileDate;
                    fileObj.deliverablePostedDate = fileDate;
                  }
                  return fileObj;
                });

              const folderObj: ComponentFolder = { version, files };
              if (folderDate) {
                folderObj.date = folderDate;
                folderObj.deliverablePostedDate = folderDate;
              }
              normalizedFolders.push(folderObj);
            }
          }

          // 2. Extract from file_metadata.folders or folders object map
          let meta = c?.file_metadata;
          if (typeof meta === "string") {
            try {
              meta = JSON.parse(meta);
            } catch {
              // ignore
            }
          }
          meta = unmarshalDynamoDB(meta);

          const foldersMap =
            meta?.folders && typeof meta.folders === "object" && !Array.isArray(meta.folders)
              ? meta.folders
              : c?.folders && typeof c.folders === "object" && !Array.isArray(c.folders)
                ? c.folders
                : meta && typeof meta === "object" && !Array.isArray(meta) && !meta.files
                  ? meta
                  : null;

          if (normalizedFolders.length === 0 && foldersMap) {
            for (const [folderVersion, filesListRaw] of Object.entries(foldersMap)) {
              if (!Array.isArray(filesListRaw)) continue;
              const folderDate = compDate;
              const files: ComponentFile[] = (filesListRaw as any[])
                .filter((x) => x && typeof x === "object")
                .map((x) => {
                  const name =
                    typeof x?.name === "string"
                      ? x.name
                      : typeof x?.filename === "string"
                        ? x.filename
                        : "";
                  const url =
                    typeof x?.url === "string"
                      ? x.url
                      : typeof x?.path === "string"
                        ? x.path
                        : "";
                  const fileDate = extractDate(x) || folderDate || compDate;
                  if (!compDate && fileDate) {
                    compDate = fileDate;
                  }
                  const fileObj: ComponentFile = { name, url };
                  if (fileDate) {
                    fileObj.date = fileDate;
                    fileObj.deliverablePostedDate = fileDate;
                  }
                  return fileObj;
                });

              const folderObj: ComponentFolder = {
                version: folderVersion || "MIPS",
                files,
              };
              if (folderDate) {
                folderObj.date = folderDate;
                folderObj.deliverablePostedDate = folderDate;
              }
              normalizedFolders.push(folderObj);
            }
          }

          // 3. Fallback if c.folders was empty but c has direct Link or files or meta has files
          if (normalizedFolders.length === 0 && (c?.Link || c?.url || c?.path)) {
            const link = c?.Link || c?.url || c?.path || "";
            const fileObj: ComponentFile = {
              name:
                typeof c?.component_friendly_name === "string"
                  ? c.component_friendly_name
                  : typeof c?.componentName === "string"
                    ? c.componentName
                    : "Download",
              url: link,
            };
            if (compDate) {
              fileObj.date = compDate;
              fileObj.deliverablePostedDate = compDate;
            }
            const folderObj: ComponentFolder = {
              version: "MIPS",
              files: [fileObj],
            };
            if (compDate) {
              folderObj.date = compDate;
              folderObj.deliverablePostedDate = compDate;
            }
            normalizedFolders.push(folderObj);
          } else if (
            normalizedFolders.length === 0 &&
            (Array.isArray(c?.files) || Array.isArray(meta?.files))
          ) {
            const rawFiles = Array.isArray(c?.files) ? c.files : meta.files;
            const files: ComponentFile[] = (rawFiles as any[]).map((x: any) => {
              const fileDate = extractDate(x) || compDate;
              const fileObj: ComponentFile = {
                name: typeof x?.name === "string" ? x.name : "",
                url: typeof x?.url === "string" ? x.url : typeof x?.path === "string" ? x.path : "",
              };
              if (fileDate) {
                fileObj.date = fileDate;
                fileObj.deliverablePostedDate = fileDate;
              }
              return fileObj;
            });
            const folderObj: ComponentFolder = {
              version: "MIPS",
              files,
            };
            if (compDate) {
              folderObj.date = compDate;
              folderObj.deliverablePostedDate = compDate;
            }
            normalizedFolders.push(folderObj);
          }

          // If compDate was not on c itself, find the first available date from folders/files
          if (!compDate) {
            for (const f of normalizedFolders) {
              if (f.date) {
                compDate = f.date;
                break;
              }
              for (const file of f.files) {
                if (file.date) {
                  compDate = file.date;
                  break;
                }
              }
              if (compDate) break;
            }
          }

          const rawProductCode = raw.productId || raw.productCode || "";
          const existingProductCodes = Array.isArray(c?.productCodes) ? c.productCodes : [];
          const combinedCodes = Array.from(
            new Set([rawProductCode, ...existingProductCodes].filter(Boolean)),
          );

          const compObj: ProductComponent = {
            componentName: c?.componentName ?? c?.component_friendly_name ?? "General",
            productCodes: combinedCodes,
            folders: normalizedFolders,
          };
          if (compDate) {
            compObj.date = compDate;
            compObj.deliverablePostedDate = compDate;
          }
          return compObj;
        },
      );


      const product: ProductDetail = {
        name: raw.name,
        productId: raw.productId,
        productDescription: raw.productDescription,
        components: normalizedComponents,
      };

      return product;
    } catch (err) {
      productDetailPromiseCache.delete(cleanId);
      throw err;
    }
  })();

  productDetailPromiseCache.set(cleanId, promise);
  return promise;
};

export async function fetchEntitlementProductsPage(
  pageNumber: number = 1,
  siteId?: string,
  signal?: AbortSignal,
): Promise<EntitlementProductsPage> {
  const url = `${API_ENDPOINTS.ENTITLEMENT_ORDERS_PAGINATED}?batchSize=${ENTITLEMENT_ORDERS_BATCH_SIZE}&pageNumber=${pageNumber}${siteId ? `&siteId=${encodeURIComponent(siteId)}` : ""
    }`;

  const jsonResponse = await fetchJSONWithTimeout(
    url,
    {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      credentials: "include",
      body: JSON.stringify(siteId ? { accountIds: [siteId] } : {}),
    },
    DEFAULT_TIMEOUT_MS,
    signal,
  );

  return (
    (jsonResponse as EntitlementProductsPage) || {
      success: false,
      pageNumber,
      batchSize: ENTITLEMENT_ORDERS_BATCH_SIZE,
      hasMore: false,
      products: {},
    }
  );
}

export async function fetchAllPagesSequential(
  siteId?: string,
  onProgress?: (count: number, items: ProductItem[]) => void,
  signal?: AbortSignal,
): Promise<ProductItem[]> {
  const merged = new Map<string, ProductItem>();
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    if (signal?.aborted) break;

    const res: EntitlementProductsPage = await fetchEntitlementProductsPage(
      page,
      siteId,
      signal,
    );
    if (!res || res.success === false || signal?.aborted) break;

    const products = res.products || {};
    for (const [id, rawP] of Object.entries(products)) {
      const p = rawP as { productId: string; productName: string; productLine: string; productFamily: string };
      if (!merged.has(id)) {
        merged.set(id, {
          productId: p.productId,
          partId: id,
          name: p.productName,
          productLine: p.productLine,
          productFamily: p.productFamily,
        });
      }
    }

    if (onProgress && !signal?.aborted) {
      onProgress(merged.size, Array.from(merged.values()));
    }

    hasMore = Boolean(res.hasMore);
    page += 1;
  }

  return Array.from(merged.values());
}

export async function checkIsMipsSite(siteId: string, items?: ProductItem[]): Promise<boolean> {
  if (items && items.length > 0) {
    const hasMipsProducts = items.some(
      (item) =>
        item.productLine?.toLowerCase().includes("mips") ||
        item.productFamily?.toLowerCase().includes("mips") ||
        (item.name && item.name.toLowerCase().includes("mips") && !item.name.toLowerCase().includes("license")),
    );
    if (hasMipsProducts) return true;
  }

  /* istanbul ignore next -- defensive fallback in node environment */
  if (typeof window !== "undefined") {
    try {
      let groups: string[] = [];
      const stored = sessionStorage.getItem(BACKEND_USER_SESSION_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        groups = parsed?.groups || [];
      }

      if (!groups.length) {
        const res = await fetch("/api/auth/session", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          sessionStorage.setItem(BACKEND_USER_SESSION_KEY, JSON.stringify(data));
          groups = data?.groups || [];
        }
      }

      const cleanSiteId = siteId ? siteId.trim().toLowerCase() : "";
      for (const g of groups) {
        const lower = String(g).toLowerCase();
        if (
          lower.includes("mips") ||
          (cleanSiteId && lower.includes(cleanSiteId))
        ) {
          return true;
        }
      }
    } catch {
      // ignore
    }
  }

  return false;
}

export function checkIsCustomer(): boolean {
  if (typeof window !== "undefined") {
    try {
      const stored = sessionStorage.getItem(BACKEND_USER_SESSION_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return isCustomerAccount(parsed?.accountType);
      }
    } catch {
      // ignore
    }
  }
  return false;
}

export type SiteDetailProgressCallback = (
  partialDetail: ProductDetail,
  meta: { page: number; isDone: boolean; totalPages?: number },
) => void;

function mergeProductComponentsIntoMap(
  productDetails: PromiseSettledResult<ProductDetail>[],
  componentMap: Map<string, { folders: ComponentFolder[]; productCodes: Set<string> }>,
) {
  for (const res of productDetails) {
    if (res.status === "fulfilled" && res.value && Array.isArray(res.value.components)) {
      const parentPid = res.value.productId || "";
      for (const comp of res.value.components) {
        const compName = comp.componentName || "General";
        const existing = componentMap.get(compName) || {
          folders: [],
          productCodes: new Set<string>(),
        };

        if (parentPid) existing.productCodes.add(parentPid);
        if (Array.isArray(comp.productCodes)) {
          comp.productCodes.forEach((pc) => pc && existing.productCodes.add(pc));
        }

        const folderMap = new Map<string, ComponentFile[]>();
        for (const f of [...existing.folders, ...(comp.folders || [])]) {
          const version = f.version || "GA";
          const existingFiles = folderMap.get(version) || [];
          const mergedFiles = [...existingFiles];

          for (const file of f.files || []) {
            if (file && file.url && !mergedFiles.some((m) => m.url === file.url)) {
              mergedFiles.push(file);
            }
          }
          folderMap.set(version, mergedFiles);
        }

        const mergedFolders: ComponentFolder[] = Array.from(
          folderMap.entries(),
        ).map(([version, files]) => ({
          version,
          files,
        }));

        componentMap.set(compName, {
          folders: mergedFolders,
          productCodes: existing.productCodes,
        });
      }
    }
  }
}

function buildMergedComponents(
  componentMap: Map<string, { folders: ComponentFolder[]; productCodes: Set<string> }>,
): ProductComponent[] {
  return Array.from(componentMap.entries()).map(([componentName, data]) => ({
    componentName,
    productCodes: Array.from(data.productCodes),
    folders: data.folders,
  }));
}

export function getPackageCount(detail: ProductDetail | null | undefined): number {
  if (!detail) return 0;
  if (detail.isMips) {
    return Array.isArray(detail.mipsProducts) ? detail.mipsProducts.length : 0;
  }
  if (!Array.isArray(detail.components) || detail.components.length === 0) {
    return 0;
  }
  return detail.components.filter(
    (c) =>
      Boolean(c.isLoading) ||
      (Array.isArray(c.folders) &&
        c.folders.some((f) => Array.isArray(f.files) && f.files.length > 0)),
  ).length;
}

interface InFlightSiteDetail {
  promise: Promise<ProductDetail>;
  listeners: Set<SiteDetailProgressCallback>;
}

const siteDetailInFlightMap = new Map<string, InFlightSiteDetail>();

function toPartnerShareComponent(share: PartnerShareResponse): ProductComponent {
  return {
    componentName: "Partner Share Folder",
    productCodes: ["PARTNER-SHARE"],
    folders: share.folders || [],
    isPartnerShare: true,
    partnerTree: share.tree,
    partnerGroupName: share.groupName,
    totalCount: share.totalCount,
  };
}

export async function fetchPartnerShareFolder(
  siteId: string,
  signal?: AbortSignal,
): Promise<PartnerShareResponse | null> {
  const cleanSiteId = (siteId || "").trim();
  if (!cleanSiteId) return null;

  try {
    const url = API_ENDPOINTS.ARTIFACTORY_PARTNER_SHARE(cleanSiteId);
    const json = await fetchJSONWithTimeout(url, { method: "GET" }, 15000, signal);
    if (json && json.exists) {
      return json as PartnerShareResponse;
    }
    return null;
  } catch (err) {
    if (signal?.aborted) return null;
    return null;
  }
}

export function fetchSiteEntitlementProductDetail(
  siteId: string,
  onProgress?: SiteDetailProgressCallback,
  signal?: AbortSignal,
): Promise<ProductDetail> {
  const cleanSiteId = siteId ? siteId.trim() : "";
  if (!cleanSiteId) {
    return Promise.resolve({
      name: "",
      productId: "",
      productDescription: "",
      components: [],
      isMips: false,
    });
  }

  const inFlight = siteDetailInFlightMap.get(cleanSiteId);
  if (inFlight) {
    if (onProgress) {
      inFlight.listeners.add(onProgress);
      signal?.addEventListener("abort", () => {
        inFlight.listeners.delete(onProgress);
      });
    }
    return inFlight.promise;
  }

  const listeners = new Set<SiteDetailProgressCallback>();
  if (onProgress) {
    listeners.add(onProgress);
    signal?.addEventListener("abort", () => {
      listeners.delete(onProgress);
    });
  }

  const notifyProgress: SiteDetailProgressCallback = (detail, meta) => {
    listeners.forEach((listener) => {
      try {
        listener(detail, meta);
      } catch (err) {
        console.error("Progress listener error:", err);
      }
    });
  };

  const promise = (async () => {
    try {
      return await executeFetchSiteEntitlementProductDetail(cleanSiteId, notifyProgress, signal);
    } finally {
      siteDetailInFlightMap.delete(cleanSiteId);
    }
  })();

  siteDetailInFlightMap.set(cleanSiteId, { promise, listeners });
  return promise;
}

async function executeFetchSiteEntitlementProductDetail(
  siteId: string,
  onProgress?: SiteDetailProgressCallback,
  signal?: AbortSignal,
): Promise<ProductDetail> {
  const mergedItems = new Map<string, ProductItem>();
  const componentMap = new Map<
    string,
    { folders: ComponentFolder[]; productCodes: Set<string> }
  >();
  const processedProductIds = new Set<string>();

  const isCustomer = checkIsCustomer();
  let partnerComp: ProductComponent | null = null;
  let partnerShareResult: PartnerShareResponse | null = null;
  let hasPage1CheckedMips = false;

  let page = 1;
  let hasMore = true;
  let isMipsDetected = false;
  let latestDetail: ProductDetail = {
    name: `Site ${siteId}`,
    productId: siteId,
    productDescription: "",
    components: [],
    isMips: false,
    isCustomer,
    isStreaming: true,
    streamingPage: 1,
  };

  const getComponentsWithPartner = () => {
    const merged = buildMergedComponents(componentMap);
    if (isCustomer && partnerComp && !isMipsDetected && (partnerComp.totalCount ?? 0) > 0) {
      return [...merged, partnerComp];
    }
    return merged;
  };

  const partnerSharePromise = isCustomer
    ? fetchPartnerShareFolder(siteId, signal)
        .then((share) => {
          partnerShareResult = share;
          if (share && share.exists && (share.totalCount ?? 0) > 0) {
            partnerComp = toPartnerShareComponent(share);
            if (hasPage1CheckedMips && !isMipsDetected && !signal?.aborted) {
              latestDetail = {
                ...latestDetail,
                components: getComponentsWithPartner(),
                partnerShare: partnerShareResult || undefined,
              };
              if (onProgress) {
                onProgress(latestDetail, {
                  page: latestDetail.streamingPage || 1,
                  isDone: !latestDetail.isStreaming,
                });
              }
            }
          }
          return share;
        })
        .catch(() => null)
    : Promise.resolve(null);

  while (hasMore) {
    if (signal?.aborted) break;

    const res: EntitlementProductsPage = await fetchEntitlementProductsPage(
      page,
      siteId,
      signal,
    );
    if (signal?.aborted) break;
    if (!res || res.success === false) {
      // Only fail when nothing has been shown yet; keep partial results otherwise.
      if (page === 1 || getPackageCount(latestDetail) === 0) {
        throw new Error("Failed to load site entitlement products");
      }
      break;
    }

    const products = res.products || {};
    const newItemsThisPage: ProductItem[] = [];

    for (const [id, rawP] of Object.entries(products)) {
      const p = rawP as {
        productId: string;
        productName: string;
        productLine: string;
        productFamily: string;
      };
      if (!mergedItems.has(id)) {
        const item: ProductItem = {
          productId: p.productId,
          partId: id,
          name: p.productName,
          productLine: p.productLine,
          productFamily: p.productFamily,
        };
        mergedItems.set(id, item);
        newItemsThisPage.push(item);
      }
    }

    const allItemsSoFar = Array.from(mergedItems.values());

    // Check if MIPS site on page 1
    if (page === 1) {
      isMipsDetected = await checkIsMipsSite(siteId, allItemsSoFar);
      hasPage1CheckedMips = true;
    }

    hasMore = Boolean(res.hasMore);

    if (isMipsDetected) {
      // MIPS handling
      let initialProduct: ProductDetail | null = null;
      if (allItemsSoFar.length > 0 && processedProductIds.size === 0) {
        try {
          initialProduct = await findProductById(allItemsSoFar[0].productId, signal);
          processedProductIds.add(allItemsSoFar[0].productId);
        } catch (err) {
          console.error("Failed to fetch initial MIPS product", err);
        }
      }

      latestDetail = {
        name: initialProduct?.name || allItemsSoFar[0]?.name || `Site ${siteId}`,
        productId: initialProduct?.productId || allItemsSoFar[0]?.productId || siteId,
        productDescription: initialProduct?.productDescription || "",
        components: initialProduct?.components || latestDetail.components,
        isMips: true,
        mipsProducts: allItemsSoFar,
        isStreaming: hasMore,
        streamingPage: page,
      };

      if (onProgress && !signal?.aborted) {
        onProgress(latestDetail, { page, isDone: !hasMore });
      }

      page += 1;
      continue;
    }

    // Pyrenees / Non-MIPS flow: resolve products from this page
    // Always include both License Utilities when the SiteID has any entitlements (ignore part number suffix)
    const hasEntitlements = allItemsSoFar.length > 0;
    const hasDash1 =
      hasEntitlements ||
      allItemsSoFar.some((i) => {
        const id = (i.productId || "").toLowerCase();
        const name = (i.name || "").toLowerCase();
        const partId = (i.partId || "").toLowerCase();
        return (
          id.endsWith("-1") ||
          name.endsWith("-1") ||
          partId.endsWith("-1") ||
          id.includes("mipslmd-1") ||
          name.includes("mips license utilities")
        );
      });

    const hasDash0 =
      hasEntitlements ||
      allItemsSoFar.some((i) => {
        const id = (i.productId || "").toLowerCase();
        const name = (i.name || "").toLowerCase();
        const partId = (i.partId || "").toLowerCase();
        return (
          id.endsWith("-0") ||
          name.endsWith("-0") ||
          partId.endsWith("-0") ||
          id.includes("snyps-0") ||
          name.includes("synopsys license utilities")
        );
      });

    const extraLicensePids: string[] = [];
    if (hasDash1) extraLicensePids.push("MIPSLMD-1");
    if (hasDash0) extraLicensePids.push("SNYPS-0");

    // Discover any unprocessed product IDs (auto-retries any failed fetches from earlier pages)
    const newProductIds = Array.from(
      new Set([
        ...extraLicensePids,
        ...allItemsSoFar.map((i) => i.productId).filter(Boolean),
      ]),
    ).filter((pid) => !processedProductIds.has(pid));

    // Immediately notify on Page 1 as soon as FNO responds so left panel renders without delay
    if (page === 1 && onProgress && !signal?.aborted) {
      latestDetail = {
        name: `Site ${siteId}`,
        productId: siteId,
        productDescription: "",
        components: getComponentsWithPartner(),
        isMips: false,
        isStreaming: true,
        streamingPage: 1,
        partnerShare: partnerShareResult || undefined,
      };
      onProgress(latestDetail, { page: 1, isDone: false });
    }

    // Resolve folders & files from DynamoDB concurrently, but stream each genuine package
    // to the UI as soon as its individual fetch completes!
    if (newProductIds.length > 0 && !signal?.aborted) {
      await Promise.all(
        newProductIds.map(async (pid) => {
          if (signal?.aborted) return;
          try {
            const productDetail = await findProductById(pid, signal);
            // Mark processed only upon successful resolution
            processedProductIds.add(pid);

            if (
              productDetail &&
              Array.isArray(productDetail.components) &&
              productDetail.components.length > 0
            ) {
              mergeProductComponentsIntoMap(
                [{ status: "fulfilled", value: productDetail }],
                componentMap,
              );
              // As each genuine product from DynamoDB resolves, emit updated packages immediately
              latestDetail = {
                name: `Site ${siteId}`,
                productId: siteId,
                productDescription: "",
                components: getComponentsWithPartner(),
                isMips: false,
                isStreaming: hasMore,
                streamingPage: page,
                partnerShare: partnerShareResult || undefined,
              };
              if (onProgress && !signal?.aborted) {
                onProgress(latestDetail, { page, isDone: false });
              }
            }
          } catch (err) {
            console.error(`Failed to resolve product ${pid}:`, err);
            // On failure, do NOT add to processedProductIds, allowing subsequent pages or retries to recover it
          }
        }),
      );
    }

    if (signal?.aborted) break;

    // Emit genuine components with their folders populated as each page finishes
    latestDetail = {
      name: `Site ${siteId}`,
      productId: siteId,
      productDescription: "",
      components: getComponentsWithPartner(),
      isMips: false,
      isStreaming: hasMore,
      streamingPage: page,
      partnerShare: partnerShareResult || undefined,
    };

    if (onProgress && !signal?.aborted) {
      onProgress(latestDetail, { page, isDone: !hasMore });
    }

    page += 1;
  }

  // Ensure partner share is resolved if it hasn't finished yet
  if (isCustomer && !signal?.aborted) {
    partnerShareResult = await partnerSharePromise;
  }

  const finalComponents = isMipsDetected ? latestDetail.components : getComponentsWithPartner();

  latestDetail = {
    ...latestDetail,
    components: finalComponents,
    isCustomer,
    isStreaming: false,
    partnerShare:
      isMipsDetected || !isCustomer
        ? undefined
        : partnerShareResult && (partnerShareResult.totalCount ?? 0) > 0
          ? partnerShareResult
          : undefined,
  };

  return latestDetail;
}

export async function fetchProductOrSiteDetail(
  idOrSiteId: string,
  siteId?: string,
  onProgress?: SiteDetailProgressCallback,
  signal?: AbortSignal,
): Promise<ProductDetail> {
  const activeSiteId = siteId || idOrSiteId;

  if (!idOrSiteId || idOrSiteId.trim() === "") {
    if (activeSiteId) {
      return fetchSiteEntitlementProductDetail(activeSiteId, onProgress, signal);
    }
    return { name: "", productId: "", productDescription: "", components: [] };
  }

  if (activeSiteId && (idOrSiteId === activeSiteId || idOrSiteId.startsWith("Site "))) {
    return fetchSiteEntitlementProductDetail(activeSiteId, onProgress, signal);
  }

  try {
    const detail = await findProductById(idOrSiteId, signal);
    if (detail && detail.components && detail.components.length > 0) {
      if (activeSiteId) {
        const items = await fetchAllPagesSequential(activeSiteId);
        const isMips = await checkIsMipsSite(activeSiteId, items);
        if (isMips) {
          detail.isMips = true;
          detail.mipsProducts = items;
        }
      }
      return detail;
    }
  } catch (err) {
    // If idOrSiteId is a siteId or not a valid productId, fall back to fetching site entitlement details
  }

  if (activeSiteId) {
    return fetchSiteEntitlementProductDetail(activeSiteId, onProgress, signal);
  }

  /* istanbul ignore next -- defensive return when activeSiteId is not provided */
  return { name: "", productId: idOrSiteId, productDescription: "", components: [] };
}

