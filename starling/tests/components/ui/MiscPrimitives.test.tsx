import React from "react";
import { render, screen } from "@testing-library/react";
import { Skeleton } from "@/components/ui/Skeleton/Skeleton";
import { Spin } from "@/components/ui/Spin/Spin";
import { Divider } from "@/components/ui/Divider/Divider";
import { Empty } from "@/components/ui/Empty/Empty";
import { Priority } from "@/components/ui/Priority/Priority";
import { AlertCircle } from "lucide-react";

describe("Misc UI Primitives (Skeleton, Spin, Divider, Empty, Priority)", () => {
  describe("Skeleton", () => {
    it("renders rectangular skeleton and multiple count", () => {
      const { container } = render(<Skeleton width={100} height={20} count={3} />);
      const bars = container.querySelectorAll(".animate-pulse");
      expect(bars.length).toBe(3);
      expect(bars[0]).toHaveClass("rounded-xl");
    });

    it("renders circular skeleton", () => {
      const { container } = render(<Skeleton circle width={50} />);
      const circle = container.querySelector(".rounded-full");
      expect(circle).toBeInTheDocument();
      expect(circle).toHaveStyle("width: 50px; height: 50px");
    });
  });

  describe("Spin", () => {
    it("renders spinner with sizes and custom color", () => {
      const { container, rerender } = render(<Spin size="sm" color="#123456" />);
      let spinner = screen.getByRole("status");
      expect(spinner).toHaveClass("w-4 h-4");
      expect(spinner).toHaveStyle("border-top-color: #123456");

      rerender(<Spin size="md" />);
      expect(screen.getByRole("status")).toHaveClass("w-8 h-8");

      rerender(<Spin size="lg" />);
      expect(screen.getByRole("status")).toHaveClass("w-12 h-12");
    });
  });

  describe("Divider", () => {
    it("renders horizontal divider with label at center, left, and right", () => {
      const { rerender } = render(<Divider label="OR" labelPosition="center" spacing={16} />);
      expect(screen.getByRole("separator")).toHaveAttribute("aria-orientation", "horizontal");
      expect(screen.getByText("OR")).toBeInTheDocument();

      rerender(<Divider label="Left" labelPosition="left" spacing="10px" />);
      expect(screen.getByText("Left")).toHaveClass("order-first");

      rerender(<Divider label="Right" labelPosition="right" />);
      expect(screen.getByText("Right")).toHaveClass("order-last");
    });

    it("renders vertical divider", () => {
      render(<Divider orientation="vertical" spacing={8} />);
      expect(screen.getByRole("separator")).toHaveAttribute("aria-orientation", "vertical");
    });
  });

  describe("Empty", () => {
    it("renders default empty state", () => {
      render(<Empty message="No records available" />);
      expect(screen.getByText("Nothing Found Yet")).toBeInTheDocument();
      expect(screen.getByText("No records available")).toBeInTheDocument();
    });

    it("renders with title, custom heading, custom icon and action", () => {
      render(
        <Empty
          title="Users (0)"
          heading="No Users Found"
          message="Try adjusting filters."
          icon={AlertCircle}
          action={<button>Create User</button>}
        />
      );
      expect(screen.getByText("Users (0)")).toBeInTheDocument();
      expect(screen.getByText("No Users Found")).toBeInTheDocument();
      expect(screen.getByText("Try adjusting filters.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Create User" })).toBeInTheDocument();
    });
  });

  describe("Priority", () => {
    it("renders all priority levels and showLabel", () => {
      const levels = [
        "1-Blocker",
        "2-Critical",
        "3-High",
        "4-Major",
        "5-Medium",
        "6-Minor",
        "7-Low",
        "8-Trivial",
        "Unknown"
      ];

      levels.forEach((lvl) => {
        const { unmount } = render(<Priority level={lvl} showLabel />);
        const cleanLabel = lvl.replace(/^\d+-/, "");
        expect(screen.getByText(cleanLabel)).toBeInTheDocument();
        unmount();
      });
    });
  });
});

