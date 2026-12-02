import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Ensure window.indexedDB exists before CommentInput is required
Object.defineProperty(window, "indexedDB", {
  configurable: true,
  writable: true,
  value: {},
});

const mockToArray = jest.fn();
const mockPut = jest.fn();
const mockBulkDelete = jest.fn();

jest.mock("dexie", () => {
  return class MockDexie {
    draftAttachments = {
      where: jest.fn(() => ({
        equals: jest.fn(() => ({
          toArray: mockToArray,
        })),
      })),
      put: mockPut,
      bulkDelete: mockBulkDelete,
    };
    version() {
      return { stores: jest.fn() };
    }
  };
});

jest.mock("@/components/ui/Toast/Toast", () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

jest.mock("@/lib/datadog", () => ({
  trackDatadogAction: jest.fn(),
}));

jest.mock("@/components/ui/RichTextEditor/RichTextEditor", () => ({
  RichTextEditor: (props: any) => (
    <div>
      <textarea
        data-testid="rich-editor"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <button
        data-testid="add-att"
        onClick={() =>
          props.onAttachmentsChange([
            ...(props.attachments || []),
            { id: "new-att", file: new File(["x"], "new.pdf", { type: "application/pdf" }) },
          ])
        }
      >
        Add
      </button>
      <button
        data-testid="clear-atts"
        onClick={() => props.onAttachmentsChange([])}
      >
        Clear
      </button>
      <div data-testid="att-count">{(props.attachments || []).length}</div>
    </div>
  ),
}));

const { CommentInput } = require("@/components/tickets/CommentInput");

describe("CommentInput IndexedDB draft persistence", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it("loads restored attachments from IndexedDB, syncs additions (including put errors), deletes removed, and resets on ticketId change", async () => {
    const restoredFile = new File(["restored"], "restored.txt", { type: "text/plain" });
    mockToArray
      .mockResolvedValueOnce([{ id: "old-att", ticketId: "TCK-1", file: restoredFile }]) // initial load
      .mockResolvedValueOnce([{ id: "old-att", ticketId: "TCK-1", file: restoredFile }]) // sync after load
      .mockResolvedValueOnce([{ id: "old-att", ticketId: "TCK-1", file: restoredFile }]) // sync after add
      .mockResolvedValueOnce([{ id: "old-att", ticketId: "TCK-1", file: restoredFile }]) // sync after clear
      .mockRejectedValueOnce(new Error("load failed")); // load after ticketId change

    mockPut.mockRejectedValueOnce(new Error("quota exceeded")).mockResolvedValue(undefined);
    mockBulkDelete.mockResolvedValue(undefined);

    const { rerender } = render(
      <CommentInput ticketId="TCK-1" accountType="customer" onSubmit={jest.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByTestId("att-count")).toHaveTextContent("1");
    });

    // Add an attachment -> triggers put (which rejects first, handled gracefully)
    fireEvent.click(screen.getByTestId("add-att"));
    await waitFor(() => {
      expect(mockPut).toHaveBeenCalled();
    });

    // Clear attachments -> triggers bulkDelete (mock bulkDelete error to cover line 158 catch)
    mockBulkDelete.mockRejectedValueOnce(new Error("bulkDelete failed"));
    fireEvent.click(screen.getByTestId("clear-atts"));
    await waitFor(() => {
      expect(mockBulkDelete).toHaveBeenCalledWith(["old-att"]);
    });

    // Change ticketId -> resets isAttachmentsLoaded and hits catch branch on load
    rerender(
      <CommentInput ticketId="TCK-2" accountType="customer" onSubmit={jest.fn()} />
    );
    await waitFor(() => {
      expect(mockToArray).toHaveBeenCalledTimes(5);
    });
  });
});
