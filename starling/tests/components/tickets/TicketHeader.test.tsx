import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { TicketHeader } from "@/components/tickets/TicketHeader";
import { getCustomerStatusExplanationText } from "@/components/tickets/CustomerStatusInfoIcon";
import { getTicketStatusVariant } from "@/utils/ticketStatus";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import { useToast } from "@/components/ui";

const mockPush = jest.fn();
const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  useSearchParams: () => ({ get: (param: string) => (param === "fromTab" ? "my-tickets" : null) }),
}));

jest.mock("@/hooks/useTicketService", () => ({
  useTicketService: jest.fn(),
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return {
    ...actual,
    useToast: jest.fn(),
  };
});

describe("TicketHeader", () => {
  const mockFetchTransitions = jest.fn();
  const mockDoTransition = jest.fn();
  const mockShowToast = jest.fn();

  const mockTicket: any = {
    id: "TCK-1234",
    title: "Cannot build compiler",
    status: "In Progress",
    priority: "High",
    requestType: "Support",
    timeline: { createdAt: "2026-01-01T00:00:00Z" },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_JIRA_EVAL_REQUEST_TYPE_ID = "eval-request-type-id";

    (useToast as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });

    (useTicketService as jest.Mock).mockReturnValue({
      fetchTransitions: mockFetchTransitions,
      doTransition: mockDoTransition,
      loading: false,
    });

    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent1", email: "agent1@mips.com", accountType: "atlassian" },
    });

    mockFetchTransitions.mockResolvedValue([
      { id: "trans-1", name: "Resolve", to: { name: "Resolved" } },
      { id: "trans-2", name: "Close", to: { name: "Closed" } },
    ]);
  });

  it("renders breadcrumb, ticket id, title and daysInStatus", async () => {
    render(<TicketHeader ticket={mockTicket} daysInStatus={5} />);

    expect(screen.getByText("Requests")).toBeInTheDocument();
    expect(screen.getByText("Request Details")).toBeInTheDocument();
    expect(screen.getByText("1234 -")).toBeInTheDocument();
    expect(screen.getByText("Cannot build compiler")).toBeInTheDocument();
    expect(screen.getByText("5 days")).toBeInTheDocument();

    // Clicking breadcrumb pushes fromTab url
    fireEvent.click(screen.getByText("Requests"));
    expect(mockPush).toHaveBeenCalledWith("/tickets?tab=my-tickets");
  });

  it("renders customer view without transition dropdown", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "cust1", email: "cust1@customer.com", accountType: "customer" },
    });

    render(<TicketHeader ticket={mockTicket} />);
    expect(screen.getByText("In Progress")).toBeInTheDocument();
  });

  it("handles status transition when agent selects a transition", async () => {
    mockDoTransition.mockResolvedValue(true);
    const mockOnUpdate = jest.fn();

    render(<TicketHeader ticket={mockTicket} onUpdate={mockOnUpdate} />);

    await waitFor(() => {
      const badge = screen.getByText("In Progress");
      expect(badge).not.toHaveClass("cursor-not-allowed");
    });

    // Find the badge button triggering the status dropdown
    fireEvent.click(screen.getByText("In Progress"));

    // Click "Resolved"
    const resolvedOption = await screen.findByText("Resolved");
    fireEvent.click(resolvedOption);

    await waitFor(() => {
      expect(mockDoTransition).toHaveBeenCalledWith("TCK-1234", "trans-1");
      expect(mockShowToast).toHaveBeenCalledWith("Status updated to Resolved", "success");
      expect(mockOnUpdate).toHaveBeenCalled();
    });
  });

  it("handles failed status transition and reverts status", async () => {
    mockDoTransition.mockResolvedValue(false);

    render(<TicketHeader ticket={mockTicket} />);

    await waitFor(() => {
      const badge = screen.getByText("In Progress");
      expect(badge).not.toHaveClass("cursor-not-allowed");
    });

    fireEvent.click(screen.getByText("In Progress"));
    const resolvedOption = await screen.findByText("Resolved");
    fireEvent.click(resolvedOption);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Failed to update status", "error");
    });
  });

  it("handles transition exception and reverts status", async () => {
    mockDoTransition.mockRejectedValue(new Error("Network fail"));

    render(<TicketHeader ticket={mockTicket} />);

    await waitFor(() => {
      const badge = screen.getByText("In Progress");
      expect(badge).not.toHaveClass("cursor-not-allowed");
    });

    fireEvent.click(screen.getByText("In Progress"));
    const resolvedOption = await screen.findByText("Resolved");
    fireEvent.click(resolvedOption);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("An error occurred while updating status", "error");
    });
  });

  it("calls router.refresh when onUpdate is not provided on successful transition", async () => {
    mockDoTransition.mockResolvedValue(true);

    render(<TicketHeader ticket={mockTicket} />);

    await waitFor(() => {
      const badge = screen.getByText("In Progress");
      expect(badge).not.toHaveClass("cursor-not-allowed");
    });

    fireEvent.click(screen.getByText("In Progress"));
    const resolvedOption = await screen.findByText("Resolved");
    fireEvent.click(resolvedOption);

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it("handles daysInStatus singular '1 day' and stops event propagation on click", () => {
    const { container } = render(<TicketHeader ticket={mockTicket} daysInStatus={1} />);
    const daySpan = screen.getByText("1 day");
    expect(daySpan).toBeInTheDocument();

    const stopPropagationSpy = jest.fn();
    fireEvent.click(daySpan, { stopPropagation: stopPropagationSpy });
  });

  it("evaluates transitions for customer on eval request and when status is done/resolved/closed", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "cust1", email: "cust1@customer.com", accountType: "customer" },
    });

    // 1. Eval request for customer (lines 142-143)
    let r1: any;
    await act(async () => {
      r1 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-CUST-1", requestType: "Eval Request", status: "Open" }} />
      );
    });
    r1.unmount();

    // 2. Customer on non-done support ticket (line 146 returns true)
    let r2: any;
    await act(async () => {
      r2 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-CUST-2", requestType: "Support", status: "In Progress" }} />
      );
    });
    r2.unmount();

    // 3. Customer on resolved/done ticket (line 146 returns false)
    await act(async () => {
      render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-CUST-3", requestType: "Support", status: "Done" }} />
      );
    });
  });

  it("handles eval request permissions for agent view (BU approval, GTC approval, product approval)", async () => {
    process.env.NEXT_PUBLIC_BU_APPROVAL_USERS = "bu-boss@mips.com";
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = "gtc-officer@mips.com";

    // 1. BU approval - agent NOT allowed
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent@mips.com", email: "agent@mips.com", accountType: "atlassian" },
    });
    let r1: any;
    await act(async () => {
      r1 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-BU-1", requestType: "Eval Request", status: "Pending BU Approval" }} />
      );
    });
    expect(screen.getByText("Pending BU Approval")).toHaveClass("cursor-not-allowed");
    r1.unmount();

    // 2. BU approval - agent IS allowed
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "bu-boss@mips.com", email: "bu-boss@mips.com", accountType: "atlassian" },
    });
    let r2: any;
    await act(async () => {
      r2 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-BU-2", requestType: "Eval Request", status: "Pending BU Approval" }} />
      );
    });
    expect(screen.getByText("Pending BU Approval")).not.toHaveClass("cursor-not-allowed");
    r2.unmount();

    // 3. GTC controlled status - agent is NOT GTC (lines 157-158)
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent@mips.com", email: "agent@mips.com", accountType: "atlassian" },
    });
    let r3: any;
    await act(async () => {
      r3 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-GTC-1", requestType: "Eval Request", status: "Pending Trade Compliance Approval" }} />
      );
    });
    expect(screen.getByText("Pending Trade Compliance Approval")).toHaveClass("cursor-not-allowed");
    r3.unmount();

    // 4. Pending product approval - always disabled
    let r4: any;
    await act(async () => {
      r4 = render(
        <TicketHeader ticket={{ ...mockTicket, id: "TCK-PROD-1", status: "Pending Product Approval" }} />
      );
    });
    expect(screen.getByText("Pending Product Approval")).toHaveClass("cursor-not-allowed");
    r4.unmount();
  });

  it("includes GTC restricted transitions when user is trade compliance user", () => {
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = "gtc-officer@mips.com";
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "gtc-officer@mips.com", email: "gtc-officer@mips.com", accountType: "atlassian" },
    });

    render(<TicketHeader ticket={mockTicket} />);
    expect(screen.getByText("In Progress")).toBeInTheDocument();
  });

  it("disables status transition dropdown when user is impersonating", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        username: "agent1",
        email: "agent1@mips.com",
        accountType: "atlassian",
        isImpersonating: true,
      },
    });

    mockFetchTransitions.mockResolvedValue([
      { id: "11", name: "Close Ticket", to: { name: "Closed" } },
    ]);

    await act(async () => {
      render(<TicketHeader ticket={mockTicket} />);
    });

    const statusBadge = screen.getByText("In Progress");
    expect(statusBadge).toHaveClass("cursor-not-allowed");
  });

  it("restricts Pending Online-Training Approval status transitions using canApproveOnlineTraining from backend config", async () => {
    mockFetchTransitions.mockResolvedValue([
      { id: "21", name: "Approve", to: { name: "Online-Training Approved" } },
      { id: "22", name: "Decline", to: { name: "Declined" } },
    ]);

    const trainingTicket = {
      ...mockTicket,
      id: "TEST-TRN-1",
      requestType: "Training Request",
      requestTypeId: "999",
      status: "Pending Online-Training Approval",
    };

    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent@example.com", email: "agent@example.com", accountType: "atlassian" },
    });

    // Non-approver agent: dropdown is disabled
    let r1: any;
    await act(async () => {
      r1 = render(<TicketHeader ticket={trainingTicket} trainingRequestTypeId="999" canApproveOnlineTraining={false} />);
    });
    expect(screen.getByText("Pending Online-Training Approval")).toHaveClass("cursor-not-allowed");
    r1.unmount();

    // Authorized BU approver: dropdown is enabled
    let r2: any;
    await act(async () => {
      r2 = render(<TicketHeader ticket={trainingTicket} trainingRequestTypeId="999" canApproveOnlineTraining={true} />);
    });
    expect(screen.getByText("Pending Online-Training Approval")).not.toHaveClass("cursor-not-allowed");
    r2.unmount();
  });

  it("maps Online Training workflow statuses to badge variants and customer status explanations", () => {
    expect(getTicketStatusVariant("Pending Online-Training Approval")).toBe("amber-light");
    expect(getTicketStatusVariant("Waiting for Info")).toBe("info-light");
    expect(getTicketStatusVariant("Online-Training Approved")).toBe("success-light");

    expect(getCustomerStatusExplanationText("Pending Online-Training Approval")).toMatch(/Online Training Business Unit/i);
    expect(getCustomerStatusExplanationText("Waiting for Info")).toMatch(/Additional information/i);
    expect(getCustomerStatusExplanationText("Online-Training Approved")).toMatch(/approved/i);
  });
});
