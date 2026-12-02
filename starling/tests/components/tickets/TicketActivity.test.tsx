import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { TicketActivity, ActivitySummary } from "@/components/tickets/TicketActivity";
import { useUserSession } from "@/hooks/useUserSession";

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

describe("TicketActivity Component", () => {
  const originalEnv = process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;

  const mockActivities: any[] = [
    {
      id: "act-1",
      username: "alice",
      action: "Created Request",
      timestamp: "2026-01-01 10:00:00",
      metadata: [{ summary: "Request initial creation" }],
    },
    {
      id: "act-2",
      username: "bob",
      action: "Status Changed",
      timestamp: "2026-01-01 11:00:00",
      metadata: [{ summary: "Status changed to In Progress" }],
    },
    {
      id: "act-3",
      username: "compliance_officer",
      action: "GTC_APPROVAL",
      timestamp: "2026-01-01 12:00:00",
      metadata: [{ summary: "Trade compliance check completed", is_gtc: true }],
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = "tradecompliance@mips.com";
    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: "regular_user@mips.com" },
    });
  });

  afterAll(() => {
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = originalEnv;
  });

  it("renders loading spin when isLoading is true", () => {
    const { container } = render(<TicketActivity isLoading={true} activities={[]} />);
    expect(container.querySelector(".animate-spin")).toBeTruthy();
  });

  it("renders empty state when activities list is empty", () => {
    render(<TicketActivity isLoading={false} activities={[]} />);
    expect(screen.getByText("No activity recorded for this ticket.")).toBeInTheDocument();
  });

  it("renders non-GTC activities for regular users and hides GTC activities", () => {
    render(<TicketActivity isLoading={false} activities={mockActivities} />);

    expect(screen.getByText("Activity")).toBeInTheDocument();
    expect(screen.getByText("Request initial creation")).toBeInTheDocument();
    expect(screen.getByText("Status changed to In Progress")).toBeInTheDocument();
    expect(screen.queryByText("Trade compliance check completed")).not.toBeInTheDocument();
  });

  it("renders GTC activities when user is trade compliance user", () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: "tradecompliance@mips.com" },
    });

    render(<TicketActivity isLoading={false} activities={mockActivities} />);
    expect(screen.getByText("Trade compliance check completed")).toBeInTheDocument();
  });

  it("triggers CSV export when clicking Export Activity Log", () => {
    const originalCreate = window.URL.createObjectURL;
    window.URL.createObjectURL = jest.fn(() => "blob:mock-url");

    render(<TicketActivity isLoading={false} activities={mockActivities} />);

    const exportBtn = screen.getByRole("button", { name: /Export Activity Log/i });
    fireEvent.click(exportBtn);

    expect(window.URL.createObjectURL).toHaveBeenCalled();
    window.URL.createObjectURL = originalCreate;
  });

  it("filters by activity type, user, sort order, and ticket GTC attachment names", () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: "tradecompliance@mips.com" },
    });

    const extraActivities = [
      ...mockActivities,
      {
        id: "act-4",
        username: "verylongusername_exceeds15",
        action: "Added Internal Note",
        timestamp: "2026-01-01 13:00:00",
        metadata: { summary: "Uploaded note", filename: "secret-gtc.pdf" },
      },
      {
        id: "act-5",
        username: "user2",
        action: "Added Internal Note",
        timestamp: "2026-01-01 14:00:00",
        metadata: { summary: "File custom_confidential_attachment.pdf was processed" },
      },
    ];

    render(
      <TicketActivity
        isLoading={false}
        activities={extraActivities}
        ticket={{
          id: "T-1",
          attachments: [
            { isGtc: true, name: "secret-gtc.pdf" },
            { isGtc: true, name: "custom_confidential_attachment.pdf" },
          ],
        } as any}
      />
    );

    // Filter by Activity Type
    fireEvent.click(screen.getByRole("button", { name: /All Activity/i }));
    fireEvent.click(screen.getByText("Notes & Responses"));
    fireEvent.click(screen.getByRole("button", { name: /Notes & Responses/i }));
    fireEvent.click(screen.getByText("System Actions"));
    fireEvent.click(screen.getByRole("button", { name: /System Actions/i }));
    fireEvent.click(screen.getByText("GTC Activity"));
    fireEvent.click(screen.getByRole("button", { name: /GTC Activity/i }));
    fireEvent.click(screen.getByText("All Activity"));

    // Filter by User (including >15 chars truncation)
    fireEvent.click(screen.getByRole("button", { name: /All Users/i }));
    fireEvent.click(screen.getByText("verylongusername_exceeds15"));
    fireEvent.click(screen.getByRole("button", { name: /verylongusernam/i }));
    fireEvent.click(screen.getByText("All Users"));

    // Sort Order
    fireEvent.click(screen.getByRole("button", { name: /Oldest First/i }));
    fireEvent.click(screen.getByText("Newest First"));
    fireEvent.click(screen.getByRole("button", { name: /Newest First/i }));
    fireEvent.click(screen.getByText("Oldest First"));
  });

  it("renders ActivitySummary and toggles expand/collapse for long summary", () => {
    const longSummary = "A".repeat(350);
    render(
      <ActivitySummary
        username="alice"
        user={{ name: "alice" } as any}
        summary={longSummary}
        maxLength={320}
      />
    );

    expect(screen.getByText(/Show more/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Show more/i));
    expect(screen.getByText(/Show less/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Show less/i));
    expect(screen.getByText(/Show more/i)).toBeInTheDocument();
  });
});
