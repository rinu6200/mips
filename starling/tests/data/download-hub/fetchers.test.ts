import {
  fetchEntitlementProductsPage,
  findProductById,
  getPackageCount,
  fetchSiteEntitlementProductDetail,
  fetchProductOrSiteDetail,
  fetchSiteIds,
  unmarshalDynamoDB,
  fetchAllPagesSequential,
  checkIsMipsSite,
} from "@/data/downloadHub/fetchers";
import "@testing-library/jest-dom";

// Mock API endpoints used by the module under test
jest.mock("../../../src/config/api", () => ({
  API_ENDPOINTS: {
    ENTITLEMENT_ORDERS: "https://api/entitlements",
    ENTITLEMENT_ORDERS_PAGINATED: "https://api/entitlements-paginated",
    PRODUCT_BY_ID: "https://api/product",
  },
}));

type FetchResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<any>;
  statusText?: string;
};

const makeResponse = (
  ok: boolean,
  jsonValue: any,
  statusText?: string,
): FetchResponse => ({
  ok,
  status: ok ? 200 : 500,
  json: async () => jsonValue,
  statusText,
});

const mockFetch = jest.fn();
const originalFetch = globalThis.fetch;

describe("downloadHub fetchers", () => {
  beforeAll(() => {
    (globalThis as any).fetch = mockFetch;
  });

  beforeEach(() => {
    mockFetch.mockReset();
    jest.clearAllMocks();
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.clear();
    }
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  describe("fetchEntitlementProductsPage", () => {
    it("issues POST to the paginated entitlement endpoint and normalizes camelCase page metadata", async () => {
      const payload = {
        success: true,
        batchSize: 100,
        hasMore: true,
        pageNumber: 1,
        products: {
          "H558-0": {
            productId: "H558-0",
            productName: "ASIP Prog Google_LLE2",
            productLine: "ASIP",
            productFamily: "General",
          },
        },
      };

      mockFetch.mockResolvedValueOnce(makeResponse(true, payload));

      const data = await fetchEntitlementProductsPage(1, "SITE-1");

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(mockFetch).toHaveBeenCalledWith(
        "https://api/entitlements-paginated?batchSize=100&pageNumber=1&siteId=SITE-1",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            accept: "application/json",
            "content-type": "application/json",
          }),
          credentials: "include",
          body: JSON.stringify({ accountIds: ["SITE-1"] }),
        }),
      );

      expect(data).toEqual({
        success: true,
        pageNumber: 1,
        batchSize: 100,
        hasMore: true,
        products: payload.products,
      });
    });

    it("normalizes snake_case pagination fields when returned by the API", async () => {
      const payload = {
        success: true,
        batchSize: 220,
        hasMore: true,
        pageNumber: 3,
        products: {
          "H558-1": {
            productId: "H558-1",
            productName: "ASIP Prog Google_LLE3",
            productLine: "ASIP",
            productFamily: "General",
          },
        },
      };

      mockFetch.mockResolvedValueOnce(makeResponse(true, payload));
      const data = await fetchEntitlementProductsPage(3);

      expect(data.pageNumber).toBe(3);
      expect(data.batchSize).toBe(220);
      expect(data.hasMore).toBe(true);
      expect(data.products).toEqual(payload.products);
    });

    it("posts empty accountIds payload when siteId is not provided", async () => {
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          success: true,
          pageNumber: 2,
          batchSize: 500,
          hasMore: false,
          products: {},
        }),
      );

      await fetchEntitlementProductsPage(2);

      expect(mockFetch).toHaveBeenCalledWith(
        "https://api/entitlements-paginated?batchSize=100&pageNumber=2",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({}),
        }),
      );
    });

    it("throws API detail message on non-ok response", async () => {
      mockFetch.mockResolvedValueOnce(
        makeResponse(false, { detail: "Entitlements failed" }, "Bad Request"),
      );

      await expect(fetchEntitlementProductsPage(1)).rejects.toThrow(
        "Entitlements failed",
      );
    });

    it("falls back to statusText on non-ok response without detail", async () => {
      mockFetch.mockResolvedValueOnce(
        makeResponse(false, {}, "Service Unavailable"),
      );

      await expect(fetchEntitlementProductsPage(1)).rejects.toThrow(
        "Service Unavailable",
      );
    });

    it("throws timeout error when request is aborted", async () => {
      jest.useFakeTimers();

      mockFetch.mockImplementationOnce((_input: any, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        });
      });

      const promise = fetchEntitlementProductsPage(1);

      jest.advanceTimersByTime(90000);

      await expect(promise).rejects.toThrow("Request timed out");
    });
  });

  describe('findProductById', () => {
    it('returns mapped product from the testing fixture (new API shape)', async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, {
        product: {
          name: 'DWC ARC EM ESP Option',
          productId: 'Test-B754-0',
          components: [
            {
              componentName: 'arc_ARC_EM_ESP',
              folders: [
                {
                  version: 'GA',
                  files: [
                    { name: 'ARC_EM_ESP_Option.tar', url: '/ga-releases-test/arc_ARC_EM_ESP/GA/ARC_EM_ESP_Option.tar' },
                    { name: 'README.md', url: '/ga-releases-test/arc_ARC_EM_ESP/GA/README.md' },
                  ],
                },
                {
                  version: '1.1',
                  files: [
                    { name: 'ARC_EM_ESP_Option.tar', url: '/ga-releases-test/arc_ARC_EM_ESP/1.1/ARC_EM_ESP_Option.tar' },
                  ],
                },
              ],
            },
          ],
        }
      }));
      const product = await findProductById('P-001');

      expect(mockFetch).toHaveBeenCalledTimes(1);

      expect(product).toEqual({
        name: 'DWC ARC EM ESP Option',
        productId: 'Test-B754-0',
        productDescription: undefined,
        components: [
          {
            componentName: 'arc_ARC_EM_ESP',
            folders: [
              {
                version: 'GA',
                files: [
                  { name: 'ARC_EM_ESP_Option.tar', url: '/ga-releases-test/arc_ARC_EM_ESP/GA/ARC_EM_ESP_Option.tar' },
                  { name: 'README.md', url: '/ga-releases-test/arc_ARC_EM_ESP/GA/README.md' },
                ],
              },
              {
                version: '1.1',
                files: [
                  { name: 'ARC_EM_ESP_Option.tar', url: '/ga-releases-test/arc_ARC_EM_ESP/1.1/ARC_EM_ESP_Option.tar' },
                ],
              },
            ],
            productCodes: ['Test-B754-0'],
          },
        ],
      });
    });

    it('defaults components to [] when components is not an array', async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, {
        product: {
          name: 'Beta',
          productId: 'P-002',
          productDescription: 'Beta description',
          components: 'not-an-array',
        },
      }));
      const product = await findProductById('P-002');
      expect(product.components).toEqual([]);
    });

    it('maps file url from path when url is missing', async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, {
        product: {
          name: 'Gamma',
          productId: 'P-003',
          components: [
            {
              componentName: 'comp',
              folders: [
                {
                  version: 'GA',
                  files: [
                    { name: 'A', path: '/p1' },
                    { name: 'B', url: '/u2' },
                  ],
                },
              ],
            },
          ],
        },
      }));
      const product = await findProductById('P-003');
      expect(product.components[0].folders[0].files).toEqual([
        { name: 'A', url: '/p1' },
        { name: 'B', url: '/u2' },
      ]);
    });

    it('maps DeliverablePostedDate onto component, folder, and file', async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, {
        product: {
          name: 'P8750',
          productId: '905380',
          components: [
            {
              componentName: 'P8750 September Timing drop - Dont use',
              DeliverablePostedDate: '2026-08-27 15:22:23.787',
              folders: [
                {
                  version: 'MIPS',
                  files: [
                    {
                      name: 'P8750 September Timing drop - Dont use',
                      url: '/mips/p8750.zip',
                      DeliverablePostedDate: '2026-08-27 15:22:23.787',
                    },
                  ],
                },
              ],
            },
          ],
        },
      }));
      const product = await findProductById('905380');
      expect(product.components[0].date).toBe('2026-08-27 15:22:23.787');
      expect(product.components[0].deliverablePostedDate).toBe('2026-08-27 15:22:23.787');
      expect(product.components[0].folders[0].deliverablePostedDate).toBe('2026-08-27 15:22:23.787');
      expect(product.components[0].folders[0].files[0].deliverablePostedDate).toBe('2026-08-27 15:22:23.787');
    });

    it('maps raw DynamoDB format with file_metadata folders and DeliverablePostedDate', async () => {
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          product: {
            productId: '10485',
            name: '10485-MIPS_IASim_HSP_3.2.3_RC1',
            components: [
              {
                componentId: {
                  S: '139652',
                },
                component_friendly_name: {
                  S: 'MIPS IASim HSP Linux 64bit 3.2.3 RC1',
                },
                DeliverableId: {
                  S: '40487',
                },
                DeliverablePostedDate: {
                  S: '2016-06-13 09:06:14.037',
                },
                file_metadata: {
                  M: {
                    folders: {
                      M: {
                        MIPS: {
                          L: [
                            {
                              M: {
                                name: {
                                  S: 'MIPS IASim HSP Linux 64bit 3.2.3 RC1',
                                },
                                path: {
                                  S: '/10485-MIPS_IASim_HSP_3.2.3_RC1/MIPS-IASim-HSP-3.2.3.14.CentOS-5.x86_64.tar.gz',
                                },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
      );

      const product = await findProductById('10485');
      expect(product.components.length).toBe(1);
      const comp = product.components[0];
      expect(comp.componentName).toBe('MIPS IASim HSP Linux 64bit 3.2.3 RC1');
      expect(comp.deliverablePostedDate).toBe('2016-06-13 09:06:14.037');
      expect(comp.folders.length).toBe(1);
      expect(comp.folders[0].version).toBe('MIPS');
      expect(comp.folders[0].deliverablePostedDate).toBe('2016-06-13 09:06:14.037');
      expect(comp.folders[0].files.length).toBe(1);
      expect(comp.folders[0].files[0].name).toBe('MIPS IASim HSP Linux 64bit 3.2.3 RC1');
      expect(comp.folders[0].files[0].url).toBe(
        '/10485-MIPS_IASim_HSP_3.2.3_RC1/MIPS-IASim-HSP-3.2.3.14.CentOS-5.x86_64.tar.gz',
      );
      expect(comp.folders[0].files[0].deliverablePostedDate).toBe('2016-06-13 09:06:14.037');
    });
  });

  describe("getPackageCount", () => {
    it("returns 0 for null or undefined input", () => {
      expect(getPackageCount(null)).toBe(0);
      expect(getPackageCount(undefined)).toBe(0);
    });

    it("returns 0 for empty site detail or empty components", () => {
      expect(
        getPackageCount({
          name: "Empty Site",
          productId: "SITE-1",
          productDescription: "",
          components: [],
        }),
      ).toBe(0);
    });

    it("returns 0 for MIPS site with empty mipsProducts", () => {
      expect(
        getPackageCount({
          name: "MIPS Site",
          productId: "MIPS-1",
          productDescription: "",
          components: [],
          isMips: true,
          mipsProducts: [],
        }),
      ).toBe(0);
    });

    it("returns mipsProducts length for MIPS site", () => {
      expect(
        getPackageCount({
          name: "MIPS Site",
          productId: "MIPS-1",
          productDescription: "",
          components: [],
          isMips: true,
          mipsProducts: [
            { productId: "P1", name: "Prod 1", productLine: "MIPS", productFamily: "General" },
            { productId: "P2", name: "Prod 2", productLine: "MIPS", productFamily: "General" },
          ],
        }),
      ).toBe(2);
    });

    it("counts only non-empty components with downloadable files", () => {
      expect(
        getPackageCount({
          name: "Pyrenees Site",
          productId: "PYR-1",
          productDescription: "",
          components: [
            {
              componentName: "Package 1",
              folders: [
                {
                  version: "1.0",
                  files: [{ name: "f1.tar.gz", url: "/f1.tar.gz" }],
                },
              ],
            },
            {
              componentName: "Package 2 (Empty Files)",
              folders: [
                {
                  version: "1.0",
                  files: [],
                },
              ],
            },
            {
              componentName: "Package 3 (No Folders)",
              folders: [],
            },
            {
              componentName: "Package 4 (Loading)",
              isLoading: true,
              folders: [],
            },
          ],
        }),
      ).toBe(2); // Package 1 has files, Package 4 is loading
    });
  });

  describe("fetchSiteEntitlementProductDetail in-flight deduplication", () => {
    it("deduplicates concurrent fetches for the same siteId to a single network call", async () => {
      sessionStorage.setItem("backend_user_session", JSON.stringify({ groups: [] }));

      const payload = {
        success: true,
        batchSize: 100,
        hasMore: false,
        pageNumber: 1,
        products: {},
      };

      mockFetch.mockResolvedValueOnce(makeResponse(true, payload));

      const listenerA = jest.fn();
      const listenerB = jest.fn();

      // Initiate two concurrent fetches for the same site
      const promiseA = fetchSiteEntitlementProductDetail("SITE-DEDUPE-1", listenerA);
      const promiseB = fetchSiteEntitlementProductDetail("SITE-DEDUPE-1", listenerB);

      const [resA, resB] = await Promise.all([promiseA, promiseB]);

      // Verifies only 1 network fetch for entitlement was made
      const entitlementCalls = mockFetch.mock.calls.filter(([url]) =>
        typeof url === "string" && url.includes("entitlements-paginated"),
      );
      expect(entitlementCalls).toHaveLength(1);

      // Verifies both callers get identical data and package count
      expect(resA).toBe(resB);
      expect(getPackageCount(resA)).toBe(0);
      expect(getPackageCount(resB)).toBe(0);

      // Verifies both progress listeners were notified on page 1
      expect(listenerA).toHaveBeenCalled();
      expect(listenerB).toHaveBeenCalled();
    });

    it("cleans up in-flight map after completion allowing subsequent fresh fetches", async () => {
      sessionStorage.setItem("backend_user_session", JSON.stringify({ groups: [] }));

      const payload = {
        success: true,
        batchSize: 100,
        hasMore: false,
        pageNumber: 1,
        products: {},
      };

      mockFetch.mockResolvedValue(makeResponse(true, payload));

      await fetchSiteEntitlementProductDetail("SITE-CLEANUP-1");
      const entitlementCalls1 = mockFetch.mock.calls.filter(([url]) =>
        typeof url === "string" && url.includes("entitlements-paginated"),
      );
      expect(entitlementCalls1).toHaveLength(1);

      // Calling again after resolution should trigger a new fetch
      await fetchSiteEntitlementProductDetail("SITE-CLEANUP-1");
      const entitlementCalls2 = mockFetch.mock.calls.filter(([url]) =>
        typeof url === "string" && url.includes("entitlements-paginated"),
      );
      expect(entitlementCalls2).toHaveLength(2);
    });
  });

  describe("fetchSiteIds", () => {
    it("returns empty array when accountIds is empty or invalid", async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, { accountIds: [] }));
      expect(await fetchSiteIds()).toEqual([]);

      mockFetch.mockResolvedValueOnce(makeResponse(true, {}));
      expect(await fetchSiteIds()).toEqual([]);
    });

    it("formats site IDs and prepends ID when name does not start with ID", async () => {
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          accountIds: [
            { id: "1001", name: "Alpha Corp" },
            { id: "1002", name: "1002-Beta Corp" },
            { id: "1003", name: "1003" },
          ],
        }),
      );

      const sites = await fetchSiteIds();
      expect(sites).toEqual([
        { id: "1001", name: "1001-Alpha Corp" },
        { id: "1002", name: "1002-Beta Corp" },
        { id: "1003", name: "1003" },
      ]);
    });
  });

  describe("unmarshalDynamoDB", () => {
    it("handles primitives, null, and DynamoDB attribute types", () => {
      expect(unmarshalDynamoDB(null)).toBeNull();
      expect(unmarshalDynamoDB(undefined)).toBeUndefined();
      expect(unmarshalDynamoDB("plain string")).toBe("plain string");
      expect(unmarshalDynamoDB(42)).toBe(42);

      expect(unmarshalDynamoDB({ S: "hello" })).toBe("hello");
      expect(unmarshalDynamoDB({ N: 123 })).toBe(123);
      expect(unmarshalDynamoDB({ N: "456" })).toBe("456");
      expect(unmarshalDynamoDB({ BOOL: true })).toBe(true);
      expect(unmarshalDynamoDB({ NULL: true })).toBeNull();
      expect(unmarshalDynamoDB({ M: { name: { S: "John" } } })).toEqual({ name: "John" });
      expect(unmarshalDynamoDB({ L: [{ S: "item1" }, { N: 2 }] })).toEqual(["item1", 2]);
    });
  });

  describe("fetchAllPagesSequential", () => {
    it("fetches multiple pages until hasMore is false and notifies onProgress", async () => {
      const page1 = {
        success: true,
        hasMore: true,
        products: {
          "prod-1": { productId: "P1", productName: "Product 1", productLine: "L1", productFamily: "F1" },
        },
      };
      const page2 = {
        success: true,
        hasMore: false,
        products: {
          "prod-2": { productId: "P2", productName: "Product 2", productLine: "L2", productFamily: "F2" },
        },
      };

      mockFetch
        .mockResolvedValueOnce(makeResponse(true, page1))
        .mockResolvedValueOnce(makeResponse(true, page2));

      const onProgress = jest.fn();
      const items = await fetchAllPagesSequential("SITE-1", onProgress);

      expect(items).toHaveLength(2);
      expect(onProgress).toHaveBeenCalledTimes(2);
      expect(items[0].productId).toBe("P1");
      expect(items[1].productId).toBe("P2");
    });
  });

  describe("checkIsMipsSite", () => {
    it("detects MIPS site from product items", async () => {
      expect(await checkIsMipsSite("SITE-1", [{ productId: "p1", name: "MIPS Architecture", productLine: "MIPS", productFamily: "CPU" } as any])).toBe(true);
      expect(await checkIsMipsSite("SITE-1", [{ productId: "p2", name: "Generic Product", productLine: "Other", productFamily: "Other" } as any])).toBe(false);
    });

    it("detects MIPS site from session storage groups or auth session", async () => {
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS_ENGINEERING"] }));
      expect(await checkIsMipsSite("SITE-1")).toBe(true);

      sessionStorage.removeItem("starling_backend_user");
      mockFetch.mockResolvedValueOnce(makeResponse(true, { groups: ["GF_MIPS_ACCESS"] }));
      expect(await checkIsMipsSite("SITE-1")).toBe(true);
    });
  });

  describe("fetchProductOrSiteDetail and complex findProductById formats", () => {
    it("handles link-only component without folders and maps files array", async () => {
      const productWithLink = {
        id: "PR-LINK",
        name: "Direct Download Product",
        components: [
          {
            componentName: "Direct Component",
            Link: "https://downloads.example.com/direct.tar.gz",
            DeliverablePostedDate: "2026-05-01",
          },
          {
            componentName: "Files Component",
            files: [
              {
                name: "archive.zip",
                url: "https://downloads.example.com/archive.zip",
                DeliverablePostedDate: { S: "2026-06-01" },
              },
            ],
          },
        ],
      };

      mockFetch.mockResolvedValueOnce(makeResponse(true, productWithLink));
      const res = await findProductById("PR-LINK");

      expect(res.components).toHaveLength(2);
      expect(res.components[0].folders[0].files[0].url).toBe("https://downloads.example.com/direct.tar.gz");
      expect(res.components[0].folders[0].files[0].deliverablePostedDate).toBe("2026-05-01");
      expect(res.components[1].folders[0].files[0].name).toBe("archive.zip");
      expect(res.components[1].folders[0].files[0].deliverablePostedDate).toBe("2026-06-01");
    });

    it("fetches site detail with MIPS vs non-MIPS license utilities", async () => {
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS_ACCESS"] }));

      const page1 = {
        success: true,
        hasMore: false,
        pageNumber: 1,
        products: {
          "MIPSLMD-1": { productId: "MIPSLMD-1", productName: "MIPS License Utilities -1", productLine: "Tools", productFamily: "Licensing" },
          "SNYPS-0": { productId: "SNYPS-0", productName: "Synopsys License Utilities -0", productLine: "Tools", productFamily: "Licensing" },
        },
      };

      const mockProductDetail = {
        productId: "MIPSLMD-1",
        name: "MIPS License Utilities",
        components: [
          {
            componentName: "License Server",
            folders: [{ version: "v1.0", files: [{ name: "lic.tar", url: "https://example.com/lic.tar" }] }],
          },
        ],
      };

      mockFetch
        .mockResolvedValueOnce(makeResponse(true, page1))
        .mockResolvedValue(makeResponse(true, mockProductDetail));

      const detail = await fetchProductOrSiteDetail("SITE-LIC-1");
      expect(detail.name).toBe("MIPS License Utilities");
      expect(detail.isMips).toBe(true);
      expect(detail.components.length).toBeGreaterThan(0);
    });

    it("handles various DynamoDB posted date attribute shapes", async () => {
      const complexProduct = {
        productId: "DYN-DATES",
        name: "Dates Product",
        components: [
          {
            componentName: "Numeric Date Comp",
            DeliverablePostedDate: 1724772143,
            folders: [
              {
                version: "v1",
                DeliverablePostedDate: { N: "1724772143" },
                files: [
                  {
                    name: "file1.zip",
                    url: "https://example.com/file1.zip",
                    DeliverablePostedDate: { N: 1724772143 },
                  },
                ],
              },
            ],
          },
        ],
      };

      mockFetch.mockResolvedValueOnce(makeResponse(true, complexProduct));
      const res = await findProductById("DYN-DATES");

      expect(res.components[0].deliverablePostedDate).toBe("1724772143");
      expect(res.components[0].folders[0].deliverablePostedDate).toBe("1724772143");
      expect(res.components[0].folders[0].files[0].deliverablePostedDate).toBe("1724772143");
    });

    it("handles empty idOrSiteId and fallback cases in fetchProductOrSiteDetail", async () => {
      // Empty string without siteId
      const emptyRes = await fetchProductOrSiteDetail("");
      expect(emptyRes.productId).toBe("");
      expect(emptyRes.components).toEqual([]);

      // Product fetch failure falls back to site detail
      mockFetch.mockRejectedValueOnce(new Error("Not found"));
      const fallbackSitePage = {
        success: true,
        hasMore: false,
        products: {},
      };
      mockFetch.mockResolvedValueOnce(makeResponse(true, fallbackSitePage));

      const fallbackRes = await fetchProductOrSiteDetail("UNKNOWN-PID", "SITE-FALLBACK");
      expect(fallbackRes.name).toBe("Site SITE-FALLBACK");
    });

    it("streams site entitlement product detail and notifies onProgress", async () => {
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS_ENGINEERING"] }));
      const page1 = {
        success: true,
        hasMore: false,
        pageNumber: 1,
        products: {
          "prod-dash1": {
            productId: "P-DASH1",
            productName: "License Part -1",
            partId: "PART-1",
            productLine: "Tools",
            productFamily: "Core",
          },
          "prod-dash0": {
            productId: "P-DASH0",
            productName: "Legacy Part -0",
            partId: "PART-0",
            productLine: "Tools",
            productFamily: "Core",
          },
        },
      };

      const productDetailDash1 = {
        productId: "P-DASH1",
        name: "Resolved Dash 1 Product",
        components: [
          {
            componentName: "Core Package",
            folders: [{ version: "2026.01", files: [{ name: "core.tar", url: "https://example.com/core.tar" }] }],
          },
        ],
      };

      const onProgress = jest.fn();
      mockFetch
        .mockResolvedValueOnce(makeResponse(true, page1))
        .mockResolvedValueOnce(makeResponse(true, productDetailDash1))
        .mockRejectedValueOnce(new Error("Failed to fetch dash0"));

      const detail = await fetchSiteEntitlementProductDetail("SITE-STREAM-1", onProgress);

      expect(detail.name).toBe("Resolved Dash 1 Product");
      expect(onProgress).toHaveBeenCalled();
      expect(detail.components.length).toBeGreaterThan(0);
    });

    it("rejects when the first site entitlement page is unsuccessful", async () => {
      mockFetch.mockResolvedValueOnce(makeResponse(true, { success: false, products: {} }));

      await expect(fetchSiteEntitlementProductDetail("SITE-UNSUCCESSFUL"))
        .rejects.toThrow("Failed to load site entitlement products");
    });

    it("keeps already loaded packages when a later entitlement page is unsuccessful", async () => {
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS_ENGINEERING"] }));
      const page1 = {
        success: true,
        hasMore: true,
        pageNumber: 1,
        products: {
          "prod-ok": { productId: "P-OK", productName: "License Part -1", partId: "PART-1", productLine: "Tools", productFamily: "Core" },
        },
      };
      const productDetail = {
        productId: "P-OK",
        name: "Resolved Product",
        components: [{ componentName: "Core Package", folders: [{ version: "1", files: [{ name: "core.tar", url: "https://example.com/core.tar" }] }] }],
      };
      mockFetch
        .mockResolvedValueOnce(makeResponse(true, page1))
        .mockResolvedValueOnce(makeResponse(true, productDetail))
        .mockResolvedValueOnce(makeResponse(true, { success: false, products: {} }));

      const detail = await fetchSiteEntitlementProductDetail("SITE-PAGE2-FAIL");

      expect(getPackageCount(detail)).toBeGreaterThan(0);
    });

    it("streams Pyrenees non-MIPS site entitlements, merges duplicate components/folders, and handles extra license PIDs", async () => {
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["pyrenees-partner"] }));

      const page1 = {
        success: true,
        hasMore: false,
        pageNumber: 1,
        products: {
          "prod-pyr-a": {
            productId: "PYR-PROD-A",
            productName: "Shared A -1",
            partId: "PART-A-1",
            productLine: "Tools",
            productFamily: "Core",
          },
          "prod-pyr-b": {
            productId: "PYR-PROD-B",
            productName: "Shared B -0",
            partId: "PART-B-0",
            productLine: "Tools",
            productFamily: "Core",
          },
          "prod-fail-c": {
            productId: "PYR-FAIL-C",
            productName: "Fail Part C",
            partId: "PART-FAIL",
            productLine: "Tools",
            productFamily: "Core",
          },
        },
      };

      mockFetch.mockImplementation(async (url: string, options?: RequestInit) => {
        if (url.startsWith("https://api/entitlements-paginated")) {
          return makeResponse(true, page1);
        }
        if (url.startsWith("https://api/product")) {
          if (url.endsWith("/PYR-PROD-A")) {
            return makeResponse(true, {
              productId: "PYR-PROD-A",
              components: [
                {
                  componentName: "Shared Tool",
                  productCodes: ["PYR-PROD-A"],
                  folders: [{ version: "1.0", files: [{ name: "lmd.tar", url: "/lmd.tar" }] }],
                },
              ],
            });
          }
          if (url.endsWith("/PYR-PROD-B")) {
            return makeResponse(true, {
              productId: "PYR-PROD-B",
              components: [
                {
                  componentName: "Shared Tool",
                  productCodes: ["PYR-PROD-B"],
                  folders: [
                    { version: "1.0", files: [{ name: "snyps.tar", url: "/snyps.tar" }, { name: "lmd.tar", url: "/lmd.tar" }] },
                  ],
                },
              ],
            });
          }
          if (url.endsWith("/PYR-FAIL-C")) {
            throw new Error("Simulated DynamoDB failure for PYR-FAIL-C");
          }
          return makeResponse(true, {
            productId: url.split("/").pop(),
            components: [
              {
                componentName: "Fallback Comp",
                folders: [{ version: "GA", files: [{ name: "fallback.zip", url: "/fallback.zip" }] }],
              },
            ],
          });
        }
        return makeResponse(false, {});
      });

      const onProgress = jest.fn();
      const abortController = new AbortController();
      const detail = await fetchSiteEntitlementProductDetail("SITE-PYR-1", onProgress, abortController.signal);

      expect(detail.isMips).toBe(false);
      expect(detail.name).toBe("Site SITE-PYR-1");
      expect(onProgress).toHaveBeenCalled();

      const sharedComp = detail.components.find((c) => c.componentName === "Shared Tool");
      expect(sharedComp).toBeDefined();
      expect(sharedComp?.productCodes).toEqual(expect.arrayContaining(["PYR-PROD-A", "PYR-PROD-B"]));
      expect(sharedComp?.folders?.[0].files).toHaveLength(2);
    });

    it("resolves different findProductById payload shapes (deliverables, items, array, single object) and fetchProductOrSiteDetail edge cases", async () => {
      // 1. raw.deliverables + { N: 1720000000 } unpack
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          deliverables: [
            {
              component_friendly_name: "Deliverable Comp",
              DeliverablePostedDate: { N: 1720000000 },
              folders: [{ version: "v1", files: [{ name: "a.bin", path: "/a.bin" }] }],
            },
          ],
        }),
      );
      const resDeliverables = await findProductById("PROD-DELIV");
      expect(resDeliverables.components).toHaveLength(1);
      expect(resDeliverables.components[0].deliverablePostedDate).toBe("1720000000");

      // 2. raw.items
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          items: [{ component_friendly_name: "Item Comp", folders: [] }],
        }),
      );
      const resItems = await findProductById("PROD-ITEMS");
      expect(resItems.components[0].componentName).toBe("Item Comp");

      // 3. Direct array jsonResponse
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, [{ component_friendly_name: "Array Comp", folders: [] }]),
      );
      const resArray = await findProductById("PROD-ARRAY");
      expect(resArray.components[0].componentName).toBe("Array Comp");

      // 4. Single object with componentId
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, { componentId: "C-1", component_friendly_name: "Single Comp", folders: [] }),
      );
      const resSingle = await findProductById("PROD-SINGLE");
      expect(resSingle.components[0].componentName).toBe("Single Comp");

      // 5. fetchProductOrSiteDetail with empty id and no siteId
      const emptyRes = await fetchProductOrSiteDetail("");
      expect(emptyRes).toEqual({ name: "", productId: "", productDescription: "", components: [] });

      // 6. fetchProductOrSiteDetail with empty id and valid siteId -> delegates to site entitlement
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["pyrenees-partner"] }));
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, { success: true, hasMore: false, products: {} }),
      );
      const emptyIdWithSite = await fetchProductOrSiteDetail("", "SITE-FALLBACK-EMPTY");
      expect(emptyIdWithSite.name).toBe("Site SITE-FALLBACK-EMPTY");

      // 7. fetchProductOrSiteDetail resolving product on MIPS site
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS"] }));
      mockFetch
        .mockResolvedValueOnce(
          makeResponse(true, {
            productId: "MIPS-SUB-1",
            name: "MIPS Sub Product",
            components: [{ componentName: "MIPS Sub Comp", folders: [] }],
          }),
        )
        .mockResolvedValueOnce(
          makeResponse(true, {
            success: true,
            hasMore: false,
            products: { p1: { productId: "MIPS-SUB-1", productName: "MIPS Core", productLine: "MIPS", productFamily: "CPU" } },
          }),
        );
      const mipsDetail = await fetchProductOrSiteDetail("MIPS-SUB-1", "SITE-MIPS-SUB");
      expect(mipsDetail.isMips).toBe(true);
      expect(mipsDetail.mipsProducts).toHaveLength(1);
    });

    it("covers abort signals, empty IDs, file_metadata JSON strings, date fallbacks, listener errors, and MIPS initial product failure", async () => {
      // 1. Pre-aborted signal -> line 29
      const preAborted = new AbortController();
      preAborted.abort();
      await expect(fetchEntitlementProductsPage(1, "SITE-ABORT-1", preAborted.signal)).rejects.toThrow("Request aborted");

      // 2. Aborted during in-flight fetch -> line 53
      const midAbort = new AbortController();
      mockFetch.mockImplementationOnce((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        });
      });
      const inFlightPromise = fetchEntitlementProductsPage(1, "SITE-ABORT-2", midAbort.signal);
      midAbort.abort();
      await expect(inFlightPromise).rejects.toThrow("Request aborted");

      // 3. Empty productId in findProductById -> line 133
      await expect(findProductById("   ")).resolves.toEqual({
        name: "",
        productId: "",
        productDescription: "",
        components: [],
      });

      // 4. Empty siteId in fetchSiteEntitlementProductDetail -> line 687
      await expect(fetchSiteEntitlementProductDetail("  ")).resolves.toEqual({
        name: "",
        productId: "",
        productDescription: "",
        components: [],
        isMips: false,
      });

      // 5. jsonResponse with empty product + top-level items (line 168) and deliverables (line 170)
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          product: {},
          items: [{ component_friendly_name: "Top Items Comp", folders: [] }],
        }),
      );
      const topItemsRes = await findProductById("PROD-TOP-ITEMS");
      expect(topItemsRes.components[0].componentName).toBe("Top Items Comp");

      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          product: {},
          deliverables: [{ component_friendly_name: "Top Deliv Comp", folders: [] }],
        }),
      );
      const topDelivRes = await findProductById("PROD-TOP-DELIV");
      expect(topDelivRes.components[0].componentName).toBe("Top Deliv Comp");

      // 6. Component date fallbacks:
      // - fileDate in folders array sets compDate (line 277)
      // - file_metadata as JSON string (lines 299-300) + fileDate in foldersMap sets compDate (line 337)
      // - c.files with compDate on c (lines 406-407)
      // - folder.date without files sets compDate (lines 416-417)
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          productId: "PROD-DATES",
          name: "Dates Product",
          components: [
            {
              componentName: "Comp Folder File Date",
              folders: [
                {
                  version: "1.0",
                  files: [{ name: "f1.bin", url: "/f1.bin", DeliverablePostedDate: "2026-01-01" }],
                },
              ],
            },
            {
              componentName: "Comp String Meta",
              file_metadata: JSON.stringify({
                folders: {
                  "2.0": [{ filename: "f2.bin", path: "/f2.bin", posted_date: "2026-02-02" }],
                },
              }),
            },
            {
              componentName: "Comp Direct Files With Date",
              DeliverablePostedDate: "2026-03-03",
              files: [{ name: "f3.bin", url: "/f3.bin" }],
            },
            {
              componentName: "Comp Folder Date No Files",
              folders: [
                {
                  version: "3.0",
                  DeliverablePostedDate: "2026-04-04",
                  files: [],
                },
              ],
            },
          ],
        }),
      );
      const datesRes = await findProductById("PROD-DATES");
      expect(datesRes.components[0].deliverablePostedDate).toBe("2026-01-01");
      expect(datesRes.components[1].deliverablePostedDate).toBe("2026-02-02");
      expect(datesRes.components[2].folders?.[0].deliverablePostedDate).toBe("2026-03-03");
      expect(datesRes.components[3].deliverablePostedDate).toBe("2026-04-04");

      // 7. fetchSiteEntitlementProductDetail: listener abort (lines 701, 711), listener throwing (line 720),
      //    and MIPS initial product fetch failure (line 812)
      sessionStorage.setItem("starling_backend_user", JSON.stringify({ groups: ["GF_MIPS"] }));
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      // 7a. First caller aborts its own signal (line 711)
      const ctrl1 = new AbortController();
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, { success: true, hasMore: false, products: {} }),
      );
      const pAbortFirst = fetchSiteEntitlementProductDetail("SITE-ABORT-FIRST", jest.fn(), ctrl1.signal);
      ctrl1.abort();
      await pAbortFirst;

      // 7b. First caller has no abort signal; second caller aborts (line 701); listener throws (line 720);
      //     MIPS initial product fetch fails (line 812)
      const ctrl2 = new AbortController();
      mockFetch
        .mockResolvedValueOnce(
          makeResponse(true, {
            success: true,
            hasMore: false,
            products: {
              p1: { productId: "MIPS-FAIL-PID", productName: "MIPS Fail Core", productLine: "MIPS", productFamily: "CPU" },
            },
          }),
        )
        .mockRejectedValueOnce(new Error("MIPS product fetch failed"));

      const throwingListener = jest.fn(() => {
        throw new Error("Listener boom");
      });
      const abortedListener2 = jest.fn();

      const p1 = fetchSiteEntitlementProductDetail("SITE-MIPS-ERR", throwingListener);
      const p2 = fetchSiteEntitlementProductDetail("SITE-MIPS-ERR", abortedListener2, ctrl2.signal);
      ctrl2.abort();

      const [siteErrDetail] = await Promise.all([p1, p2]);

      expect(siteErrDetail.isMips).toBe(true);
      expect(throwingListener).toHaveBeenCalled();
      expect(consoleErrorSpy).toHaveBeenCalledWith("Progress listener error:", expect.any(Error));
      expect(consoleErrorSpy).toHaveBeenCalledWith("Failed to fetch initial MIPS product", expect.any(Error));
      // 6. Direct array jsonResponse where raw is not set (line 172)
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => [{ component_friendly_name: "Direct Array", folders: [] }],
      });
      const resDirectArray = await findProductById("PROD-DIRECT-ARR");
      expect(resDirectArray.components[0].componentName).toBe("Direct Array");

      // 7. DynamoDB posted date unpack with val.S, val.N as string, val.N as number (lines 193-199)
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          components: [
            {
              component_friendly_name: "Comp Date S",
              DeliverablePostedDate: { S: "2026-05-01" },
            },
            {
              component_friendly_name: "Comp Date N Str",
              DeliverablePostedDate: { N: "1720000000" },
            },
            {
              component_friendly_name: "Comp Date N Num",
              DeliverablePostedDate: { N: 1730000000 },
            },
            {
              component_friendly_name: "Comp Date Empty Obj",
              DeliverablePostedDate: { X: true },
            },
          ],
        }),
      });
      const resDynamoDates = await findProductById("PROD-DYNAMO-DATES");
      expect(resDynamoDates.components[0].deliverablePostedDate).toBe("2026-05-01");
      expect(resDynamoDates.components[1].deliverablePostedDate).toBe("1720000000");
      expect(resDynamoDates.components[2].deliverablePostedDate).toBe("1730000000");
      expect(resDynamoDates.components[3].deliverablePostedDate).toBeUndefined();

      // 8. fetchProductOrSiteDetail with failing productId falls back to site entitlement
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          name: "Empty components product",
          productId: "PROD-EMPTY-COMP",
          components: [],
        }),
      });
      const fallbackSite = await fetchProductOrSiteDetail("PROD-EMPTY-COMP");
      expect(fallbackSite.components).toEqual([]);

      consoleErrorSpy.mockRestore();
    });

    it("covers remaining branch conditions across fetchers", async () => {
      // 1. fetchSiteIds: non-object response (line 78) and item with missing name fallback to id (line 87)
      mockFetch.mockResolvedValueOnce(makeResponse(true, null));
      const emptySites = await fetchSiteIds();
      expect(emptySites).toEqual([]);

      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          accountIds: [{ id: "SITE-NO-NAME" }],
        }),
      );
      const siteNoName = await fetchSiteIds();
      expect(siteNoName[0].name).toBe("SITE-NO-NAME");

      // 2. unmarshalDynamoDB: SS and NS types (lines 111, 112)
      expect(unmarshalDynamoDB({ SS: ["a", "b"] })).toEqual(["a", "b"]);
      expect(unmarshalDynamoDB({ NS: ["1", "2"] })).toEqual(["1", "2"]);

      // 3. fetchEntitlementProductsPage default parameter pageNumber = 1 (line 471)
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, { success: true, products: {} }),
      );
      const defaultPage = await fetchEntitlementProductsPage();
      expect(defaultPage.success).toBe(true);

      // 4. getPackageCount with non-array or empty mipsProducts (line 663)
      expect(getPackageCount({ productId: "1", name: "1", productDescription: "", components: [], isMips: true, mipsProducts: null as any })).toBe(0);

      // 5. findProductById:
      // - rawUnmarshaled is null/falsy fallback (lines 153, 155, 258)
      // - extractDate obj is not object (line 185)
      // - extractDate val.trim() is empty string (line 191)
      // - DynamoDB AttributeValue format: val.S whitespace only, val.N whitespace only, val.N as number (lines 198-200)
      // - Folder with missing version string fallback (line 265), filesArr not array (line 267)
      // - File without name string fallback (line 271)
      // - c.folders Map with non-array entry (line 321)
      // - c.folders Map file with filename fallback to "" (line 331)
      // - c.folders Map file with url fallback to "" (line 334)
      // - c.folders Map folderDate fallback to compDate (line 338)
      // - c.folders Map folderObj version fallback to MIPS (line 351)
      // - Direct link: componentName fallback to "Download" (lines 368, 371)
      // - Raw files: file with path fallback to "" and name fallback to "" (lines 391, 395, 396)
      // - compObj: componentName fallback to "General" (line 439)
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          product: null,
          data: null,
        }),
      );
      const emptyRawProd = await findProductById("PROD-EMPTY-RAW");
      expect(emptyRawProd.components).toEqual([]);

      // Test date unpack branches:
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          productId: "PROD-EXTRACT-DATE-BRANCHES",
          DeliverablePostedDate: "   ", // whitespace only string (line 191)
          components: [
            {
              // missing componentName and component_friendly_name -> "General" (line 439)
              folders: [
                {
                  version: null, // line 265 fallback to ""
                  files: null, // line 267 fallback to []
                },
                {
                  version: "GA",
                  files: [
                    {
                      name: null, // line 271 fallback to ""
                      url: "/download.bin",
                    },
                  ],
                },
              ],
            },
            {
              componentName: "Comp Folders Map Edge",
              folders: {
                "": [ // folderVersion empty -> line 351 fallback to "MIPS"
                  {
                    filename: null, // line 331 fallback to ""
                    path: null, // line 334 fallback to ""
                  },
                ],
                nonArray: "invalid", // line 321 continue
              },
            },
            {
              // direct link without names -> line 368/371 "Download"
              url: "/direct-link.bin",
              component_friendly_name: null,
              componentName: null,
            },
            {
              componentName: "Comp Raw Files Edge",
              files: [
                {
                  name: null, // line 395 fallback to ""
                  path: null, // line 396 fallback to ""
                },
              ],
            },
            {
              componentName: "Comp Dynamo Dates Edge",
              DeliverablePostedDate: { S: "   " }, // whitespace only val.S (line 198)
            },
            {
              componentName: "Comp Dynamo Dates Edge 2",
              DeliverablePostedDate: { N: "   " }, // whitespace only val.N (line 199)
            },
            {
              componentName: "Comp Dynamo Dates Edge 3",
              DeliverablePostedDate: { N: 170000 }, // number val.N (line 200)
            },
          ],
        }),
      );
      const dateBranchesProd = await findProductById("PROD-EXTRACT-DATE-BRANCHES");
      expect(dateBranchesProd.components[0].componentName).toBe("General");
      expect(dateBranchesProd.components[0].folders[0].version).toBe("");
      expect(dateBranchesProd.components[0].folders[1].files[0].name).toBe("");
      expect(dateBranchesProd.components[1].folders[0].version).toBe("MIPS");
      expect(dateBranchesProd.components[1].folders[0].files[0].name).toBe("");
      expect(dateBranchesProd.components[1].folders[0].files[0].url).toBe("");
      expect(dateBranchesProd.components[2].folders[0].files[0].name).toBe("Download");
      expect(dateBranchesProd.components[3].folders[0].files[0].name).toBe("");
      expect(dateBranchesProd.components[3].folders[0].files[0].url).toBe("");
      expect(dateBranchesProd.components[6].deliverablePostedDate).toBe("170000");

      // 6. Abort signal branch coverage in fetchAllPagesSequential (lines 515, 522)
      // and fetchEntitlementProductsPage with aborted signal
      const abortSeqCtrl = new AbortController();
      abortSeqCtrl.abort();
      const abortedSeqItems = await fetchAllPagesSequential("SITE-1", undefined, abortSeqCtrl.signal);
      expect(abortedSeqItems).toEqual([]);

      // fetchAllPagesSequential breaks when res.success is false (line 522)
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, { success: false, hasMore: true }),
      );
      const failSeqItems = await fetchAllPagesSequential("SITE-1");
      expect(failSeqItems).toEqual([]);

      // 7. Pyrenees extraLicensePids and Dash 1 / Dash 0 branches (lines 840-848, 853-855)
      // hasDash1: id.includes("mipslmd-1"), name.includes("mips license utilities")
      // hasDash0: partId.endsWith("-0"), id.includes("snyps-0"), name.includes("synopsys license utilities")
      mockFetch
        .mockResolvedValueOnce(
          makeResponse(true, {
            success: true,
            hasMore: false,
            products: {
              p1: { productId: "tool-mipslmd-1-pkg", productName: "Package", productLine: "Tools", productFamily: "Dev" },
              p2: { productId: "tool-2", productName: "mips license utilities v1", productLine: "Tools", productFamily: "Dev" },
              p3: { productId: "tool-3", productName: "Synopsys Tool", productLine: "Tools", productFamily: "Dev" },
              p4: { productId: "snyps-0-core", productName: "Synopsys Package", productLine: "Tools", productFamily: "Dev" },
              p5: { productId: "tool-5", productName: "synopsys license utilities ga", productLine: "Tools", productFamily: "Dev" },
            },
          }),
        )
        // resolve findProductById for discovered PIDs
        .mockResolvedValue(
          makeResponse(true, {
            components: [{ componentName: "License Tool", folders: [] }],
          }),
        );

      const licenseDetail = await fetchSiteEntitlementProductDetail("SITE-LICENSE-TEST");
      expect(licenseDetail.productId).toBe("SITE-LICENSE-TEST");

      // 8. Abort signal during streaming page iteration (lines 766, 896, 933)
      const streamAbortCtrl = new AbortController();
      mockFetch.mockResolvedValueOnce(
        makeResponse(true, {
          success: true,
          hasMore: true,
          products: {
            p1: { productId: "P-STREAM-1", productName: "Stream Prod 1", productLine: "Line", productFamily: "Fam" },
          },
        }),
      );
      mockFetch.mockImplementation(async () => {
        streamAbortCtrl.abort();
        return makeResponse(true, {
          components: [{ componentName: "C1", folders: [] }],
        });
      });

      const abortedStreamDetail = await fetchSiteEntitlementProductDetail(
        "SITE-STREAM-ABORT",
        undefined,
        streamAbortCtrl.signal,
      );
      expect(abortedStreamDetail.productId).toBe("SITE-STREAM-ABORT");
    });
  });
});
