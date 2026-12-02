import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MobileDrawer } from "../../../src/components/layout/MobileDrawer";
import { useUserSession } from "@/hooks/useUserSession";
import { useJira } from "@/context/JiraContext";
import { useAdminAccess } from "@/hooks/useAdminAccess";
import { useIsAccessApprover } from "@/hooks/useAccessPermissions";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";
import { useTicketService } from "@/hooks/useTicketService";
import { getNavAccessType } from "@/utils/navAccess";

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
  usePathname: () => "/dashboard",
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));
jest.mock("@/context/JiraContext", () => ({
  useJira: jest.fn(),
}));
jest.mock("@/hooks/useAdminAccess", () => ({
  useAdminAccess: jest.fn(),
}));
jest.mock("@/hooks/useAccessPermissions", () => ({
  useIsAccessApprover: jest.fn(),
}));
jest.mock("@/hooks/useFeatureFlag", () => ({
  useFeatureFlag: jest.fn(),
}));
jest.mock("@/hooks/useTicketService", () => ({
  useTicketService: jest.fn(),
}));
jest.mock("@/utils/navAccess", () => ({
  getNavAccessType: jest.fn(),
}));

describe("MobileDrawer", () => {
  const mockOnClose = jest.fn();
  const mockOnOpenReleaseNotes = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useUserSession as jest.Mock).mockReturnValue({
      user: { name: "Test User", email: "user@mips.com", isMipsEmployee: true },
      loading: false,
    });
    (useJira as jest.Mock).mockReturnValue({
      config: null,
      configLoading: false,
      hasAccess: true,
      organizationLoading: false,
    });
    (useAdminAccess as jest.Mock).mockReturnValue({
      canAccessAdminPanel: true,
      canAccessAdminTools: true,
    });
    (useIsAccessApprover as jest.Mock).mockReturnValue({
      data: true,
    });
    (useFeatureFlag as jest.Mock).mockReturnValue({
      enabled: true,
      loading: false,
    });
    (useTicketService as jest.Mock).mockReturnValue({
      hasAccess: true,
      loading: false,
    });
    (getNavAccessType as jest.Mock).mockReturnValue("FULL_ACCESS");
  });

  it("returns null when isOpen is false", () => {
    const { container } = render(
      <MobileDrawer
        isOpen={false}
        onClose={mockOnClose}
        activeTab="Dashboard"
        onOpenReleaseNotes={mockOnOpenReleaseNotes}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders drawer and handles expand/collapse and release notes", () => {
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Dashboard"
        onOpenReleaseNotes={mockOnOpenReleaseNotes}
      />
    );

    // Expand Admin nav item
    const adminButton = screen.getByText("Admin");
    fireEvent.click(adminButton);
    expect(screen.getByText("Access Approvals")).toBeInTheDocument();

    // Click child link
    fireEvent.click(screen.getByText("Access Approvals"));
    expect(mockOnClose).toHaveBeenCalled();

    // Click release notes button
    const releaseNotesBtn = screen.getByText("What's New");
    fireEvent.click(releaseNotesBtn);
    expect(mockOnOpenReleaseNotes).toHaveBeenCalled();
  });

  it("clears sessionStorage filters on ticket/dashboard link click", () => {
    const removeItemSpy = jest.spyOn(Storage.prototype, "removeItem");
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Support Requests"
        onOpenReleaseNotes={mockOnOpenReleaseNotes}
      />
    );

    const ticketsLink = screen.getByText("Support Requests");
    fireEvent.click(ticketsLink);
    expect(removeItemSpy).toHaveBeenCalledWith("starling_tickets_list_filters");
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("handles sessionStorage throw safely", () => {
    const removeItemSpy = jest.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("Storage failure");
    });
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Dashboard"
      />
    );

    const dashboardLink = screen.getByText("Dashboard");
    fireEvent.click(dashboardLink);
    expect(removeItemSpy).toHaveBeenCalled();
    expect(mockOnClose).toHaveBeenCalled();
    removeItemSpy.mockRestore();
  });

  it("handles ACCESS_ONLY nav access type", () => {
    (getNavAccessType as jest.Mock).mockReturnValue("ACCESS_ONLY");
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Dashboard"
        onOpenReleaseNotes={mockOnOpenReleaseNotes}
      />
    );

    expect(screen.queryByText("Knowledge Base")).not.toBeInTheDocument();
    expect(screen.queryByText("Downloads")).not.toBeInTheDocument();
  });

  it("handles EVAL_USER nav access type", () => {
    (getNavAccessType as jest.Mock).mockReturnValue("EVAL_USER");
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Dashboard"
        onOpenReleaseNotes={mockOnOpenReleaseNotes}
      />
    );

    expect(screen.queryByText("Knowledge Base")).not.toBeInTheDocument();
  });

  it("handles restricted view and external links", () => {
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="FAQs"
        isRestrictedView={true}
      />
    );
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.queryByText("Admin")).not.toBeInTheDocument();

    const faqLink = screen.getByText("FAQs");
    fireEvent.click(faqLink);
    expect(mockOnClose).toHaveBeenCalled();
  });

  it("handles loading nav state", () => {
    (useTicketService as jest.Mock).mockReturnValue({
      hasAccess: false,
      loading: true,
    });
    render(
      <MobileDrawer
        isOpen={true}
        onClose={mockOnClose}
        activeTab="Dashboard"
      />
    );
    expect(screen.queryByText("Tickets")).not.toBeInTheDocument();
  });
});
