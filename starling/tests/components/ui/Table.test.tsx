import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/Table/Table";
import { SimpleTable } from "@/components/ui/Table/SimpleTable";

describe("Table and SimpleTable Components", () => {
  describe("Table Primitives", () => {
    it("renders full table with headers, body, rows, and cells with click handlers and variants", () => {
      const handleRowClick = jest.fn();
      const handleThClick = jest.fn();
      const handleTdClick = jest.fn();

      render(
        <Table className="custom-table">
          <THead>
            <TR onClick={handleRowClick}>
              <TH align="left" variant="condensed" onClick={handleThClick}>ID</TH>
              <TH align="center" variant="rowBorder">Status</TH>
              <TH align="right">Action</TH>
            </TR>
          </THead>
          <TBody>
            <TR>
              <TD align="left" variant="condensed" onClick={handleTdClick}>1</TD>
              <TD align="center" variant="rowBorder">Active</TD>
              <TD align="right">View</TD>
            </TR>
          </TBody>
        </Table>
      );

      expect(screen.getByText("ID")).toBeInTheDocument();
      expect(screen.getByText("Active")).toBeInTheDocument();

      fireEvent.click(screen.getByText("ID"));
      expect(handleThClick).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByText("1"));
      expect(handleTdClick).toHaveBeenCalledTimes(1);
    });
  });

  describe("SimpleTable", () => {
    const columns = [
      { header: "Name", key: "name", align: "left" as const },
      { header: "Role", key: "role", align: "center" as const },
      {
        header: "Status",
        key: "status",
        align: "right" as const,
        render: (item: any) => <span>Custom: {item.status}</span>,
      },
    ];

    const data = [
      { name: "John", role: "Admin", status: "Active" },
      { name: "Jane", role: "Dev", status: "Inactive" },
    ];

    it("renders table columns and rows", () => {
      render(<SimpleTable columns={columns} data={data} />);

      expect(screen.getByText("Name")).toBeInTheDocument();
      expect(screen.getByText("John")).toBeInTheDocument();
      expect(screen.getByText("Custom: Active")).toBeInTheDocument();
      expect(screen.getByText("Custom: Inactive")).toBeInTheDocument();
    });

    it("renders emptyState when data is empty", () => {
      render(
        <SimpleTable
          columns={columns}
          data={[]}
          emptyState={<div>No data records found</div>}
        />
      );

      expect(screen.getByText("No data records found")).toBeInTheDocument();
    });
  });
});

