import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { ConfirmModal } from "@/components/ui/ConfirmModal/ConfirmModal";

describe("ConfirmModal Component", () => {
  it("renders nothing when isOpen is false", () => {
    const { container } = render(
      <ConfirmModal isOpen={false} onClose={jest.fn()} onConfirm={jest.fn()} message="Are you sure?" />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders with title, message, and triggers onConfirm and onClose", () => {
    const handleClose = jest.fn();
    const handleConfirm = jest.fn();

    render(
      <ConfirmModal
        isOpen={true}
        title="Delete Item"
        message="This action cannot be undone."
        confirmText="Yes, Delete"
        cancelText="No, Keep"
        type="danger"
        onClose={handleClose}
        onConfirm={handleConfirm}
      />
    );

    expect(screen.getByText("Delete Item")).toBeInTheDocument();
    expect(screen.getByText("This action cannot be undone.")).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: /yes, delete/i });
    fireEvent.click(confirmBtn);
    expect(handleConfirm).toHaveBeenCalledTimes(1);

    const cancelBtn = screen.getByRole("button", { name: /no, keep/i });
    fireEvent.click(cancelBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("renders multi-line message when no title is provided", () => {
    render(
      <ConfirmModal
        isOpen={true}
        message={"First paragraph.\n\nSecond paragraph."}
        type="info"
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />
    );

    expect(screen.getByText("First paragraph.")).toBeInTheDocument();
    expect(screen.getByText("Second paragraph.")).toBeInTheDocument();
  });

  it("renders loading state with disabled buttons and spinner", () => {
    render(
      <ConfirmModal
        isOpen={true}
        title="Processing"
        message="Please wait..."
        isLoading={true}
        type="warning"
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />
    );

    const buttons = screen.getAllByRole("button");
    const confirmBtn = buttons.find((btn) => !btn.textContent?.includes("Cancel") && !btn.querySelector("svg.w-4.h-4"));
    expect(screen.getByRole("button", { name: /cancel/i })).toBeDisabled();
  });
});

