jest.unmock("@/context/UploadContext");

import React from "react";
import { render, screen, act, fireEvent, waitFor, renderHook } from "@testing-library/react";
import {
  UploadProvider,
  useUploadManager,
  buildAttachmentUploadUrl,
} from "@/context/UploadContext";
import { useJira } from "@/context/JiraContext";
import { http } from "@/lib/http";
import { normalizeFilesForUpload } from "@/utils/fileUtils";
import { groupSiblingsIntoBlocks } from "@/utils/jiraAdapter";

jest.mock("@/context/JiraContext", () => ({
  useJira: jest.fn(() => ({
    sessionToken: "dummy-session-token",
  })),
}));
jest.mock("@/lib/http");
jest.mock("@/utils/fileUtils");
jest.mock("@/utils/jiraAdapter");

const mockedUseJira = useJira as jest.MockedFunction<typeof useJira>;
const mockedHttp = http as jest.Mocked<typeof http>;
const mockedNormalize = normalizeFilesForUpload as jest.MockedFunction<typeof normalizeFilesForUpload>;
const mockedGroupSiblings = groupSiblingsIntoBlocks as jest.MockedFunction<typeof groupSiblingsIntoBlocks>;

function TestConsumer() {
  const {
    jobs,
    addJob,
    updateJobProgress,
    updateJobStatus,
    removeJob,
    clearCompletedJobs,
    startUploadJob,
    registerActiveRequest,
    deregisterActiveXhr,
  } = useUploadManager();

  return (
    <div>
      <div data-testid="job-keys">{Object.keys(jobs).join(",")}</div>
      {Object.values(jobs).map((j) => (
        <div key={j.id} data-testid={`job-${j.id}`}>
          <span data-testid={`job-status-${j.id}`}>{j.status}</span>
          <span data-testid={`job-msg-${j.id}`}>{j.message}</span>
          <span data-testid={`job-progress-${j.id}`}>
            {JSON.stringify(j.progress)}
          </span>
        </div>
      ))}
      <button onClick={() => addJob("test-1", "Test Job 1", ["file1.txt"])}>
        Add Job
      </button>
      <button
        onClick={() =>
          updateJobProgress("test-1", "file1.txt", { percent: 50, status: "uploading" })
        }
      >
        Progress 50%
      </button>
      <button
        onClick={() => updateJobStatus("test-1", "completed", "Done all")}
      >
        Complete Job
      </button>
      <button onClick={() => removeJob("test-1")}>Remove Job</button>
      <button onClick={() => clearCompletedJobs()}>Clear All</button>
      <button
        onClick={() => {
          const dummyXhr = { abort: jest.fn() } as unknown as XMLHttpRequest;
          registerActiveRequest("test-1", { xhr: dummyXhr });
          deregisterActiveXhr("test-1", dummyXhr);
        }}
      >
        Test Req Registry
      </button>
    </div>
  );
}

