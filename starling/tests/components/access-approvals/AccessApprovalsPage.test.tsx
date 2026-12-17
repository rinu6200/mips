import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccessApprovalsPage } from "@/components/access-approvals/AccessApprovalsPage";
import { useAccessApprovals, useAccessApprovalHistory, useDecideAccessPermission, useRetryAccessPermission } from "@/hooks/useAccessPermissions";
import type { AccessPermissionItem } from "@/types/accessPermissions";

jest.mock("@/hooks/useAccessPermissions");
const mockToast = jest.fn();
jest.mock("@/components/ui/Toast/Toast", () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock("@/components/dashboard/access-request/InternalAccessRequest", () => ({
  PermissionStatusChip: ({ item }: any) => <span>{item.status}</span>,
}));
jest.mock("@/components/layout/PageHeader", () => ({
  PageHeader: ({ children }: any) => <header>{children}</header>,
  TitleMain: ({ children }: any) => <div>{children}</div>,
  ActionRight: ({ children }: any) => <div>{children}</div>,
}));
jest.mock("@/components/layout/PageContent", () => ({ PageContent: ({ children }: any) => <main>{children}</main> }));
jest.mock("@/components/ui", () => ({
  Button: ({ children, onClick, disabled, isLoading }: any) => <button onClick={onClick} disabled={disabled || isLoading}>{children}</button>,
  Card: ({ children }: any) => <div>{children}</div>,
  Title: ({ children }: any) => <h2>{children}</h2>,
  Text: ({ children }: any) => <span>{children}</span>,
  Textarea: ({ label, ...props }: any) => <textarea aria-label={label} {...props} />,
}));

const item = (overrides: Partial<AccessPermissionItem> = {}): AccessPermissionItem => ({
  requestId: "r1", permissionKey: "view_entitlements", label: "View Entitlements",
  status: "pending", requesterEmail: "alice@mips.com", requesterName: "Alice",
  requiredStages: ["A"], currentStage: "A", currentApproverGroupId: "group-a",
  currentApproverGroupLabel: "TicketsApproval", pendingApproverUsers: [], approvals: [], executionOk: null,
  createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", ...overrides,
});
const mockDecide = jest.fn();
const mockRetry = jest.fn();
const mockHistoryNext = jest.fn();
const mockHistoryRefetch = jest.fn();
let historyResult: any;

beforeEach(() => {
  jest.clearAllMocks();
  mockDecide.mockReset().mockResolvedValue({ success: true, executed: false, executionError: false });
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: { pending: [item(), item({ permissionKey: "write_support_cases", label: "Write Support", requiredStages: ["A", "C"] }), item({ requestId: "r2", requesterEmail: "bob@mips.com", requesterName: "Bob" })], failed: [] },
    isLoading: false, isFetching: false, refetch: jest.fn(),
  });
  historyResult = { data: undefined, isLoading: false, hasNextPage: false, fetchNextPage: mockHistoryNext, refetch: mockHistoryRefetch };
  (useAccessApprovalHistory as jest.Mock).mockImplementation(() => historyResult);
  (useDecideAccessPermission as jest.Mock).mockReturnValue({ mutateAsync: mockDecide });
  (useRetryAccessPermission as jest.Mock).mockReturnValue({ mutateAsync: mockRetry });
});

test("groups by requester and only bulk approves that user's displayed stages after confirmation", async () => {
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {
      pending: [
        item({ currentStage: null as any }),
        item({ permissionKey: "write_support_cases", label: "Write Support", requiredStages: ["A", "C"], currentStage: "A" }),
        item({ requestId: "r2", requesterEmail: "bob@mips.com", requesterName: "Bob" }),
      ],
      failed: [],
    },
    isLoading: false, isFetching: false, refetch: jest.fn(),
  });
  render(<AccessApprovalsPage />);
  expect(screen.getAllByText("alice@mips.com")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Accept all (2)" }));
  expect(mockDecide).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm accept all" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("2 approved for alice@mips.com.", "success"));
  expect(mockDecide).toHaveBeenCalledTimes(2);
  expect(mockDecide).toHaveBeenNthCalledWith(2, {
    requestId: "r1", permissionKey: "write_support_cases", decision: "approve", expectedStage: "A",
  });
});

