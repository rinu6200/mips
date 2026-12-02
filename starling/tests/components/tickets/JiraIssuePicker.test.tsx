import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { JiraIssuePicker } from "@/components/tickets/JiraIssuePicker";
import { http } from "@/lib/http";

jest.mock("@/lib/http", () => ({
  http: {
    get: jest.fn(),
  },
}));

describe("JiraIssuePicker", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (http.get as jest.Mock).mockResolvedValue({
      json: async () => ({ success: true, issues: [] }),
    });
  });

  it("renders input with placeholder and selected chips", () => {
    const selected = [
      { key: "TCK-1", summary: "Issue 1", issueType: "Bug" },
      { key: "TCK-2", summary: "Issue 2", issueType: "Task" },
    ];
    const handleChange = jest.fn();

    render(
      <JiraIssuePicker
        ticketKey="TCK-999"
        selectedIssues={selected}
        onChange={handleChange}
      />
    );

    expect(screen.getByText("TCK-1")).toBeInTheDocument();
    expect(screen.getByText("TCK-2")).toBeInTheDocument();

    // Remove first chip
    const removeBtns = screen.getAllByRole("button");
    fireEvent.click(removeBtns[0]);
    expect(handleChange).toHaveBeenCalledWith([selected[1]]);
  });

  it("fetches and displays options when focused and user types", async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      json: async () => ({
        success: true,
        issues: [
          { key: "TCK-10", summary: "Compiler error", issueType: "Bug" },
          { key: "TCK-20", summary: "Docs update", issueType: "Task" },
        ],
      }),
    });

    const handleChange = jest.fn();
    render(
      <JiraIssuePicker
        ticketKey="TCK-999"
        selectedIssues={[]}
        onChange={handleChange}
      />
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/tickets/TCK-999/search-linkable-issues"),
        expect.any(Object)
      );
    });

    await waitFor(() => {
      expect(screen.getByText("TCK-10")).toBeInTheDocument();
      expect(screen.getByText("Compiler error")).toBeInTheDocument();
    });

    // Toggle TCK-10
    fireEvent.click(screen.getByText("TCK-10"));
    expect(handleChange).toHaveBeenCalledWith([
      { key: "TCK-10", summary: "Compiler error", issueType: "Bug" },
    ]);
  });

  it("handles pasting a Jira URL or key", async () => {
    (http.get as jest.Mock).mockResolvedValue({
      json: async () => ({
        success: true,
        issues: [{ key: "TCK-88", summary: "Pasted item", issueType: "Story" }],
      }),
    });

    render(
      <JiraIssuePicker
        ticketKey="TCK-999"
        selectedIssues={[]}
        onChange={jest.fn()}
      />
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.focus(input);

    fireEvent.paste(input, {
      clipboardData: {
        getData: () => "https://jira.mips.com/browse/TCK-88",
      },
    });

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining("query=TCK-88"),
        expect.any(Object)
      );
    });
  });

  it("handles backspace to delete last chip and escape to close", () => {
    const selected = [{ key: "TCK-1", summary: "Issue 1", issueType: "Bug" }];
    const handleChange = jest.fn();

    render(
      <JiraIssuePicker
        ticketKey="TCK-999"
        selectedIssues={selected}
        onChange={handleChange}
      />
    );

    const input = screen.getByPlaceholderText("Add more...");
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(handleChange).toHaveBeenCalledWith([]);

    fireEvent.keyDown(input, { key: "Escape" });
  });

  it("sorts issues by relevance, handles Enter key, clearSearch, outside mousedown, and fetch errors", async () => {
    const handleChange = jest.fn();

    // 1. Relevance sorting + Enter key + clearSearch + outside click
    (http.get as jest.Mock).mockResolvedValue({
      json: async () => ({
        success: true,
        issues: [
          { key: "OTHER-9", summary: "Other", issueType: "Bug" },
          { key: "X-TCK-1", summary: "Contains", issueType: "Bug" },
          { key: "TCK-10", summary: "Prefix num 10", issueType: "Bug" },
          { key: "TCK-2", summary: "Prefix num 2", issueType: "Bug" },
          { key: "TCK-1", summary: "Exact", issueType: "Bug" },
        ],
      }),
    });

    render(
      <div>
        <div data-testid="outside">Outside</div>
        <JiraIssuePicker ticketKey="TCK-999" selectedIssues={[]} onChange={handleChange} />
      </div>
    );

    const input = screen.getByPlaceholderText(/Search by ticket ID/i);
    fireEvent.click(input.parentElement!);
    fireEvent.change(input, { target: { value: "OTHER" } });

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining("query=OTHER"),
        expect.any(Object)
      );
    });

    // Enter selects first sorted option (OTHER-9)
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handleChange).toHaveBeenCalledWith([
      { key: "OTHER-9", summary: "Other", issueType: "Bug" },
    ]);

    // Clear search button
    const clearBtn = document.querySelector("button");
    if (clearBtn) fireEvent.click(clearBtn);

    // Outside mousedown closes dropdown
    fireEvent.mouseDown(screen.getByTestId("outside"));

    // 2. success: false and network error
    (http.get as jest.Mock).mockResolvedValueOnce({ json: async () => ({ success: false }) });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "FAIL" } });
    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining("query=FAIL"), expect.any(Object));
    });

    (http.get as jest.Mock).mockRejectedValueOnce(new Error("Network down"));
    fireEvent.change(input, { target: { value: "ERR" } });
    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining("query=ERR"), expect.any(Object));
    });

    // AbortError branch (line 125)
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    (http.get as jest.Mock).mockRejectedValueOnce(abortErr);
    fireEvent.change(input, { target: { value: "ABORT" } });
    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining("query=ABORT"), expect.any(Object));
    });
  });

  it("handles project filter, unselecting an issue, clicking checkbox, and clearSearch icon", async () => {
    const selected = [{ key: "TCK-1", summary: "Issue 1", issueType: "Bug" }];
    const handleChange = jest.fn();

    (http.get as jest.Mock).mockResolvedValue({
      json: async () => ({
        success: true,
        issues: [
          { key: "TCK-10", summary: "Issue 10", issueType: "Bug" },
          { key: "TCK-2", summary: "Issue 2", issueType: "Task" },
          { key: "TCK-1", summary: "Issue 1", issueType: "Bug" },
        ],
      }),
    });

    render(
      <JiraIssuePicker
        ticketKey="TCK-999"
        project="STAR"
        selectedIssues={selected}
        onChange={handleChange}
        excludeKeys={["EX-1", ""]}
      />
    );

    const input = screen.getByPlaceholderText(/Add more\.\.\./i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "TCK" } });

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith(
        expect.stringContaining("project=STAR"),
        expect.any(Object)
      );
    });

    // Check dropdown items rendered
    await screen.findByText("TCK-2");

    // Click clear button (XCircle button)
    const allButtons = screen.getAllByRole("button");
    const clearBtn = allButtons[allButtons.length - 1];
    fireEvent.click(clearBtn);
    expect(input).toHaveValue("");

    // Now re-open or focus and click items
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "TCK" } });
    await screen.findByText("TCK-2");

    // Toggle selected item (TCK-1) to unselect it (line 171)
    const checkedRows = screen.getAllByText("TCK-1");
    // Click the dropdown option for TCK-1
    fireEvent.click(checkedRows[checkedRows.length - 1]);
    expect(handleChange).toHaveBeenCalledWith([]);

    // Checkbox click directly (lines 323-326)
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThan(0);
    fireEvent.click(checkboxes[0]);
    expect(handleChange).toHaveBeenCalled();
  });
});
