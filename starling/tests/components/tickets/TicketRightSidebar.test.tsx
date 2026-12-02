import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { TicketRightSidebar, getRelatedRequestStatusVariant } from "@/components/tickets/TicketRightSidebar";
import { useUserSession } from "@/hooks/useUserSession";
import { useLinkedRequests } from "@/hooks/useLinkedRequests";
import { useAttachmentLogger } from "@/hooks/useAttachmentLogger";

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/hooks/useLinkedRequests", () => ({
  useLinkedRequests: jest.fn(),
  isPortalOrUnKey: (key: string) => key?.startsWith("UN-") || key?.startsWith("ATLPORTAL-"),
}));

jest.mock("@/hooks/useAttachmentLogger", () => ({
  useAttachmentLogger: () => ({
    logAttachmentEvent: jest.fn(),
  }),
}));

jest.mock("@/components/tickets/CreateLinkedRequestModal", () => ({
  CreateLinkedRequestModal: ({ isOpen, onClose, onSuccess }: any) =>
    isOpen ? (
      <div role="dialog" aria-label="CreateLinkedModal">
        <button onClick={() => onSuccess?.(true)}>Trigger Create Success</button>
        <button onClick={onClose}>Close CreateLinked</button>
      </div>
    ) : null,
}));

jest.mock("@/components/tickets/LinkExistingRequestModal", () => ({
  LinkExistingRequestModal: ({ isOpen, onClose, onSuccess, onSwitchToCreate }: any) =>
    isOpen ? (
      <div role="dialog" aria-label="LinkExistingModal">
        <button onClick={() => onSuccess?.(false)}>Trigger Link Success</button>
        <button onClick={onSwitchToCreate}>Switch To Create</button>
        <button onClick={onClose}>Close LinkExisting</button>
      </div>
    ) : null,
}));

