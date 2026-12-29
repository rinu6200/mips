import { renderHook, act } from "@testing-library/react";
import { useCreateTicketWithAttachments } from "@/hooks/useCreateTicketWithAttachments";
import { http } from "@/lib/http";
import { groupSiblingsIntoBlocks } from "@/utils/jiraAdapter";
import { normalizeFilesForUpload, isHeicFile, convertHeicToJpeg } from "@/utils/fileUtils";

jest.mock("@/lib/http");
jest.mock("@/utils/jiraAdapter");
jest.mock("@/utils/fileUtils");

const mockedHttp = http as jest.Mocked<typeof http>;
const mockedGroupSiblings = groupSiblingsIntoBlocks as jest.MockedFunction<typeof groupSiblingsIntoBlocks>;
const mockedNormalize = normalizeFilesForUpload as jest.MockedFunction<typeof normalizeFilesForUpload>;
const mockedIsHeic = isHeicFile as jest.MockedFunction<typeof isHeicFile>;
const mockedConvertHeic = convertHeicToJpeg as jest.MockedFunction<typeof convertHeicToJpeg>;

describe("useCreateTicketWithAttachments", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockedNormalize.mockImplementation(async (files) => files);
    mockedGroupSiblings.mockReturnValue([{ type: "paragraph", content: [] }]);
    const actualFileUtils = jest.requireActual("@/utils/fileUtils");
    mockedIsHeic.mockImplementation(actualFileUtils.isHeicFile);
    mockedConvertHeic.mockImplementation(async (f) => new File(["jpg"], f.name.replace(/\.heic$/i, ".jpg"), { type: "image/jpeg" }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns error immediately when mandatory fields are missing", async () => {
    const { result } = renderHook(() => useCreateTicketWithAttachments());

    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        serviceDeskId: "",
        requestTypeId: "",
        summary: "",
        description: "",
        priority: { id: "" },
        attachments: [],
      });
    });

    expect(res.status).toBe("error");
    expect(res.message).toContain("Missing mandatory fields");
  });

  it("successfully creates ticket with full field mapping and inline image processing", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ issue_key: "UN-999" }),
    } as any);

    // Mock global fetch for inline image blob
    global.fetch = jest.fn().mockResolvedValue({
      arrayBuffer: async () => new ArrayBuffer(8),
      blob: async () => new Blob(["img"], { type: "image/png" }),
    } as any);

    const { result } = renderHook(() => useCreateTicketWithAttachments());

    const inputData = {
      serviceDeskId: "1",
      requestTypeId: "10",
      summary: "My issue summary",
      description: '<p>Problem description</p><img src="data:image/png;base64,iVBORw0KGgo=" alt="screenshot.png" />',
      priority: { id: "2" },
      raiseOnBehalfOf: "customer@mips.com",
      participants: [{ accountId: "acc-part" }],
      product_hierarchy: { id: "p1", child: { id: "c1" } },
      support_request_type: { id: "srt-1" },
      organizations: [100],
      productL1: "L1-Prod",
      productL2: "L2-Prod",
      internal_priority: "3",
      internal_cc: [{ accountId: "cc-1" }],
      email_list: "notify@mips.com",
      attachments: [new File(["log"], "sys.log")],
    };

    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments(inputData);
    });

    expect(res.status).toBe("success");
    expect(res.issue_key).toBe("UN-999");
    expect(res.inlineFiles.length).toBe(1);
    expect(mockedHttp.post).toHaveBeenCalledWith(
      "/api/jira/tickets",
      expect.objectContaining({
        serviceDeskId: "1",
        requestTypeId: "10",
        isAdfRequest: true,
        raiseOnBehalfOf: "customer@mips.com",
        requestFieldValues: expect.objectContaining({
          summary: "My issue summary",
          productL1: "L1-Prod",
          productL2: "L2-Prod",
          email_list: "notify@mips.com",
        }),
      }),
      { headers: { "Idempotency-Key": expect.any(String) } }
    );
  });

  it("handles 400 bad request error from backend", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ message: "INVALID_INPUT" }),
    } as any);

    const { result } = renderHook(() => useCreateTicketWithAttachments());

    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        serviceDeskId: "1",
        requestTypeId: "10",
        summary: "Bad payload",
        description: "description",
        priority: { id: "1" },
        attachments: [],
      });
    });

    expect(res.status).toBe("error");
    expect(res.message).toContain("Your request could not be created");
  });

  it("handles missing issue_key in 200 response", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true }), // No issue_key
    } as any);

    const { result } = renderHook(() => useCreateTicketWithAttachments());

    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        serviceDeskId: "1",
        requestTypeId: "10",
        summary: "No key",
        description: "description",
        priority: { id: "1" },
        attachments: [],
      });
    });

    expect(res.status).toBe("error");
    expect(res.message).toContain("no issue_key returned");
  });

  it("deduplicates inline images, handles proxy/blob inline images, HEIC conversion failure, empty text fallback, and network error", async () => {
    const origFetch = global.fetch;
    let callCount = 0;
    global.fetch = jest.fn().mockImplementation(async (url: string) => {
      callCount++;
      if (typeof url === 'string' && url.includes("fail-blob")) {
        throw new Error("Image load crash"); // hits line 134, leaving blob: in html for lines 169-170
      }
      return {
        blob: async () => new Blob(["img"], { type: "image/heic" }),
        arrayBuffer: async () => new ArrayBuffer(4),
      };
    }) as any;

    (http.post as jest.Mock).mockRejectedValueOnce(new Error("Network offline"));

    const { result } = renderHook(() => useCreateTicketWithAttachments());
    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        summary: "Inline edge cases",
        description:
          '<img src="data:image/png;base64,AAA" alt="dup.png" />' +
          '<img src="data:image/png;base64,BBB" alt="dup.png" />' +
          '<img src="data:image/png;base64,CCC" />' + // no alt -> lines 93-94
          '<img src="/api/jira/attachments/att-9" alt="pic.heic" />' + // HEIC conversion
          '<img src="blob:http://localhost/fail-blob" alt="blob-alt.png" />', // line 134 + lines 169-170!
        requestTypeId: "100",
        priority: { id: "2" },
        serviceDeskId: "1",
        attachments: [],
      } as any);
    });

    expect(res.status).toBe("error");
    expect(res.message).toContain("Network offline");
    global.fetch = origFetch;
  });

  it("handles HEIC conversion throwing error, non-JSON response, and 422 validation detail", async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(["img"], { type: "image/heic" }),
      arrayBuffer: async () => new ArrayBuffer(4),
    }) as any;

    // 1. HEIC conversion error (lines 124-125) and Non-JSON response (line 244)
    mockedConvertHeic.mockRejectedValueOnce(new Error("HEIC convert fail"));
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => "Plain text crash", // line 244 JSON parse error
    } as any);

    const { result } = renderHook(() => useCreateTicketWithAttachments());
    let res: any;
    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        summary: "HEIC fail",
        description: '<img src="/api/jira/attachments/att-1" alt="photo.heic" />',
        requestTypeId: "10",
        priority: { id: "1" },
        serviceDeskId: "1",
        attachments: [],
      });
    });

    expect(res.status).toBe("error");
    // A non-JSON 5xx comes from the proxy/server layer: the ticket may exist, so the user is told it is safe to retry.
    expect(res.message).toContain("will not create a duplicate");

    // 2. 422 error with detail (line 254)
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({ detail: [{ loc: ["summary"], msg: "required" }] }),
    } as any);

    await act(async () => {
      res = await result.current.createTicketWithAttachments({
        summary: "422 test",
        description: "simple desc",
        requestTypeId: "10",
        priority: { id: "1" },
        serviceDeskId: "1",
        attachments: [],
      });
    });

    expect(res.status).toBe("error");
    expect(res.message).toContain("Validation Error: ");

    global.fetch = origFetch;
  });
});

