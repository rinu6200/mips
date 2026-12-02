import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Button } from "@/components/ui/Button/Button";
import { Check, ArrowRight } from "lucide-react";

describe("Button UI Component", () => {
  it("renders with default props", () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole("button", { name: "Click me" });
    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute("type", "button");
    expect(button.className).toContain("bg-brand-primary");
  });

  it("renders with various variants and sizes", () => {
    const { rerender } = render(<Button variant="secondary" size="sm">Secondary</Button>);
    expect(screen.getByRole("button")).toHaveClass("bg-neutral-800");

    rerender(<Button variant="outline" size="lg">Outline</Button>);
    expect(screen.getByRole("button")).toHaveClass("border-brand-primary");

    rerender(<Button variant="danger" size="xs">Danger</Button>);
    expect(screen.getByRole("button")).toHaveClass("bg-red-600");

    rerender(<Button variant="ghost" size="header" pill withShadow uppercase>Ghost</Button>);
    const btn = screen.getByRole("button");
    expect(btn).toHaveClass("bg-transparent");
    expect(btn).toHaveClass("rounded-full");
    expect(btn).toHaveClass("uppercase");
    expect(btn).toHaveClass("shadow-md");
  });

  it("handles loading state and disables clicks", () => {
    const handleClick = jest.fn();
    render(<Button isLoading onClick={handleClick}>Loading Button</Button>);

    const button = screen.getByRole("button");
    expect(button).toBeDisabled();

    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it("renders left and right icons properly", () => {
    const { rerender } = render(
      <Button icon={Check} iconPosition="left">
        With Left Icon
      </Button>
    );
    expect(screen.getByText("With Left Icon")).toBeInTheDocument();

    rerender(
      <Button icon={ArrowRight} iconPosition="right">
        With Right Icon
      </Button>
    );
    expect(screen.getByText("With Right Icon")).toBeInTheDocument();

    // Icon only
    rerender(<Button icon={Check} aria-label="Icon only check" />);
    expect(screen.getByLabelText("Icon only check")).toBeInTheDocument();
  });

  it("handles click events when enabled", () => {
    const handleClick = jest.fn();
    render(<Button onClick={handleClick}>Submit</Button>);

    fireEvent.click(screen.getByText("Submit"));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });
});

