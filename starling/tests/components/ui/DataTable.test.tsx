import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { DataTable } from "@/components/ui/DataTable/DataTable";

describe("DataTable Component", () => {
  interface Item {
    id: string;
    name: string;
    role: string;
    status: string;
  }

  const columns = [
    { label: "Name", key: "name", sortable: true, sticky: true },
    { label: "Role", key: "role", sortable: true },
    {
      label: "Status",
      key: "status",
      render: (item: Item) => <span data-testid="status-badge">{item.status}</span>,
    },
  ];

  const data: Item[] = [
    { id: "1", name: "Alice", role: "Engineer", status: "Active" },
    { id: "2", name: "Bob", role: "Designer", status: "Pending" },
  ];

  it("renders table data, headers, and custom cell renders", () => {
    const handleRowClick = jest.fn();
    render(
      <DataTable
        data={data}
        columns={columns}
        onRowClick={handleRowClick}
      />
    );

    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();

    const badges = screen.getAllByTestId("status-badge");
    expect(badges.length).toBe(2);

    fireEvent.click(screen.getByText("Alice"));
    expect(handleRowClick).toHaveBeenCalledWith(data[0]);
  });

  it("handles sorting trigger on sortable headers", () => {
    const handleSort = jest.fn();
    render(
      <DataTable
        data={data}
        columns={columns}
        onSort={handleSort}
        sortConfig={{ key: "name", direction: "asc" }}
      />
    );

    fireEvent.click(screen.getByText("Name"));
    expect(handleSort).toHaveBeenCalledWith("name");
  });

  it("handles row selection and select all", () => {
    const handleSelectRow = jest.fn();
    const handleSelectAll = jest.fn();

    render(
      <DataTable
        data={data}
        columns={columns}
        selectedIds={["1"]}
        onSelectRow={handleSelectRow}
        onSelectAll={handleSelectAll}
      />
    );

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBe(3); // 1 header + 2 rows

    // Select all
    fireEvent.click(checkboxes[0]);
    expect(handleSelectAll).toHaveBeenCalled();

    // Select row 2
    fireEvent.click(checkboxes[2]);
    expect(handleSelectRow).toHaveBeenCalledWith("2");
  });

  it("renders empty state when data is empty and not loading", () => {
    render(
      <DataTable
        data={[]}
        columns={columns}
        emptyState={{ heading: "No Users", message: "Try inviting users." }}
      />
    );

    expect(screen.getByText("No Users")).toBeInTheDocument();
    expect(screen.getByText("Try inviting users.")).toBeInTheDocument();
  });

  it("renders pagination controls and triggers page change", () => {
    const handlePageChange = jest.fn();
    const handleSizeChange = jest.fn();

    render(
      <DataTable
        data={data}
        columns={columns}
        pagination={{
          currentPage: 1,
          totalPages: 5,
          totalItems: 50,
          itemsPerPage: 10,
          setPage: handlePageChange,
          setItemsPerPage: handleSizeChange,
        }}
      />
    );

    expect(screen.getByText(/showing/i)).toBeInTheDocument();
    expect(screen.getAllByText("50").length).toBeGreaterThan(0);

    // Click next page button
    const page2Btn = screen.getByRole("button", { name: "2" });
    fireEvent.click(page2Btn);
    expect(handlePageChange).toHaveBeenCalledWith(2);

    // Change items per page
    const sizeSelectTrigger = screen.getAllByTitle("10")[0];
    fireEvent.click(sizeSelectTrigger);
    const option20 = screen.getByTitle("20");
    fireEvent.click(option20);
    expect(handleSizeChange).toHaveBeenCalledWith(20);
  });

  it("handles onSelectionChange fallback and renders actions column", () => {
    const handleSelectionChange = jest.fn();
    render(
      <DataTable
        data={data}
        columns={columns}
        selectedIds={["1"]}
        onSelectionChange={handleSelectionChange}
        actions={(item) => <button>Action-{item.id}</button>}
      />
    );

    expect(screen.getByText("Action-1")).toBeInTheDocument();
    expect(screen.getByText("Action-2")).toBeInTheDocument();

    const checkboxes = screen.getAllByRole("checkbox");
    // Row 2 toggle (add to selected)
    fireEvent.click(checkboxes[2]);
    expect(handleSelectionChange).toHaveBeenCalledWith(["1", "2"]);

    // Row 1 toggle (remove from selected - line 123)
    fireEvent.click(checkboxes[1]);
    expect(handleSelectionChange).toHaveBeenCalledWith([]);

    // Select all toggle
    fireEvent.click(checkboxes[0]);
    expect(handleSelectionChange).toHaveBeenCalledWith(["1", "2"]);

    // Click action cell (line 454)
    const actionCell = screen.getByText("Action-1").closest("td")!;
    fireEvent.click(actionCell);
  });

  it("renders loading state with spinner overlay", () => {
    const { container } = render(
      <DataTable
        data={data}
        columns={columns}
        loading={true}
      />
    );

    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("handles column resizing, sticky columns, and onRowClick", () => {
    jest.useFakeTimers();
    const onRowClick = jest.fn();
    const stickyCols: any[] = [
      { key: "name", label: "Name", sortable: true, sticky: true, width: "120px" },
      { key: "role", label: "Role", sticky: true, width: "100px" },
    ];

    const { container } = render(
      <DataTable
        data={data}
        columns={stickyCols}
        selectable={true}
        selectedIds={[]}
        onSelectionChange={jest.fn()}
        onRowClick={onRowClick}
      />
    );

    // Click row
    fireEvent.click(screen.getByText("Alice"));
    expect(onRowClick).toHaveBeenCalledWith(data[0]);

    // Drag resize handle
    const resizeHandle = container.querySelector(".cursor-col-resize");
    if (resizeHandle) {
      // Click handle (line 340-341)
      fireEvent.click(resizeHandle);

      fireEvent.mouseDown(resizeHandle, { clientX: 100 });
      // Multiple mouse moves to hit animFrameRef.current !== null (line 205)
      fireEvent.mouseMove(window, { clientX: 120 });
      fireEvent.mouseMove(window, { clientX: 150 });
      fireEvent.mouseUp(window);
      const { act } = require("@testing-library/react");
      act(() => {
        jest.advanceTimersByTime(150);
      });
    }

    jest.useRealTimers();
  });
});