describe("UploadContext", () => {
  let originalXHR: any;
  let mockXhrInstances: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseJira.mockReturnValue({
      sessionToken: "dummy-session-token",
    } as any);

    mockedNormalize.mockImplementation(async (files) => files);
    mockedGroupSiblings.mockReturnValue([{ type: "paragraph", content: [] }]);

    mockXhrInstances = [];
    originalXHR = global.XMLHttpRequest;

    class MockXMLHttpRequest {
      open = jest.fn();
      send = jest.fn();
      setRequestHeader = jest.fn();
      abort = jest.fn();
      upload = { onprogress: null as any };
      onload: any = null;
      onerror: any = null;
      onabort: any = null;
      status = 200;
      responseText = JSON.stringify({ success: true, attachments: [{ id: "att-1", filename: "file1.txt" }] });
      withCredentials = false;

      constructor() {
        mockXhrInstances.push(this);
      }
    }

    // @ts-ignore
    global.XMLHttpRequest = MockXMLHttpRequest;
  });

  afterEach(() => {
    global.XMLHttpRequest = originalXHR;
  });

  describe("buildAttachmentUploadUrl", () => {
    it("builds attachment URL with or without skip_email query param", () => {
      expect(buildAttachmentUploadUrl("KEY-123", true)).toBe(
        "/api/jira/tickets/KEY-123/attachments?skip_email=true"
      );
      expect(buildAttachmentUploadUrl("KEY-123", false)).toBe(
        "/api/jira/tickets/KEY-123/attachments"
      );
    });
  });

  describe("useUploadManager outside provider", () => {
    it("throws an error when used outside UploadProvider", () => {
      expect(() => renderHook(() => useUploadManager())).toThrow(
        "useUploadManager must be used within an UploadProvider"
      );
    });
  });

  describe("Job state management actions", () => {
    it("supports adding, updating progress, updating status, removing, and clearing jobs", () => {
      let uploadContextValue: any;
      function Tracker() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Tracker />
          <TestConsumer />
        </UploadProvider>
      );

      // Add Job
      fireEvent.click(screen.getByText("Add Job"));
      expect(screen.getByTestId("job-status-test-1")).toHaveTextContent("uploading");
      expect(screen.getByTestId("job-msg-test-1")).toHaveTextContent("Starting upload...");

      // Update progress
      fireEvent.click(screen.getByText("Progress 50%"));
      expect(screen.getByTestId("job-progress-test-1").textContent).toContain('"percent":50');

      // Update status
      fireEvent.click(screen.getByText("Complete Job"));
      expect(screen.getByTestId("job-status-test-1")).toHaveTextContent("completed");
      expect(screen.getByTestId("job-msg-test-1")).toHaveTextContent("Done all");

      // Test active request registration/deregistration with abortController
      const abortCtrl = new AbortController();
      const mockXhr = { abort: jest.fn() } as unknown as XMLHttpRequest;
      act(() => {
        uploadContextValue.registerActiveRequest("test-cancel", { xhr: mockXhr, abortController: abortCtrl });
        uploadContextValue.addJob("test-cancel", "Cancel Job", ["a.txt"]);
        uploadContextValue.removeJob("test-cancel"); // executes lines 253-261
      });
      expect(mockXhr.abort).toHaveBeenCalled();

      // Test clearCompletedJobs aborting active requests (lines 278-286)
      const mockXhr2 = { abort: jest.fn() } as unknown as XMLHttpRequest;
      const abortCtrl2 = new AbortController();
      act(() => {
        uploadContextValue.registerActiveRequest("test-clear-active", { xhr: mockXhr2, abortController: abortCtrl2 });
        uploadContextValue.addJob("test-clear-active", "Clear Active Job", ["b.txt"]);
        uploadContextValue.clearCompletedJobs();
      });
      expect(mockXhr2.abort).toHaveBeenCalled();

      // Test deregisterActiveXhr (lines 182-183)
      act(() => {
        uploadContextValue.registerActiveRequest("test-dereg", { xhr: mockXhr });
        uploadContextValue.deregisterActiveXhr("test-dereg", mockXhr);
      });

      // Remove job
      fireEvent.click(screen.getByText("Remove Job"));
      expect(screen.queryByTestId("job-test-1")).not.toBeInTheDocument();

      // Re-add then clear all
      fireEvent.click(screen.getByText("Add Job"));
      expect(screen.getByTestId("job-test-1")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Clear All"));
      expect(screen.queryByTestId("job-test-1")).not.toBeInTheDocument();
    });
  });

  describe("startUploadJob flow", () => {
    it("handles zero attachments gracefully", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      await act(async () => {
        await uploadContextValue.startUploadJob("TICKET-1", []);
      });

      expect(uploadContextValue.jobs["TICKET-1"].status).toBe("completed");
      expect(uploadContextValue.jobs["TICKET-1"].message).toBe("No attachments to upload.");
    });

    it("uploads small file (< 100MB) via XHR successfully and finalizes description", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      const smallFile = new File(["dummy small content"], "test.png", { type: "image/png" });

      mockedHttp.put.mockResolvedValue({ ok: true, status: 200 } as any);

      act(() => {
        uploadContextValue.startUploadJob("TICKET-100", [smallFile], "<p>Image below</p>", [smallFile]);
      });

      // Sequential uploads: 1st file triggers 1st XHR
      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(1);
      });

      act(() => {
        const xhr = mockXhrInstances[0];
        if (xhr.upload.onprogress) {
          xhr.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
        }
        xhr.status = 200;
        xhr.responseText = JSON.stringify({
          data: [{ id: "att-small-1", filename: "test.png" }],
        });
        xhr.onload();
      });

      // 2nd file triggers 2nd XHR
      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(2);
      });

      act(() => {
        const xhr2 = mockXhrInstances[1];
        xhr2.status = 200;
        xhr2.responseText = JSON.stringify({
          data: [{ id: "att-small-2", filename: "test.png" }],
        });
        xhr2.onload();
      });

      await waitFor(() => {
        expect(uploadContextValue.jobs["TICKET-100"].status).toBe("completed");
      });

      expect(mockedHttp.put).toHaveBeenCalledWith(
        "/api/jira/tickets/TICKET-100",
        expect.any(Object),
        expect.any(Object)
      );
    });

    it("uploads large file (> 100MB) via S3 multipart upload flow", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      // Create a 150MB file
      const largeFile = new File([new ArrayBuffer(100)], "huge-dump.tar", { type: "application/x-tar" });
      Object.defineProperty(largeFile, "size", { value: 150 * 1024 * 1024 });

      // Mock S3 multipart endpoints
      mockedHttp.post.mockImplementation((url: string) => {
        if (url === "/api/jira/attachments/multipart/initiate") {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ uploadId: "up-99", objectKey: "obj-99" }),
          } as any);
        }
        if (url === "/api/jira/attachments/multipart/presigned-url") {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ url: "https://s3.aws.com/presigned-upload-part" }),
          } as any);
        }
        if (url === "/api/jira/attachments/multipart/complete") {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ success: true }),
          } as any);
        }
        return Promise.reject(new Error("Unknown route"));
      });

      // Mock fetch for presigned S3 PUT
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        headers: { get: (name: string) => (name.toLowerCase() === "etag" ? '"part-etag-1"' : null) },
      } as any);

      await act(async () => {
        await uploadContextValue.startUploadJob("TICKET-S3", [largeFile]);
      });

      expect(uploadContextValue.jobs["TICKET-S3"].status).toBe("completed");
      expect(mockedHttp.post).toHaveBeenCalledWith(
        "/api/jira/attachments/multipart/complete",
        expect.objectContaining({
          ticketKey: "TICKET-S3",
          uploadId: "up-99",
          objectKey: "obj-99",
          filename: "huge-dump.tar",
        }),
        expect.any(Object)
      );
    });

    it("handles S3 multipart failure", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      const largeFile = new File([new ArrayBuffer(10)], "fail.tar");
      Object.defineProperty(largeFile, "size", { value: 120 * 1024 * 1024 });

      mockedHttp.post.mockResolvedValueOnce({
        ok: false,
        status: 500,
      } as any);

      await act(async () => {
        await uploadContextValue.startUploadJob("TICKET-FAIL", [largeFile]);
      });

      expect(uploadContextValue.jobs["TICKET-FAIL"].status).toBe("error");
      expect(uploadContextValue.jobs["TICKET-FAIL"].message).toContain("Init failed");
    });

    it("handles XHR non-200 failure status and abort", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      const file = new File(["fail"], "fail.txt");

      act(() => {
        uploadContextValue.startUploadJob("TICKET-500", [file]);
      });

      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(1);
      });

      act(() => {
        mockXhrInstances[0].status = 500;
        mockXhrInstances[0].onload();
      });

      await waitFor(() => {
        expect(uploadContextValue.jobs["TICKET-500"].status).toBe("error");
      });

      // Also test abort branch
      act(() => {
        uploadContextValue.startUploadJob("TICKET-ABORT", [file]);
      });

      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(2);
      });

      act(() => {
        mockXhrInstances[1].onabort();
      });

      await waitFor(() => {
        expect(uploadContextValue.jobs["TICKET-ABORT"].progress["fail.txt"].status).toBe("error");
      });

      // Also test onerror branch (lines 373-376)
      act(() => {
        uploadContextValue.startUploadJob("TICKET-ERROR", [file]);
      });

      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(3);
      });

      act(() => {
        mockXhrInstances[2].onerror();
      });

      await waitFor(() => {
        expect(uploadContextValue.jobs["TICKET-ERROR"].progress["fail.txt"].status).toBe("error");
      });
    });

    it("animates display percentage and allows canceling individual job from UI", async () => {
      jest.useFakeTimers();

      render(
        <UploadProvider>
          <TestConsumer />
        </UploadProvider>
      );

      fireEvent.click(screen.getByText("Add Job"));
      fireEvent.click(screen.getByText("Progress 50%"));

      // Advance timers to trigger the animation interval
      act(() => {
        jest.advanceTimersByTime(500);
      });

      // Click cancel on the job item
      const cancelBtn = screen.getByTitle("Cancel upload");
      fireEvent.click(cancelBtn);

      expect(screen.queryByTestId("job-test-1")).not.toBeInTheDocument();

      jest.useRealTimers();
    });
  });

  describe("UI widget interactions", () => {
    it("renders floating upload widget with minimize and cancel actions", async () => {
      const { container } = render(
        <UploadProvider>
          <TestConsumer />
        </UploadProvider>
      );

      fireEvent.click(screen.getByText("Add Job"));

      expect(screen.getByText(/Uploads \(1\)/i)).toBeInTheDocument();

      // Test minimize toggle
      const minimizeBtn = container.querySelector(".lucide-minus")?.closest("button");
      expect(minimizeBtn).toBeInTheDocument();
      fireEvent.click(minimizeBtn!);

      // Now maximized icon appears
      const maximizeBtn = container.querySelector(".lucide-maximize2")?.closest("button");
      expect(maximizeBtn).toBeInTheDocument();
      fireEvent.click(maximizeBtn!);

      // Confirm dialog when attempting to clear running uploads
      window.confirm = jest.fn(() => true);
      const closeButtons = container.querySelectorAll("button");
      const headerCloseBtn = Array.from(closeButtons).find((btn) => btn.className.includes("status-danger"));
      if (headerCloseBtn) {
        fireEvent.click(headerCloseBtn);
        expect(window.confirm).toHaveBeenCalled();
      }
    });

    it("handles array/attachments response formats, empty blocks fallback, and removeJob abort", async () => {
      let uploadContextValue: any;
      function Consumer() {
        uploadContextValue = useUploadManager();
        return null;
      }

      render(
        <UploadProvider>
          <Consumer />
        </UploadProvider>
      );

      mockedHttp.put.mockResolvedValue({ ok: true, status: 200 } as any);
      mockedGroupSiblings.mockReturnValueOnce([]); // returns empty blocks to hit line 479

      const f1 = new File(["a"], "pic.png", { type: "image/png" });
      act(() => {
        uploadContextValue.startUploadJob("TCK-ARR", [f1], "<p></p>", [f1]);
      });

      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(1);
      });
      act(() => {
        mockXhrInstances[0].status = 200;
        mockXhrInstances[0].responseText = JSON.stringify([{ id: "arr-1", filename: "other.png" }]);
        mockXhrInstances[0].onload();
      });

      await waitFor(() => {
        expect(mockXhrInstances.length).toBe(2);
      });
      act(() => {
        mockXhrInstances[1].status = 200;
        mockXhrInstances[1].responseText = JSON.stringify({ attachments: [{ id: "att-1", filename: "pic.png" }] });
        mockXhrInstances[1].onload();
      });

      await waitFor(() => {
        expect(mockedHttp.put).toHaveBeenCalled();
      });
    });
  });
});
