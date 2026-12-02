import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { TicketRelatedRequests } from "@/components/tickets/TicketRelatedRequests";

jest.mock("@/components/tickets/CreateLinkedRequestModal", () => ({
  CreateLinkedRequestModal: ({ isOpen, onClose }: any) =>
    isOpen ? (
      <div data-testid="create-linked-modal">
        Create Linked Modal Content
        <button onClick={onClose}>Close Create Modal</button>
      </div>
    ) : null,
}));

describe("TicketRelatedRequests", () => {
  const mockTicket: any = {
    id: "TCK-500",
    insights: {
      relatedTickets: 6,
    },
  };

  it("renders related requests list and opens request detail modal", () => {
    render(<TicketRelatedRequests ticket={mockTicket} />);

    expect(screen.getByText("Related Requests (6)")).toBeInTheDocument();
    expect(screen.getByText("MIPS-123")).toBeInTheDocument();
    expect(screen.getByText("User login failing on production")).toBeInTheDocument();

    // Click on item to open detail modal
    fireEvent.click(screen.getByText("MIPS-123"));

    expect(screen.getByText("Summary")).toBeInTheDocument();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText(/Users are reporting that they cannot log in/i)).toBeInTheDocument();

    // Close the detail modal
    const closeButtons = screen.getAllByRole("button");
    const closeBtn = closeButtons.find((btn) => btn.querySelector("svg") || btn.textContent === "✕" || btn.getAttribute("aria-label")?.includes("close"));
    if (closeBtn) {
      fireEvent.click(closeBtn);
    } else {
      fireEvent.click(closeButtons[0]);
    }
  });

  it("opens and closes CreateLinkedRequestModal", () => {
    render(<TicketRelatedRequests ticket={mockTicket} />);

    fireEvent.click(screen.getByRole("button", { name: "Create Linked Request" }));
    expect(screen.getByTestId("create-linked-modal")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close Create Modal" }));
    expect(screen.queryByTestId("create-linked-modal")).not.toBeInTheDocument();
  });
});

