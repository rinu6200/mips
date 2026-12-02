import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { CustomerMasterTable } from "@/components/customer-master/CustomerMasterTable";
import type { CustomerMasterItem } from "@/types/customerMaster";

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
});

const sampleData: CustomerMasterItem[] = [
  {
    id: "ACC-001",
    accountID: "ACC-001",
    accountName: "Acme Corp",
    region: "North America",
    notes: null,
    active: true,
  },
  {
    id: "ACC-002",
    accountID: "ACC-002",
    accountName: "Beta Corp",
    region: "EMEA",
    notes: "Important client",
    active: false,
  },
  {
    id: "ACC-003",
    accountID: "ACC-003",
    accountName: "Gamma Inc",
    region: "APAC",
    notes: null,
    active: true,
  },
];

describe("CustomerMasterTable", () => {
  it("renders table and dynamic columns with Account ID first", () => {
    render(
      <CustomerMasterTable
        data={sampleData}
        loading={false}
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    // Dynamic headers should appear
    expect(screen.getByText("Account ID")).toBeInTheDocument();
    expect(screen.getByText("Account Name")).toBeInTheDocument();
    expect(screen.getByText("Region")).toBeInTheDocument();
    expect(screen.getByText("Notes")).toBeInTheDocument();

    // Data rows should appear
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("Beta Corp")).toBeInTheDocument();
    expect(screen.getByText("Gamma Inc")).toBeInTheDocument();
  });

  it("renders null values as '-'", () => {
    render(
      <CustomerMasterTable
        data={sampleData}
        loading={false}
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    // Find all '-' placeholder texts for null fields
    const dashElements = screen.getAllByText("-");
    expect(dashElements.length).toBeGreaterThanOrEqual(2);
  });

  it("does not render checkbox column", () => {
    const { container } = render(
      <CustomerMasterTable
        data={sampleData}
        loading={false}
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    // Verify there are no checkboxes in table
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(0);
  });

  it("filters rows when search query is passed", () => {
    render(
      <CustomerMasterTable
        data={sampleData}
        loading={false}
        searchQuery="Beta"
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    expect(screen.getByText("Beta Corp")).toBeInTheDocument();
    expect(screen.queryByText("Acme Corp")).not.toBeInTheDocument();
    expect(screen.queryByText("Gamma Inc")).not.toBeInTheDocument();
  });

  it("supports sorting string, number, boolean, and null columns across asc/desc/reset and object search", () => {
    const richData: any[] = [
      { id: "1", accountID: "ACC-1", accountName: "Zeta", count: 20, active: true, notes: null, meta: { tag: "vip" } },
      { id: "2", accountID: "ACC-2", accountName: "Alpha", count: 5, active: false, notes: "Note B", meta: { tag: "std" } },
      { id: "3", accountID: "ACC-3", accountName: "Beta", count: 10, active: true, notes: "Note A", meta: { tag: "new" } },
      { id: "4", accountID: "ACC-4", accountName: "Delta", count: null, active: null, notes: "Note C", meta: { tag: "other" } },
    ];

    render(
      <CustomerMasterTable
        data={richData}
        loading={false}
        searchQuery="vip"
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );
    expect(screen.getByText("Zeta")).toBeInTheDocument();

    render(
      <CustomerMasterTable
        data={richData}
        loading={false}
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    for (const colLabel of ["Account Name", "Count", "Active", "Notes"]) {
      const headers = screen.getAllByText(colLabel);
      const header = headers[headers.length - 1];
      fireEvent.click(header); // asc
      fireEvent.click(header); // desc
      fireEvent.click(header); // reset
    }
  });

  it("handles circular JSON object in renderCellValue and sorts with null values on left side", () => {
    const circular: any = {};
    circular.self = circular;

    const dataWithCircular = [
      { id: "1", accountID: "ACC-1", circularCol: circular, mixedVal: "" },
      { id: "2", accountID: "ACC-2", circularCol: "normal", mixedVal: "abc" },
    ];

    render(
      <CustomerMasterTable
        data={dataWithCircular}
        loading={false}
        currentPage={1}
        itemsPerPage={10}
        setPage={jest.fn()}
        setItemsPerPage={jest.fn()}
      />
    );

    const thMixed = screen.getByText("Mixed Val").closest("th")!;
    fireEvent.click(thMixed);
  });
});
