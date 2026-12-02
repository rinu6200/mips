import React from "react";
import { render, screen } from "@testing-library/react";
import { Badge, BadgeVariant } from "@/components/ui/Badge/Badge";
import { Star } from "lucide-react";

describe("Badge Component", () => {
  it("renders with string children capitalized", () => {
    render(<Badge>test badge</Badge>);
    expect(screen.getByText("Test Badge")).toBeInTheDocument();
  });

  it("renders with ReactNode children without modification", () => {
    render(<Badge><span>Custom Element</span></Badge>);
    expect(screen.getByText("Custom Element")).toBeInTheDocument();
  });

  it("renders with icon and different sizes", () => {
    const { rerender } = render(<Badge icon={Star} size="xs">XS Badge</Badge>);
    expect(screen.getByText("Xs Badge")).toBeInTheDocument();

    rerender(<Badge icon={Star} size="sm">SM Badge</Badge>);
    expect(screen.getByText("Sm Badge")).toBeInTheDocument();

    rerender(<Badge icon={Star} size="lg">LG Badge</Badge>);
    expect(screen.getByText("Lg Badge")).toBeInTheDocument();
  });

  it("renders with notification and border props", () => {
    render(
      <Badge notification noBorder uppercase>
        Alert
      </Badge>
    );
    const badge = screen.getByText("Alert");
    expect(badge).toHaveClass("uppercase");
    expect(badge).toHaveClass("absolute");
  });

  it("renders each variant correctly", () => {
    const variants: BadgeVariant[] = [
      "primary", "success", "warning", "danger", "info", "neutral",
      "purple", "violet", "pink", "blue", "teal", "amber", "dark",
      "primary-light", "success-light", "warning-light", "danger-light",
      "info-light", "violet-light", "blue-light", "teal-light", "amber-light"
    ];

    variants.forEach((v) => {
      const { unmount } = render(<Badge variant={v}>{v}</Badge>);
      unmount();
    });
  });
});

