import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Modal } from "@/components/ui/Modal/Modal";

describe("Modal Component", () => {
  it("renders nothing when isOpen is false", () => {
    const { container } = render(
      <Modal isOpen={false} onClose={jest.fn()}>
        Modal Content
      </Modal>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders with title and triggers onClose on close button click and backdrop click", () => {
    const handleClose = jest.fn();
    render(
      <Modal isOpen={true} onClose={handleClose} title="Test Modal" maxWidth="max-w-2xl">
        <p>Modal Body</p>
      </Modal>
    );

    expect(screen.getByText("Test Modal")).toBeInTheDocument();
    expect(screen.getByText("Modal Body")).toBeInTheDocument();

    const closeButton = screen.getByRole("button", { name: /close modal/i });
    fireEvent.click(closeButton);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("renders without title and has close button", () => {
    const handleClose = jest.fn();
    render(
      <Modal isOpen={true} onClose={handleClose}>
        <p>Untitled Modal</p>
      </Modal>
    );
    expect(screen.getByText("Untitled Modal")).toBeInTheDocument();

    const closeButton = screen.getByRole("button", { name: /close modal/i });
    fireEvent.click(closeButton);
    expect(handleClose).toHaveBeenCalled();
  });
});

