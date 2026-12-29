import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom";
import ProductComponentExplorer from "@/app/product-explorer/ProductExplorer";
import { http } from "@/lib/http";

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

const mockGet = http.get as jest.MockedFunction<typeof http.get>;

const COUNT_URL = "/api/fno/atlas/products/count";

const makeResponse = (payload: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  }) as Response;

/**
 * Routes mocked GETs by URL: the total-count request always gets `totalCount`,
 * every other request consumes `responses` in order (then `fallback`).
 */
const mockApi = (
  responses: Response[],
  { totalCount = 5, fallback = makeResponse({ products: [], lastEvaluatedKey: null }) } = {},
) => {
  const queue = [...responses];
  mockGet.mockImplementation(async (url: string) =>
    url === COUNT_URL
      ? makeResponse({ success: true, totalCount })
      : (queue.shift() ?? fallback),
  );
};

const mockProductExplorerDetailsApi = (
  productPage: Response,
  components: Response,
  bofFeatures: Response,
  totalCount = 5,
) => {
  mockGet.mockImplementation(async (url: string) => {
    if (url === COUNT_URL) {
      return makeResponse({ success: true, totalCount });
    }
    if (url.startsWith("/api/fno/atlas/products?")) return productPage;
    if (url.startsWith("/api/fno/product/")) return components;
    if (url.startsWith("/api/products/bof/by-material/")) return bofFeatures;
    return makeResponse({ products: [], lastEvaluatedKey: null });
  });
};

const productListCalls = () =>
  mockGet.mock.calls.filter(([url]) => String(url).startsWith("/api/fno/atlas/products?"));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: 0 }, mutations: { retry: 0 } },
  });
  const ProductExplorerTestWrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return ProductExplorerTestWrapper;
}

