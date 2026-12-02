import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MyProjectsSection } from "@/components/configurator/landingPage/MyProjectsSection";
import { http } from "@/lib/http";

jest.mock("@/lib/http", () => ({
  http: {
    post: jest.fn(),
  },
}));

jest.mock("@/components/configurator/dialog/CreateProjectDialog", () => ({
  CreateProjectDialog: ({ open, onClose, onCreate }: any) =>
    open ? (
      <div data-testid="create-proj-dialog">
        <button
          onClick={() =>
            onCreate({ title: "New P", description: "Desc", colorTag: "blue" }).catch(() => {})
          }
        >
          Submit Create
        </button>
        <button onClick={onClose}>Close Dialog</button>
      </div>
    ) : null,
}));

describe("MyProjectsSection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders loading skeleton, empty state, and project cards with meta", () => {
    const { rerender } = render(<MyProjectsSection projects={[]} loading={true} />);
    expect(screen.getByText("My Projects")).toBeInTheDocument();

    rerender(<MyProjectsSection projects={[]} loading={false} />);
    expect(screen.getByText("No projects yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create your first project" }));

    const onSelectProject = jest.fn();
    rerender(
      <MyProjectsSection
        projects={[
          { id: "p-1", title: "Alpha", colorTag: "blue", updatedAt: "2026-11-01T00:00:00Z" },
          { id: "p-2", title: "Beta", configurationCount: 2 },
        ]}
        metaByProjectId={{
          "p-1": {
            configCount: 1,
            lastActivityAt: "2026-11-05T00:00:00Z",
            lastSavedConfig: {
              id: "11111111-1111-4111-8111-111111111111",
              name: "Cfg A",
              ip: "I8500",
            },
            ipSocs: ["I8500"],
          },
        }}
        onSelectProject={onSelectProject}
      />
    );

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();

    const alphaLinks = screen.getAllByRole("link", { name: "Alpha" });
    fireEvent.click(alphaLinks[0]);
    fireEvent.click(alphaLinks[1]);
    expect(onSelectProject).toHaveBeenCalledWith(expect.objectContaining({ id: "p-1" }));

    const betaLinks = screen.getAllByRole("link", { name: "Beta" });
    fireEvent.click(betaLinks[0]);
    fireEvent.click(betaLinks[1]);
    expect(onSelectProject).toHaveBeenCalledWith(expect.objectContaining({ id: "p-2" }));
  });

  it("creates project via dialog and handles API error / missing fields", async () => {
    const onProjectCreated = jest.fn();
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        projectId: "p-99",
        name: "New P",
        description: "Desc",
        color: "blue",
        configurationCount: 0,
        createdAt: "2026-11-10T00:00:00Z",
        updatedAt: "2026-11-10T00:00:00Z",
        ownerDisplayName: "Alice",
      }),
    });

    render(<MyProjectsSection projects={[]} onProjectCreated={onProjectCreated} />);
    fireEvent.click(screen.getByRole("button", { name: /Create a New Project/i }));
    fireEvent.click(screen.getByText("Submit Create"));

    await waitFor(() => {
      expect(onProjectCreated).toHaveBeenCalledWith(
        expect.objectContaining({ id: "p-99", title: "New P" })
      );
    });

    // Non-ok error & missing fields
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Duplicate name" }),
    });
    fireEvent.click(screen.getByText("Submit Create"));

    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    });
    fireEvent.click(screen.getByText("Submit Create"));
    fireEvent.click(screen.getByText("Close Dialog"));
  });
});

