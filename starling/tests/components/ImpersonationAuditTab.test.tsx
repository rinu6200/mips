import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import ImpersonationAuditTab from "@/components/ImpersonationAuditTab";
import * as api from "@/lib/api";

jest.mock("@/lib/api", () => ({
  fetchImpersonationAuditLogs: jest.fn(),
  fetchImpersonationSessionTimeline: jest.fn(),
}));

describe("ImpersonationAuditTab", () => {
  const sampleEvents = [
    {
      eventId: "ev-1",
      sessionId: "sess-100",
      eventType: "SESSION_START",
      timestamp: "2026-02-01T10:00:00Z",
      caeEmail: "cae1@mips.com",
      caeName: "Alice CAE",
      customerEmail: "cust1@acme.com",
      customerName: "Bob Customer",
      metadata: { customerCompany: "Acme Corp" },
    },
    {
      eventId: "ev-2",
      sessionId: "sess-100",
      eventType: "PAGE_VIEW",
      timestamp: "2026-02-01T10:01:00Z",
      caeEmail: "cae1@mips.com",
      customerEmail: "cust1@acme.com",
      urlPath: "/tickets",
      metadata: { pageTitle: "Support Tickets" },
    },
    {
      eventId: "ev-3",
      sessionId: "sess-100",
      eventType: "WRITE_BLOCKED",
      timestamp: "2026-02-01T10:02:00Z",
      caeEmail: "cae1@mips.com",
      customerEmail: "cust1@acme.com",
      urlPath: "/api/jira/tickets/create",
      httpMethod: "POST",
    },
    {
      eventId: "ev-4",
      sessionId: "sess-100",
      eventType: "SESSION_END",
      timestamp: "2026-02-01T10:05:00Z",
      caeEmail: "cae1@mips.com",
      customerEmail: "cust1@acme.com",
    },
  ];

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("renders loading state and error state", async () => {
    (api.fetchImpersonationAuditLogs as jest.Mock).mockRejectedValueOnce(
      new Error("Network connection error")
    );

    render(<ImpersonationAuditTab />);

    await waitFor(() => {
      expect(screen.getByText("Network connection error")).toBeInTheDocument();
    });
  });

  it("renders empty state when no events exist", async () => {
    (api.fetchImpersonationAuditLogs as jest.Mock).mockResolvedValueOnce({
      items: [],
      isSuperAdmin: false,
      callerEmail: "cae1@mips.com",
    });

    render(<ImpersonationAuditTab />);

    await waitFor(() => {
      expect(screen.getByText("No impersonation sessions found")).toBeInTheDocument();
    });
  });

  it("renders grouped sessions list for CAE with lock indicator", async () => {
    (api.fetchImpersonationAuditLogs as jest.Mock).mockResolvedValueOnce({
      items: sampleEvents,
      isSuperAdmin: false,
      callerEmail: "cae1@mips.com",
    });

    render(<ImpersonationAuditTab />);

    await waitFor(() => {
      expect(screen.getByText("Impersonation Audit Trail")).toBeInTheDocument();
      expect(screen.getByText("Showing your own sessions")).toBeInTheDocument();
      expect(screen.getByText("Alice CAE")).toBeInTheDocument();
      expect(screen.getByText("Bob Customer")).toBeInTheDocument();
      expect(screen.getByText("Acme Corp")).toBeInTheDocument();
      expect(screen.getByText("1 Blocked")).toBeInTheDocument();
      expect(screen.getByText("1 page")).toBeInTheDocument();
      expect(screen.getByText("5m 0s")).toBeInTheDocument();
    });
  });

  it("allows super admin to combine only the two email search filters", async () => {
    (api.fetchImpersonationAuditLogs as jest.Mock).mockResolvedValueOnce({
      items: sampleEvents,
      isSuperAdmin: true,
      callerEmail: "admin@mips.com",
    });

    render(<ImpersonationAuditTab />);

    await waitFor(() => {
      expect(screen.queryByText("Showing your own sessions")).not.toBeInTheDocument();
      expect(screen.getByPlaceholderText(/search cae email/i)).not.toBeDisabled();
    });

    // Enter CAE filter and submit search
    const caeInput = screen.getByPlaceholderText(/search cae email/i);
    fireEvent.change(caeInput, { target: { value: " OTHER_CAE " } });
    fireEvent.change(screen.getByLabelText("Customer Email"), { target: { value: " @ACME.COM " } });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    const filterBtn = screen.getByRole("button", { name: "Filter" });
    (api.fetchImpersonationAuditLogs as jest.Mock).mockResolvedValueOnce({
      items: [],
      isSuperAdmin: true,
    });

    await act(async () => {
      fireEvent.click(filterBtn);
    });

    expect(api.fetchImpersonationAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        cae_email: "other_cae", customer_email: "@acme.com", partial_match: true,
      })
    );
  });

  it("loads cursor pages on demand and merges duplicate events into one session", async () => {
    const fetchLogs = jest.mocked(api.fetchImpersonationAuditLogs);
    fetchLogs
      .mockResolvedValueOnce({ items: sampleEvents.slice(0, 2), nextKey: "page-2", isSuperAdmin: true })
      .mockResolvedValueOnce({ items: sampleEvents.slice(1), nextKey: null, isSuperAdmin: true });

    render(<ImpersonationAuditTab />);
    const loadMore = await screen.findByRole("button", { name: "Load more" });
    expect(fetchLogs).toHaveBeenCalledTimes(1);

    fireEvent.click(loadMore);
    await screen.findByText("5m 0s");

    expect(fetchLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      next_key: "page-2", limit: 100, partial_match: true,
    }));
    expect(screen.getAllByRole("button", { name: "View Timeline" })).toHaveLength(1);
    expect(screen.getByText("1 page")).toBeInTheDocument();
    expect(screen.getByText("1 Blocked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("allows continuing a partial search after an empty filtered page", async () => {
    const fetchLogs = jest.mocked(api.fetchImpersonationAuditLogs);
    fetchLogs
      .mockResolvedValueOnce({ items: [], nextKey: "continue-search", isSuperAdmin: true })
      .mockResolvedValueOnce({ items: sampleEvents, nextKey: null, isSuperAdmin: true });

    render(<ImpersonationAuditTab />);
    const loadMore = await screen.findByRole("button", { name: "Load more" });
    expect(screen.getByText("No matching sessions in the records loaded so far")).toBeInTheDocument();
    expect(fetchLogs).toHaveBeenCalledTimes(1);

    fireEvent.click(loadMore);
    await screen.findByText("Alice CAE");
    expect(fetchLogs).toHaveBeenLastCalledWith(expect.objectContaining({ next_key: "continue-search" }));
  });

  it("keeps loaded sessions and retries the same cursor when loading more fails", async () => {
    const fetchLogs = jest.mocked(api.fetchImpersonationAuditLogs);
    fetchLogs
      .mockResolvedValueOnce({ items: sampleEvents.slice(0, 2), nextKey: "retry-page", isSuperAdmin: true })
      .mockRejectedValueOnce(new Error("Could not load more"))
      .mockResolvedValueOnce({ items: sampleEvents.slice(2), nextKey: null, isSuperAdmin: true });

    render(<ImpersonationAuditTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    await screen.findByRole("alert");
    expect(screen.getByText("Alice CAE")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry loading more" }));
    await screen.findByText("5m 0s");
    expect(fetchLogs.mock.calls[1][0]?.next_key).toBe("retry-page");
    expect(fetchLogs.mock.calls[2][0]?.next_key).toBe("retry-page");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not reuse the previous cursor or results when a new search fails", async () => {
    const fetchLogs = jest.mocked(api.fetchImpersonationAuditLogs);
    fetchLogs
      .mockResolvedValueOnce({ items: sampleEvents, nextKey: "previous-query", isSuperAdmin: true })
      .mockRejectedValueOnce(new Error("Search unavailable"));

    render(<ImpersonationAuditTab />);
    await screen.findByRole("button", { name: "Load more" });
    fireEvent.change(screen.getByLabelText("Customer Email"), { target: { value: "new-customer" } });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));

    await screen.findByText("Search unavailable");
    expect(screen.queryByText("Alice CAE")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    expect(fetchLogs.mock.calls[1][0]?.next_key).toBeUndefined();
  });

  it("resets pagination for a new search and ignores stale pages and unapplied input edits", async () => {
    const fetchLogs = jest.mocked(api.fetchImpersonationAuditLogs);
    let resolveOlderPage!: (value: unknown) => void;
    const olderPage = new Promise<unknown>((resolve) => { resolveOlderPage = resolve; });
    const freshStart = {
      ...sampleEvents[0], eventId: "fresh-start", sessionId: "fresh-session",
      caeName: "Fresh CAE", customerName: "Fresh Customer", customerEmail: "fresh@example.com",
    };
    fetchLogs
      .mockResolvedValueOnce({ items: sampleEvents.slice(0, 2), nextKey: "old-page", isSuperAdmin: true })
      .mockReturnValueOnce(olderPage)
      .mockResolvedValueOnce({ items: [freshStart], nextKey: "fresh-page", isSuperAdmin: true })
      .mockResolvedValueOnce({
        items: [{ ...sampleEvents[1], eventId: "fresh-view", sessionId: "fresh-session" }],
        nextKey: null, isSuperAdmin: true,
      });

    render(<ImpersonationAuditTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
    const customerInput = screen.getByLabelText("Customer Email");
    fireEvent.change(customerInput, { target: { value: " FRESH " } });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await screen.findByText("Fresh CAE");
    expect(fetchLogs.mock.calls[2][0]).toMatchObject({ customer_email: "fresh", next_key: undefined });

    fireEvent.change(customerInput, { target: { value: "unapplied-edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByText("1 page");
    expect(fetchLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      customer_email: "fresh", next_key: "fresh-page",
    }));

    await act(async () => {
      resolveOlderPage({ items: sampleEvents, nextKey: "stale-cursor", isSuperAdmin: true });
      await olderPage;
    });
    expect(screen.queryByText("Alice CAE")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "View Timeline" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("opens timeline drawer on 'View Timeline' and displays chronological events", async () => {
    (api.fetchImpersonationAuditLogs as jest.Mock).mockResolvedValueOnce({
      items: sampleEvents,
      isSuperAdmin: true,
    });

    (api.fetchImpersonationSessionTimeline as jest.Mock).mockResolvedValueOnce({
      sessionId: "sess-100",
      items: sampleEvents,
    });

    render(<ImpersonationAuditTab />);

    await waitFor(() => {
      expect(screen.getByText("View Timeline")).toBeInTheDocument();
    });

    const viewTimelineBtn = screen.getByText("View Timeline");
    await act(async () => {
      fireEvent.click(viewTimelineBtn);
    });

    expect(api.fetchImpersonationSessionTimeline).toHaveBeenCalledWith("sess-100");

    await waitFor(() => {
      expect(screen.getByText("Timeline Journey")).toBeInTheDocument();
      expect(screen.getByText("SESSION_START")).toBeInTheDocument();
      expect(screen.getByText("PAGE_VIEW")).toBeInTheDocument();
      expect(screen.getByText("WRITE_BLOCKED")).toBeInTheDocument();
      expect(screen.getByText("SESSION_END")).toBeInTheDocument();
    });

    // Close drawer
    const headingEl = screen.getByText("Timeline Journey");
    const closeBtn = headingEl.closest("div")?.parentElement?.querySelector("button");
    if (closeBtn) {
      await act(async () => {
        fireEvent.click(closeBtn);
      });
      expect(screen.queryByText("Timeline Journey")).not.toBeInTheDocument();
    }
  });
});
