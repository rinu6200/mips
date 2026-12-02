import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ConfirmDialog from "@/components/dialog/ConfirmDialog";

describe("ConfirmDialog Component", () => {
  it("renders nothing when open is false", () => {
    const { container } = render(
      <ConfirmDialog
        open={false}
        message="Are you sure?"
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders dialog with custom title and triggers onConfirm and onCancel", () => {
    const handleConfirm = jest.fn();
    const handleCancel = jest.fn();

    render(
      <ConfirmDialog
        open={true}
        title="Confirm Deletion"
        message="Are you sure you want to delete this record?"
        confirmText="Yes, delete"
        cancelText="No, cancel"
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    );

    expect(screen.getByText("Confirm Deletion")).toBeInTheDocument();
    expect(screen.getByText("Are you sure you want to delete this record?")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(handleConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "No, cancel" }));
    expect(handleCancel).toHaveBeenCalledTimes(1);
  });

  it("renders loading state with disabled buttons", () => {
    render(
      <ConfirmDialog
        open={true}
        message="Deleting..."
        loading={true}
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).toBeDisabled();
    expect(screen.getByText("Processing...")).toBeInTheDocument();
  });
});

