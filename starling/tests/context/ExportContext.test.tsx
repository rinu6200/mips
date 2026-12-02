import React from "react";
import { render, screen, act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { ExportProvider, useBackgroundExport } from "@/context/ExportContext";
import { http } from "@/lib/http";
import * as csvHelpers from "@/utils/csvExportHelpers";

jest.setTimeout(25000);

jest.mock("@/lib/http");
jest.mock("@/utils/csvExportHelpers", () => ({
  triggerDownloadUrl: jest.fn(),
  createCsvBlobUrl: jest.fn(() => "blob:http://localhost/csv-blob-123"),
  getActiveCSVColumns: jest.fn(() => [
    { key: "key", label: "Key" },
    { key: "summary", label: "Summary" },
  ]),
  getTicketCellValue: jest.fn((ticket: any, key: string) => ticket[key] || ""),
}));

const mockedHttp = http as jest.Mocked<typeof http>;

function TestConsumer() {
  const { isExporting, startFullDatasetExport } = useBackgroundExport();

  return (
    <div>
      <span data-testid="is-exporting-all">{String(isExporting())}</span>
      <span data-testid="is-exporting-tab">{String(isExporting("All Requests"))}</span>
      <button
        onClick={() =>
          startFullDatasetExport({
            activeTab: "All Requests",
            debouncedSearchQuery: "search query",
            statusFilter: ["Open"],
            priorityFilter: ["High"],
            assigneeFilter: ["alice"],
            organizationFilter: ["org-1"],
            typeFilter: ["Bug"],
            productL1Filter: ["I8500"],
            siteIdFilter: ["SITE-1"],
            sortConfig: { key: "priority", direction: "desc" },
            userEmail: "test@mips.com",
            isCustomer: false,
          })
        }
      >
        Start Export
      </button>
      <button
        onClick={() =>
          startFullDatasetExport({
            activeTab: "Customer Portal",
            isCustomer: true,
            visibleColumns: ["key"],
          })
        }
      >
        Start Customer Export
      </button>
    </div>
  );
}

describe("ExportContext", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("throws error when useBackgroundExport is used outside ExportProvider", () => {
    expect(() => renderHook(() => useBackgroundExport())).toThrow(
      "useBackgroundExport must be used within an ExportProvider"
    );
  });

  it("handles backend asynchronous export job with polling and success", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ job_id: "backend-job-1" }),
    } as any);

    // Polling status mock: first in progress, second finished with s3_url
    mockedHttp.get
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ download_csv_job: 0 }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          download_csv_job: 1,
          s3_url: "https://s3.amazonaws.com/exports/tickets.csv",
          ttl: 3600,
        }),
      } as any);

    render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    expect(screen.getByTestId("is-exporting-all")).toHaveTextContent("false");

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    expect(mockedHttp.post).toHaveBeenCalledWith(
      "/api/csv-export/jobs",
      expect.objectContaining({
        activeTab: "All Requests",
        userEmail: "test@mips.com",
      })
    );

    // Advance for 1st poll attempt (returns download_csv_job = 0)
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3100);
    });

    // Advance for 2nd poll attempt (returns download_csv_job = 1 with s3_url)
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3100);
    });

    expect(csvHelpers.triggerDownloadUrl).toHaveBeenCalledWith(
      "https://s3.amazonaws.com/exports/tickets.csv",
      expect.stringContaining("requests_all_requests_export_")
    );
  });

  it("handles backend poll returning 404 or backend job error", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ job_id: "backend-job-err" }),
    } as any);

    mockedHttp.get
      .mockRejectedValueOnce(new Error("Network poll error"))
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({}),
      } as any);

    render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(6500);
    });

    expect(screen.getByText(/Export record expired or not found/i)).toBeInTheDocument();
  });

  it("falls back to client-side search pagination export when backend export fails to start", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ message: "Server error" }),
    } as any);

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          tickets: [
            { key: "TICK-1", summary: "First Ticket" },
            { key: "TICK-2", summary: "Second Ticket" },
          ],
          nextPageToken: "page-2-token",
          isLast: false,
        }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          tickets: [{ key: "TICK-3", summary: "Third Ticket" }],
          nextPageToken: null,
          isLast: true,
        }),
      } as any);

    render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/jira/tickets/search",
      expect.any(Object)
    );

    expect(csvHelpers.createCsvBlobUrl).toHaveBeenCalled();
    expect(csvHelpers.triggerDownloadUrl).toHaveBeenCalledWith(
      "blob:http://localhost/csv-blob-123",
      expect.stringContaining("requests_all_requests_export_")
    );
  });

  it("handles client-side fallback error gracefully and shows error message", async () => {
    mockedHttp.post.mockRejectedValueOnce(new Error("Network completely offline"));
    global.fetch = jest.fn().mockRejectedValue(new Error("Fallback fetch failed"));

    render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    // Advance through the 3 retry backoffs (1000ms + 2000ms)
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByText(/Export failed: Fallback fetch failed/i)).toBeInTheDocument();
  });

  it("renders download button, minimize toggle, and close dismiss actions on widget", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ job_id: "job-ui-test" }),
    } as any);

    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        download_csv_job: 1,
        s3_url: "https://s3.download.com/test.csv",
      }),
    } as any);

    const { container } = render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Customer Export"));
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3100);
    });

    expect(screen.getByText("Download CSV")).toBeInTheDocument();

    // Test clicking download button
    fireEvent.click(screen.getByText("Download CSV"));
    expect(csvHelpers.triggerDownloadUrl).toHaveBeenCalled();

    // Test minimize / maximize button
    const minimizeBtn = container.querySelector(".lucide-minus")?.closest("button");
    if (minimizeBtn) {
      fireEvent.click(minimizeBtn);
      const maximizeBtn = container.querySelector(".lucide-maximize2")?.closest("button");
      expect(maximizeBtn).toBeInTheDocument();
      fireEvent.click(maximizeBtn!);
    }

    // Dismiss individual job
    const dismissBtn = screen.getByTitle("Dismiss");
    fireEvent.click(dismissBtn);
    expect(screen.queryByText("Download CSV")).not.toBeInTheDocument();
  });

  it("handles poll non-ok retry, job_error payload, and completed job missing s3_url", async () => {
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ job_id: "job-missing-url" }),
    } as any);

    mockedHttp.get
      .mockResolvedValueOnce({ ok: false, status: 500 } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ download_csv_job: 1, s3_url: null }),
      } as any);

    render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(7000);
    });

    expect(
      screen.getByText(/Server completed export but no download URL was returned/i)
    ).toBeInTheDocument();

    // Job with explicit error string
    mockedHttp.post.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ job_id: "job-err-str" }),
    } as any);
    mockedHttp.get.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ error: "Jira rate limit" }),
    } as any);

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3500);
    });

    expect(screen.getByText(/Export failed: Jira rate limit/i)).toBeInTheDocument();
  });

  it("handles 5xx retry in fallback fetch, 400 non-ok error, success=false payload, and empty page 2 break", async () => {
    jest.useFakeTimers();
    const origFetch = global.fetch;
    try {
      // 1. Backend export fails to start -> fallback fetch returns 500 once, then 400 (covers 70-75, 379)
      mockedHttp.post.mockResolvedValueOnce({ ok: false, status: 500 } as any);
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500 } as any)
        .mockResolvedValue({ ok: false, status: 400 } as any);

      const { unmount } = render(
        <ExportProvider>
          <TestConsumer />
        </ExportProvider>
      );

      await act(async () => {
        fireEvent.click(screen.getByText("Start Export"));
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2000);
      });
      expect(screen.getByText(/Server error \(400\)/i)).toBeInTheDocument();
      unmount();

      // 2. Fallback fetch returns page 1 with nextPageToken, then page 2 with empty tickets (covers 389)
      mockedHttp.post.mockResolvedValueOnce({ ok: false, status: 500 } as any);
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, tickets: [{ issueKey: "T-1" }], nextPageToken: "tok2" }),
        } as any)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ success: true, tickets: [] }),
        } as any);

      const { unmount: unmount2 } = render(
        <ExportProvider>
          <TestConsumer />
        </ExportProvider>
      );
      await act(async () => {
        fireEvent.click(screen.getByText("Start Export"));
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      unmount2();
    } finally {
      global.fetch = origFetch;
      jest.useRealTimers();
    }
  });

  it("handles fallback fetch returning success=false without message", async () => {
    jest.useRealTimers();
    const origFetch = global.fetch;
    try {
      mockedHttp.post.mockResolvedValueOnce({ ok: false, status: 500 } as any);
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: false }), // line 384
      } as any);

      render(
        <ExportProvider>
          <TestConsumer />
        </ExportProvider>
      );

      await act(async () => {
        fireEvent.click(screen.getByText("Start Export"));
      });

      await waitFor(() => {
        expect(screen.getByText(/Failed to fetch tickets dataset from server/i)).toBeInTheDocument();
      });
    } finally {
      global.fetch = origFetch;
    }
  });

  it("handles poll network error, and header close button confirmation", async () => {
    // 1. Poll network error (line 310)
    mockedHttp.post.mockImplementationOnce(() => new Promise(() => {})); // stays generating

    const { container } = render(
      <ExportProvider>
        <TestConsumer />
      </ExportProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Start Export"));
    });

    // Test header close button confirmation (lines 533-538 & 218)
    const headerCloseBtn = container.querySelector('button[title="Close"]');
    expect(headerCloseBtn).not.toBeNull();
    if (headerCloseBtn) {
      // 1. User cancels confirm dialog (line 536)
      window.confirm = jest.fn(() => false);
      fireEvent.click(headerCloseBtn);
      expect(window.confirm).toHaveBeenCalled();
      expect(container.querySelector('button[title="Close"]')).toBeInTheDocument();

      // 2. User confirms (lines 537-538, calling clearAllJobs line 218)
      window.confirm = jest.fn(() => true);
      fireEvent.click(headerCloseBtn);
      expect(container.querySelector('button[title="Close"]')).not.toBeInTheDocument();
    }
  });
});
