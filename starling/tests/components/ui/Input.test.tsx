import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Input } from "@/components/ui/Input/Input";
import { Search } from "lucide-react";

describe("Input Component", () => {
  it("renders basic input with placeholder and value", () => {
    render(<Input placeholder="Enter username" />);
    const input = screen.getByPlaceholderText("Enter username");
    expect(input).toBeInTheDocument();
  });

  it("handles user typing and change events", () => {
    const handleChange = jest.fn();
    render(<Input placeholder="Search" onChange={handleChange} />);
    const input = screen.getByPlaceholderText("Search");
    fireEvent.change(input, { target: { value: "test query" } });
    expect(handleChange).toHaveBeenCalled();
  });

  it("renders with label, required star, and error message", () => {
    render(
      <Input
        label="Email Address"
        required
        error="Invalid email format"
        placeholder="user@example.com"
      />
    );
    expect(screen.getByText("Email Address")).toBeInTheDocument();
    expect(screen.getByText("Invalid email format")).toBeInTheDocument();
  });

  it("renders with left icon and right icon", () => {
    const { rerender } = render(
      <Input icon={Search} iconPosition="left" placeholder="Left icon" size="sm" />
    );
    expect(screen.getByPlaceholderText("Left icon")).toBeInTheDocument();

    rerender(
      <Input icon={Search} iconPosition="right" placeholder="Right icon" size="lg" />
    );
    expect(screen.getByPlaceholderText("Right icon")).toBeInTheDocument();
  });

  it("renders disabled state", () => {
    render(<Input disabled placeholder="Disabled input" />);
    expect(screen.getByPlaceholderText("Disabled input")).toBeDisabled();
  });
});

