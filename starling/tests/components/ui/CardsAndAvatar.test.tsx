import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Avatar, AvatarGroup } from "@/components/ui/Avatar/Avatar";
import { StatCard } from "@/components/ui/StatCard/StatCard";
import { ResourceCard } from "@/components/ui/ResourceCard/ResourceCard";
import { BarChart3 } from "lucide-react";

describe("Cards and Avatar UI Primitives", () => {
  describe("Avatar & AvatarGroup", () => {
    it("renders initials from single and multi-word names", () => {
      const { rerender } = render(<Avatar name="John Doe" size="lg" />);
      expect(screen.getByText("JD")).toBeInTheDocument();

      rerender(<Avatar name="Alice" size="xs" />);
      expect(screen.getByText("AL")).toBeInTheDocument();

      rerender(<Avatar name="Unassigned" initials="U" />);
      expect(screen.getByText("U")).toBeInTheDocument();
    });

    it("renders image src when provided", () => {
      render(<Avatar name="Jane" src="https://example.com/jane.jpg" />);
      const img = screen.getByRole("img");
      expect(img).toHaveAttribute("src", "https://example.com/jane.jpg");
    });

    it("renders with custom variant and custom background color", () => {
      const handleClick = jest.fn();
      render(
        <Avatar
          name="Bob"
          variant="purple"
          backgroundColor="#987654"
          title="User Avatar"
          onClick={handleClick}
        />
      );
      const avatar = screen.getByTitle("User Avatar");
      fireEvent.click(avatar);
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it("renders AvatarGroup expanded and collapsed", () => {
      const { rerender, container } = render(
        <AvatarGroup isExpanded={false}>
          <Avatar name="A" />
          <Avatar name="B" />
        </AvatarGroup>
      );
      expect(container.firstChild).toHaveClass("-space-x-3");

      rerender(
        <AvatarGroup isExpanded={true}>
          <Avatar name="A" />
          <Avatar name="B" />
        </AvatarGroup>
      );
      expect(container.firstChild).toHaveClass("space-x-1");
    });
  });

  describe("StatCard", () => {
    it("renders label, value, trend and handles click", () => {
      const handleClick = jest.fn();
      render(
        <StatCard
          label="Open Tickets"
          value={42}
          icon={BarChart3}
          variant="primary"
          description="Updated 5m ago"
          trend={{ value: "12%", isUp: true }}
          onClick={handleClick}
        />
      );

      expect(screen.getByText("Open Tickets")).toBeInTheDocument();
      expect(screen.getByText("42")).toBeInTheDocument();
      expect(screen.getByText("↑ 12%")).toBeInTheDocument();
      expect(screen.getByText("Updated 5m ago")).toBeInTheDocument();

      fireEvent.click(screen.getByText("42"));
      expect(handleClick).toHaveBeenCalled();
    });

    it("renders downward trend", () => {
      render(
        <StatCard
          label="Errors"
          value="5"
          icon={BarChart3}
          trend={{ value: "3%", isUp: false }}
        />
      );
      expect(screen.getByText("↓ 3%")).toBeInTheDocument();
    });
  });

  describe("ResourceCard", () => {
    it("renders Article resource card with view action and keywords", () => {
      const handleView = jest.fn();
      render(
        <ResourceCard
          title="Guide to MIPS"
          type="Article"
          id="ART-101"
          relevance="98%"
          lastUpdated="2026-01-01"
          views="120"
          keywords={["Compiler", "MIPS", "MetaWare"]}
          match="Exact"
          onView={handleView}
        />
      );

      expect(screen.getByText("Guide to MIPS")).toBeInTheDocument();
      expect(screen.getByText("Article #: ART-101")).toBeInTheDocument();
      expect(screen.getByText("Updated: 2026-01-01")).toBeInTheDocument();
      expect(screen.getByText(/Views:\s*120/i)).toBeInTheDocument();
      expect(screen.getByText("98%")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /view article/i }));
      expect(handleView).toHaveBeenCalledTimes(1);
    });

    it("renders Ticket resource card with unlink action and keywords", () => {
      const handleUnlink = jest.fn();
      render(
        <ResourceCard
          title="Server issue"
          type="Ticket"
          id="TCK-99"
          relevance="85%"
          resolvedOn="2026-02-15"
          keywords={["Compiler", "MIPS"]}
          onUnlink={handleUnlink}
        />
      );

      expect(screen.getByText("ID: TCK-99")).toBeInTheDocument();
      expect(screen.getByText("Resolved: 2026-02-15")).toBeInTheDocument();
      expect(screen.getByText(/Keywords:\s*Compiler,\s*MIPS/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /unlink/i }));
      expect(handleUnlink).toHaveBeenCalledTimes(1);
    });
  });
});
