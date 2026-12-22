import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import DashboardContent from "@/components/dashboard/DashboardContent";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock("@/hooks/useTicketService", () => ({
  useTicketService: jest.fn(),
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/components/dashboard/RestrictedAccessContent", () => ({
  RestrictedAccessContent: () => <div data-testid="restricted-content">Restricted Access Content</div>,
}));

jest.mock("@/components/dashboard/TicketOverviewCard", () => ({
  TicketOverviewCard: ({ data, loading }: any) => (
    <div data-testid="ticket-overview-card">
      Overview: {loading ? "Loading..." : `${data.urgentTickets} urgent`}
    </div>
  ),
}));

jest.mock("@/components/dashboard/WhatsNewCard", () => ({
  WhatsNewCard: () => <div data-testid="whats-new-card" />,
}));

describe("DashboardContent Component", () => {
  const mockFetchTickets = jest.fn();
  const mockFetchCounts = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useUserSession as jest.Mock).mockReturnValue({
      user: { name: "Alice Smith", username: "asmith", email: "alice@mips.com", accountType: "atlassian" },
      loading: false,
    });

    (useTicketService as jest.Mock).mockReturnValue({
      tickets: [],
      loading: false,
      hasAccess: true,
      fetchTickets: mockFetchTickets,
      fetchCounts: mockFetchCounts,
    });

    mockFetchCounts.mockResolvedValue({
      unassigned: 2,
      urgent: 5,
      in_progress: 3,
    });
  });

  it("renders welcome header and ticket overview card when user has access", async () => {
    (useTicketService as jest.Mock).mockReturnValue({
      tickets: [
        {
          issueKey: "TCK-1",
          summary: "First ticket",
          status: "Open",
          priority: "High",
          createdDate: "2026-01-01T00:00:00Z",
        },
        {
          issueKey: "TCK-2",
          summary: "Second ticket",
          status: "Resolved",
          priority: "Low",
          createdDate: "2026-02-01T00:00:00Z",
        },
      ],
      loading: false,
      hasAccess: true,
      fetchTickets: mockFetchTickets,
      fetchCounts: mockFetchCounts,
    });

    render(<DashboardContent />);

    expect(screen.getByText("Welcome,")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();

    await waitFor(() => {
      expect(mockFetchTickets).toHaveBeenCalled();
      expect(mockFetchCounts).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(screen.getByText("Overview: 5 urgent")).toBeInTheDocument();
    });
    expect(screen.getByTestId("whats-new-card")).toBeInTheDocument();
  });

  it("shows What's New even without ticket access", () => {
    (useTicketService as jest.Mock).mockReturnValue({
      tickets: [],
      loading: false,
      hasAccess: false,
      fetchTickets: mockFetchTickets,
      fetchCounts: mockFetchCounts,
    });

    render(<DashboardContent />);

    expect(screen.queryByTestId("ticket-overview-card")).not.toBeInTheDocument();
    expect(screen.getByTestId("whats-new-card")).toBeInTheDocument();
  });

  it("renders RestrictedAccessContent when isRestricted is true", () => {
    render(<DashboardContent isRestricted={true} />);
    expect(screen.getByTestId("restricted-content")).toBeInTheDocument();
    expect(screen.queryByTestId("whats-new-card")).not.toBeInTheDocument();
  });
});

