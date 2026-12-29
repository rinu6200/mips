import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import KnowledgeBasePage from "../KnowledgeBasePage";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dashboard-layout">{children}</div>
  ),
}));

jest.mock("@/components/MipsLogo", () => ({
  MipsLogo: () => <div data-testid="mips-logo" />,
}));

describe("KnowledgeBasePage", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders Training Videos card when canViewTrainingVideos is true (Articles & Documents hidden per STARLINGEX-752)", () => {
    render(<KnowledgeBasePage canViewTrainingVideos />);

    expect(screen.getByRole("heading", { name: "Knowledge Base" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Articles" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Documents" })).not.toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "Training Videos" })).toBeInTheDocument();
    expect(screen.getByText("Browse Training Videos")).toBeInTheDocument();
    expect(screen.getByText("Watch product demos, training sessions, and technical tutorials.")).toBeInTheDocument();
  });

  it("navigates to /knowledge-base/training-videos when clicking Training Videos card", () => {
    render(<KnowledgeBasePage canViewTrainingVideos />);

    const trainingVideosCard = screen.getByRole("button", { name: /Training Videos/i });
    fireEvent.click(trainingVideosCard);

    expect(mockPush).toHaveBeenCalledWith("/knowledge-base/training-videos");
  });

  it("hides Training Videos card by default (fail-closed) and when canViewTrainingVideos is false", () => {
    const { rerender } = render(<KnowledgeBasePage />);

    expect(screen.queryByRole("heading", { name: "Articles" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Documents" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Training Videos" })).not.toBeInTheDocument();

    rerender(<KnowledgeBasePage canViewTrainingVideos={false} />);
    expect(screen.queryByRole("heading", { name: "Training Videos" })).not.toBeInTheDocument();
  });
});
