import { renderHook, act } from "@testing-library/react";
import { useAttachmentLogger } from "@/hooks/useAttachmentLogger";
import { http } from "@/lib/http";
import { ATTACHMENT_EVENT } from "@/config/constants";

jest.mock("@/lib/http");

const mockedHttp = http as jest.Mocked<typeof http>;

describe("useAttachmentLogger", () => {
  beforeEach(() => {
    sessionStorage.clear();
    jest.clearAllMocks();
  });

  it("posts new attachment event when not logged in sessionStorage and caches the response", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        activity_id: "act-123",
        timestamp: "2026-11-10T12:00:00Z",
      }),
    } as any);

    const { result } = renderHook(() => useAttachmentLogger("TICKET-99"));

    await act(async () => {
      await result.current.logAttachmentEvent(
        { id: "att-1", name: "spec.pdf", isGtc: true },
        ATTACHMENT_EVENT.DOWNLOADED
      );
    });

    expect(mockedHttp.post).toHaveBeenCalledWith(
      "/api/jira/attachments/log-event",
      {
        ticket_id: "TICKET-99",
        filename: "spec.pdf",
        attachment_id: "att-1",
        event: ATTACHMENT_EVENT.DOWNLOADED,
        is_gtc: true,
      }
    );

    const cached = sessionStorage.getItem("att_log:TICKET-99:att-1:ATTACHMENT_DOWNLOADED");
    expect(cached).toContain('"activityId":"act-123"');
  });

  it("patches existing event timestamp when already in sessionStorage", async () => {
    sessionStorage.setItem(
      "att_log:TICKET-99:att-1:ATTACHMENT_DOWNLOADED",
      JSON.stringify({ activityId: "act-123", timestamp: "2026-11-10T12:00:00Z" })
    );

    mockedHttp.patch.mockReturnValueOnce(Promise.resolve() as any);

    const { result } = renderHook(() => useAttachmentLogger("TICKET-99"));

    await act(async () => {
      await result.current.logAttachmentEvent(
        { id: "att-1", name: "spec.pdf" },
        ATTACHMENT_EVENT.DOWNLOADED
      );
    });

    expect(mockedHttp.patch).toHaveBeenCalledWith(
      "/api/jira/attachments/log-event",
      {
        ticket_id: "TICKET-99",
        original_timestamp: "2026-11-10T12:00:00Z",
      }
    );
    expect(mockedHttp.post).not.toHaveBeenCalled();
  });

  it("handles network errors silently without throwing", async () => {
    mockedHttp.post.mockRejectedValueOnce(new Error("Network failure"));

    const { result } = renderHook(() => useAttachmentLogger("TICKET-99"));

    await act(async () => {
      await result.current.logAttachmentEvent(
        { id: "att-2", name: "err.log" },
        ATTACHMENT_EVENT.VIEWED
      );
    });
  });
});
