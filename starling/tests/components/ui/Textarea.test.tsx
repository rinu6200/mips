import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Textarea } from "@/components/ui/Textarea/Textarea";

describe("Textarea Component", () => {
  it("renders with placeholder and handles text input", () => {
    const handleChange = jest.fn();
    render(<Textarea placeholder="Enter notes..." onChange={handleChange} />);

    const textarea = screen.getByPlaceholderText("Enter notes...");
    expect(textarea).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "Hello world" } });
    expect(handleChange).toHaveBeenCalled();
  });

  it("renders with label, required asterisk, and error message", () => {
    render(
      <Textarea
        label="Description"
        required
        error="Description is required"
        placeholder="Enter description"
      />
    );

    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText("Description is required")).toBeInTheDocument();
  });

  it("renders disabled state", () => {
    render(<Textarea disabled placeholder="Disabled field" />);
    expect(screen.getByPlaceholderText("Disabled field")).toBeDisabled();
  });
});