describe("ProductComponentExplorer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("loads component names and artifact paths for the selected product", async () => {
    mockProductExplorerDetailsApi(
      makeResponse({
        products: [
          {
            productId: "A279-0",
            name: "DWC ARC HS34x2 CORE",
            productLine: "ARC-Classic",
            productFamily: "HS",
            componentIds: ["16"],
            componentCount: 1,
            componentsMapped: [{ componentId: "16", componentName: "ARC Core" }],
          },
        ],
        lastEvaluatedKey: null,
      }),
      makeResponse({
        product: {
          components: [
            {
              componentId: "16",
              componentName: "ARC Core",
              artifactPaths: ["releases/arc-core.zip", "tools/ARC Tools"],
            },
          ],
        },
      }),
      makeResponse({
        features: [
          {
            name: "arc_itag7",
            versions: "2020.09",
            versionDescription: "SRM 2020.09 P_snpslmd-CVD",
            status: "A",
            primaryDaemon: "snpslmd",
            primaryFeature: "N",
          },
        ],
      }),
    );

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });

    fireEvent.click(await screen.findByRole("button", { name: "A279-0" }));

    expect(
      await screen.findByRole("heading", { name: "DWC ARC HS34x2 CORE" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "LMD" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Product / Product Line" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Components" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "SNPS" })).toBeInTheDocument();
    expect(screen.getAllByText("ARC Core").length).toBeGreaterThan(0);
    expect(await screen.findByText("ID: 16")).toBeInTheDocument();
    expect(screen.getByText("releases/arc-core.zip")).toBeInTheDocument();
    expect(screen.getByText("tools/ARC Tools")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "arc_itag7" })).toBeInTheDocument();
    expect(screen.getByText("Version")).toBeInTheDocument();
    expect(screen.getByText("2020.09")).toBeInTheDocument();
    expect(screen.getByText("Version Description")).toBeInTheDocument();
    expect(screen.getByText("SRM 2020.09 P_snpslmd-CVD")).toBeInTheDocument();
    expect(screen.queryByText("Status: A")).not.toBeInTheDocument();
    expect(screen.queryByText("Primary Daemon")).not.toBeInTheDocument();
    expect(screen.queryByText("Primary Feature")).not.toBeInTheDocument();
    const zipLink = screen.getByRole("link", {name: "releases/arc-core.zip" });
    expect(zipLink).toHaveAttribute(
        "href",
      "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod/releases/arc-core.zip",
    );
    expect(zipLink).toHaveAttribute("target", "_blank");
    expect(zipLink).toHaveAttribute("rel", "noopener noreferrer");
    const toolsLink = screen.getByRole("link", { name: "tools/ARC Tools" });
    expect(toolsLink).toHaveAttribute(
      "href",
      "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod/tools/ARC%20Tools",
    );
    expect(mockGet).toHaveBeenCalledWith(
      "/api/fno/product/A279-0",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("displays -1 product IDs as -0 and requests BOF with the -0 material", async () => {
    mockProductExplorerDetailsApi(
      makeResponse({
        products: [
          {
            productId: "A441-1",
            name: "Product 441",
            productLine: "ARC-Classic",
            productFamily: "ARC",
            componentIds: [],
            componentCount: 0,
          },
        ],
        lastEvaluatedKey: null,
      }),
      makeResponse({
        product: {
          components: [
            {
              componentId: "197",
              componentName: "MIPS Component",
              artifactPaths: ["/ARC/mips-component.zip"],
            },
          ],
        },
      }),
      makeResponse({
        features: [
          {
            name: "feature_from_zero_material",
            versions: "1.0",
            versionDescription: "BOF record for -0 material",
            status: "A",
            primaryDaemon: "snpslmd",
            primaryFeature: "N",
          },
        ],
      }),
    );

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });

    fireEvent.click(await screen.findByRole("button", { name: "A441-0" }));

    expect(await screen.findByRole("heading", { name: "Product 441" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "feature_from_zero_material" })).toBeInTheDocument();
    const artifactLink = await screen.findByRole("link", { name: "/ARC/mips-component.zip" });
    expect(artifactLink).toHaveAttribute(
      "href",
      "https://atlasportal.jfrog.io/artifactory/pr-artifacts-prod/ARC/mips-component.zip",
    );
    expect(screen.getAllByText("A441-0")).toHaveLength(2);
    expect(screen.queryByText("A441-1")).not.toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith(
      "/api/fno/product/A441-1",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(mockGet).toHaveBeenCalledWith(
      "/api/products/bof/by-material/A441-0",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("passes the search text to the backend query parameter", async () => {
    mockApi([]);

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });
    await waitFor(() => expect(productListCalls()).toHaveLength(1));

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "ARC-Classic" },
    });

    await waitFor(
      () =>
        expect(mockGet).toHaveBeenCalledWith(
          "/api/fno/atlas/products?limit=50&query=ARC-Classic",
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        ),
      { timeout: 2000 },
    );
  });

  it("loads only the first page for a search, then the next page on scroll, with the total unchanged", async () => {
    mockApi(
      [
        makeResponse({ products: [], lastEvaluatedKey: null }),
        makeResponse({
          products: [
            {
              productId: "A441-0",
              name: "ASIP Programmer 441 zero",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
          ],
          lastEvaluatedKey: { productId: "A441-0" },
        }),
        makeResponse({
          products: [
            {
              productId: "A441-0",
              name: "ASIP Programmer 441 zero",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
            {
              productId: "A441-1",
              name: "ASIP Programmer 441 one",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
          ],
          lastEvaluatedKey: null,
        }),
      ],
      { totalCount: 5 },
    );

    const { container } = render(<ProductComponentExplorer />, { wrapper: createWrapper() });
    await waitFor(() => expect(productListCalls()).toHaveLength(1));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "441" },
    });

    expect(await screen.findByRole("cell", { name: "A441-0" })).toBeInTheDocument();
    expect(screen.getByText("Total Records: (1 / 5)")).toBeInTheDocument();
    // No further pages are auto-fetched: only the initial load + the first
    // search page have been requested.
    await waitFor(() => expect(productListCalls()).toHaveLength(2));
    expect(screen.queryByText("ASIP Programmer 441 one")).not.toBeInTheDocument();

    // Scrolling near the bottom loads just the next page, resuming from the
    // cursor of the first page — the first page is never re-read.
    const scroller = container.querySelector(".overflow-auto");
    expect(scroller).not.toBeNull();
    Object.defineProperties(scroller, {
      scrollHeight: { value: 1000, configurable: true },
      scrollTop: { value: 950, configurable: true },
      clientHeight: { value: 100, configurable: true },
    });
    fireEvent.scroll(scroller!);

    expect(await screen.findByText("ASIP Programmer 441 one")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "SNPS" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "MIPS" })).toBeInTheDocument();
    // The second payload repeats A441-0; the list deduplicates it.
    expect(screen.getAllByRole("cell", { name: "A441-0" })).toHaveLength(2);
    expect(screen.getByText("Total Records: (2 / 5)")).toBeInTheDocument();

    const [nextPageUrl] = productListCalls()[2];
    const nextPageParams = new URL(nextPageUrl, "http://localhost").searchParams;
    expect(nextPageParams.get("query")).toBe("441");
    expect(nextPageParams.get("limit")).toBe("50");
    expect(nextPageParams.get("last_key")).toBe(
      JSON.stringify({ productId: "A441-0" }),
    );
    // Loading more pages never re-runs the total count.
    expect(mockGet.mock.calls.filter(([url]) => url === COUNT_URL)).toHaveLength(1);
  });

  it("loads the next page when the Load more button is clicked", async () => {
    mockApi(
      [
        makeResponse({ products: [], lastEvaluatedKey: null }),
        makeResponse({
          products: [
            {
              productId: "A441-0",
              name: "ASIP Programmer 441 zero",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
          ],
          lastEvaluatedKey: { productId: "A441-0" },
        }),
        makeResponse({
          products: [
            {
              productId: "A441-1",
              name: "ASIP Programmer 441 one",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
          ],
          lastEvaluatedKey: null,
        }),
      ],
      { totalCount: 5 },
    );

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });
    await waitFor(() => expect(productListCalls()).toHaveLength(1));
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "441" },
    });

    expect(await screen.findByRole("cell", { name: "A441-0" })).toBeInTheDocument();
    expect(screen.getByText("Total Records: (1 / 5)")).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));

    expect(await screen.findByText("ASIP Programmer 441 one")).toBeInTheDocument();
    expect(screen.getByText("Total Records: (2 / 5)")).toBeInTheDocument();
    const [nextPageUrl] = productListCalls()[2];
    const nextPageParams = new URL(nextPageUrl, "http://localhost").searchParams;
    expect(nextPageParams.get("last_key")).toBe(
      JSON.stringify({ productId: "A441-0" }),
    );
    // Button left the list with no further pages: it disappears, total unchanged.
    expect(
      screen.queryByRole("button", { name: "Load more" }),
    ).not.toBeInTheDocument();
    expect(mockGet.mock.calls.filter(([url]) => url === COUNT_URL)).toHaveLength(1);
  });

  it("starts a fresh pagination sequence when the search term changes", async () => {
    mockApi([
      makeResponse({ products: [], lastEvaluatedKey: null }),
      makeResponse({
        products: [
          {
            productId: "A441-0",
            name: "ASIP Programmer 441 zero",
            productLine: "ASIP",
            productFamily: "ASIP Programmer",
            componentIds: [],
            componentCount: 0,
          },
        ],
        lastEvaluatedKey: { product_id: "cursor-441" },
      }),
      makeResponse({
        products: [
          {
            productId: "B100-0",
            name: "Core Product",
            productLine: "Core",
            productFamily: "Processors",
            componentIds: [],
            componentCount: 0,
          },
        ],
        lastEvaluatedKey: null,
      }),
    ]);

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });
    await waitFor(() => expect(productListCalls()).toHaveLength(1));

    const searchbox = screen.getByRole("searchbox");
    fireEvent.change(searchbox, { target: { value: "441" } });

    expect(await screen.findByRole("cell", { name: "A441-0" })).toBeInTheDocument();

    fireEvent.change(searchbox, { target: { value: "Core" } });

    expect(await screen.findByRole("cell", { name: "B100-0" })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("cell", { name: "A441-0" })).not.toBeInTheDocument(),
    );

    const [newSearchUrl] = productListCalls()[2];
    const newSearchParams = new URL(newSearchUrl, "http://localhost").searchParams;
    expect(newSearchParams.get("query")).toBe("Core");
    expect(newSearchParams.has("last_key")).toBe(false);
  });

  it("shows loaded / total records using the live total from the count endpoint", async () => {
    mockApi(
      [
        makeResponse({
          products: [
            {
              productId: "A441-0",
              name: "ASIP Programmer 441 zero",
              productLine: "ASIP",
              productFamily: "ASIP Programmer",
              componentIds: [],
              componentCount: 0,
            },
          ],
          lastEvaluatedKey: null,
        }),
      ],
      { totalCount: 5 },
    );

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });

    expect(await screen.findByText("Total Records: (1 / 5)")).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith(
      COUNT_URL,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("shows an unknown total until the count endpoint returns", async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url === COUNT_URL) {
        await new Promise(() => undefined);
      }
      return makeResponse({
        products: [
          {
            productId: "A441-0",
            name: "ASIP Programmer 441 zero",
            productLine: "ASIP",
            productFamily: "ASIP Programmer",
            componentIds: [],
            componentCount: 0,
          },
        ],
        lastEvaluatedKey: null,
      });
    });

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });

    expect(await screen.findByText("Total Records: (1 / —)")).toBeInTheDocument();
  });

  it("does not re-request the total while the search text changes", async () => {
    mockApi([]);

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });
    await waitFor(() => expect(productListCalls()).toHaveLength(1));

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ARC" } });
    await waitFor(() => expect(productListCalls().length).toBeGreaterThan(1), { timeout: 2000 });

    expect(mockGet.mock.calls.filter(([url]) => url === COUNT_URL)).toHaveLength(1);
  });

  it("matches mapped components by ID and leaves artifacts empty when detail is missing", async () => {
    mockApi([
      makeResponse({
        products: [
          {
            productId: "A279-0",
            name: "DWC ARC HS34x2 CORE",
            productLine: "ARC-Classic",
            productFamily: "HS",
            componentIds: ["16", "99"],
            componentCount: 2,
            componentsMapped: [
              { componentId: "16", componentName: "ARC Core" },
              { componentId: "99", componentName: "Missing Detail" },
            ],
          },
        ],
        lastEvaluatedKey: null,
      }),
      makeResponse({
        product: {
          components: [
            {
              componentId: "99",
              componentName: "Only Detail",
              artifactPaths: ["only/for/99.zip"],
            },
          ],
        },
      }),
      makeResponse({ features: [] }),
    ]);

    render(<ProductComponentExplorer />, { wrapper: createWrapper() });

    expect(await screen.findByText("Missing Detail")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "A279-0" }));

    expect(await screen.findByRole("link", { name: "only/for/99.zip" })).toBeInTheDocument();
    const coreHeading = await screen.findByRole("heading", { name: "ARC Core" });
    const coreSection = coreHeading.closest("li");
    expect(coreSection).not.toBeNull();
    // Component 16 must not inherit 99's artifact link via positional fallback.
    expect(coreSection).not.toHaveTextContent("only/for/99.zip");
    const missingHeading = screen.getByRole("heading", { name: "Missing Detail" });
    expect(missingHeading.closest("li")).toHaveTextContent("only/for/99.zip");
  });
});
