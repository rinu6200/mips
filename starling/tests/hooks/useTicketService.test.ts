import { renderHook, act } from "@testing-library/react";
import { useTicketService } from "@/hooks/useTicketService";
import { http } from "@/lib/http";
import { useJira } from "@/context/JiraContext";
import { useS3Upload } from "@/hooks/useS3Upload";
import { useUploadManager } from "@/context/UploadContext";

jest.setTimeout(25000);

jest.mock("@/lib/http");
jest.mock("@/context/JiraContext", () => ({
  useJira: jest.fn(() => ({
    organizations: [{ id: "org-1", name: "Acme" }],
    refreshAccess: jest.fn(),
    sessionToken: "dummy-tok",
    loading: false,
    error: null,
    hasAccess: true,
  })),
}));
jest.mock("@/hooks/useS3Upload");
jest.mock("@/context/UploadContext", () => ({
  useUploadManager: jest.fn(() => ({
    addJob: jest.fn(),
    updateJobProgress: jest.fn(),
    updateJobStatus: jest.fn(),
    removeJob: jest.fn(),
    registerActiveRequest: jest.fn(),
    deregisterActiveXhr: jest.fn(),
  })),
}));

const mockedHttp = http as jest.Mocked<typeof http>;
const mockedUseS3 = useS3Upload as jest.MockedFunction<typeof useS3Upload>;

