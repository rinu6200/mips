import React from "react";
import { render, screen } from "@testing-library/react";
import KnowledgeBaseLayout from "@/app/knowledge-base/layout";
import ArticlesPage from "@/app/knowledge-base/articles/page";
import DocumentsPage from "@/app/knowledge-base/documents/page";
import ArticleViewPage from "@/app/knowledge-base/articles/[viewId]/page";
import DocumentViewPage from "@/app/knowledge-base/documents/[viewId]/page";
import KnowledgeBaseSlugPage from "@/app/knowledge-base/[...slug]/page";
import CreateKnowledgeBase from "@/app/knowledge-base/create/page";
import { getServerSession, requireFeatureFlag } from "@/lib/auth-server";
import { getJiraConfig } from "@/lib/jiraConfig";
import { getNavAccessType } from "@/utils/navAccess";
import { redirect } from "next/navigation";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => ({ get: () => null }),
  usePathname: () => "/knowledge-base",
}));

jest.mock("@/lib/auth-server", () => ({
  getServerSession: jest.fn(),
  requireFeatureFlag: jest.fn(),
}));

jest.mock("@/lib/jiraConfig", () => ({
  getJiraConfig: jest.fn(),
}));

jest.mock("@/utils/navAccess", () => ({
  getNavAccessType: jest.fn(),
}));

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock("@/components/knowledge-base/ArticlesPage", () => ({
  __esModule: true,
  default: () => <div data-testid="articles-component">Articles Component</div>,
}));

jest.mock("@/modules/knowledge-base/pages/Documents", () => ({
  __esModule: true,
  default: () => <div data-testid="documents-component">Documents Component</div>,
}));

jest.mock("@/components/knowledge-base/ArticleViewPage", () => ({
  __esModule: true,
  default: () => <div data-testid="article-view-component">Article View Component</div>,
}));

jest.mock("@/components/knowledge-base/DocumentViewPage", () => ({
  __esModule: true,
  default: () => <div data-testid="document-view-component">Document View Component</div>,
}));

jest.mock("@/components/knowledge-base/ArticlePage", () => ({
  ArticlePage: ({ slug }: any) => <div data-testid="slug-article-page">Slug Article: {slug?.join("/")}</div>,
}));

jest.mock("@/components/ui/RichTextEditor/RichTextEditor", () => ({
  RichTextEditor: () => <div data-testid="rich-editor">Editor</div>,
}));

describe("Knowledge Base App Routes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { username: "alice" },
      groups: ["group-1"],
    });
    (getJiraConfig as jest.Mock).mockResolvedValue({});
    (getNavAccessType as jest.Mock).mockReturnValue("FULL_ACCESS");
  });

  describe("KnowledgeBaseLayout", () => {
    it("renders children when authorized", async () => {
      const Component = await KnowledgeBaseLayout({
        children: <div>KB Content</div>,
        params: Promise.resolve({ slug: ["articles"] }),
      });

      render(Component);
      expect(screen.getByText("KB Content")).toBeInTheDocument();
    });

    it("renders children when authorized with fallback for non-array groups and no slug", async () => {
      (getServerSession as jest.Mock).mockResolvedValue({
        user: { username: "alice" },
        groups: null,
      });

      const Component = await KnowledgeBaseLayout({
        children: <div>KB Content Fallback</div>,
        params: Promise.resolve({}),
      });

      render(Component);
      expect(screen.getByText("KB Content Fallback")).toBeInTheDocument();
    });

    it("redirects when ACCESS_ONLY or EVAL_USER", async () => {
      (getNavAccessType as jest.Mock).mockReturnValue("ACCESS_ONLY");

      await KnowledgeBaseLayout({
        children: <div>KB Content</div>,
        params: Promise.resolve({ slug: [] }),
      });

      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=knowledge_base");
    });
  });

  describe("Subpages", () => {
    it("renders ArticlesPage", async () => {
      const Component = await ArticlesPage();
      render(Component);
      expect(screen.getByTestId("articles-component")).toBeInTheDocument();
    });

    it("renders DocumentsPage", async () => {
      const Component = await DocumentsPage();
      render(Component);
      expect(screen.getByTestId("documents-component")).toBeInTheDocument();
    });

    it("renders ArticleViewPage", async () => {
      const Component = await ArticleViewPage();
      render(Component);
      expect(screen.getByTestId("article-view-component")).toBeInTheDocument();
    });

    it("renders DocumentViewPage", async () => {
      const Component = await DocumentViewPage();
      render(Component);
      expect(screen.getByTestId("document-view-component")).toBeInTheDocument();
    });

    it("renders KnowledgeBaseSlugPage", async () => {
      const Component = await KnowledgeBaseSlugPage({
        params: Promise.resolve({ slug: ["guides", "setup"] }),
      });
      render(Component);
      expect(screen.getByText("Slug Article: guides/setup")).toBeInTheDocument();
    });

    it("renders CreateKnowledgeBase client component", () => {
      render(<CreateKnowledgeBase />);
      expect(screen.getByText("Convert to Knowledge Base Page")).toBeInTheDocument();
      expect(screen.getByTestId("rich-editor")).toBeInTheDocument();
    });
  });
});
