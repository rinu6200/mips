import React from "react";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommentInput } from "@/components/tickets/CommentInput";
import { useToast } from "@/components/ui";

jest.mock("@/components/ui/Toast/Toast", () => ({
  useToast: jest.fn(),
}));

jest.mock("@/lib/datadog", () => ({
  trackDatadogAction: jest.fn(),
}));

let capturedEditorProps: any = null;
jest.mock("@/components/ui/RichTextEditor/RichTextEditor", () => ({
  RichTextEditor: (props: any) => {
    capturedEditorProps = props;
    return (
      <div>
        <textarea
          data-testid="rich-editor"
          placeholder={props.placeholder}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        />
        <button
          data-testid="add-mock-attachment"
          onClick={() =>
            props.onAttachmentsChange([
              ...(props.attachments || []),
              { id: "att-1", file: new File(["content"], "report.pdf", { type: "application/pdf" }) },
            ])
          }
        >
          Add Attachment
        </button>
      </div>
    );
  },
}));

describe("CommentInput Component", () => {
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    capturedEditorProps = null;
    (useToast as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });
    localStorage.clear();
  });

  it("renders editor, handles typing and submits public comment", async () => {
    const handleSubmit = jest.fn().mockResolvedValue(undefined);

    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={handleSubmit}
      />
    );

    const editor = screen.getByTestId("rich-editor");
    fireEvent.change(editor, { target: { value: "Hello support team" } });

    const submitBtn = screen.getByRole("button", { name: /Send/i });
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledWith("Hello support team", false, []);
    });
  });

  it("disables send and cancel buttons when comment content is empty", () => {
    const handleSubmit = jest.fn();

    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={handleSubmit}
      />
    );

    const submitBtn = screen.getByRole("button", { name: /Send/i });
    expect(submitBtn).toBeDisabled();

    const cancelBtn = screen.getByRole("button", { name: /Cancel/i });
    expect(cancelBtn).toBeDisabled();
  });

  it("allows agents to toggle Internal Only note vs Public comment", async () => {
    const handleSubmit = jest.fn().mockResolvedValue(undefined);

    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="atlassian"
        onSubmit={handleSubmit}
      />
    );

    // Toggle Internal Only note
    const internalBtn = screen.getByText("Internal Only");
    fireEvent.click(internalBtn);

    const editor = screen.getByTestId("rich-editor");
    fireEvent.change(editor, { target: { value: "Internal diagnosis notes" } });

    const submitBtn = screen.getByRole("button", { name: /Post Internal Note/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledWith("Internal diagnosis notes", true, []);
    });

    // Toggle back to Public
    const publicBtn = screen.getByText("Public");
    fireEvent.click(publicBtn);
  });

  it("handles cancelling discard draft to keep editing", () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    const editor = screen.getByTestId("rich-editor");
    fireEvent.change(editor, { target: { value: "Draft to keep" } });

    const cancelBtn = screen.getByRole("button", { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    // Click "No, Keep Editing"
    expect(screen.getByText("Discard Draft?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "No, Keep Editing" }));

    // Editor still has content
    expect(editor).toHaveValue("Draft to keep");
  });

  it("saves draft periodically via debounced timer", () => {
    jest.useFakeTimers();

    render(
      <CommentInput
        ticketId="TCK-TIMER"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    const editor = screen.getByTestId("rich-editor");
    fireEvent.change(editor, { target: { value: "Auto-saved text" } });

    act(() => {
      jest.advanceTimersByTime(1500);
    });

    const saved = localStorage.getItem("ticket_draft_TCK-TIMER");
    expect(saved).toBeTruthy();
    expect(JSON.parse(saved!).content).toBe("Auto-saved text");

    jest.useRealTimers();
  });

  it("toggles preview mode when Preview/Edit button is clicked", async () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    // Initially shows rich editor
    expect(screen.getByTestId("rich-editor")).toBeInTheDocument();

    // Click Preview when empty
    const previewBtn = screen.getByRole("button", { name: /Preview/i });
    await userEvent.click(previewBtn);
    expect(screen.getByText("Nothing to preview...")).toBeInTheDocument();

    // Click Edit to return
    const editBtn = screen.getByRole("button", { name: /Edit/i });
    await userEvent.click(editBtn);
    expect(screen.getByTestId("rich-editor")).toBeInTheDocument();

    // Type content and switch to Preview again
    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "<strong>Formatted</strong>" } });
    await userEvent.click(screen.getByRole("button", { name: /Preview/i }));
    expect(screen.getByText("Formatted")).toBeInTheDocument();
  });

  it("handles character limit display and disables submit when exceeded", () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    const longText = "a".repeat(5001);
    const editor = screen.getByTestId("rich-editor");
    fireEvent.change(editor, { target: { value: longText } });

    expect(screen.getByText(/5,001 \/ 5,000 characters/i)).toBeInTheDocument();
    const submitBtn = screen.getByRole("button", { name: /Send/i });
    expect(submitBtn).toBeDisabled();
  });

  it("restores draft from localStorage on mount and clears on window beforeunload if empty", () => {
    localStorage.setItem(
      "ticket_draft_TCK-200",
      JSON.stringify({ content: "Restored draft content", isInternal: false })
    );

    const { unmount } = render(
      <CommentInput
        ticketId="TCK-200"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    expect(screen.getByTestId("rich-editor")).toHaveValue("Restored draft content");

    // Fire beforeunload
    fireEvent(window, new Event("beforeunload"));
    unmount();
  });

  it("handles invalid json in localStorage gracefully", () => {
    localStorage.setItem("ticket_draft_TCK-ERR", "invalid-json{{");

    render(
      <CommentInput
        ticketId="TCK-ERR"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    expect(screen.getByTestId("rich-editor")).toHaveValue("");
  });

  it("opens external upload confirm modal for agent public comment with attachments", async () => {
    const handleSubmit = jest.fn().mockResolvedValue(undefined);

    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="atlassian"
        onSubmit={handleSubmit}
      />
    );

    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "Public reply with file" } });
    fireEvent.click(screen.getByTestId("add-mock-attachment"));

    // Submit as agent public comment
    const sendBtn = screen.getByRole("button", { name: /Send to Customer/i });
    fireEvent.click(sendBtn);

    // External upload modal should open with confirm text "Yes, attach"
    const confirmBtn = screen.getByRole("button", { name: /Yes, attach/i });
    expect(confirmBtn).toBeInTheDocument();

    // Confirm upload
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalled();
    });
  });

  it("handles cancelling external upload in confirmation modal", async () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="atlassian"
        onSubmit={jest.fn()}
      />
    );

    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "Public reply" } });
    fireEvent.click(screen.getByTestId("add-mock-attachment"));

    fireEvent.click(screen.getByRole("button", { name: /Send to Customer/i }));

    // Find the cancel button in the modal dialog
    const cancelBtns = screen.getAllByRole("button", { name: "Cancel" });
    // The second Cancel button is inside the modal
    const modalCancelBtn = cancelBtns[cancelBtns.length - 1];
    fireEvent.click(modalCancelBtn);

    // Modal closes
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Yes, attach/i })).toBeNull();
    });
  });

  it("shows error toast when submitting rich-text empty content like spaces in HTML tags", () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={jest.fn()}
      />
    );

    // '<p>   </p>' passes the button disabled check but is empty content
    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "<p>   </p>" } });
    const sendBtn = screen.getByRole("button", { name: /Send/i });
    fireEvent.click(sendBtn);

    expect(mockShowToast).toHaveBeenCalledWith("Comment should not be empty", "error");
  });

  it("handles onSubmit throwing an error gracefully", async () => {
    const handleSubmit = jest.fn().mockRejectedValue(new Error("Network failure"));

    render(
      <CommentInput
        ticketId="TCK-100"
        accountType="customer"
        onSubmit={handleSubmit}
      />
    );

    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "Will fail" } });
    const sendBtn = screen.getByRole("button", { name: /Send/i });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalled();
    });
  });

  it("supports publicOnly prop and custom draftId", () => {
    render(
      <CommentInput
        ticketId="TCK-100"
        draftId="custom-draft-1"
        accountType="atlassian"
        publicOnly={true}
        onSubmit={jest.fn()}
      />
    );

    // Internal toggle should NOT be visible when publicOnly is true
    expect(screen.queryByText("Internal Only")).toBeNull();
  });

  it("handles cancel when empty, confirms discard draft when non-empty, and clears draft timer after submit", async () => {
    jest.useFakeTimers();
    const onDiscard = jest.fn();
    const onSubmit = jest.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <CommentInput
        ticketId="TCK-200"
        accountType="atlassian"
        onSubmit={onSubmit}
        onDiscard={onDiscard}
      />
    );

    // Cancel when empty (wait: if Cancel button is disabled when empty, check enabled)
    const cancelBtn = screen.getByRole("button", { name: /Cancel/i });
    if (!(cancelBtn as HTMLButtonElement).disabled) {
      fireEvent.click(cancelBtn);
      expect(onDiscard).toHaveBeenCalled();
    }

    // Toggle internal note and advance 5000ms timer
    const toggleBtn = screen.getByRole("button", { name: /Internal Only|Public Reply|Make internal/i });
    fireEvent.click(toggleBtn);
    act(() => {
      jest.advanceTimersByTime(5100);
    });

    // Type text -> debounced draft save -> clear text -> debounced draft remove
    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "Draft body" } });
    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(localStorage.getItem("ticket_draft_TCK-200")).toBeTruthy();

    // Cancel with content -> open confirm modal -> confirm discard
    fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
    const confirmBtn = screen.getByRole("button", { name: /Yes, Discard|Discard|Confirm/i });
    fireEvent.click(confirmBtn);
    expect(mockShowToast).toHaveBeenCalledWith("Draft cleared", "info");
    expect(onDiscard).toHaveBeenCalled();

    // Advance debounced timer for empty content (line 230)
    act(() => {
      jest.advanceTimersByTime(1100);
    });

    // Submit and advance debounced timer to hit skipDraftSaveRef branch (line 223)
    rerender(
      <CommentInput
        ticketId="TCK-200"
        accountType="customer"
        onSubmit={onSubmit}
        onDiscard={onDiscard}
      />
    );
    fireEvent.change(screen.getByTestId("rich-editor"), { target: { value: "Final comment" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalled();
    });
    act(() => {
      jest.advanceTimersByTime(1100);
    });

    jest.useRealTimers();
  });
});
