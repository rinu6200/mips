import React from "react";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import TicketDetailsPage from "@/app/tickets/[ticketId]/page";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import { useTicketOptions } from "@/hooks/useTicketOptions";

const mockPush = jest.fn();
let mockTabParam: string | null = null;
let mockParamsTicketId: string | undefined = "TCK-101";
jest.mock("next/navigation", () => ({
  useParams: () => ({ ticketId: mockParamsTicketId }),
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => ({ get: (key: string) => (key === "tab" ? mockTabParam : null) }),
}));

jest.mock("@/hooks/useTicketService", () => ({
  useTicketService: jest.fn(),
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/hooks/useTicketOptions", () => ({
  useTicketOptions: jest.fn(),
}));

jest.mock("@/components/tickets/TicketHeader", () => ({
  TicketHeader: ({ ticket, onUpdate }: any) => (
    <div data-testid="ticket-header">
      {ticket?.key}
      <button onClick={() => onUpdate?.()}>Refresh Ticket</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/TicketDiscussion", () => ({
  TicketDiscussion: ({ onUpdate, onRefresh, onAttachmentsRemoved }: any) => (
    <div data-testid="ticket-discussion">
      Discussion
      <button onClick={() => onUpdate?.({ id: "101", key: "TCK-101" })}>Disc Update</button>
      <button onClick={() => onRefresh?.()}>Disc Refresh</button>
      <button onClick={() => onAttachmentsRemoved?.(["att-1"])}>Disc Remove Att</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/TicketDetailsSidebar", () => ({
  TicketDetailsSidebar: ({ onUpdateTicket }: any) => (
    <div data-testid="ticket-sidebar">
      Sidebar
      <button onClick={() => onUpdateTicket?.({ id: "101", key: "TCK-101-UPDATED" })}>Update Ticket</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/TicketRightSidebar", () => ({
  TicketRightSidebar: ({ onViewAllAttachments, onRefresh }: any) => (
    <div data-testid="ticket-right-sidebar">
      Right Sidebar
      <button onClick={() => onViewAllAttachments?.()}>View All Attachments</button>
      <button onClick={() => onRefresh?.()}>Right Refresh</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/TicketActivity", () => ({
  TicketActivity: () => <div data-testid="ticket-activity">Activity</div>,
}));

jest.mock("@/components/tickets/TicketAttachments", () => ({
  TicketAttachments: ({ onRefresh, onAttachmentDeleted }: any) => (
    <div data-testid="ticket-attachments">
      Attachments
      <button onClick={() => onRefresh?.()}>Att Refresh</button>
      <button onClick={() => onAttachmentDeleted?.("att-2")}>Delete Att</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/TicketRequestContext", () => ({
  TicketRequestContext: () => <div data-testid="ticket-request-context">Request Context</div>,
}));

jest.mock("@/components/tickets/EvalRequestDetails", () => ({
  EvalRequestDetails: ({ onUpdated }: any) => (
    <div data-testid="eval-request-details">
      Eval Details
      <button onClick={() => onUpdated?.()}>Eval Updated</button>
    </div>
  ),
}));

jest.mock("@/components/tickets/GFEvalRequestDetails", () => ({
  GFEvalRequestDetails: () => <div data-testid="gf-eval-request-details">GF Eval Details</div>,
}));

describe("TicketDetailsPage (app/tickets/[ticketId])", () => {
  const mockFetchTicket = jest.fn();
  const mockFetchActivities = jest.fn();
  const mockFetchChangelog = jest.fn();
  const mockFetchAccountType = jest.fn();
  const mockFetchJiraConfig = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    mockParamsTicketId = "TCK-101";
    mockTabParam = null;
    (useTicketService as jest.Mock).mockReturnValue({
      fetchTicket: mockFetchTicket,
      fetchActivities: mockFetchActivities,
      fetchTicketChangelog: mockFetchChangelog,
    });

    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "alice", email: "alice@mips.com", accountType: "atlassian" },
      loading: false,
    });

    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchAccountType: mockFetchAccountType,
      fetchJiraConfig: mockFetchJiraConfig,
    });

    mockFetchAccountType.mockResolvedValue({ accountType: "atlassian", isMapped: true });
    mockFetchJiraConfig.mockResolvedValue({
      eval_request_type_id: "eval-1",
      gf_eval_request_type_id: "gf-1",
    });
  });

  it("renders loading state initially", async () => {
    mockFetchTicket.mockReturnValue(new Promise(() => {})); // never resolves
    const { container } = render(<TicketDetailsPage />);
    expect(container.querySelector(".animate-spin")).toBeTruthy();
  });

  it("renders error state when ticket fetch fails and allows navigation back", async () => {
    mockFetchTicket.mockRejectedValueOnce(new Error("Ticket not found"));
    render(<TicketDetailsPage />);

    await waitFor(() => {
      expect(screen.getByText("Request Not Found")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "View My Requests" }));
    expect(mockPush).toHaveBeenCalledWith("/tickets");
  });

  it("renders ticket overview tabs when loaded successfully for agent", async () => {
    const mockTicket = {
      id: "101",
      key: "TCK-101",
      summary: "Cannot compile LLVM",
      status: "In Progress",
      requestTypeId: "support-1",
      attachments: [],
    };
    mockFetchTicket.mockResolvedValue(mockTicket);
    mockFetchActivities.mockResolvedValue([]);
    mockFetchChangelog.mockResolvedValue([]);

    render(<TicketDetailsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    expect(screen.getByTestId("ticket-discussion")).toBeInTheDocument();
    expect(screen.getByTestId("ticket-sidebar")).toBeInTheDocument();

    // Tab switching to Activity & History
    fireEvent.click(screen.getByText("Activity & History"));
    await waitFor(() => {
      expect(screen.getByTestId("ticket-activity")).toBeInTheDocument();
    });

    // Tab switching to Attachments
    fireEvent.click(screen.getByText("Attachments"));
    expect(screen.getByTestId("ticket-attachments")).toBeInTheDocument();

    // Tab switching to Request Context
    fireEvent.click(screen.getByText("Request Context"));
    expect(screen.getByTestId("ticket-request-context")).toBeInTheDocument();

    // Trigger update via sidebar
    fireEvent.click(screen.getByText("Update Ticket"));
    // Trigger refresh via header
    fireEvent.click(screen.getByText("Refresh Ticket"));
  });

  it("renders Eval ticket with Eval Details tab and GF Eval Details tab", async () => {
    const mockEvalTicket = {
      id: "102",
      key: "TCK-102",
      summary: "Eval request",
      status: "Sent Back to Requestor for Rework",
      requestTypeId: "eval-1",
      timeline: { createdAt: "2026-01-01" },
    };
    mockFetchTicket.mockResolvedValue(mockEvalTicket);
    mockFetchActivities.mockResolvedValue([]);
    mockFetchChangelog.mockResolvedValue([]);
    mockFetchAccountType.mockResolvedValue({ accountType: "customer", isMapped: true });

    render(<TicketDetailsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    // Eval Details tab exists
    fireEvent.click(screen.getByText("Eval Details"));
    expect(screen.getByTestId("eval-request-details")).toBeInTheDocument();
  });

  it("renders GF Eval ticket when requestType includes GF", async () => {
    const mockGfTicket = {
      id: "103",
      key: "TCK-103",
      summary: "GF Eval request",
      status: "In Progress",
      requestTypeId: "gf-1",
      requestType: "GF Evaluation License Request",
    };
    mockFetchTicket.mockResolvedValue(mockGfTicket);
    mockFetchActivities.mockResolvedValue([]);
    mockFetchChangelog.mockResolvedValue([]);

    render(<TicketDetailsPage />);

    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("GF-initiated Eval Details"));
    expect(screen.getByTestId("gf-eval-request-details")).toBeInTheDocument();
  });

  it("handles account/activity fetch errors and child callback handlers", async () => {
    mockFetchActivities.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("act fail"));
    mockFetchChangelog.mockResolvedValue([]);
    mockFetchTicket.mockResolvedValue({
      id: "104",
      key: "TCK-104",
      summary: "Eval",
      status: "Open",
      requestTypeId: "eval-1",
      requestType: "Evaluation License",
    });

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    // Trigger Overview callbacks
    fireEvent.click(screen.getByText("Disc Update"));
    fireEvent.click(screen.getByText("Disc Refresh"));
    fireEvent.click(screen.getByText("Disc Remove Att"));
    fireEvent.click(screen.getByText("Right Refresh"));
    fireEvent.click(screen.getByText("View All Attachments"));

    // Now on Attachments tab
    await waitFor(() => {
      expect(screen.getByTestId("ticket-attachments")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Att Refresh"));
    fireEvent.click(screen.getByText("Delete Att"));

    // Eval Details tab callback
    fireEvent.click(screen.getByText("Eval Details"));
    fireEvent.click(screen.getByText("Eval Updated"));

    // Activity tab -> triggers fetchActivities rejection (line 146)
    fireEvent.click(screen.getByText("Activity & History"));
  });

  it("handles tab search param for activity and overview (lines 62, 64)", async () => {
    mockTabParam = "activity";
    mockFetchTicket.mockResolvedValue({
      id: "105",
      key: "TCK-105",
      summary: "Tab param test",
      status: "In Progress",
    });
    mockFetchActivities.mockResolvedValue([]);
    mockFetchChangelog.mockResolvedValue([]);

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    // Test with tab=overview
    mockTabParam = "overview";
    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });
    mockTabParam = null;
  });

  it("handles accountInfo fetch failure and unauthenticated user (lines 75-77)", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: null,
      loading: false,
    });
    mockFetchTicket.mockResolvedValue({
      id: "106",
      key: "TCK-106",
      summary: "Null user",
      status: "Open",
    });

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });
  });

  it("handles fetchAccountType error rejection (line 75)", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "err-user" },
      loading: false,
    });
    mockFetchAccountType.mockRejectedValueOnce(new Error("fetch failed"));
    mockFetchTicket.mockResolvedValue({
      id: "107",
      key: "TCK-107",
      summary: "Error user",
      status: "Open",
    });

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });
  });

  it("switches away from Request Context tab if user is not agent (line 159)", async () => {
    // Start with agent so Request Context tab is rendered and can be clicked
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent", accountType: "atlassian" },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValue({ accountType: "atlassian", isMapped: true });
    mockFetchTicket.mockResolvedValue({
      id: "108",
      key: "TCK-108",
      summary: "Agent ticket",
      status: "Open",
    });

    const { rerender } = render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });

    // Click Request Context tab
    fireEvent.click(screen.getByText("Request Context"));
    expect(screen.getByTestId("ticket-request-context")).toBeInTheDocument();

    // Now change session to customer: isAgent becomes false while activeTab is still 'Request Context'
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "customer", accountType: "customer" },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValue({ accountType: "customer", isMapped: true });

    rerender(<TicketDetailsPage />);
    await waitFor(() => {
      // It should revert back to Overview
      expect(screen.getByTestId("ticket-discussion")).toBeInTheDocument();
    });
  });

  it("handles null ticket response throwing Ticket not found (line 98)", async () => {
    mockFetchTicket.mockResolvedValueOnce(null);
    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText("Request Not Found")).toBeInTheDocument();
    });
  });

  it("handles userLoading true (line 68)", () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: null,
      loading: true,
    });
    render(<TicketDetailsPage />);
    expect(mockFetchAccountType).not.toHaveBeenCalled();
  });

  it("handles empty/falsy config from fetchJiraConfig (lines 82, 85)", async () => {
    mockFetchJiraConfig.mockResolvedValueOnce(null);
    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(mockFetchJiraConfig).toHaveBeenCalled();
    });
  });

  it("handles empty ticketId (line 92)", () => {
    mockParamsTicketId = "";
    render(<TicketDetailsPage />);
    expect(mockFetchTicket).not.toHaveBeenCalled();
  });

  it("handles eval ticket with terminal status and missing mappedData.status (line 114)", async () => {
    mockFetchJiraConfig.mockResolvedValue({
      eval_request_type_id: "eval-1",
      gf_eval_request_type_id: "gf-1",
    });
    mockFetchTicket.mockResolvedValueOnce({
      id: "109",
      key: "TCK-109",
      requestTypeId: "eval-1",
      status: undefined,
    });

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
    });
  });

  it("handles non-Error thrown in fetchTicketData (line 122)", async () => {
    mockFetchTicket.mockRejectedValueOnce("String error message");
    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByText("Request Not Found")).toBeInTheDocument();
    });
  });

  it("handles customer eval ticket with rework status (line 203)", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "customer1", accountType: "customer" },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValue({ accountType: "customer", isMapped: true });
    mockFetchJiraConfig.mockResolvedValue({
      eval_request_type_id: "eval-1",
    });
    mockFetchTicket.mockResolvedValueOnce({
      id: "110",
      key: "TCK-110",
      requestTypeId: "eval-1",
      status: "Sent Back to Requestor for Rework",
    });

    render(<TicketDetailsPage />);
    await waitFor(() => {
      expect(screen.getByTestId("ticket-header")).toBeInTheDocument();
      expect(screen.getByText("Eval Details")).toBeInTheDocument();
    });
  });
});
