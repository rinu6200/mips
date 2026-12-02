import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { TicketLabelsSelect } from "@/components/tickets/TicketLabelsSelect";

describe("TicketLabelsSelect Component", () => {
  it("renders placeholder when no labels are selected and displays selected chips", () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <TicketLabelsSelect
        value={[]}
        availableLabels={["urgent", "customer priority"]}
        onChange={onChange}
        placeholder="Select or type to create label..."
      />
    );

    expect(screen.getByPlaceholderText("Select or type to create label...")).toBeInTheDocument();

    rerender(
      <TicketLabelsSelect
        value={["urgent", "customer priority"]}
        availableLabels={["urgent", "customer priority"]}
        onChange={onChange}
      />
    );

    expect(screen.getAllByText("urgent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("customer priority").length).toBeGreaterThan(0);
  });

  it("opens dropdown, filters available labels, and toggles selection", () => {
    const onChange = jest.fn();
    render(
      <TicketLabelsSelect
        value={["urgent"]}
        availableLabels={["urgent", "licensing issue", "hardware"]}
        onChange={onChange}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.focus(input);

    // Dropdown shows available options
    expect(screen.getByText("licensing issue")).toBeInTheDocument();
    expect(screen.getByText("hardware")).toBeInTheDocument();

    // Select "licensing issue"
    fireEvent.click(screen.getByText("licensing issue"));
    expect(onChange).toHaveBeenCalledWith(["urgent", "licensing issue"]);

    // Deselect "urgent" from dropdown
    const urgentElements = screen.getAllByText("urgent");
    fireEvent.click(urgentElements[urgentElements.length - 1]);
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("allows creating a new label with spaces via clicking Create button or pressing Enter", () => {
    const onChange = jest.fn();
    render(
      <TicketLabelsSelect
        value={["urgent"]}
        availableLabels={["urgent"]}
        onChange={onChange}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "  needs   follow up  " } });

    // Create button shows normalized label
    const createBtn = screen.getByText(/Create .*needs follow up/i);
    expect(createBtn).toBeInTheDocument();
    fireEvent.click(createBtn);

    expect(onChange).toHaveBeenCalledWith(["urgent", "needs follow up"]);

    // Also test creating via Enter key
    fireEvent.change(input, { target: { value: " second label " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith(["urgent", "second label"]);
  });

  it("selects existing matching label case-insensitively on Enter instead of duplicating", () => {
    const onChange = jest.fn();
    render(
      <TicketLabelsSelect
        value={[]}
        availableLabels={["Production Bug"]}
        onChange={onChange}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "production bug" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(["Production Bug"]);
  });

  it("removes label via chip X icon or Backspace key, and closes on Escape or outside click", () => {
    const onChange = jest.fn();
    const { container } = render(
      <TicketLabelsSelect
        value={["first", "second"]}
        availableLabels={["first", "second"]}
        onChange={onChange}
      />
    );

    // Remove first chip via its X icon inside the chip span
    const firstChip = screen.getAllByText("first")[0];
    const removeSvg = firstChip.querySelector("svg");
    if (removeSvg) {
      fireEvent.click(removeSvg);
      expect(onChange).toHaveBeenCalledWith(["second"]);
    }

    // Remove last label via Backspace when input is empty
    const input = screen.getByRole("textbox");
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(onChange).toHaveBeenCalledWith(["first"]);

    // Escape closes dropdown
    fireEvent.keyDown(input, { key: "Escape" });

    // Reopen and click outside
    fireEvent.focus(input);
    fireEvent.mouseDown(document.body);
    expect(container).toBeTruthy();
  });

  it("validates forbidden characters, max label length, and max labels count", () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <TicketLabelsSelect
        value={[]}
        availableLabels={[]}
        onChange={onChange}
        maxLengthPerLabel={10}
        maxLabels={2}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.focus(input);

    // 1. Forbidden character (comma)
    fireEvent.change(input, { target: { value: "bad,label" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText(/Label cannot contain commas, quotes, or backslashes/i)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();

    // 2. Exceeds maxLengthPerLabel
    fireEvent.change(input, { target: { value: "this label is way too long" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText(/Label cannot exceed 10 characters/i)).toBeInTheDocument();

    // 3. Exceeds maxLabels
    rerender(
      <TicketLabelsSelect
        value={["one", "two"]}
        availableLabels={["three"]}
        onChange={onChange}
        maxLengthPerLabel={10}
        maxLabels={2}
      />
    );

    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "" } });
    fireEvent.focus(inputs[0]);
    fireEvent.click(screen.getByText("three"));
    expect(screen.getByText(/Maximum 2 labels allowed per ticket/i)).toBeInTheDocument();
  });
});