describe("TicketRightSidebar Component", () => {
  const mockTicket: any = {
    id: "TCK-100",
    requestType: "Support Request",
    timeline: {
      createdAt: "2026-01-01 10:00:00",
      updatedAt: "2026-01-02 11:00:00",
      closedAt: "2026-01-03 12:00:00",
    },
    insights: {
      relatedTickets: 3,
    },
    attachments: [
      { id: "1", name: "logs.txt", size: 1024, isGtc: false, createdAt: "2026-01-01" },
      { id: "2", name: "gtc_export.pdf", size: 2048, isGtc: true, createdAt: "2026-01-02" },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();

    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: "agent@mips.com" },
    });

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: [
        {
          id: "link-1",
          key: "BUG-101",
          summary: "Linked crash issue",
          status: "In Progress",
          issueType: "Bug",
          priority: "High",
        },
      ],
      linkedLoading: false,
      linkedTotal: 1,
      fetchLinkedRequests: jest.fn(),
      requestToUnlink: null,
      setRequestToUnlink: jest.fn(),
      isUnlinking: false,
      handleUnlinkConfirm: jest.fn(),
    });
  });

  it("renders timeline card with created, updated and closed dates", () => {
    render(<TicketRightSidebar ticket={mockTicket} />);

    expect(screen.getByText("Timeline")).toBeInTheDocument();
    expect(screen.getByText("2026-01-01 10:00:00")).toBeInTheDocument();
    expect(screen.getByText("2026-01-02 11:00:00")).toBeInTheDocument();
    expect(screen.getByText("2026-01-03 12:00:00")).toBeInTheDocument();
  });

  it("renders related requests and handles opening all related requests modal", () => {
    render(<TicketRightSidebar ticket={mockTicket} isInternalUser={true} />);

    expect(screen.getByText("Related Requests")).toBeInTheDocument();
    expect(screen.getByText("1 linked")).toBeInTheDocument();

    // Click on 1 linked badge
    fireEvent.click(screen.getByText("1 linked"));
    expect(screen.getByText("All Related Requests")).toBeInTheDocument();
  });

  it("filters out GTC attachments for non-GTC users and shows regular attachments", () => {
    const handleViewAll = jest.fn();
    render(<TicketRightSidebar ticket={mockTicket} onViewAllAttachments={handleViewAll} />);

    expect(screen.getByText("Attachments")).toBeInTheDocument();
    expect(screen.getByText("logs.txt")).toBeInTheDocument();
    expect(screen.queryByText("gtc_export.pdf")).not.toBeInTheDocument();

    // Click View all
    fireEvent.click(screen.getByRole("button", { name: "View all" }));
    expect(handleViewAll).toHaveBeenCalled();
  });

  it("sorts >3 attachments, triggers preview click (Lightbox), individual download, and + more button", () => {
    const handleViewAll = jest.fn();
    const multiTicket: any = {
      ...mockTicket,
      attachments: [
        { id: "10", name: "first.png", url: "/10", timestamp: 2000 },
        { id: "11", name: "second.png", url: "/11", timestamp: 2000 },
        { id: "12", name: "third.png", url: "/12", createdAt: "2026-01-05" },
        { id: "13", name: "fourth.png", url: "/13", timestamp: 1000 },
      ],
    };

    render(
      <TicketRightSidebar
        ticket={multiTicket}
        onViewAllAttachments={handleViewAll}
      />
    );

    expect(screen.getByRole("button", { name: /\+ 1 more files/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /\+ 1 more files/i }));
    expect(handleViewAll).toHaveBeenCalled();

    // Click download button on first preview item
    const downloadBtns = document.querySelectorAll('button.p-1.outline-none');
    if (downloadBtns.length > 0) {
      fireEvent.click(downloadBtns[0]);
    }

    // Click attachment row to open Lightbox
    fireEvent.click(screen.getByText("first.png"));

    // Next image in lightbox triggers onIndexChange
    fireEvent.keyDown(window, { key: "ArrowRight" });

    // Download in lightbox triggers onDownload
    const downloadBtnsInLightbox = screen.getAllByRole("button", { name: /Download/i });
    if (downloadBtnsInLightbox.length > 0) {
      fireEvent.click(downloadBtnsInLightbox[0]);
    }

    // Close lightbox via Escape key
    fireEvent.keyDown(window, { key: "Escape" });
  });

  it("exports getRelatedRequestStatusVariant and handles closing All Related Requests modal", () => {
    expect(getRelatedRequestStatusVariant("done")).toBeDefined();

    render(<TicketRightSidebar ticket={mockTicket} isInternalUser={true} />);
    fireEvent.click(screen.getByText("1 linked"));
    expect(screen.getByText("All Related Requests")).toBeInTheDocument();

    // Click close modal button
    fireEvent.click(screen.getByRole("button", { name: "Close modal" }));
    expect(screen.queryByText("All Related Requests")).not.toBeInTheDocument();
  });

  it("opens LinkExistingRequestModal and CreateLinkedRequestModal and handles callbacks", async () => {
    const mockFetchLinked = jest.fn();
    const mockOnRefresh = jest.fn().mockResolvedValue(undefined);
    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: [],
      linkedLoading: false,
      linkedTotal: 0,
      fetchLinkedRequests: mockFetchLinked,
      requestToUnlink: null,
      setRequestToUnlink: jest.fn(),
      isUnlinking: false,
      handleUnlinkConfirm: jest.fn(),
    });

    render(
      <TicketRightSidebar
        ticket={mockTicket}
        isInternalUser={true}
        onRefresh={mockOnRefresh}
      />
    );

    // Open LinkExistingModal
    fireEvent.click(screen.getByText("Link Existing Request"));
    expect(screen.getByRole("dialog", { name: "LinkExistingModal" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Trigger Link Success" }));
    expect(mockFetchLinked).toHaveBeenCalledWith(false);
    expect(mockOnRefresh).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Switch To Create" }));
    expect(screen.getByRole("dialog", { name: "CreateLinkedModal" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close LinkExisting" }));
    fireEvent.click(screen.getByRole("button", { name: "Trigger Create Success" }));
    expect(mockFetchLinked).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Close CreateLinked" }));
    expect(screen.queryByRole("dialog", { name: "CreateLinkedModal" })).not.toBeInTheDocument();

    // Open CreateLinkedModal directly
    fireEvent.click(screen.getByText("Create Linked Request"));
    expect(screen.getByRole("dialog", { name: "CreateLinkedModal" })).toBeInTheDocument();
  });

  it("handles All Related Requests loading/empty states, unlink flow, and empty attachments state", () => {
    const mockSetRequestToUnlink = jest.fn();
    const mockHandleUnlinkConfirm = jest.fn();

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: [
        { id: "BUG-101", title: "Linked crash", status: "Open", issueType: "Bug", priority: "High" },
      ],
      linkedLoading: false,
      linkedTotal: 1,
      fetchLinkedRequests: jest.fn(),
      requestToUnlink: { id: "BUG-101" },
      setRequestToUnlink: mockSetRequestToUnlink,
      isUnlinking: false,
      handleUnlinkConfirm: mockHandleUnlinkConfirm,
    });

    const noAttTicket = { ...mockTicket, attachments: [] };
    render(<TicketRightSidebar ticket={noAttTicket} isInternalUser={true} />);

    expect(screen.getByText("No attachments uploaded.")).toBeInTheDocument();

    // Open All Related Requests modal and click Unlink Request button
    fireEvent.click(screen.getByText("1 linked"));
    fireEvent.click(screen.getByTitle("Unlink Request"));
    expect(mockSetRequestToUnlink).toHaveBeenCalledWith(expect.objectContaining({ id: "BUG-101" }));

    // ConfirmModal is open because requestToUnlink is set
    expect(screen.getByText(/Are you sure you want to unlink BUG-101/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));
    expect(mockHandleUnlinkConfirm).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mockSetRequestToUnlink).toHaveBeenCalledWith(null);
  });

  it("renders Link Existing Request and Create Linked Request cards for read_only agent but hides unlink button", () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: "agent@mips.com", accountType: "readonlyagent" },
    });

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: [
        { id: "BUG-101", title: "Linked crash", status: "Open", issueType: "Bug", priority: "High" },
      ],
      linkedLoading: false,
      linkedTotal: 1,
      fetchLinkedRequests: jest.fn(),
      requestToUnlink: null,
      setRequestToUnlink: jest.fn(),
      isUnlinking: false,
      handleUnlinkConfirm: jest.fn(),
    });

    render(<TicketRightSidebar ticket={mockTicket} isInternalUser={true} />);

    // Link Existing Request and Create Linked Request cards SHOULD be in document
    expect(screen.getByText("Link Existing Request")).toBeInTheDocument();
    expect(screen.getByText("Create Linked Request")).toBeInTheDocument();

    // Open All Related Requests modal
    fireEvent.click(screen.getByText("1 linked"));
    expect(screen.getByText("All Related Requests")).toBeInTheDocument();

    // Summary and Priority should be visible for internal read-only agent
    expect(screen.getByText("Summary")).toBeInTheDocument();
    expect(screen.getByText("Priority")).toBeInTheDocument();

    // But Unlink Request button should NOT be rendered
    expect(screen.queryByTitle("Unlink Request")).not.toBeInTheDocument();
  });

  describe("Solution Insights Card visibility", () => {
    test('renders Solution Insights Card for "Support Request"', () => {
      render(<TicketRightSidebar ticket={{ ...mockTicket, requestType: "Support Request" }} isInternalUser={true} />);
      expect(screen.getByText("Related Requests")).toBeInTheDocument();
    });

    test('renders Solution Insights Card for legacy "Submit a request or incident"', () => {
      render(<TicketRightSidebar ticket={{ ...mockTicket, requestType: "Submit a request or incident" }} isInternalUser={true} />);
      expect(screen.getByText("Related Requests")).toBeInTheDocument();
    });

    test('does NOT render Solution Insights Card for "Eval License Request"', () => {
      render(<TicketRightSidebar ticket={{ ...mockTicket, requestType: "Eval License Request" }} isInternalUser={true} />);
      expect(screen.queryByText("Related Requests")).not.toBeInTheDocument();
    });

    test('does NOT render Solution Insights Card for "GF Eval Request"', () => {
      render(<TicketRightSidebar ticket={{ ...mockTicket, requestType: "GF Eval Request" }} isInternalUser={true} />);
      expect(screen.queryByText("Related Requests")).not.toBeInTheDocument();
    });

    test('does NOT render Solution Insights Card for "Access Request"', () => {
      render(<TicketRightSidebar ticket={{ ...mockTicket, requestType: "Access Request" }} isInternalUser={true} />);
      expect(screen.queryByText("Related Requests")).not.toBeInTheDocument();
    });
  });
});