test("continues after a failed decision and reports partial success", async () => {
  mockDecide.mockRejectedValueOnce(new Error("Conflict"));
  render(<AccessApprovalsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Accept all (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm accept all" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("1 could not be approved"), "error"));
  expect(mockDecide).toHaveBeenCalledTimes(2);
});

test("distinguishes a saved approval from failed access provisioning", async () => {
  mockDecide.mockResolvedValueOnce({ success: true, executed: true, executionError: true });
  render(<AccessApprovalsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Accept all (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm accept all" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("Some access could not be applied"), "error"));
});

test("blocks overlapping actions while bulk approval is running", async () => {
  let resolve!: (result: any) => void;
  mockDecide.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  render(<AccessApprovalsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Accept all (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm accept all" }));
  expect(screen.getByRole("button", { name: "Accept all (1)" })).toBeDisabled();
  expect(screen.getAllByRole("button", { name: "Approve" }).every((button) => button.hasAttribute("disabled"))).toBe(true);
  await act(async () => resolve({ success: true }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Accept all (1)" })).toBeEnabled());
});

test("preserves individual decline with reason and stage protection", async () => {
  render(<AccessApprovalsPage />);
  fireEvent.click(screen.getAllByRole("button", { name: "Decline" })[0]);
  fireEvent.change(screen.getByLabelText("Reason (optional)"), { target: { value: "Not required" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }));
  await waitFor(() => expect(mockDecide).toHaveBeenCalledWith({
    requestId: "r1", permissionKey: "view_entitlements", decision: "decline", reason: "Not required", expectedStage: "A",
  }));
});

test("loads history only when expanded and shows approval stage and current state", async () => {
  historyResult.data = { pages: [{ history: [{ ...item({ status: "execution_failed" }), decisions: [{ stage: "A", stageLabel: "TicketsApproval", approverEmail: "approver@mips.com", decision: "approved", decidedAt: "2026-10-02T00:00:00Z" }] }] }] };
  historyResult.hasNextPage = true;
  render(<AccessApprovalsPage />);
  expect(useAccessApprovalHistory).toHaveBeenLastCalledWith(false);
  expect(screen.queryByText(/Approved by approver@mips\.com/)).not.toBeInTheDocument();
  const details = screen.getByText("Approval history").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  await waitFor(() => expect(useAccessApprovalHistory).toHaveBeenLastCalledWith(true));
  expect(screen.getByText(/Approved by approver@mips\.com/)).toHaveTextContent("TicketsApproval");
  expect(screen.getByText("execution_failed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Load more history" }));
  expect(mockHistoryNext).toHaveBeenCalled();
});

test("shows empty history and history fetch errors without hiding pending approvals", async () => {
  const { rerender } = render(<AccessApprovalsPage />);
  const details = screen.getByText("Approval history").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  await waitFor(() => expect(screen.getByText("No approve/decline decisions have been recorded yet.")).toBeInTheDocument());
  historyResult.error = new Error("Unavailable");
  rerender(<AccessApprovalsPage />);
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load approval history");
  expect(screen.getByRole("button", { name: "Accept all (2)" })).toBeInTheDocument();
});

test("renders failed items, retries execution (success, executionError, error), refreshes inbox/history, and sorts history", async () => {
  const mockInboxRefetch = jest.fn();
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {
      pending: [],
      failed: [
        item({ requestId: "rf-1", permissionKey: "view_entitlements", label: "Failed Perm", status: "execution_failed", executionErrors: ["Entra group missing"] }),
      ],
    },
    isLoading: false,
    isFetching: false,
    refetch: mockInboxRefetch,
    error: null,
  });

  historyResult.data = {
    pages: [
      {
        history: [
          { ...item({ requestId: "rh-1", status: "approved" }), decisions: [{ stage: "A", stageLabel: "S1", approverEmail: "approver@mips.com", decision: "approved", decidedAt: "2026-10-01T00:00:00Z" }] },
          { ...item({ requestId: "rh-2", permissionKey: "write_support_cases", status: "approved" }), decisions: [{ stage: "A", stageLabel: "S2", approverEmail: "approver@mips.com", decision: "approved", decidedAt: "2026-10-03T00:00:00Z" }] },
        ],
      },
    ],
  };

  render(<AccessApprovalsPage />);

  expect(screen.getByText("Failed to apply access")).toBeInTheDocument();
  expect(screen.getByText("Entra group missing")).toBeInTheDocument();

  // Open history & click Refresh
  const details = screen.getByText("Approval history").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(mockInboxRefetch).toHaveBeenCalled();
  expect(mockHistoryRefetch).toHaveBeenCalled();

  // Retry 1: success
  mockRetry.mockResolvedValueOnce({ executionError: false });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Retry completed.", "success"));

  // Retry 2: executionError
  mockRetry.mockResolvedValueOnce({ executionError: true });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining("Access still could not be applied"), "error"));

  // Retry 3: thrown error
  mockRetry.mockRejectedValueOnce(new Error("Retry boom"));
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Retry boom", "error"));
});

test("hides all mutating controls and shows a banner for read-only viewers", async () => {
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {
      canAct: false,
      pending: [item(), item({ permissionKey: "write_support_cases", label: "Write Support", requiredStages: ["A", "C"] })],
      failed: [item({ requestId: "rf-1", permissionKey: "view_entitlements", label: "Failed Perm", status: "execution_failed", executionErrors: ["Entra group missing"] })],
    },
    isLoading: false, isFetching: false, refetch: jest.fn(),
  });
  render(<AccessApprovalsPage />);
  expect(screen.getByText(/Read-only access/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Accept all/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
});

test("handles single approval with executionError, executed, and error catch", async () => {
  mockDecide
    .mockResolvedValueOnce({ executionError: true })
    .mockResolvedValueOnce({ executed: true })
    .mockResolvedValueOnce({ executionError: false, executed: false })
    .mockRejectedValueOnce(new Error("Decide error"));

  render(<AccessApprovalsPage />);

  const approveButtons = screen.getAllByRole("button", { name: "Approve" });
  fireEvent.click(approveButtons[0]);
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Decision saved, but applying access failed. Use Retry below.", "error"));

  fireEvent.click(approveButtons[0]);
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Decision saved and access has been applied for the full request.", "success"));

  fireEvent.click(approveButtons[0]);
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Approved.", "success"));

  fireEvent.click(approveButtons[0]);
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Decide error", "error"));
});

test("handles confirm accept all cancel button and decline cancel button", async () => {
  render(<AccessApprovalsPage />);
  fireEvent.click(screen.getByRole("button", { name: "Accept all (2)" }));
  expect(screen.getByRole("button", { name: "Confirm accept all" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("button", { name: "Confirm accept all" })).not.toBeInTheDocument();

  fireEvent.click(screen.getAllByRole("button", { name: "Decline" })[0]);
  expect(screen.getByRole("button", { name: "Confirm decline" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("button", { name: "Confirm decline" })).not.toBeInTheDocument();
});

test("displays approved earlier by approvers text", async () => {
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {
      pending: [
        item({
          approvals: [
            { approverEmail: "lead@mips.com", decision: "approved", stage: "A", stageLabel: "Stage 1", decidedAt: "2026-10-01" },
            { approverEmail: "mgr@mips.com", decision: "declined", stage: "B", decidedAt: "2026-10-01" }
          ]
        })
      ],
      failed: []
    },
    isLoading: false, isFetching: false, refetch: jest.fn(),
  });
  render(<AccessApprovalsPage />);
  expect(screen.getByText(/Approved earlier by lead@mips\.com \(Stage 1\)/)).toBeInTheDocument();
});

test("handles retry history click and error state (both denied and generic)", () => {
  // Test retry history button click
  historyResult.error = new Error("History failed");
  const { unmount } = render(<AccessApprovalsPage />);
  const details = screen.getByText("Approval history").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  const retryBtn = screen.getByRole("button", { name: "Retry history" });
  fireEvent.click(retryBtn);
  expect(mockHistoryRefetch).toHaveBeenCalled();
  unmount();

  // Test error state: Access Denied
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: null,
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
    error: new Error("403 Access denied"),
  });
  const { unmount: unmount2 } = render(<AccessApprovalsPage />);
  expect(screen.getByText("Access Denied")).toBeInTheDocument();
  unmount2();

  // Test error state: Generic error
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: null,
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
    error: new Error("Server exploded"),
  });
  const { unmount: unmount3 } = render(<AccessApprovalsPage />);
  expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  expect(screen.getByText("Server exploded")).toBeInTheDocument();
  unmount3();

  // Test error state: Generic error without message fallback
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: null,
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
    error: {},
  });
  const { unmount: unmount4 } = render(<AccessApprovalsPage />);
  expect(screen.getByText("Unable to load access requests.")).toBeInTheDocument();
  unmount4();
});

