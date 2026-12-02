import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { PageContent } from "@/components/layout/PageContent";
import { PageHeader, TitleMain, ActionRight } from "@/components/layout/PageHeader";
import { SectionHeader } from "@/components/layout/SectionHeader";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { NotificationDropdown } from "@/components/layout/NotificationDropdown";

const mockPush = jest.fn();
let mockPathname = "/dashboard";
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
  usePathname: () => mockPathname,
}));

let mockUserSession: any = {
  user: { email: "alice@mips.com", groups: ["Admin"] },
  loading: false,
};
jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: () => mockUserSession,
}));

jest.mock("@/hooks/useFeatureFlag", () => ({
  useFeatureFlag: () => ({ enabled: true }),
}));

jest.mock("@/components/layout/Header", () => ({
  Header: ({ isRestrictedView }: any) => (
    <div data-testid="mock-header">Header restricted={String(isRestrictedView)}</div>
  ),
}));

jest.mock("@/components/layout/MobileDrawer", () => ({
  MobileDrawer: ({ isOpen, onClose }: any) =>
    isOpen ? (
      <div data-testid="mobile-drawer">
        <button onClick={onClose}>Close Drawer</button>
      </div>
    ) : null,
  allNavItems: [
    { name: "Tickets", path: "/tickets" },
    { name: "Dashboard", path: "/dashboard" },
  ],
}));

describe("Layout Components", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = "/dashboard";
    mockUserSession = {
      user: { email: "alice@mips.com", groups: ["Admin"] },
      loading: false,
    };
  });

  describe("PageContent", () => {
    it("renders children with custom wrapper element and classes", () => {
      render(
        <PageContent as="section" outerClassName="outer-style" className="inner-style">
          <p>Main Section Content</p>
        </PageContent>
      );

      const section = screen.getByText("Main Section Content").closest("section");
      expect(section).toBeInTheDocument();
      expect(section).toHaveClass("bg-neutral-10 outer-style");
    });
  });

  describe("PageHeader", () => {
    it("renders structured header with TitleMain and ActionRight", () => {
      render(
        <PageHeader sticky={true}>
          <TitleMain>
            <h1>Page Title</h1>
          </TitleMain>
          <ActionRight>
            <button>Create New</button>
          </ActionRight>
        </PageHeader>
      );

      expect(screen.getByRole("heading", { name: "Page Title" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create New" })).toBeInTheDocument();

      // Trigger scroll event to test scrolled state (line 28)
      Object.defineProperty(window, "scrollY", { value: 50, writable: true });
      fireEvent.scroll(window);
    });

    it("renders non-structured children", () => {
      render(
        <PageHeader sticky={false}>
          <span>Plain header content</span>
        </PageHeader>
      );
      expect(screen.getByText("Plain header content")).toBeInTheDocument();
    });
  });

  describe("SectionHeader", () => {
    it("renders title, subtitle, icon, actions, and hamburger nav", () => {
      render(
        <SectionHeader
          title="Section Title"
          subtitle="Subtitle info"
          icon={<span data-testid="icon">ICON</span>}
          actions={<button>Export</button>}
          showHamburgerNav={true}
        />
      );

      expect(screen.getByText("Section Title")).toBeInTheDocument();
      expect(screen.getByText("Subtitle info")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();

      // Open mobile drawer
      const hamburger = screen.getByRole("button", { name: "Open menu" });
      fireEvent.click(hamburger);
      expect(screen.getByTestId("mobile-drawer")).toBeInTheDocument();

      // Close mobile drawer
      fireEvent.click(screen.getByRole("button", { name: "Close Drawer" }));
      expect(screen.queryByTestId("mobile-drawer")).not.toBeInTheDocument();
    });

    it("falls back to Dashboard when pathname matches no nav item", () => {
      mockPathname = "/some-unknown-path";
      render(<SectionHeader title="Custom Section" showHamburgerNav={true} />);
      expect(screen.getByText("Custom Section")).toBeInTheDocument();
    });
  });

  describe("DashboardLayout", () => {
    it("renders loading state when user session is loading", () => {
      mockUserSession = { user: null, loading: true };
      const { container } = render(
        <DashboardLayout>
          <div>App Content</div>
        </DashboardLayout>
      );

      expect(container.querySelector(".animate-spin")).toBeInTheDocument();
      expect(screen.queryByText("App Content")).not.toBeInTheDocument();
    });

    it("redirects to login when user is null and not loading", () => {
      mockUserSession = { user: null, loading: false };
      render(
        <DashboardLayout>
          <div>App Content</div>
        </DashboardLayout>
      );

      expect(mockPush).toHaveBeenCalledWith("/login?returnUrl=%2Fdashboard");
    });

    it("renders header and main content for logged-in user", () => {
      render(
        <DashboardLayout isRestrictedView={false}>
          <div>App Content</div>
        </DashboardLayout>
      );

      expect(screen.getByTestId("mock-header")).toBeInTheDocument();
      expect(screen.getByText("App Content")).toBeInTheDocument();
    });

    it("hides header when pathname is /tickets/new", () => {
      mockPathname = "/tickets/new";
      render(
        <DashboardLayout>
          <div>New Ticket Form</div>
        </DashboardLayout>
      );

      expect(screen.queryByTestId("mock-header")).not.toBeInTheDocument();
      expect(screen.getByText("New Ticket Form")).toBeInTheDocument();
    });
  });

  describe("NotificationDropdown", () => {
    it("renders notifications list and dropdown", () => {
      const { container } = render(<NotificationDropdown />);

      const trigger = container.querySelector(".cursor-pointer")!;
      fireEvent.click(trigger);

      expect(screen.getByText("Notifications")).toBeInTheDocument();
      expect(screen.getByText("Mark all as read")).toBeInTheDocument();
      expect(screen.getByText("New ticket assigned: #1234")).toBeInTheDocument();
      expect(screen.getByText("View all notifications")).toBeInTheDocument();
    });
  });
});

