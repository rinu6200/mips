import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import ProductDetailClient from "../../../src/components/download-hub/ProductDetailClient";
import { useProgressiveProductDetail } from "@/data/downloadHub/useProgressiveProductDetail";

jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/download-hub",
  useParams: () => ({}),
  useRouter: () => ({ push: jest.fn() }),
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
    jest.clearAllMocks();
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
});
