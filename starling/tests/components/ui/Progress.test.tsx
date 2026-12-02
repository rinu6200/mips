import React from "react";
import { render, screen } from "@testing-library/react";
import { Progress } from "@/components/ui/Progress/Progress";

describe("Progress Component", () => {
  it("renders with default props and calculates percentage", () => {
    const { container } = render(<Progress value={50} max={100} />);
    const bar = container.querySelector(".bg-brand-primary");
    expect(bar).toHaveStyle("width: 50%");
  });

  it("clamps percentage between 0 and 100", () => {
    const { container, rerender } = render(<Progress value={150} max={100} />);
    let bar = container.querySelector(".bg-brand-primary");
    expect(bar).toHaveStyle("width: 100%");

    rerender(<Progress value={-20} max={100} />);
    bar = container.querySelector(".bg-brand-primary");
    expect(bar).toHaveStyle("width: 0%");
  });

  it("renders with showValue", () => {
    render(<Progress value={75} showValue />);
    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  it("renders different sizes and variants", () => {
    const { container, rerender } = render(
      <Progress value={40} size="sm" variant="secondary" />
    );
    expect(container.querySelector(".h-1")).toBeInTheDocument();
    expect(container.querySelector(".bg-neutral-600")).toBeInTheDocument();

    rerender(<Progress value={40} size="lg" variant="success" />);
    expect(container.querySelector(".h-4")).toBeInTheDocument();
    expect(container.querySelector(".bg-emerald-500")).toBeInTheDocument();

    rerender(<Progress value={40} variant="warning" />);
    expect(container.querySelector(".bg-amber-500")).toBeInTheDocument();

    rerender(<Progress value={40} variant="danger" />);
    expect(container.querySelector(".bg-rose-500")).toBeInTheDocument();
  });
});