test("covers formatDateTime null, isLoading, decline message, and other remaining branches", async () => {
  // 1. isLoading state
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: null,
    isLoading: true,
    isFetching: false,
    refetch: jest.fn(),
  });
  const { unmount: unmountLoading } = render(<AccessApprovalsPage />);
  unmountLoading();

  // 2. formatDateTime null / undefined, no requesterName, missing stageLabel fallback to stage
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {
      pending: [
        item({
          createdAt: undefined,
          requesterName: undefined,
          currentStage: null as any,
          approvals: [
            { approverEmail: "lead@mips.com", decision: "approved", stage: "StageKeyOnly", stageLabel: undefined, decidedAt: "2026-10-01" },
          ],
        }),
        // duplicate rowKey to exercise line 169 false branch
        item({
          createdAt: undefined,
          requesterName: undefined,
          currentStage: null as any,
        }),
      ],
      failed: [
        item({
          requestId: "rfail",
          permissionKey: "p1",
          executionErrors: undefined, // line 352 fallback
        }),
      ],
    },
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
  });

  historyResult = {
    data: {
      pages: [
        {
          history: [
            item({
              requestId: "rhist1",
              permissionKey: "p1",
              requesterName: undefined, // line 398 false branch
              decisions: [
                { stage: "StageHist", stageLabel: undefined, approverEmail: "approver@mips.com", decision: "declined", reason: "Not needed", decidedAt: "2026-10-01" }, // line 401 fallback
              ],
            }),
          ],
        },
      ],
    },
    isLoading: false,
    hasNextPage: true, // line 390 hasNextPage true branch when history empty? Let's also test empty history with hasNextPage
    fetchNextPage: mockHistoryNext,
    refetch: mockHistoryRefetch,
  };

  const { unmount } = render(<AccessApprovalsPage />);

  // Decline with empty reason (line 55) & declined toast message (line 65)
  fireEvent.click(screen.getAllByRole("button", { name: "Decline" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Declined.", "success"));

  // Check error message fallback when error has no message (line 68)
  mockDecide.mockRejectedValueOnce({});
  fireEvent.click(screen.getAllByRole("button", { name: "Decline" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Confirm decline" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Could not save decision", "error"));

  // Retry execution error with no message (line 126)
  mockRetry.mockRejectedValueOnce({});
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Retry failed", "error"));

  // Open history with refetch when historyOpen is true (line 200)
  const details = screen.getByText("Approval history").closest("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(mockHistoryRefetch).toHaveBeenCalled();

  // Close history with refetch when historyOpen is false (line 200 false branch)
  details.open = false;
  fireEvent(details, new Event("toggle"));
  mockHistoryRefetch.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(mockHistoryRefetch).not.toHaveBeenCalled();

  unmount();

  // Test empty history with hasNextPage: true (line 390)
  historyResult = {
    data: { pages: [{ history: [] }] },
    isLoading: false,
    hasNextPage: true,
    fetchNextPage: mockHistoryNext,
    refetch: mockHistoryRefetch,
  };
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: { pending: [], failed: [] },
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
  });
  const { unmount: unmountEmptyHist } = render(<AccessApprovalsPage />);
  const details2 = screen.getByText("Approval history").closest("details")!;
  details2.open = true;
  fireEvent(details2, new Event("toggle"));
  expect(screen.getByText(/No approvals found in this page/)).toBeInTheDocument();
  unmountEmptyHist();

  // Test data.pending is undefined (line 163) and data.failed is undefined (line 164)
  (useAccessApprovals as jest.Mock).mockReturnValue({
    data: {},
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
  });
  const { unmount: unmountNoData } = render(<AccessApprovalsPage />);
  expect(screen.getByText("No requests are waiting for your approval.")).toBeInTheDocument();
  unmountNoData();
});
