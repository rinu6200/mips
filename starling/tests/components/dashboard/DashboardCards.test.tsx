import React from "react";
import { render, screen } from "@testing-library/react";
import { IconComponent } from "@/components/dashboard/IconComponent";
import { JumpBackInCard } from "@/components/dashboard/JumpBackInCard";
import { KnowledgeBaseCard } from "@/components/dashboard/KnowledgeBaseCard";
import { NeedsAttentionCard } from "@/components/dashboard/NeedsAttentionCard";
import { PinnedProjectsCard } from "@/components/dashboard/PinnedProjectsCard";
import { PinnedTicketsCard } from "@/components/dashboard/PinnedTicketsCard";
import { PinnedCustomersCard } from "@/components/dashboard/PinnedCustomersCard";

describe("Dashboard Cards and Utility Components", () => {
  describe("IconComponent", () => {
    it("renders mapped icon for known name", () => {
      const { container } = render(<IconComponent name="Cpu" className="test-cpu" />);
      expect(container.querySelector("svg")).toHaveClass("test-cpu");
    });

    it("renders fallback HelpCircle for unknown icon name", () => {
      const { container } = render(<IconComponent name="UnknownNonExistent" className="test-fallback" />);
      expect(container.querySelector("svg")).toHaveClass("test-fallback");
    });
  });

  describe("JumpBackInCard", () => {
    it("renders items with title and last visited info", () => {
      const items = [
        { title: "MIPS I6400 Config", lastVisited: "2 hours ago", icon: "Cpu" },
      ];
      render(<JumpBackInCard items={items} />);
      expect(screen.getByText("Jump Back In")).toBeInTheDocument();
      expect(screen.getByText("MIPS I6400 Config")).toBeInTheDocument();
      expect(screen.getByText("Last visited: 2 hours ago")).toBeInTheDocument();
    });
  });

  describe("KnowledgeBaseCard", () => {
    it("renders knowledge base items with title and description", () => {
      const items = [
        { title: "Compiler Guide", description: "How to compile LLVM", icon: "Book" },
      ];
      render(<KnowledgeBaseCard items={items} />);
      expect(screen.getByText("Knowledge Base")).toBeInTheDocument();
      expect(screen.getByText("Compiler Guide")).toBeInTheDocument();
      expect(screen.getByText("How to compile LLVM")).toBeInTheDocument();
    });
  });

  describe("NeedsAttentionCard", () => {
    it("renders items needing attention", () => {
      const items = [
        { title: "Expiring License", description: "Expires in 3 days", icon: "Bell" },
      ];
      render(<NeedsAttentionCard items={items} />);
      expect(screen.getByText("Needs Attention")).toBeInTheDocument();
      expect(screen.getByText("Expiring License")).toBeInTheDocument();
      expect(screen.getByText("Expires in 3 days")).toBeInTheDocument();
    });
  });

  describe("PinnedTicketsCard", () => {
    it("renders pinned requests with stripped ticket key and title", () => {
      const items = [
        { id: "TCK-1234", title: "Build issue" },
      ];
      render(<PinnedTicketsCard items={items} />);
      expect(screen.getByText("Pinned Requests")).toBeInTheDocument();
      expect(screen.getByText("1234·Build issue")).toBeInTheDocument();
    });
  });

  describe("PinnedProjectsCard", () => {
    it("renders pinned projects with title", () => {
      const items = [{ title: "Project Falcon", icon: "Box" }];
      render(<PinnedProjectsCard items={items} />);
      expect(screen.getByText("Pinned projects")).toBeInTheDocument();
      expect(screen.getByText("Project Falcon")).toBeInTheDocument();
    });
  });

  describe("PinnedCustomersCard", () => {
    it("renders pinned customers with name and avatar", () => {
      const items = [{ name: "Acme Corp", initials: "AC" }];
      render(<PinnedCustomersCard items={items} />);
      expect(screen.getByText("Pinned Customers")).toBeInTheDocument();
      expect(screen.getByText("Acme Corp")).toBeInTheDocument();
      expect(screen.getByText("AC")).toBeInTheDocument();
    });
  });
});

