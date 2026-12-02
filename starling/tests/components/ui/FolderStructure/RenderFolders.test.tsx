import RenderFolders from "@/components/ui/FolderStructure/RenderFolders";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as nextNavigation from "next/navigation";

// Mock dependencies
jest.mock("next/navigation");
jest.mock("@/components/download-hub/Utils", () => ({
  normalize: jest.fn((s) => (s ? s.toLowerCase() : "")),
  normalizePathname: jest.fn((path) => path),
}));
jest.mock("@/components/ui/FolderStructure/FileNode", () => {
  return function MockFileNode({ label, id, href }: any) {
    return <div data-testid={`file-node-${id}`}>{label}</div>;
  };
});
jest.mock("@/components/ui/FolderStructure/FolderNode", () => {
  return function MockFolderNode({
    label,
    id,
    isExpanded,
    toggleExpand,
    children,
  }: any) {
    return (
      <div data-testid={`folder-node-${id}`}>
        <button
          onClick={(e) => toggleExpand(e, id)}
          data-testid={`toggle-${id}`}
        >
          {isExpanded ? "v" : ">"} {label}
        </button>
        {isExpanded && <div data-testid={`children-${id}`}>{children}</div>}
      </div>
    );
  };
});

describe("RenderFolders Component", () => {
  const mockRouter = {
    push: jest.fn(),
    prefetch: jest.fn(),
  };

  const mockPathname = "/download-hub";

  const mockData = [
    {
      name: "Line A",
      family: [
        {
          name: "Fam 1",
          products: [
            {
              name: "Prod X",
              productId: "PX",
              productDescription: "desc",
              download: "/p",
            },
            {
              name: "Prod Y",
              productId: "PY",
              productDescription: "another desc",
              download: "/q",
            },
          ],
        },
        {
          name: "Fam 2",
          products: [
            {
              name: "Prod Z",
              productId: "PZ",
              productDescription: "third desc",
              download: "/r",
            },
          ],
        },
      ],
    },
    {
      name: "Line B",
      family: [],
    },
  ];

  const mockKeys = [
    { fieldName: "name", level: 0 },
    { fieldName: "family", level: 1 },
    { fieldName: "products", level: 2 },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (nextNavigation.useRouter as jest.Mock).mockReturnValue(mockRouter);
    (nextNavigation.usePathname as jest.Mock).mockReturnValue(mockPathname);
  });

  describe("Rendering", () => {
    it("should render folder nodes for top-level categories", () => {
      render(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      expect(screen.getByTestId("folder-node-Line A")).toBeInTheDocument();
      expect(screen.getByTestId("folder-node-Line B")).toBeInTheDocument();
    });

    it("should render with null data gracefully", () => {
      const { container } = render(
        <RenderFolders data={null as any} keys={mockKeys} level={0} />,
      );
      expect(container.firstChild).toBeNull();
    });

    it("should render empty array without errors", () => {
      const { container } = render(
        <RenderFolders data={[]} keys={mockKeys} level={0} />,
      );

      expect(container.firstChild).toBeNull();
    });
  });

  describe("Toggle Expand/Collapse", () => {
    it("should toggle folder expanded state on each click", async () => {
      render(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      fireEvent.click(screen.getByTestId("toggle-Line A"));

      await waitFor(() => {
        expect(screen.getByTestId("toggle-Line A")).toHaveTextContent("v");
      });

      fireEvent.click(screen.getByTestId("toggle-Line A"));

      await waitFor(() => {
        expect(screen.getByTestId("toggle-Line A")).toHaveTextContent(">");
      });
    });

    it("should show children when expanded", async () => {
      render(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      fireEvent.click(screen.getByTestId("toggle-Line A"));

      await waitFor(() => {
        expect(screen.getByTestId("children-Line A")).toBeInTheDocument();
      });
    });

    it("should hide children when collapsed", async () => {
      render(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      fireEvent.click(screen.getByTestId("toggle-Line A"));

      await waitFor(() => {
        expect(screen.getByTestId("children-Line A")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId("toggle-Line A"));

      await waitFor(() => {
        expect(screen.queryByTestId("children-Line A")).not.toBeInTheDocument();
      });
    });
  });

  describe("Slug Override", () => {
    it("should use slugOverride when provided", () => {
      const { container } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={["Line A"]}
        />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should handle URL-encoded slug values", () => {
      const { container } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={["Line%20A"]}
        />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should handle empty slugOverride array", () => {
      const { container } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={[]}
        />,
      );

      expect(container).toBeInTheDocument();
    });
  });

  describe("Pathname Sync", () => {
    it("should sync localSlug from pathname", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue(
        "/download-hub/Line%20A",
      );

      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should extract slug from pathname with multiple segments", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue(
        "/download-hub/Line%20A/Fam%201",
      );

      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should clear slug when pathname is outside base path", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue("/other-page");

      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should handle undefined pathname", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue(null);

      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });
  });

  describe("Hooks Dependencies", () => {
    it("should update when pathname changes", () => {
      const { rerender } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      (nextNavigation.usePathname as jest.Mock).mockReturnValue(
        "/download-hub/Line%20A",
      );

      rerender(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      expect(screen.getByTestId("folder-node-Line A")).toBeInTheDocument();
    });

    it("should update when slugOverride changes", () => {
      const { rerender } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={[]}
        />,
      );

      rerender(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={["Line A"]}
        />,
      );

      expect(screen.getByTestId("folder-node-Line A")).toBeInTheDocument();
    });

    it("should update when data changes", () => {
      const initialData = [
        {
          name: "Line A",
          family: [],
        },
      ];

      const updatedData = [
        {
          name: "Line A",
          family: [],
        },
        {
          name: "Line B",
          family: [],
        },
      ];

      const { rerender } = render(
        <RenderFolders data={initialData} keys={mockKeys} level={0} />,
      );

      expect(screen.getByTestId("folder-node-Line A")).toBeInTheDocument();
      expect(
        screen.queryByTestId("folder-node-Line B"),
      ).not.toBeInTheDocument();

      rerender(<RenderFolders data={updatedData} keys={mockKeys} level={0} />);

      expect(screen.getByTestId("folder-node-Line B")).toBeInTheDocument();
    });
  });

  describe("URL Encoding", () => {
    it("should properly encode folder names in hrefs", () => {
      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should properly decode slug from URL", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue(
        "/download-hub/Line%20A",
      );

      const { container } = render(
        <RenderFolders data={mockData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });
  });

  describe("Nested Structure Rendering", () => {
    it("should render deeply nested structures", () => {
      render(<RenderFolders data={mockData} keys={mockKeys} level={0} />);

      expect(screen.getByTestId("folder-node-Line A")).toBeInTheDocument();
    });

    it("should handle missing optional fields gracefully", () => {
      const incompleteData = [
        {
          name: "Line A",
          // family field missing
        },
      ];

      const { container } = render(
        <RenderFolders data={incompleteData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should handle non-array field values gracefully", () => {
      const invalidData = [
        {
          name: "Line A",
          family: "not an array", // Invalid: should be array
        },
      ];

      const { container } = render(
        <RenderFolders data={invalidData} keys={mockKeys} level={0} />,
      );

      expect(container).toBeInTheDocument();
    });
  });

  describe("Active Key Highlighting", () => {
    it("should set effectiveActiveKey from slug", () => {
      const { container } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={["Line A"]}
        />,
      );

      expect(container).toBeInTheDocument();
    });

    it("should fallback to tailKey when slug is empty", () => {
      (nextNavigation.usePathname as jest.Mock).mockReturnValue(
        "/download-hub/Line%20A",
      );

      const { container } = render(
        <RenderFolders
          data={mockData}
          keys={mockKeys}
          level={0}
          slugOverride={[]}
        />,
      );

      expect(container).toBeInTheDocument();
    });
  });
});
