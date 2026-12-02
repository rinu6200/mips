import React from "react";
import { render, screen } from "@testing-library/react";
import { ReleaseNotesModal } from "@/components/release-notes/ReleaseNotesModal";
import { useReleaseNotes } from "@/data/releaseNotes/useReleaseNotes";

jest.mock("@/data/releaseNotes/useReleaseNotes", () => ({
  useReleaseNotes: jest.fn(),
}));
import { useReleaseNotes } from "@/data/releaseNotes/useReleaseNotes";

const mockUseReleaseNotes = useReleaseNotes as jest.Mock;

describe("ReleaseNotesModal Component", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders loading skeleton rows", () => {
    mockUseReleaseNotes.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    } as any);

    const { container } = render(
      <ReleaseNotesModal isOpen={true} onClose={jest.fn()} />
    );

    expect(screen.getByText("What's New")).toBeInTheDocument();
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
  });

  it("renders error alert when fetch fails", () => {
    mockUseReleaseNotes.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    } as any);

    render(<ReleaseNotesModal isOpen={true} onClose={jest.fn()} />);

    expect(screen.getByText("Unable to load release notes")).toBeInTheDocument();
  });

  it("renders empty message when no notes exist", () => {
    mockUseReleaseNotes.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
    } as any);

    render(<ReleaseNotesModal isOpen={true} onClose={jest.fn()} />);

    expect(screen.getByText("No release notes to show.")).toBeInTheDocument();
  });

  it("renders list of release notes with formatted dates and badges", () => {
    mockUseReleaseNotes.mockReturnValue({
      data: [
        {
          id: "1",
          date: "2026-03-01T00:00:00Z",
          type: "bugfix",
          text: "Fixed ticket search regression.",
        },
        {
          id: "2",
          date: "2026-03-05T00:00:00Z",
          type: "enhancement",
          text: "Added real-time chat stream updates.",
        },
      ],
      isLoading: false,
      isError: false,
    } as any);

    render(<ReleaseNotesModal isOpen={true} onClose={jest.fn()} />);

    expect(screen.getByText("Fixed ticket search regression.")).toBeInTheDocument();
    expect(screen.getByText("Bug Fix")).toBeInTheDocument();
    expect(screen.getByText("Added real-time chat stream updates.")).toBeInTheDocument();
    expect(screen.getByText("Enhancement")).toBeInTheDocument();
  });
});
