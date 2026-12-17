import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ProductDetailClient from "../../../src/components/download-hub/ProductDetailClient";
import { useProgressiveProductDetail } from "@/data/downloadHub/useProgressiveProductDetail";
import { cancelSiteLoad, startSiteLoad } from "@/data/downloadHub/siteLoadMonitoring";
import { trackDatadogAction } from "@/lib/datadog";

let mockSiteId = "";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mockSiteId ? { siteId: mockSiteId } : {}),
  usePathname: () => "/download-hub",
  useParams: () => ({}),
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@/lib/datadog", () => ({
  trackDatadogAction: jest.fn(),
}));

const showToastMock = jest.fn();
jest.mock("../../../src/components/ui", () => ({
  Card: ({ children }: any) => <div>{children}</div>,
  CardHeader: ({ children }: any) => <div>{children}</div>,
  CardContent: ({ children }: any) => <div>{children}</div>,
  Heading: ({ children, level }: any) => {
    const Tag = `h${level ?? 2}` as any;
    return <Tag>{children}</Tag>;
  },
  Text: ({ children, as: As = "span" }: any) => <As>{children}</As>,
  Badge: ({ children }: any) => <span>{children}</span>,
  IconBadge: ({ icon: Icon }: any) => <span><Icon /></span>,
  Empty: ({ heading }: any) => <div>{heading}</div>,
  Table: ({ children }: any) => <table>{children}</table>,
  THead: ({ children }: any) => <thead>{children}</thead>,
  TBody: ({ children }: any) => <tbody>{children}</tbody>,
  TR: ({ children }: any) => <tr>{children}</tr>,
  TH: ({ children }: any) => <th>{children}</th>,
  TD: ({ children }: any) => <td>{children}</td>,
  Input: ({ icon, ...props }: any) => <input {...props} />,
  Skeleton: ({ className }: any) => <div data-testid="skeleton" className={className} />,
  Spin: () => <div role="status">Loading...</div>,
  useToast: () => ({ showToast: showToastMock }),
}));

jest.mock("@/data/downloadHub/useProgressiveProductDetail", () => ({
  useProgressiveProductDetail: jest.fn(),
}));

jest.mock("../../../src/components/download-hub/FolderComponent", () => ({
  __esModule: true,
  default: () => <div data-testid="folder-component">Folder Component</div>,
}));

const mockUseProgressiveProductDetail = useProgressiveProductDetail as jest.Mock;

