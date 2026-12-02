import React from "react";
import { render, screen } from "@testing-library/react";
import DownloadHubLayout from "@/app/download-hub/layout";
import DownloadHubPage from "@/app/download-hub/page";
import DownloadHubSlugPage from "@/app/download-hub/[...slug]/page";
import { getServerSession } from "@/lib/auth-server";
import { getJiraConfig } from "@/lib/jiraConfig";
import { getNavAccessType } from "@/utils/navAccess";
import { redirect } from "next/navigation";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => ({ get: () => null }),
  usePathname: () => "/download-hub",
}));

jest.mock("@/lib/auth-server", () => ({
  getServerSession: jest.fn(),
}));

jest.mock("@/lib/jiraConfig", () => ({
  getJiraConfig: jest.fn(),
}));

jest.mock("@/utils/navAccess", () => ({
  getNavAccessType: jest.fn(),
}));

jest.mock("@/components/download-hub/DownloadHubHeader", () => ({
  __esModule: true,
  default: () => <div data-testid="download-hub-header">Download Hub Header</div>,
}));

jest.mock("@/components/download-hub/ProductDetailClient", () => ({
  __esModule: true,
  default: ({ productId }: any) => <div data-testid="product-detail">Product Detail: {productId}</div>,
}));

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

describe("Download Hub App Routes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { username: "alice" },
      groups: ["group-1"],
    });
    (getJiraConfig as jest.Mock).mockResolvedValue({});
    (getNavAccessType as jest.Mock).mockReturnValue("FULL_ACCESS");
  });

  describe("DownloadHubLayout", () => {
    it("renders layout when user has access", async () => {
      const Component = await DownloadHubLayout({
        children: <div>Download Content</div>,
        params: Promise.resolve({ slug: ["products", "tools"] }),
      });

      render(Component);

      expect(screen.getByTestId("download-hub-header")).toBeInTheDocument();
      expect(screen.getByText("Download Content")).toBeInTheDocument();
    });

    it("redirects to unauthorized when navAccessType is ACCESS_ONLY", async () => {
      (getNavAccessType as jest.Mock).mockReturnValue("ACCESS_ONLY");

      await DownloadHubLayout({
        children: <div>Content</div>,
        params: Promise.resolve({ slug: [] }),
      });

      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=download_hub");
    });

    it("handles non-array session groups and undefined slug", async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { username: "alice" },
        groups: null,
      });

      const Component = await DownloadHubLayout({
        children: <div>Content</div>,
        params: Promise.resolve({}),
      });

      render(Component);
      expect(screen.getByText("Content")).toBeInTheDocument();
    });
  });

  describe("DownloadHubPage", () => {
    it("renders page with siteId from searchParams", async () => {
      const Component = await DownloadHubPage({
        searchParams: Promise.resolve({ siteId: "SITE-123" }),
      });
      render(Component);
      expect(screen.getByText("Product Detail: SITE-123")).toBeInTheDocument();
    });

    it("renders page with fallback empty siteId when searchParams is empty or missing", async () => {
      const Component1 = await DownloadHubPage({
        searchParams: Promise.resolve({}),
      });
      const { unmount } = render(Component1);
      expect(screen.getByText("Product Detail:")).toBeInTheDocument();
      unmount();

      const Component2 = await DownloadHubPage({});
      render(Component2);
      expect(screen.getByText("Product Detail:")).toBeInTheDocument();
    });
  });

  describe("DownloadHubSlugPage", () => {
    it("renders ProductDetailClient when slug length > 2", async () => {
      const Component = await DownloadHubSlugPage({
        params: Promise.resolve({ slug: ["category", "subcat", "PROD-101"] }),
      });

      render(Component!);
      expect(screen.getByText("Product Detail: PROD-101")).toBeInTheDocument();
    });

    it("returns null when slug length <= 2", async () => {
      const Component = await DownloadHubSlugPage({
        params: Promise.resolve({ slug: ["category", "subcat"] }),
      });

      expect(Component).toBeNull();
    });
  });
});

