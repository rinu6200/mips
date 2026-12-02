import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import FolderNode from "@/components/ui/FolderStructure/FolderNode";

const mockUsePathname = jest.fn();
jest.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
}));

describe("FolderNode", () => {
  const mockRouter: any = { push: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUsePathname.mockReturnValue("/downloads/line-a");
  });

  it("renders active expanded state with children and triggers push + toggleExpand", () => {
    const toggleExpand = jest.fn();
    render(
      <FolderNode
        id="line-a"
        label="Line A"
        href="/downloads/line-a"
        isExpanded={true}
        toggleExpand={toggleExpand}
        router={mockRouter}
        effectiveActiveKey="line-a"
      >
        <div>Child Folder</div>
      </FolderNode>
    );

    expect(screen.getByText("Line A")).toBeInTheDocument();
    expect(screen.getByText("Child Folder")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Line A"));
    expect(mockRouter.push).toHaveBeenCalledWith("/downloads/line-a");
    expect(toggleExpand).toHaveBeenCalledWith(expect.any(Object), "line-a");
  });

  it("renders inactive collapsed state without children", () => {
    render(
      <FolderNode
        id="line-b"
        label="Line B"
        href="/downloads/line-b"
        isExpanded={false}
        toggleExpand={jest.fn()}
        router={mockRouter}
        effectiveActiveKey=""
      />
    );
    expect(screen.getByText("Line B")).toBeInTheDocument();
  });
});

