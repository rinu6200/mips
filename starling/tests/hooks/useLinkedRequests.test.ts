import { renderHook, act, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useLinkedRequests, isPortalOrUnKey } from "@/hooks/useLinkedRequests";
import { http } from "@/lib/http";
import { useToast } from "@/components/ui";

jest.mock("@/lib/http");
jest.mock("@/components/ui", () => ({
  useToast: jest.fn(),
}));

const mockedHttp = http as jest.Mocked<typeof http>;
const mockedUseToast = useToast as jest.MockedFunction<typeof useToast>;

describe("useLinkedRequests and isPortalOrUnKey", () => {
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseToast.mockReturnValue({
      showToast: mockShowToast,
      hideToast: jest.fn(),
      toasts: [],
    } as any);
    mockedHttp.get.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        linked_issues: [],
      }),
    } as any);
  });

  describe("isPortalOrUnKey", () => {
    it("recognizes pure digits as portal keys", () => {
      expect(isPortalOrUnKey("1234")).toBe(true);
      expect(isPortalOrUnKey("99")).toBe(true);
    });

    it("recognizes UN and ATLPORTAL prefixed keys", () => {
      expect(isPortalOrUnKey("UN-105")).toBe(true);
      expect(isPortalOrUnKey("un-105")).toBe(true);
      expect(isPortalOrUnKey("ATLPORTAL-200")).toBe(true);
      expect(isPortalOrUnKey("atlportal-200")).toBe(true);
    });

    it("does not recognize engineering Jira project keys", () => {
      expect(isPortalOrUnKey("NEWSCRUM-8")).toBe(false);
      expect(isPortalOrUnKey("SCRUM-14")).toBe(false);
      expect(isPortalOrUnKey("MIPS-100")).toBe(false);
    });

    it("handles falsy inputs safely", () => {
      expect(isPortalOrUnKey("")).toBe(false);
      expect(isPortalOrUnKey(undefined)).toBe(false);
    });
  });

  describe("useLinkedRequests - portal to portal linking support", () => {
    it("retains portal-to-portal linked issues instead of filtering them out", async () => {
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          linked_issues: [
            {
              id: "UN-200",
              jiraId: "UN-200",
              supportRequestId: "UN-100",
              title: "Another Support Case",
              issueType: "Support Request",
              status: "Open",
              priority: "High",
              linkType: "Relates",
            },
            {
              id: "NEWSCRUM-8",
              jiraId: "NEWSCRUM-8",
              supportRequestId: "UN-100",
              title: "Engineering Bug",
              issueType: "Bug",
              status: "In Progress",
              priority: "Medium",
              linkType: "Relates",
            },
          ],
        }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ ticketId: "UN-100" })
      );

      await waitFor(() => {
        expect(result.current.linkedLoading).toBe(false);
        expect(result.current.linkedRequests).toHaveLength(2);
      });

      const keys = result.current.linkedRequests.map((r) => r.jiraId);
      expect(keys).toContain("UN-200");
      expect(keys).toContain("NEWSCRUM-8");
      expect(result.current.linkedTotal).toBe(2);
    });

    it("normalizes 'Submit a request or incident' issueType to 'Support Request'", async () => {
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          linked_issues: [
            {
              id: "ATLPORTAL-999",
              jiraId: "ATLPORTAL-999",
              supportRequestId: "UN-100",
              title: "Legacy Support Request",
              issueType: "Submit a request or incident",
              status: "Open",
              priority: "High",
              linkType: "Relates",
            },
          ],
        }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ ticketId: "UN-100" })
      );

      await waitFor(() => {
        expect(result.current.linkedLoading).toBe(false);
        expect(result.current.linkedRequests).toHaveLength(1);
      });

      expect(result.current.linkedRequests[0].issueType).toBe("Support Request");
    });

    it("maps occurredAt correctly from occurredAt or occurred_at", async () => {
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          linked_issues: [
            {
              id: "LR-1",
              jiraId: "JIRA-1",
              supportRequestId: "UN-100",
              title: "Test 1",
              issueType: "Bug",
              status: "Open",
              priority: "High",
              linkType: "Relates",
              occurred_at: "Regression Testing",
            },
            {
              id: "LR-2",
              jiraId: "JIRA-2",
              supportRequestId: "UN-100",
              title: "Test 2",
              issueType: "Bug",
              status: "Open",
              priority: "Medium",
              linkType: "Relates",
              occurredAt: { value: "UAT Staging" },
            },
            {
              id: "LR-3",
              jiraId: "JIRA-3",
              supportRequestId: "UN-100",
              title: "Test 3",
              issueType: "Bug",
              status: "Open",
              priority: "Low",
              linkType: "Relates",
              occurred_at: [{ value: "Production Prod" }],
            },
          ],
        }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ ticketId: "UN-100" })
      );

      await waitFor(() => {
        expect(result.current.linkedLoading).toBe(false);
        expect(result.current.linkedRequests).toHaveLength(3);
      });

      expect(result.current.linkedRequests[0].occurredAt).toBe("Regression Testing");
      expect(result.current.linkedRequests[1].occurredAt).toBe("UAT Staging");
      expect(result.current.linkedRequests[2].occurredAt).toBe("Production Prod");
    });
  });

  describe("useLinkedRequests - operations and error handling", () => {
    it("fetches and filters linked requests for a specific ticket", async () => {
      mockedHttp.get.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          linked_issues: [
            {
              id: "issue-1",
              jiraId: "JIRA-100",
              title: "Linked Jira Defect",
              issueType: "Bug",
              status: "In Progress",
              priority: "High",
              dateCreated: "2026-11-10",
              linkType: "relates to",
            },
            {
              id: "issue-blocked",
              jiraId: "JIRA-200",
              title: "Blocked Issue",
              issueType: "Task",
              status: "Open",
              priority: "Medium",
              dateCreated: "2026-11-10",
              linkType: "blocks", // Non-relates link should be filtered out
            },
          ],
        }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ ticketId: "UN-500", initialTotal: 0 })
      );

      await act(async () => {
        await result.current.fetchLinkedRequests();
      });

      expect(mockedHttp.get).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-500/linked-requests"
      );
      expect(result.current.linkedRequests.length).toBe(1);
      expect(result.current.linkedRequests[0].jiraId).toBe("JIRA-100");
      expect(result.current.linkedTotal).toBe(1);
    });

    it("fetches global linked requests with siteId and filter query parameters", async () => {
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          linked_issues: [],
        }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ siteId: "SITE-01", filter: "open" })
      );

      await act(async () => {
        await result.current.fetchLinkedRequests();
      });

      expect(mockedHttp.get).toHaveBeenCalledWith(
        "/api/jira/linked-requests?site_id=SITE-01&filter=open"
      );
    });

    it("handles unlinking confirmation successfully and refreshes list", async () => {
      const onRefreshMock = jest.fn();
      mockedHttp.get.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          linked_issues: [],
        }),
      } as any);

      mockedHttp.delete.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as any);

      const { result } = renderHook(() =>
        useLinkedRequests({ ticketId: "UN-100", onRefresh: onRefreshMock })
      );

      // Stage an item to unlink
      act(() => {
        result.current.setRequestToUnlink({
          id: "item-1",
          jiraId: "JIRA-888",
          title: "Test",
          issueType: "Bug",
          status: "Open",
          priority: "Low",
          dateCreated: "2026-11-10",
        });
      });

      await act(async () => {
        await result.current.handleUnlinkConfirm();
      });

      expect(mockedHttp.delete).toHaveBeenCalledWith(
        "/api/jira/tickets/UN-100/unlink/JIRA-888"
      );
      expect(mockShowToast).toHaveBeenCalledWith("Successfully unlinked JIRA-888", "success");
      expect(onRefreshMock).toHaveBeenCalled();
    });

    it("handles unlink failure from server gracefully", async () => {
      mockedHttp.get.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, linked_issues: [] }),
      } as any);

      mockedHttp.delete.mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ success: false, error: "Permission denied" }),
      } as any);

      const { result } = renderHook(() => useLinkedRequests({ ticketId: "UN-100" }));

      act(() => {
        result.current.setRequestToUnlink({
          id: "item-2",
          jiraId: "JIRA-999",
          title: "Test",
          issueType: "Bug",
          status: "Open",
          priority: "Low",
          dateCreated: "2026-11-10",
        });
      });

      await act(async () => {
        await result.current.handleUnlinkConfirm();
      });

      expect(mockShowToast).toHaveBeenCalledWith("Permission denied", "error");
    });

    it("covers non-relates link filtering, fetchLinkedRequests failure payload, and network error during unlink", async () => {
      const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      // 1. Non-relates links (e.g. Blocks) are filtered out
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          linked_issues: [
            { id: "item-blocks", jiraId: "UN-999", title: "Blocks Child", issueType: "Task", status: "Open", priority: "Low", dateCreated: "2026-01-01", linkType: "Blocks" },
          ],
        }),
      } as any);

      const { result } = renderHook(() => useLinkedRequests({ ticketId: "UN-100" }));
      await act(async () => {
        await result.current.fetchLinkedRequests();
      });
      // Should be filtered out because it's a Blocks link, not Relates
      expect(result.current.linkedRequests.length).toBe(0);

      // 2. Fetch returned success = false
      mockedHttp.get.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: false, error: "Custom backend error" }),
      } as any);
      await act(async () => {
        await result.current.fetchLinkedRequests();
      });

      // 3. Unlink throws network error
      mockedHttp.delete.mockRejectedValueOnce(new Error("Network failed completely"));
      act(() => {
        result.current.setRequestToUnlink({
          id: "item-3",
          jiraId: "JIRA-777",
          title: "Test",
          issueType: "Bug",
          status: "Open",
          priority: "Low",
          dateCreated: "2026-11-10",
        });
      });

      await act(async () => {
        await result.current.handleUnlinkConfirm();
      });

      expect(mockShowToast).toHaveBeenCalledWith("A network error occurred while unlinking request", "error");

      consoleErrorSpy.mockRestore();
    });
  });
});
