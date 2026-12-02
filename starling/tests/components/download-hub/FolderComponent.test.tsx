import FolderComponent from "@/components/download-hub/FolderComponent";
import "@testing-library/jest-dom";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

// Mock router
jest.mock("next/navigation", () => ({
  usePathname: jest.fn(() => "/download-hub"),
  useParams: jest.fn(() => ({})),
  useSearchParams: jest.fn(() => new URLSearchParams("siteId=GFTEST100001")),
  useRouter: () => ({ push: jest.fn() }),
}));

// Mock Card UI to simplify DOM
jest.mock("../../../src/components/ui/Card/Card", () => ({
  Card: ({ children, className }: any) => (
    <div data-testid="card" className={className}>
      {children}
    </div>
  ),
}));

// Mock Toast hook
const showToastMock = jest.fn();
jest.mock("../../../src/components/ui/Toast/Toast", () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

// Mock HomeNode component
jest.mock("../../../src/components/ui/FolderStructure/HomeNode", () => ({
  __esModule: true,
  default: () => <div data-testid="home-node">HOME</div>,
}));

// Mock RenderFolders component
jest.mock("../../../src/components/ui/FolderStructure/RenderFolders", () => ({
  __esModule: true,
  default: jest.fn(() => <div data-testid="render-folders" />),
}));

// Mock data hooks to control loading/error/data states
const mockUseAllEntitlementProducts = jest.fn();
const mockUseSiteIds = jest.fn();
jest.mock("../../../src/data/downloadHub/useAllEntitlementProducts", () => ({
  useAllEntitlementProducts: (siteId?: string,enabled?: boolean) =>
    mockUseAllEntitlementProducts(siteId,enabled),
}));
jest.mock("../../../src/data/downloadHub/useSiteIds", () => ({
  useSiteIds: () => mockUseSiteIds(),
}));

// Get reference to RenderFolders mock
let renderFoldersMock: jest.Mock;

describe("FolderComponent", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseSiteIds.mockReturnValue({
      data: [{ id: "GFTEST100001", name: "GFTEST100001" }],
      isLoading: false,
      error: null,
    });
    // Access the mocked RenderFolders module
    const RenderFoldersMocked = require("../../../src/components/ui/FolderStructure/RenderFolders");
    renderFoldersMock = RenderFoldersMocked.default;
  });

  it("shows loading state when query is loading", () => {
    mockUseAllEntitlementProducts.mockReturnValue({
      data: undefined,
      isLoading: true,
      isFetching: false,
      error: null,
    });

    render(<FolderComponent />);

    expect(screen.getByTestId("card")).toBeInTheDocument();
  });

  it("shows error state and triggers toast on error", async () => {
    mockUseAllEntitlementProducts.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      error: new Error("oops"),
    });

    render(<FolderComponent />);

    await waitFor(() => {
      expect(
        screen.getByText(/Failed to load downloads: oops/i),
      ).toBeInTheDocument();
    });

    await waitFor(() =>
      expect(showToastMock).toHaveBeenCalledWith(
        "Error while fetching Products",
        "error",
      ),
    );
  });

  it("renders folders when data is provided via prop", () => {
    const data = [
      {
        name: "Line A",
        family: [
          {
            name: "Fam 1",
            products: [
              {
                name: "Prod X",
                productId: "PX",
                productDescription: "desc",
                download: "/p",
              },
            ],
          },
        ],
      },
    ];

    mockUseAllEntitlementProducts.mockReturnValue({
      data: data,
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<FolderComponent />);

    expect(screen.getByTestId("home-node")).toBeInTheDocument();
    expect(screen.getByTestId("render-folders")).toBeInTheDocument();
    expect(renderFoldersMock).toHaveBeenCalled();
  });

  it("shows empty state when no data available", async () => {
    mockUseAllEntitlementProducts.mockReturnValue({
      data: [],
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<FolderComponent />);

    await waitFor(() => {
      expect(
        screen.getByText(/No Downloads Available/i),
      ).toBeInTheDocument();
    });
  });

  it("handles Expand All, Collapse All, and search filtering across lines, families, and products", async () => {
    const data = [
      {
        name: "MIPS Line",
        family: [
          {
            name: "I8500 Family",
            products: [
              { name: "SDK Tool", productId: "SDK-1", productDescription: "desc", download: "/sdk" },
              { name: "Compiler", productId: "CMP-2", productDescription: "desc", download: "/cmp" },
            ],
          },
          {
            name: "Other Family",
            products: [
              { name: "Docs", productId: "DOC-3", productDescription: "desc", download: "/doc" },
            ],
          },
        ],
      },
      {
        name: "Empty Match Line",
        family: [
          {
            name: "Unrelated Family",
            products: [
              { name: "Unrelated Prod", productId: "UNR-1", productDescription: "desc", download: "/unr" },
            ],
          },
        ],
      },
    ];

    mockUseAllEntitlementProducts.mockReturnValue({
      data,
      isLoading: false,
      isFetching: false,
      error: null,
    });

    render(<FolderComponent />);

    // Expand All -> button becomes Collapse All -> click Collapse All
    const toggleExpandBtn = screen.getAllByRole("button")[0];
    fireEvent.click(toggleExpandBtn);
    await waitFor(() => {
      expect(document.querySelector(".lucide-copy-minus")).toBeTruthy();
    });
    fireEvent.click(screen.getAllByRole("button")[0]);
    await waitFor(() => {
      expect(document.querySelector(".lucide-copy-plus")).toBeTruthy();
    });

    // Search by product name -> filters and auto-expands
    const searchInput = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(searchInput, { target: { value: "SDK" } });
    await waitFor(() => {
      expect(renderFoldersMock).toHaveBeenCalled();
    });

    // Search by line name -> covers lineMatches branch
    fireEvent.change(searchInput, { target: { value: "MIPS Line" } });
    // Clear search
    fireEvent.change(searchInput, { target: { value: "" } });
  });

  it("handles empty siteIds and siteIdsError", async () => {
    const { useSearchParams, usePathname } = require("next/navigation");
    (usePathname as jest.Mock).mockReturnValue("/download-hub/MIPS%20Line/Core%20Family");
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams(""));

    mockUseSiteIds.mockReturnValue({
      data: [],
      isLoading: false,
      error: new Error("Site ID error"),
    });

    render(<FolderComponent />);

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith("Error while fetching site IDs", "error");
      expect(screen.getByText("No Downloads Available")).toBeInTheDocument();
    });
  });
});