describe("ProductDetailClient", () => {
  beforeEach(() => {
    cancelSiteLoad();
    jest.clearAllMocks();
    mockSiteId = "";
  });

  afterEach(() => {
    cancelSiteLoad();
    jest.restoreAllMocks();
  });

  it("shows loading state with skeleton placeholders", () => {
    mockUseProgressiveProductDetail.mockReturnValue({
      data: null,
      isLoading: true,
      isStreaming: false,
      error: null,
    });

    render(<ProductDetailClient productId="P-001" />);
    expect(screen.getAllByTestId("skeleton").length).toBeGreaterThan(0);
  });

  it("shows error card and triggers toast on error", async () => {
    const error = new Error("boom");
    mockUseProgressiveProductDetail.mockReturnValue({
      data: null,
      isLoading: false,
      isStreaming: false,
      error,
    });

    render(<ProductDetailClient productId="P-002" />);

    expect(
      screen.getByText(/Failed to load product: boom/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(showToastMock).toHaveBeenCalledWith(
        "Error while fetching product Details",
        "error",
      );
    });
  });

  it('shows "Product not found." when no data and no error', () => {
    mockUseProgressiveProductDetail.mockReturnValue({
      data: null,
      isLoading: false,
      isStreaming: false,
      error: null,
    });

    render(<ProductDetailClient productId="missing" />);
    expect(screen.getByText(/Product not found\./i)).toBeInTheDocument();
  });

  it("renders product details when data is present", () => {
    mockUseProgressiveProductDetail.mockReturnValue({
      data: {
        name: "Alpha",
        productId: "P-001",
        productDescription: "Alpha description",
        components: [
          {
            componentName: "Package A",
            folders: [
              {
                version: "2025.06",
                files: [{ name: "file1.zip", url: "/f1.zip" }],
              },
            ],
          },
        ],
      },
      isLoading: false,
      isStreaming: false,
      error: null,
    });

    render(<ProductDetailClient productId="P-001" />);

    expect(screen.getByText(/Product Details/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Packages/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Package A").length).toBeGreaterThan(0);
  });

  it("renders FolderComponent when targetId is empty/falsy", () => {
    mockUseProgressiveProductDetail.mockReturnValue({
      data: null,
      isLoading: false,
      isStreaming: false,
      error: null,
    });

    render(<ProductDetailClient productId="" />);
    expect(screen.getByTestId("folder-component")).toBeInTheDocument();
  });

  it("measures first usable packages after the placeholder, only once", () => {
    jest.spyOn(performance, "now").mockReturnValueOnce(100).mockReturnValue(1600);
    mockSiteId = "SITE-1";
    startSiteLoad(mockSiteId);

    const placeholder = {
      name: "Site SITE-1",
      productId: "SITE-1",
      components: [],
      isStreaming: true,
    };
    mockUseProgressiveProductDetail.mockReturnValue({
      data: placeholder, isLoading: false, isStreaming: true, error: null, isCurrentTarget: true,
    });
    const { rerender } = render(<ProductDetailClient productId="SITE-1" />);
    expect(trackDatadogAction).not.toHaveBeenCalled();

    mockUseProgressiveProductDetail.mockReturnValue({
      data: {
        ...placeholder,
        components: [{ componentName: "Package A", folders: [{ version: "1", files: [{ name: "a", url: "/a" }] }] }],
      },
      isLoading: false, isStreaming: true, error: null, isCurrentTarget: true,
    });
    rerender(<ProductDetailClient productId="SITE-1" />);
    expect(trackDatadogAction).toHaveBeenCalledWith("download_hub_site_load", {
      site_id: "SITE-1", milestone: "first_content", outcome: "success", duration_ms: 1500,
    });
    rerender(<ProductDetailClient productId="SITE-1" />);
    expect(trackDatadogAction).toHaveBeenCalledTimes(1);
  });

  it("measures a completed empty result but not stale or direct visits", () => {
    mockSiteId = "SITE-2";
    const emptyResult = {
      data: { name: "Site SITE-2", productId: "SITE-2", components: [], isStreaming: false },
      isLoading: false, isStreaming: false, error: null, isCurrentTarget: false,
    };
    startSiteLoad(mockSiteId);
    mockUseProgressiveProductDetail.mockReturnValue(emptyResult);
    const { rerender } = render(<ProductDetailClient productId="SITE-2" />);
    expect(trackDatadogAction).not.toHaveBeenCalled();

    mockUseProgressiveProductDetail.mockReturnValue({ ...emptyResult, isCurrentTarget: true });
    rerender(<ProductDetailClient productId="SITE-2" />);
    expect(trackDatadogAction).toHaveBeenCalledWith("download_hub_site_load", expect.objectContaining({
      site_id: "SITE-2", outcome: "success",
    }));

    jest.clearAllMocks();
    rerender(<ProductDetailClient productId="SITE-2" />);
    expect(trackDatadogAction).not.toHaveBeenCalled();
  });

  it("records failures separately and ignores a replaced site's result", () => {
    startSiteLoad("SITE-1");
    startSiteLoad("SITE-2");
    expect(trackDatadogAction).toHaveBeenCalledWith("download_hub_site_load", expect.objectContaining({
      site_id: "SITE-1", outcome: "cancelled",
    }));
    jest.clearAllMocks();

    mockSiteId = "SITE-1";
    mockUseProgressiveProductDetail.mockReturnValue({
      data: null, isLoading: false, isStreaming: false, error: new Error("failed"), isCurrentTarget: true,
    });
    const { rerender } = render(<ProductDetailClient productId="SITE-1" />);
    expect(trackDatadogAction).not.toHaveBeenCalled();

    mockSiteId = "SITE-2";
    rerender(<ProductDetailClient productId="SITE-2" />);
    expect(trackDatadogAction).toHaveBeenCalledWith("download_hub_site_load", expect.objectContaining({
      site_id: "SITE-2", outcome: "error",
    }));
  });

  it("does not report a direct site URL without a selection", () => {
    mockSiteId = "SITE-3";
    mockUseProgressiveProductDetail.mockReturnValue({
      data: { name: "Site 3", productId: "SITE-3", components: [], isStreaming: false },
      isLoading: false, isStreaming: false, error: null, isCurrentTarget: true,
    });
    render(<ProductDetailClient productId="SITE-3" />);
    expect(trackDatadogAction).not.toHaveBeenCalled();
  });
});
