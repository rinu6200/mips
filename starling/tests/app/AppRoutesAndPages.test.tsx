import React from "react";
import { render, screen } from "@testing-library/react";

import DashboardRoutePage from "@/app/dashboard/page";
import TicketsRoutePage from "@/app/tickets/page";
import TicketsLayout from "@/app/tickets/layout";
import AccountSettingsRoutePage from "@/app/account-settings/page";
import ActivityRoutePage from "@/app/activity/page";
import AdminRoutePage from "@/app/admin/page";
import AccessApprovalsRoutePage from "@/app/admin/access-approvals/page";
import CustomerMasterRoutePage from "@/app/admin/customer-master/page";
import ProductMasterRoutePage from "@/app/admin/product-master/page";
import HelpCenterRoutePage from "@/app/help-center/page";
import DownloadHubRoutePage from "@/app/download-hub/page";
import KnowledgeBaseRoutePage from "@/app/knowledge-base/page";

import { getServerSession, checkServerSession, requireFeatureFlag } from "@/lib/auth-server";
import { redirect } from "next/navigation";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
  usePathname: () => "/tickets",
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@/lib/auth-server", () => ({
  getServerSession: jest.fn(),
  checkServerSession: jest.fn(),
  requireFeatureFlag: jest.fn(),
}));

jest.mock("@/lib/jiraConfig", () => ({
  getJiraConfig: jest.fn().mockResolvedValue(null),
}));

jest.mock("@/components/dashboard/DashboardPage", () => function DashboardPage() {
  return <div data-testid="dashboard-page">Dashboard Component</div>;
});

jest.mock("@/components/tickets/TicketsView", () => ({
  TicketsView: () => <div data-testid="tickets-view">Tickets Component</div>,
}));

jest.mock("@/components/settings/AccountSettingsPage", () => ({
  AccountSettingsPage: () => <div data-testid="settings-page">Settings Component</div>,
}));

jest.mock("@/components/activity/ActivityPage", () => ({
  ActivityPage: () => <div data-testid="activity-page">Activity Component</div>,
}));

jest.mock("@/components/AdminPanel", () => function AdminPanel() {
  return <div data-testid="admin-panel">Admin Component</div>;
});

jest.mock("@/components/access-approvals/AccessApprovalsPage", () => ({
  AccessApprovalsPage: () => <div data-testid="access-approvals">Approvals Component</div>,
}));

jest.mock("@/components/customer-master/CustomerMasterPage", () => ({
  CustomerMasterPage: () => <div data-testid="customer-master">Customer Master Component</div>,
}));

jest.mock("@/components/product-master/ProductDataPage", () => ({
  ProductMasterPage: () => <div data-testid="product-master">Product Master Component</div>,
}));

jest.mock("@/components/help/HelpCenterPage", () => ({
  HelpCenterPage: () => <div data-testid="help-center">Help Center Component</div>,
}));

jest.mock("@/components/download-hub/ProductDetailClient", () => ({
  __esModule: true,
  default: ({ productId }: any) => <div data-testid="download-hub">Download Hub: {productId}</div>,
}));

jest.mock("@/modules/knowledge-base/pages/KnowledgeBasePage", () => function KnowledgeBasePage() {
  return <div data-testid="knowledge-base">Knowledge Base Component</div>;
});

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock("@/components/tickets/TicketPreloader", () => ({
  TicketPreloader: () => <div data-testid="ticket-preloader" />,
}));

describe("App Router Pages and Layouts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders DashboardRoutePage with auth check", async () => {
    const Component = await DashboardRoutePage();
    render(Component);
    expect(getServerSession).toHaveBeenCalledWith("/dashboard");
    expect(screen.getByTestId("dashboard-page")).toBeInTheDocument();
  });

  it("renders TicketsRoutePage with auth check", async () => {
    const Component = await TicketsRoutePage();
    render(Component);
    expect(getServerSession).toHaveBeenCalledWith("/tickets");
    expect(screen.getByTestId("tickets-view")).toBeInTheDocument();
  });

  it("renders TicketsLayout when user has groups and redirects when user has no groups", async () => {
    (checkServerSession as jest.Mock).mockResolvedValueOnce({
      user: "alice",
      groups: ["Engineers"],
    });

    const LayoutComponent = await TicketsLayout({ children: <div>Ticket Child</div> });
    render(LayoutComponent);
    expect(screen.getByText("Ticket Child")).toBeInTheDocument();

    // User without groups gets redirected
    (checkServerSession as jest.Mock).mockResolvedValueOnce({
      user: "bob",
      groups: [],
    });
    await TicketsLayout({ children: <div>Blocked Child</div> });
    expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");

    // When session is null, it should render without redirecting
    (checkServerSession as jest.Mock).mockResolvedValueOnce(null);
    const NullSessionLayout = await TicketsLayout({ children: <div>No Session Child</div> });
    render(NullSessionLayout);
    expect(screen.getByText("No Session Child")).toBeInTheDocument();
  });

  it("renders AccountSettingsRoutePage", () => {
    render(<AccountSettingsRoutePage />);
    expect(screen.getByTestId("settings-page")).toBeInTheDocument();
  });

  it("renders ActivityRoutePage", () => {
    render(<ActivityRoutePage />);
    expect(screen.getByTestId("activity-page")).toBeInTheDocument();
  });

  it("renders AdminRoutePage", async () => {
    const Component = await AdminRoutePage();
    render(Component);
    expect(screen.getByTestId("admin-panel")).toBeInTheDocument();
  });

  it("renders AccessApprovalsRoutePage", async () => {
    const Component = await AccessApprovalsRoutePage();
    render(Component);
    expect(screen.getByTestId("access-approvals")).toBeInTheDocument();
  });

  it("renders CustomerMasterRoutePage", async () => {
    const Component = await CustomerMasterRoutePage();
    render(Component);
    expect(screen.getByTestId("customer-master")).toBeInTheDocument();
  });

  it("renders ProductMasterRoutePage", async () => {
    const Component = await ProductMasterRoutePage();
    render(Component);
    expect(screen.getByTestId("product-master")).toBeInTheDocument();
  });

  it("renders HelpCenterRoutePage", () => {
    render(<HelpCenterRoutePage />);
    expect(screen.getByTestId("help-center")).toBeInTheDocument();
  });

  it("renders DownloadHubRoutePage with siteId from searchParams", async () => {
    const Component = await DownloadHubRoutePage({
      searchParams: Promise.resolve({ siteId: "SITE-123" }),
    });
    render(Component);
    expect(screen.getByText("Download Hub: SITE-123")).toBeInTheDocument();
  });

  it("renders KnowledgeBaseRoutePage with feature flag requirement", async () => {
    const Component = await KnowledgeBaseRoutePage();
    render(Component);
    expect(getServerSession).toHaveBeenCalledWith("/knowledge-base");
    expect(requireFeatureFlag).toHaveBeenCalledWith("KNOWLEDGE_BASE");
    expect(screen.getByTestId("knowledge-base")).toBeInTheDocument();
  });
});