describe("useTicketService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedHttp.get.mockReset();
    mockedHttp.post.mockReset();
    mockedHttp.put.mockReset();
    mockedHttp.delete.mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});

    mockedUseS3.mockReturnValue({
      uploadFileToS3: jest.fn().mockResolvedValue({ success: true }),
      progress: {},
      isUploading: false,
      updateProgress: jest.fn(),
      clearProgress: jest.fn(),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("fetches tickets list with filters successfully", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        tickets: [{ issueKey: "UN-10", summary: "Issue 10" }],
      }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    await act(async () => {
      await result.current.fetchTickets({ status: "Open", search: "bug" });
    });

    expect(result.current.tickets.length).toBe(1);
    expect(result.current.tickets[0].issueKey).toBe("UN-10");
  });

  it("fetches single ticket detail", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        ticket: { issueKey: "UN-100", summary: "Single Ticket" },
      }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    let ticket: any;
    await act(async () => {
      ticket = await result.current.fetchTicket("UN-100");
    });

    expect(ticket.issueKey).toBe("UN-100");
  });

  it("creates ticket, eval request, and GF eval request successfully", async () => {
    // Normal ticket and background fetchTickets
    mockedHttp.post
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          ticket: { issueKey: "UN-NEW" },
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, tickets: [] }),
      } as any);

    const { result } = renderHook(() => useTicketService());

    let created: any;
    await act(async () => {
      created = await result.current.createTicket({
        serviceDeskId: "1",
        requestTypeId: "10",
        requestFieldValues: { summary: "New" },
      } as any);
    });
    expect(created.issueKey).toBe("UN-NEW");

    // Eval request
    mockedHttp.post
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          ticket: { issueKey: "EVAL-1" },
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, tickets: [] }),
      } as any);

    let evalCreated: any;
    await act(async () => {
      evalCreated = await result.current.createEvalRequest({ product: "i8500" });
    });
    expect(evalCreated.ticket.issueKey).toBe("EVAL-1");

    // GF Eval request
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        issue_key: "GF-1",
      }),
    } as any);

    let gfCreated: any;
    await act(async () => {
      gfCreated = await result.current.createGFEvalRequest({ product: "GF-Prod" });
    });
    expect(gfCreated.issue_key).toBe("GF-1");
  });

  it("adds comment and updates comment with ADF payload", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, message: "Comment added" }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    let addRes: any;
    await act(async () => {
      addRes = await (result.current.addComment as any)("UN-100", "<p>Hello world</p>", [], true);
    });
    expect(addRes.success).toBe(true);

    // Update comment
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, message: "Comment updated" }),
    } as any);

    let updRes: any;
    await act(async () => {
      updRes = await result.current.updateComment("UN-100", "comm-1", "<p>Edited</p>");
    });
    expect(updRes.success).toBe(true);
  });

  it("deletes attachment, fetches activities, transitions, and executes transition", async () => {
    // Delete attachment
    mockedHttp.delete.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    let delRes: any;
    await act(async () => {
      delRes = await result.current.deleteAttachment("UN-100", "att-1", "test.txt");
    });
    expect(delRes.success).toBe(true);

    // Fetch activities (calls local-activities then activities)
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          activities: [{ id: "act-1", action: "created" }],
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          activities: [{ id: "act-remote-1" }],
        }),
      } as any);

    let acts: any;
    await act(async () => {
      acts = await result.current.fetchActivities("UN-100");
    });
    expect(acts.length).toBe(1);

    // Transitions
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        transitions: [{ id: "trans-1", name: "Close" }],
      }),
    } as any);

    let transitions: any;
    await act(async () => {
      transitions = await result.current.fetchTransitions("UN-100");
    });
    expect(transitions[0].name).toBe("Close");

    // Do transition
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    let transSuccess: any;
    await act(async () => {
      transSuccess = await result.current.doTransition("UN-100", "trans-1");
    });
    expect(transSuccess).toBe(true);
  });

  it("fetches dashboard counts with caching", async () => {
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        counts: { unassigned: 5, urgent: 2, in_progress: 10 },
      }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    let counts: any;
    await act(async () => {
      counts = await result.current.fetchCounts();
    });

    expect(counts).toEqual({ unassigned: 5, urgent: 2, in_progress: 10 });
  });

  it("updates ticket successfully and handles failure", async () => {
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, ticket: { issueKey: "UN-100", summary: "Updated" } }),
    } as any);

    const { result } = renderHook(() => useTicketService());

    let updated: any;
    await act(async () => {
      updated = await result.current.updateTicket("UN-100", { summary: "Updated" } as any);
    });
    expect(updated).toEqual({ issueKey: "UN-100", summary: "Updated" });

    // Failure case (re-throws)
    mockedHttp.put.mockRejectedValueOnce(new Error("Update failed"));
    await act(async () => {
      await expect(
        result.current.updateTicket("UN-100", { summary: "Fail" } as any)
      ).rejects.toThrow("Update failed");
    });
    expect(result.current.error).toBe("Update failed");
  });

  it("fetches request types, organizations, and changelog", async () => {
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, requestTypes: [{ id: "rt-1", name: "Support" }] }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ activities: [{ id: "ch-1", field: "status" }] }),
      } as any);

    const { result } = renderHook(() => useTicketService());

    await act(async () => {
      await result.current.fetchRequestTypes();
      await result.current.fetchOrganization();
    });
    expect(result.current.requestTypes).toHaveLength(1);

    let changelog: any;
    await act(async () => {
      changelog = await result.current.fetchTicketChangelog("UN-100");
    });
    expect(changelog).toHaveLength(1);
  });

  it("handles uploadAttachments with S3 routing, progress, and errors", async () => {
    const mockUploadS3 = jest.fn();
    mockedUseS3.mockReturnValue({
      uploadFileToS3: mockUploadS3,
      progress: {},
      isUploading: false,
      updateProgress: jest.fn(),
      clearProgress: jest.fn(),
    });

    const { result } = renderHook(() => useTicketService());

    // 1. S3 route triggered by isGtc = true
    const gtcFile = new File(["dummy content"], "gtc-spec.pdf", { type: "application/pdf" });
    mockUploadS3.mockImplementation(async (file, id, a, b, onProg) => {
      if (onProg) {
        onProg("gtc-spec.pdf", 50, "uploading");
        onProg("gtc-spec.pdf", 90, "completing");
        onProg("gtc-spec.pdf", 100, "success");
      }
      return { success: true, downloadUrl: "https://s3.example.com/gtc-spec.pdf" };
    });

    let s3Res: any;
    await act(async () => {
      // ticketId, files, existingFiles, jobTitle, isAttachmentsTab, skipEmail, isGtc
      s3Res = await result.current.uploadAttachments("UN-100", [gtcFile], [], "GTC Upload", true, false, true);
    });
    expect(s3Res.success).toBe(true);
    expect(s3Res.results[0].isS3).toBe(true);

    // 2. S3 route failure
    mockUploadS3.mockResolvedValueOnce({ success: false, error: "S3 upload failed" });

    let s3FailRes: any;
    await act(async () => {
      s3FailRes = await result.current.uploadAttachments("UN-100", [gtcFile], [], "GTC Upload", true, false, true);
    });
    expect(s3FailRes.success).toBe(false);
    expect(s3FailRes.message).toContain("Failed to upload");

    // 3. S3 route aborted
    mockUploadS3.mockResolvedValueOnce({ success: false, error: "Aborted" });

    let s3AbortRes: any;
    await act(async () => {
      s3AbortRes = await result.current.uploadAttachments("UN-100", [gtcFile], [], "GTC Upload", true, false, true);
    });
    expect(s3AbortRes.success).toBe(false);
    expect(s3AbortRes.message).toBe("Upload aborted");
  });

  it("handles uploadAttachments via XMLHttpRequest including progress, success, and errors", async () => {
    const originalXHR = global.XMLHttpRequest;

    try {
      // Mock XHR
      let capturedOnProgress: any;
      let capturedOnLoad: any;
      let capturedOnError: any;
      let capturedOnAbort: any;

      const mockXHRInstance: any = {
        open: jest.fn(),
        setRequestHeader: jest.fn(),
        send: jest.fn().mockImplementation(() => {
          setTimeout(() => {
            if (capturedOnProgress) {
              capturedOnProgress({ lengthComputable: true, loaded: 50, total: 100 });
              capturedOnProgress({ lengthComputable: true, loaded: 100, total: 100 });
            }
            if (capturedOnLoad) {
              mockXHRInstance.status = 200;
              mockXHRInstance.responseText = JSON.stringify([{ id: "att-xhr-1", name: "xhr-file.txt" }]);
              capturedOnLoad();
            }
          }, 0);
        }),
        upload: {},
        withCredentials: false,
      };

      Object.defineProperty(mockXHRInstance.upload, "onprogress", {
        set: (fn) => { capturedOnProgress = fn; },
        get: () => capturedOnProgress,
      });
      Object.defineProperty(mockXHRInstance, "onload", {
        set: (fn) => { capturedOnLoad = fn; },
        get: () => capturedOnLoad,
      });
      Object.defineProperty(mockXHRInstance, "onerror", {
        set: (fn) => { capturedOnError = fn; },
        get: () => capturedOnError,
      });
      Object.defineProperty(mockXHRInstance, "onabort", {
        set: (fn) => { capturedOnAbort = fn; },
        get: () => capturedOnAbort,
      });

      (global as any).XMLHttpRequest = jest.fn(() => mockXHRInstance);

      const { result } = renderHook(() => useTicketService());
      const file1 = new File(["test data"], "file.txt", { type: "text/plain" });
      const inlineFile = new File(["inline data"], "inline-img.png", { type: "image/png" });

      let xhrRes: any;
      await act(async () => {
        xhrRes = await result.current.uploadAttachments("UN-100", [file1, inlineFile], ["file.txt"], "Job XHR", false, false, true);
      });
      expect(xhrRes.success).toBe(true);

      // Non-JSON response
      mockXHRInstance.send.mockImplementationOnce(() => {
        setTimeout(() => {
          mockXHRInstance.status = 200;
          mockXHRInstance.responseText = "plain text response";
          capturedOnLoad();
        }, 0);
      });
      await act(async () => {
        const res = await result.current.uploadAttachments("UN-100", [file1]);
        expect(res.success).toBe(true);
      });

      // 500 error response
      mockXHRInstance.send.mockImplementationOnce(() => {
        setTimeout(() => {
          mockXHRInstance.status = 500;
          mockXHRInstance.responseText = "Server error";
          capturedOnLoad();
        }, 0);
      });
      await act(async () => {
        const res = await result.current.uploadAttachments("UN-100", [file1]);
        expect(res.success).toBe(false);
      });

      // Network error
      mockXHRInstance.send.mockImplementationOnce(() => {
        setTimeout(() => {
          capturedOnError();
        }, 0);
      });
      await act(async () => {
        const res = await result.current.uploadAttachments("UN-100", [file1]);
        expect(res.success).toBe(false);
      });

      // Aborted XHR
      mockXHRInstance.send.mockImplementationOnce(() => {
        setTimeout(() => {
          capturedOnAbort();
        }, 0);
      });
      await act(async () => {
        const res = await result.current.uploadAttachments("UN-100", [file1]);
        expect(res.success).toBe(false);
      });
    } finally {
      global.XMLHttpRequest = originalXHR;
    }
  });

  it("handles complex addComment and updateComment with S3 files and inline HEIC images", async () => {
    const origXhr = (global as any).XMLHttpRequest;
    const mockXhr: any = {
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      upload: {},
      status: 200,
      responseText: JSON.stringify([{ id: "att-heic-1", name: "photo.heic" }]),
      send: jest.fn(function (this: any) {
        if (this.onload) this.onload();
      }),
    };
    (global as any).XMLHttpRequest = jest.fn(() => mockXhr);
    const { result } = renderHook(() => useTicketService());

    // Mock uploadAttachments within the hook's scope via uploadFileToS3 or spy
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, message: "Comment added" }),
    } as any);

    const s3File = new File(["s3 content"], "large.zip", { type: "application/zip" });
    const regularFile = new File(["reg content"], "photo.heic", { type: "image/heic" });

    mockedUseS3.mockReturnValueOnce({
      uploadFileToS3: jest.fn().mockResolvedValue({
        success: true,
        downloadUrl: "https://s3.example.com/large.zip",
      }),
      progress: {},
      isUploading: false,
      updateProgress: jest.fn(),
      clearProgress: jest.fn(),
    });

    const htmlContent = `
      <p>Here are attachments:</p>
      <img src="data:image/png;base64,1234" alt="photo.heic" />
      <img src="https://cdn.example.com/other.heic?v=1" alt="other.heic" />
    `;

    let commentRes: any;
    await act(async () => {
      commentRes = await (result.current.addComment as any)(
        "UN-100",
        htmlContent,
        true,
        [s3File, regularFile],
        ["large.zip", "photo.heic"],
        []
      );
    });
    expect(commentRes.success).toBe(true);

    // updateComment with deletedAttachmentIds and keptAttachmentIds
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    let updateCommentRes: any;
    await act(async () => {
      updateCommentRes = await result.current.updateComment(
        "UN-100",
        "comment-1",
        htmlContent,
        [regularFile],
        ["photo.heic"],
        ["kept-att-1"],
        ["del-att-1"],
        []
      );
    });
    expect(updateCommentRes.success).toBe(true);

    // updateComment failure
    mockedHttp.put.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ message: "Cannot update comment" }),
    } as any);

    let updateFailRes: any;
    await act(async () => {
      updateFailRes = await result.current.updateComment(
        "UN-100",
        "comment-1",
        "Updated text",
        [],
        [],
        [],
        [],
        []
      );
    });
    expect(updateFailRes.success).toBe(false);
    (global as any).XMLHttpRequest = origXhr;
  });

  it("covers handleResponse status branches: 401, 403, 404, 503, 413, and formatted 400 errors", async () => {
    const { result } = renderHook(() => useTicketService());

    // 401 Not authenticated
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ detail: "Unauthorized" }),
    } as any);
    await act(async () => {
      const res = await result.current.fetchTicket("UN-100");
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Not authenticated");

    // 403 No org access with detail
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Forbidden org access" }),
    } as any);
    await act(async () => {
      const res = await result.current.createTicket({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Forbidden org access");

    // 503 Not configured
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ message: "Service Unavailable" }),
    } as any);
    await act(async () => {
      const res = await result.current.createEvalRequest({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Service Unavailable");

    // 413 Payload Too Large without errorData message
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 413,
      json: async () => ({}),
    } as any);
    await act(async () => {
      const res = await result.current.createGFEvalRequest({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toContain("Unable to submit your request now");

    // 400 with type 'update'
    mockedHttp.put.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({}),
    } as any);
    await act(async () => {
      await expect(result.current.updateTicket("UN-100", {} as any)).rejects.toThrow(
        "Your ticket update could not be completed"
      );
    });

    // 400 with type 'create'
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({}),
    } as any);
    await act(async () => {
      const res = await result.current.createTicket({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toContain("Your request could not be created");
  });

  it("handles fetchActivities array, object, and error branches", async () => {
    const { result } = renderHook(() => useTicketService());

    // 1. Array response
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: "act-array-1" }],
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as any);

    let acts: any;
    await act(async () => {
      acts = await result.current.fetchActivities("UN-100");
    });
    expect(acts).toEqual([{ id: "act-array-1" }]);

    // 2. Object response with histories
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ histories: [{ id: "hist-1" }] }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as any);

    await act(async () => {
      acts = await result.current.fetchActivities("UN-100");
    });
    expect(acts).toEqual([{ id: "hist-1" }]);

    // 3. Error branch
    mockedHttp.get.mockRejectedValueOnce(new Error("Activities failed"));
    await act(async () => {
      acts = await result.current.fetchActivities("UN-100");
    });
    expect(acts).toEqual([]);
  });

  it("handles false success in createTicket, createEvalRequest, createGFEvalRequest, fetchTicket, fetchTickets, and fetchRequestTypes", async () => {
    const { result } = renderHook(() => useTicketService());

    // fetchTickets 403 early return
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({ detail: "Forbidden" }),
    } as any);
    await act(async () => {
      await result.current.fetchTickets();
    });
    expect(result.current.tickets).toEqual([]);

    // fetchTickets success: false
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Custom ticket fetch error" }),
    } as any);
    await act(async () => {
      await result.current.fetchTickets();
    });
    expect(result.current.error).toBe("Custom ticket fetch error");

    // fetchTicket success: false
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false }),
    } as any);
    await act(async () => {
      const t = await result.current.fetchTicket("UN-100");
      expect(t).toBeNull();
    });
    expect(result.current.error).toBe("Ticket not found");

    // createTicket success: false
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Custom create error" }),
    } as any);
    await act(async () => {
      const res = await result.current.createTicket({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Custom create error");

    // createEvalRequest success: false
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Custom eval error" }),
    } as any);
    await act(async () => {
      const res = await result.current.createEvalRequest({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Custom eval error");

    // createGFEvalRequest success: false
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Custom GF eval error" }),
    } as any);
    await act(async () => {
      const res = await result.current.createGFEvalRequest({} as any);
      expect(res).toBeNull();
    });
    expect(result.current.error).toBe("Custom GF eval error");

    // updateTicket success: false
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Custom update error" }),
    } as any);
    await act(async () => {
      await expect(result.current.updateTicket("UN-100", {} as any)).rejects.toThrow("Custom update error");
    });

    // fetchRequestTypes success: false
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false }),
    } as any);
    await act(async () => {
      await result.current.fetchRequestTypes();
    });
    expect(result.current.requestTypes).toEqual([]);

    // fetchRequestTypes error
    mockedHttp.get.mockRejectedValueOnce(new Error("RT fetch failed"));
    await act(async () => {
      await result.current.fetchRequestTypes();
    });
    expect(result.current.error).toBe("RT fetch failed");
  });

  it("handles error paths for ticket fetching, creating, and deleting", async () => {
    const { result } = renderHook(() => useTicketService());

    // fetchTickets error
    mockedHttp.post.mockRejectedValueOnce(new Error("Network Error"));
    await act(async () => {
      await result.current.fetchTickets();
    });
    expect(result.current.error).toBe("Network Error");

    // fetchTicket error
    mockedHttp.get.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ success: false, detail: "Not found" }),
    } as any);
    let t: any;
    await act(async () => {
      t = await result.current.fetchTicket("UNKNOWN");
    });
    expect(t).toBeNull();

    // deleteAttachment error
    mockedHttp.delete.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ detail: "Cannot delete" }),
    } as any);
    let delRes: any;
    await act(async () => {
      delRes = await result.current.deleteAttachment("UN-100", "att-1", "file.png");
    });
    expect(delRes.success).toBe(false);

    // doTransition error
    mockedHttp.post.mockRejectedValueOnce(new Error("Transition failed"));
    let transRes: any;
    await act(async () => {
      transRes = await result.current.doTransition("UN-100", "bad-id");
    });
    expect(transRes).toBe(false);
  });

  it("handles comment attachments processing with S3 and standard files in addComment and updateComment", async () => {
    const { result } = renderHook(() => useTicketService());

    // Mock uploadAttachments internally within addComment
    mockedHttp.post
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            { isS3: true, success: true, fileName: "data.s3", downloadUrl: "https://s3.example.com/data.s3" },
            {
              success: true,
              fileName: "doc.pdf",
              originalName: "doc.pdf",
              data: { id: "att-doc-1", name: "doc.pdf" },
            },
          ],
        }),
      } as any) // from uploadAttachments call in addComment
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      } as any); // from comment post

    const dummyFile = new File(["dummy"], "doc.pdf", { type: "application/pdf" });
    let addRes: any;
    await act(async () => {
      addRes = await (result.current.addComment as any)(
        "T-100",
        "Comment text",
        undefined,
        false,
        [dummyFile],
        [],
        undefined,
        ["doc.pdf"]
      );
    });
    expect(addRes.success).toBe(true);

    // Now test updateComment with S3 file and standard file
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          { isS3: true, success: true, fileName: "data2.s3", downloadUrl: "https://s3.example.com/data2.s3" },
          {
            success: true,
            fileName: "spec.pdf",
            originalName: "spec.pdf",
            data: { id: "att-spec-2", name: "spec.pdf" },
          },
        ],
      }),
    } as any);

    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    let updateRes: any;
    await act(async () => {
      updateRes = await (result.current.updateComment as any)(
        "T-100",
        "comm-1",
        "Updated comment",
        undefined,
        false,
        [dummyFile],
        [],
        undefined,
        ["spec.pdf"]
      );
    });
    expect(updateRes.success).toBe(true);
  });

  it("handles abort error in addComment and dashboard counts error", async () => {
    const { result } = renderHook(() => useTicketService());

    const abortController = new AbortController();
    abortController.abort();
    mockedHttp.post.mockRejectedValueOnce(Object.assign(new Error("Aborted"), { name: "AbortError" }));

    let abortRes: any;
    await act(async () => {
      abortRes = await (result.current.addComment as any)("T-100", "test", undefined, false, [], [], abortController.signal);
    });
    expect(abortRes.success).toBe(false);
    expect(abortRes.message).toBe("Upload aborted");

    // fetchCounts error (advance Date.now so countsCache expires)
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 30000);
    mockedHttp.get.mockRejectedValueOnce(new Error("Dashboard counts network failure"));
    let countsRes: any;
    await act(async () => {
      countsRes = await result.current.fetchCounts();
    });
    expect(countsRes).toBeNull();
    dateSpy.mockRestore();
  });

  it("uploads comment attachments via XMLHttpRequest in addComment and updateComment and tracks jobId progress", async () => {
    const origXhr = (global as any).XMLHttpRequest;
    const mockXhrInstance: any = {
      open: jest.fn(),
      setRequestHeader: jest.fn(),
      upload: {},
      status: 200,
      responseText: JSON.stringify({ id: "att-xhr-1", filename: "doc.pdf" }),
      send: jest.fn(function (this: any) {
        if (this.upload.onprogress) {
          this.upload.onprogress({ lengthComputable: true, loaded: 100, total: 100 });
        }
        if (this.onload) {
          this.onload();
        }
      }),
    };
    (global as any).XMLHttpRequest = jest.fn(() => mockXhrInstance);

    const { result } = renderHook(() => useTicketService());
    const docFile = new File(["hello"], "doc.pdf", { type: "application/pdf" });
    const inlineFile = new File(["img"], "inline-pic.png", { type: "image/png" });

    // 1) uploadAttachments with jobId to cover progress 100% + updateJobStatus
    await act(async () => {
      await (result.current.uploadAttachments as any)("T-100", [docFile], undefined, "Uploading", false, "job-123");
    });

    // 2) addComment with filesToProcess via XHR
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    let addRes: any;
    await act(async () => {
      addRes = await (result.current.addComment as any)(
        "T-100",
        '<p>Comment with <img src="inline-pic.png" alt="inline-pic.png" /></p>',
        [docFile, inlineFile],
        false,
        [],
        ["doc.pdf"]
      );
    });
    expect(addRes.success).toBe(true);

    // 3) updateComment with filesToProcess via XHR
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    let updateRes: any;
    await act(async () => {
      updateRes = await (result.current.updateComment as any)(
        "T-100",
        "comm-1",
        '<p>Updated with <img src="inline-pic.png" alt="inline-pic.png" /></p>',
        [docFile, inlineFile],
        [],
        ["existing-att-1"],
        ["doc.pdf"]
      );
    });
    expect(updateRes.success).toBe(true);

    (global as any).XMLHttpRequest = origXhr;
  });

  it("covers clearError, job removal timer, S3 comment attachments, error paths, deleted_attachment_ids, and fetchCounts cache/in-flight", async () => {
    jest.useFakeTimers();
    const removeJob = jest.fn();
    (useUploadManager as jest.Mock).mockReturnValue({
      addJob: jest.fn(),
      updateJobProgress: jest.fn(),
      updateJobStatus: jest.fn(),
      removeJob,
      registerActiveRequest: jest.fn(),
      deregisterActiveXhr: jest.fn(),
    });

    mockedUseS3.mockReturnValue({
      uploadFileToS3: jest.fn().mockResolvedValue({
        success: true,
        downloadUrl: "https://s3.example.com/big.bin",
      }),
      progress: {},
      isUploading: false,
      updateProgress: jest.fn(),
      clearProgress: jest.fn(),
    });

    const { result } = renderHook(() => useTicketService());

    // 1. Trigger error then clearError
    mockedHttp.get.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.fetchTicket("T-ERR");
    });
    expect(result.current.error).toBe("boom");
    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();

    // 2. S3 file (>100MB) in uploadAttachments with jobId + removeJob timeout, and in addComment/updateComment
    const bigFile = new File(["x"], "big.bin", { type: "application/octet-stream" });
    Object.defineProperty(bigFile, "size", { value: 105 * 1024 * 1024 });

    mockedHttp.post.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);
    mockedHttp.put.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as any);

    await act(async () => {
      await (result.current.uploadAttachments as any)("T-1", [bigFile], undefined, "Uploading", false, "job-timer");
      await result.current.addComment("T-1", "<p>Hi</p>", [bigFile], true);
      await result.current.updateComment("T-1", "c-1", "<p>Upd</p>", [bigFile], [], [], undefined, ["del-att-1"]);
    });
    act(() => {
      jest.advanceTimersByTime(5100);
    });
    expect(removeJob).toHaveBeenCalled();

    // 3. addComment network error
    mockedHttp.post.mockRejectedValueOnce(new Error("add comment failed"));
    let addErr: any;
    await act(async () => {
      addErr = await result.current.addComment("T-1", "<p>Fail</p>");
    });
    expect(addErr.success).toBe(false);

    // 4. fetchActivities non-object response
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => "not-an-object",
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, activities: [] }),
      } as any);
    let acts: any;
    await act(async () => {
      acts = await result.current.fetchActivities("T-1");
    });
    expect(acts).toEqual([]);

    // 5. fetchTicketChangelog & fetchTransitions errors
    mockedHttp.get.mockRejectedValueOnce(new Error("changelog fail"));
    mockedHttp.get.mockRejectedValueOnce(new Error("transitions fail"));
    let ch: any;
    let tr: any;
    await act(async () => {
      ch = await result.current.fetchTicketChangelog("T-1");
      tr = await result.current.fetchTransitions("T-1");
    });
    expect(ch).toBeNull();
    expect(tr).toEqual([]);

    // 6. deleteAttachment non-ok branch after handleResponse
    let okChecks = 0;
    mockedHttp.delete.mockResolvedValueOnce({
      get ok() {
        return okChecks++ === 0;
      },
      status: 200,
      json: async () => ({ detail: "Delete rejected" }),
    } as any);
    let delRes: any;
    await act(async () => {
      delRes = await result.current.deleteAttachment("T-1", "att-1", "f.txt");
    });
    expect(delRes).toEqual({ success: false, message: "Delete rejected" });

    // 7. fetchCounts in-flight deduplication and cache hit
    const dateSpy = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 999999);
    let resolveCounts!: (v: any) => void;
    mockedHttp.get.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveCounts = res;
        })
    );
    let p1!: Promise<any>;
    let p2!: Promise<any>;
    await act(async () => {
      p1 = result.current.fetchCounts();
      p2 = result.current.fetchCounts();
      resolveCounts({
        ok: true,
        status: 200,
        json: async () => ({ success: true, counts: { total: 5, open: 3 } }),
      });
      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1).toEqual({ total: 5, open: 3 });
      expect(r2).toEqual({ total: 5, open: 3 });
    });

    // Immediate second call hits countsCache
    let cachedCounts: any;
    await act(async () => {
      cachedCounts = await result.current.fetchCounts();
    });
    expect(cachedCounts).toEqual({ total: 5, open: 3 });

    dateSpy.mockRestore();
    jest.useRealTimers();
  });

  it("fetches available labels and updates ticket labels via feature endpoints", async () => {
    const { result } = renderHook(() => useTicketService());

    // 1. fetchAvailableLabels success
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, labels: ["urgent", "customer priority"] }),
    } as any);

    let labels: string[] = [];
    await act(async () => {
      labels = await result.current.fetchAvailableLabels();
    });
    expect(labels).toEqual(["urgent", "customer priority"]);
    expect(mockedHttp.get).toHaveBeenCalledWith("/api/jira/labels");

    // 2. fetchAvailableLabels error fallback
    mockedHttp.get.mockRejectedValueOnce(new Error("Labels fetch error"));
    await act(async () => {
      labels = await result.current.fetchAvailableLabels();
    });
    expect(labels).toEqual([]);

    // 3. updateTicketLabels success
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, labels: ["urgent", "new label"] }),
    } as any);

    let updatedLabels: any = null;
    await act(async () => {
      updatedLabels = await result.current.updateTicketLabels("UN-100", ["urgent", "new label"]);
    });
    expect(updatedLabels).toEqual({ labels: ["urgent", "new label"], status: "success" });
    expect(mockedHttp.put).toHaveBeenCalledWith("/api/jira/tickets/UN-100/labels", {
      labels: ["urgent", "new label"],
    });

    // 3b. updateTicketLabels partial_success returns partial-success status
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 207,
      json: async () => ({
        success: false,
        partial_success: true,
        labels: ["urgent", "new label"],
        error: "DynamoDB sync pending",
      }),
    } as any);

    let partialResult: any = null;
    await act(async () => {
      partialResult = await result.current.updateTicketLabels("UN-100", ["urgent", "new label"]);
    });
    expect(partialResult).toEqual({
      labels: ["urgent", "new label"],
      status: "partial-success",
      warning: "DynamoDB sync pending",
    });

    // 4. updateTicketLabels failure throws
    mockedHttp.put.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: "Only Support Requests support custom labels." }),
    } as any);

    await act(async () => {
      await expect(
        result.current.updateTicketLabels("UN-100", ["bad"])
      ).rejects.toThrow("Only Support Requests support custom labels.");
    });
  });
});
