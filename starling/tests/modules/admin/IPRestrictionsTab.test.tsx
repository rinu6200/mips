import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { IPRestrictionsTab } from "@/modules/admin/tabs/IPRestrictionsTab";

describe("IPRestrictionsTab", () => {
  it("renders IP restrictions, selects rows/all, sorts columns, and opens row actions", () => {
    render(<IPRestrictionsTab />);

    expect(screen.getByText("192.168.1.1/32")).toBeInTheDocument();
    expect(screen.getByText("Add IP Restriction")).toBeInTheDocument();

    // Select single row and Select all / deselect all
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[0]);

    // Sort by IP Address (asc -> desc)
    const ipHeader = screen.getByText("IP Address");
    fireEvent.click(ipHeader);
    fireEvent.click(ipHeader);

    // Open dropdown actions on first row
    const actionBtns = screen
      .getAllByRole("button")
      .filter((b) => b.querySelector("svg.lucide-more-vertical") || b.textContent === "");
    if (actionBtns[0]) {
      fireEvent.click(actionBtns[0]);
      const editItem = screen.queryByText("Edit Restriction");
      if (editItem) fireEvent.click(editItem);
    }

    // Pagination items per page change
    const pageSizeElements = screen.getAllByTitle("10");
    const pageSizeBtn = pageSizeElements[0].closest("button") || pageSizeElements[0];
    fireEvent.click(pageSizeBtn);
    const opt20 = screen.getByTitle("20");
    fireEvent.click(opt20);
  });
});

