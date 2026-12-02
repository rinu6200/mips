import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { LinkedRequestsView } from "@/components/tickets/LinkedRequestsView";
import { useUserSession } from "@/hooks/useUserSession";
import { useLinkedRequests } from "@/hooks/useLinkedRequests";
import { http } from "@/lib/http";

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => ({
    get: (param: string) => (param === "fromTab" ? "My Requests" : null),
  }),
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/hooks/useLinkedRequests", () => {
  const actual = jest.requireActual("@/hooks/useLinkedRequests");
  return {
    ...actual,
    useLinkedRequests: jest.fn(),
  };
});

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

describe("LinkedRequestsView Component", () => {
  const mockRequests: any[] = [
    {
      id: "LR-101",
      key: "LR-101",
      jiraId: "LR-101",
      title: "LLVM build broken",
      summary: "LLVM build broken",
      supportRequestId: "TCK-500",
      supportRequestNumber: "500",
      issueType: "Bug",
      status: "In Progress",
      priority: "High",
      siteId: "SITE-001",
      organization: "MIPS Tech",
      occurredAt: "Regression Testing",
      created: "2026-01-10T10:00:00Z",
      dateCreated: "2026-01-10T10:00:00Z",
    },
    {
      id: "LR-102",
      key: "LR-102",
      jiraId: "LR-102",
      title: "Documentation update",
      summary: "Documentation update",
      supportRequestId: "TCK-501",
      supportRequestNumber: "501",
      issueType: "Task",
      status: "Closed",
      priority: "Low",
      siteId: "SITE-002",
      organization: "Acme",
      occurredAt: "Production",
      created: "2026-01-11T10:00:00Z",
      dateCreated: "Jan 11, 2026",
    },
    {
      id: "LR-103",
      key: "LR-103",
      jiraId: "LR-103",
      title: "Critical blocker issue",
      summary: "Critical blocker issue",
      supportRequestId: "TCK-502",
      supportRequestNumber: "502",
      issueType: "Incident",
      status: "Open",
      priority: "Critical",
      siteId: "SITE-001, SITE-003",
      organization: "Beta Corp",
      dateCreated: "not-a-valid-date",
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();

    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "agent1", accountType: "atlassian" },
      loading: false,
    });

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: mockRequests,
      linkedLoading: false,
      fetchLinkedRequests: jest.fn(),
    });
  });

  it("renders page header and data table with linked requests", () => {
    render(<LinkedRequestsView />);

    expect(screen.getByRole("heading", { name: "Linked Jira Requests" })).toBeInTheDocument();
    expect(screen.getByText("LR-101")).toBeInTheDocument();
    expect(screen.getByText("LLVM build broken")).toBeInTheDocument();
    expect(screen.getByText("LR-102")).toBeInTheDocument();
    expect(screen.getByText("Documentation update")).toBeInTheDocument();
  });

  it("navigates back to tickets when clicking back button", () => {
    render(<LinkedRequestsView />);

    const backBtn = screen.getByRole("button", { name: "Back to Requests" });
    fireEvent.click(backBtn);
    expect(mockPush).toHaveBeenCalledWith("/tickets?tab=My%20Requests");
  });

  it("filters table when search input changes", () => {
    render(<LinkedRequestsView />);

    const searchInput = screen.getByPlaceholderText("Search requests");
    fireEvent.change(searchInput, { target: { value: "LLVM" } });

    expect(screen.getByText("LR-101")).toBeInTheDocument();
    expect(screen.queryByText("LR-102")).not.toBeInTheDocument();
  });

  it("redirects customer if customer has no site IDs or site-ids fetch fails", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "customer1", accountType: "customer" },
      loading: false,
    });

    (http.get as jest.Mock).mockResolvedValueOnce({
      json: async () => ({ success: true, site_ids: [] }),
    });

    const { rerender } = render(<LinkedRequestsView />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/tickets");
    });

    mockReplace.mockClear();
    (http.get as jest.Mock).mockRejectedValueOnce(new Error("Network error"));
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "customer2", accountType: "customer" },
      loading: false,
    });
    rerender(<LinkedRequestsView />);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/tickets");
    });
  });

  it("filters by Site ID, Issue Type, Status, Priority, Organization and clears filters", () => {
    render(<LinkedRequestsView />);

    // Open Site ID filter and choose SITE-002
    fireEvent.click(screen.getByText("All Site IDs"));
    const siteOptions = screen.getAllByText("SITE-002");
    fireEvent.click(siteOptions[siteOptions.length - 1]);
    expect(screen.getByText("LR-102")).toBeInTheDocument();
    expect(screen.queryByText("LR-101")).not.toBeInTheDocument();

    // Clear filters via Clear filters button
    fireEvent.click(screen.getByRole("button", { name: /Clear filters/i }));
    expect(screen.getByText("LR-101")).toBeInTheDocument();

    // Filter by Issue Type (Bug)
    fireEvent.click(screen.getByText("All Issue Types"));
    const bugOpts = screen.getAllByText("Bug");
    fireEvent.click(bugOpts[bugOpts.length - 1]);
    expect(screen.getByText("LR-101")).toBeInTheDocument();
    expect(screen.queryByText("LR-102")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Clear filters/i }));

    // Filter by Status (Open)
    fireEvent.click(screen.getByText("All Status"));
    const openOpts = screen.getAllByText("Open");
    fireEvent.click(openOpts[openOpts.length - 1]);
    expect(screen.getByText("LR-103")).toBeInTheDocument();
    expect(screen.queryByText("LR-101")).not.toBeInTheDocument();

    // Also filter by Priority (High) so combination produces empty state
    fireEvent.click(screen.getByText("All Priority"));
    const highOpts = screen.getAllByText("High");
    fireEvent.click(highOpts[highOpts.length - 1]);
    expect(screen.getByText("No Matching Requests")).toBeInTheDocument();

    // Clear from Empty state button
    fireEvent.click(screen.getByRole("button", { name: /Clear all filters/i }));
    expect(screen.getByText("LR-101")).toBeInTheDocument();

    // Filter by Organization (Beta Corp)
    fireEvent.click(screen.getByText("All Organizations"));
    const orgOpts = screen.getAllByText("Beta Corp");
    fireEvent.click(orgOpts[orgOpts.length - 1]);
    expect(screen.getByText("LR-103")).toBeInTheDocument();
    expect(screen.queryByText("LR-101")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Clear filters/i }));

    // Filter by Occurred At (Regression Testing)
    fireEvent.click(screen.getByText("All Occurred At"));
    const occurredOpts = screen.getAllByText("Regression Testing");
    fireEvent.click(occurredOpts[occurredOpts.length - 1]);
    expect(screen.getByText("LR-101")).toBeInTheDocument();
    expect(screen.queryByText("LR-102")).not.toBeInTheDocument();
  });

  it("sorts columns ascending and descending and triggers Refresh", () => {
    const mockFetchLinkedRequests = jest.fn();
    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: mockRequests,
      linkedLoading: false,
      fetchLinkedRequests: mockFetchLinkedRequests,
    });

    render(<LinkedRequestsView />);

    // Sort by PRIORITY (asc then desc)
    const priorityHeader = screen.getByText("PRIORITY");
    fireEvent.click(priorityHeader);
    fireEvent.click(priorityHeader);

    // Sort by CREATED AT (asc then desc)
    const createdHeader = screen.getByText("CREATED AT");
    fireEvent.click(createdHeader);
    fireEvent.click(createdHeader);

    // Sort by ORGANIZATION
    const orgHeader = screen.getByText("ORGANIZATION");
    fireEvent.click(orgHeader);
    fireEvent.click(orgHeader);

    // Sort by OCCURRED AT
    const occurredHeader = screen.getByText("OCCURRED AT");
    fireEvent.click(occurredHeader);
    fireEvent.click(occurredHeader);

    // Refresh button calls fetchLinkedRequests(true)
    fireEvent.click(screen.getByRole("button", { name: /Refresh/i }));
    expect(mockFetchLinkedRequests).toHaveBeenCalledWith(true);
  });

  it("supports infinite scroll loading more items via IntersectionObserver", () => {
    const observeMock = jest.fn();
    const disconnectMock = jest.fn();
    const observerCallbacks: any[] = [];

    (global as any).IntersectionObserver = jest.fn((cb: any) => {
      observerCallbacks.push(cb);
      return { observe: observeMock, disconnect: disconnectMock, unobserve: jest.fn() };
    });

    const manyRequests = Array.from({ length: 25 }, (_, i) => ({
      id: `LR-${200 + i}`,
      jiraId: `LR-${200 + i}`,
      title: `Linked Request ${i}`,
      supportRequestId: `TCK-${600 + i}`,
      supportRequestNumber: `${600 + i}`,
      issueType: "Bug",
      status: "Open",
      priority: "Medium",
      siteId: "SITE-001",
      organization: "Acme",
      dateCreated: "2026-02-01T00:00:00Z",
    }));

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: manyRequests,
      linkedLoading: false,
      fetchLinkedRequests: jest.fn(),
    });

    render(<LinkedRequestsView />);

    // Initially 20 items shown
    expect(screen.queryByText("All 25 requests loaded")).not.toBeInTheDocument();
    expect(observerCallbacks.length).toBeGreaterThan(0);

    // Trigger intersection -> loads remaining 5
    act(() => {
      observerCallbacks.forEach((cb) => cb([{ isIntersecting: true }]));
    });

    expect(screen.getByText(/All 25 requests loaded/i)).toBeInTheDocument();
  });

  it("renders non-clickable span for customers even when key is a portal or UN key", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "customer1", accountType: "customer" },
      loading: false,
    });

    (http.get as jest.Mock).mockResolvedValueOnce({
      json: async () => ({ success: true, site_ids: ["SITE-001"] }),
    });

    const portalKeyRequests = [
      {
        id: "LR-999",
        jiraId: "UN-100",
        supportRequestId: "TCK-999",
        supportRequestNumber: "999",
        title: "Portal ticket",
        issueType: "Support Request",
        status: "Open",
        priority: "High",
        siteId: "SITE-001",
        organization: "Acme",
        dateCreated: "2026-01-10T10:00:00Z",
      },
    ];

    (useLinkedRequests as jest.Mock).mockReturnValue({
      linkedRequests: portalKeyRequests,
      linkedLoading: false,
      fetchLinkedRequests: jest.fn(),
    });

    render(<LinkedRequestsView />);

    await waitFor(() => {
      expect(screen.getByText("UN-100")).toBeInTheDocument();
    });

    const unElement = screen.getByText("UN-100");
    expect(unElement.tagName).toBe("SPAN");
    expect(unElement.closest("a")).toBeNull();
    expect(screen.queryByText("OCCURRED AT")).not.toBeInTheDocument();
    expect(screen.queryByText("All Occurred At")).not.toBeInTheDocument();
  });
});
