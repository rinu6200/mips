import React from "react";
import { render, screen } from "@testing-library/react";
import { BofDetailsTable } from "@/components/product-master/BofDetailsTable";
import { BomDetailsTable } from "@/components/product-master/BomDetailsTable";
import { MasterProductsTable } from "@/components/product-master/MasterProductsTable";

jest.mock("@/components/ui/DataTable/DataTable", () => ({
  DataTable: ({ data, columns, emptyState }: any) => (
    <div data-testid="mock-dt" data-cols={columns.length}>
      {data.length === 0 ? emptyState?.message : `Rows:${data.length}`}
    </div>
  ),
}));

describe("Product Master tables", () => {
  const baseProps = {
    data: [],
    loading: false,
    currentPage: 1,
    totalPages: 1,
    totalItems: 0,
    itemsPerPage: 10,
    hasMore: false,
    setPage: jest.fn(),
    setItemsPerPage: jest.fn(),
  };

  it("renders BofDetailsTable", () => {
    render(<BofDetailsTable {...baseProps} />);
    expect(screen.getByText("No BOF details found.")).toBeInTheDocument();
  });

  it("renders BomDetailsTable", () => {
    render(<BomDetailsTable {...baseProps} />);
    expect(screen.getByText("No BOM details found.")).toBeInTheDocument();
  });

  it("renders MasterProductsTable", () => {
    render(<MasterProductsTable {...baseProps} />);
    expect(screen.getByText("No master products found.")).toBeInTheDocument();
  });
});

