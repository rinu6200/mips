import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WhatsNewCard, formatRelativeTime, isSafeInternalUrl } from "@/components/dashboard/WhatsNewCard";
import { http } from "@/lib/http";
import type { NotificationFeedPage, PortalNotification } from "@/types/notifications";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/lib/http", () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));

const mockGet = http.get as jest.Mock;
const mockPost = http.post as jest.Mock;

const jsonResponse = (body: unknown, ok = true) =>
  Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) } as Response);

const item = (overrides: Partial<PortalNotification> = {}): PortalNotification => ({
  id: "N#2026-12-05T10:00:00+00:00#a1",
  source: "tickets",
  category: "request_approved",
  title: "Evaluation request UN-7 was approved",
  message: "Status: Approved",
  url: "/tickets/UN-7",
  createdAt: new Date().toISOString(),
  read: false,
  isNew: true,
  ...overrides,
});

const page = (overrides: Partial<NotificationFeedPage> = {}): NotificationFeedPage => ({
  items: [item()],
  nextCursor: null,
  unreadCount: 1,
  previousVisitAt: "2026-12-01T09:00:00+00:00",
  available: true,
  ...overrides,
});

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WhatsNewCard />
    </QueryClientProvider>,
  );
}

describe("WhatsNewCard", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPost.mockImplementation((url: string) =>
      url.endsWith("/visit")
        ? jsonResponse({ previousVisitAt: "2026-12-01T09:00:00+00:00" })
        : jsonResponse({ updated: 1 }),
    );
  });

  it("shows a skeleton, then updates with unread state, new badge and context", async () => {
    mockGet.mockReturnValue(jsonResponse(page()));
    renderCard();

    expect(screen.getByTestId("whats-new-skeleton")).toBeInTheDocument();
    expect(await screen.findByText("Evaluation request UN-7 was approved")).toBeInTheDocument();
    expect(screen.getByText("1 unread")).toBeInTheDocument();
    expect(screen.getByText("New")).toBeInTheDocument();
    expect(screen.getByTestId("unread-indicator")).toBeInTheDocument();
    expect(screen.getByText(/Changes since your last visit on Dec 1/)).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledWith("/api/notifications/visit");
  });

  it("loads the feed only after the visit is recorded", async () => {
    let finishVisit: (value: Response) => void = () => {};
    mockPost.mockImplementation((url: string) =>
      url.endsWith("/visit")
        ? new Promise<Response>((resolve) => { finishVisit = resolve; })
        : jsonResponse({ updated: 1 }),
    );
    mockGet.mockReturnValue(jsonResponse(page()));
    renderCard();

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith("/api/notifications/visit"));
    expect(mockGet).not.toHaveBeenCalled();
    expect(screen.getByTestId("whats-new-skeleton")).toBeInTheDocument();

    finishVisit({ ok: true, status: 200, json: () => Promise.resolve({ previousVisitAt: null }) } as Response);
    expect(await screen.findByText("Evaluation request UN-7 was approved")).toBeInTheDocument();
  });

  it("marks an update read and navigates to its destination", async () => {
    mockGet.mockReturnValue(jsonResponse(page()));
    renderCard();

    const row = await screen.findByRole("button", { name: /Unread: Evaluation request UN-7/ });
    mockGet.mockReturnValue(jsonResponse(page({ items: [item({ read: true })], unreadCount: 0 })));
    fireEvent.click(row);

    expect(mockPush).toHaveBeenCalledWith("/tickets/UN-7");
    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/api/notifications/read", { ids: ["N#2026-12-05T10:00:00+00:00#a1"] }),
    );
    await waitFor(() => expect(screen.queryByTestId("unread-indicator")).not.toBeInTheDocument());
  });

  it("never navigates to an unsafe destination", async () => {
    mockGet.mockReturnValue(jsonResponse(page({ items: [item({ url: "//evil.example.com" })] })));
    renderCard();

    fireEvent.click(await screen.findByRole("button", { name: /Evaluation request UN-7/ }));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("marks everything read", async () => {
    mockGet.mockReturnValue(jsonResponse(page({ items: [item(), item({ id: "N#2", title: "UN-8 moved to Done" })], unreadCount: 2 })));
    renderCard();

    const markAll = await screen.findByRole("button", { name: "Mark all as read" });
    mockGet.mockReturnValue(jsonResponse(page({ items: [item({ read: true })], unreadCount: 0 })));
    fireEvent.click(markAll);

    await waitFor(() => expect(mockPost).toHaveBeenCalledWith("/api/notifications/read-all"));
    await waitFor(() => expect(screen.queryByText("2 unread")).not.toBeInTheDocument());
  });

  it("filters by source", async () => {
    mockGet.mockReturnValue(jsonResponse(page()));
    renderCard();
    await screen.findByText("Evaluation request UN-7 was approved");
    expect(screen.queryByRole("button", { name: "Downloads" })).not.toBeInTheDocument();

    mockGet.mockReturnValue(jsonResponse(page({ items: [item({ id: "N#r", title: "UN-8 moved to Done" })] })));
    fireEvent.click(screen.getByRole("button", { name: "Requests" }));

    expect(await screen.findByText("UN-8 moved to Done")).toBeInTheDocument();
    expect(mockGet).toHaveBeenLastCalledWith(expect.stringContaining("source=tickets"), expect.anything());
    expect(within(screen.getByRole("list", { name: "Latest updates" })).getByText(/Requests/)).toBeInTheDocument();
  });

  it("loads older updates", async () => {
    mockGet
      .mockReturnValueOnce(jsonResponse(page({ nextCursor: "abc" })))
      .mockReturnValueOnce(jsonResponse(page({ items: [item({ id: "N#old", title: "UN-1 moved to Done", read: true, isNew: false })] })));
    renderCard();

    fireEvent.click(await screen.findByRole("button", { name: "Show older updates" }));

    expect(await screen.findByText("UN-1 moved to Done")).toBeInTheDocument();
    expect(mockGet).toHaveBeenLastCalledWith(expect.stringContaining("cursor=abc"), expect.anything());
  });

  it("shows the empty state", async () => {
    mockGet.mockReturnValue(jsonResponse(page({ items: [], unreadCount: 0 })));
    renderCard();

    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).not.toBeInTheDocument();
  });

  it("explains when updates are not available in this environment", async () => {
    mockGet.mockReturnValue(jsonResponse(page({ items: [], unreadCount: 0, available: false })));
    renderCard();

    expect(await screen.findByText(/Updates are not available yet/)).toBeInTheDocument();
  });

  it("shows an error with retry", async () => {
    mockGet.mockReturnValueOnce(jsonResponse({ detail: "boom" }, false));
    renderCard();

    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't load your updates.");

    mockGet.mockReturnValue(jsonResponse(page()));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Evaluation request UN-7 was approved")).toBeInTheDocument();
  });
});

describe("WhatsNewCard helpers", () => {
  it("formats relative times", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    expect(formatRelativeTime("2026-12-18T11:59:40Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-12-18T11:15:00Z", now)).toBe("45m ago");
    expect(formatRelativeTime("2026-12-18T07:00:00Z", now)).toBe("5h ago");
    expect(formatRelativeTime("2026-12-17T07:00:00Z", now)).toBe("Yesterday");
    expect(formatRelativeTime("2025-12-01T07:00:00Z", now)).toBe("Dec 1, 2025");
    expect(formatRelativeTime("not-a-date", now)).toBe("");
  });

  it("only accepts app-relative urls", () => {
    expect(isSafeInternalUrl("/tickets/UN-1")).toBe(true);
    expect(isSafeInternalUrl("//evil.example.com")).toBe(false);
    expect(isSafeInternalUrl("https://evil.example.com")).toBe(false);
    expect(isSafeInternalUrl("/\\evil.example.com")).toBe(false);
    expect(isSafeInternalUrl(null)).toBe(false);
  });
});
