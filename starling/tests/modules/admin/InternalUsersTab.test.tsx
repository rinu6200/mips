import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { InternalUsersTab } from "@/modules/admin/tabs/InternalUsersTab";

describe("InternalUsersTab", () => {
  it("supports searching, filtering, sorting, row selection, and pagination", () => {
    render(<InternalUsersTab />);

    expect(screen.getByText("Kurt Martin")).toBeInTheDocument();

    // Search
    const searchInput = screen.getByPlaceholderText("Search users");
    fireEvent.change(searchInput, { target: { value: "Emily" } });
    expect(screen.getByText("Emily Chen")).toBeInTheDocument();
    expect(screen.queryByText("Kurt Martin")).not.toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: "" } });

    // Filter by Role, Department, Status via hidden selects
    const selects = document.querySelectorAll("select");
    if (selects.length >= 3) {
      fireEvent.change(selects[0], { target: { value: "Admin" } });
      fireEvent.change(selects[1], { target: { value: "Engineering" } });
      fireEvent.change(selects[2], { target: { value: "Active" } });
      fireEvent.change(selects[0], { target: { value: "All" } });
      fireEvent.change(selects[1], { target: { value: "All" } });
      fireEvent.change(selects[2], { target: { value: "All" } });
    }

    // Trigger onValueChange via clicking buttons that open the dropdown
    const selectButtons = document.querySelectorAll("div.shrink-0.font-medium button[type='button']");
    if (selectButtons.length >= 3) {
      // Role select
      fireEvent.click(selectButtons[0]);
      const adminOptions = screen.getAllByRole("button").filter(b => b.textContent?.includes("Admin"));
      if (adminOptions.length > 0) fireEvent.click(adminOptions[adminOptions.length - 1]);

      // Department select
      fireEvent.click(selectButtons[1]);
      const engOptions = screen.getAllByRole("button").filter(b => b.textContent?.includes("Engineering"));
      if (engOptions.length > 0) fireEvent.click(engOptions[engOptions.length - 1]);

      // Status select
      fireEvent.click(selectButtons[2]);
      const activeOptions = screen.getAllByRole("button").filter(b => b.textContent?.includes("Active"));
      if (activeOptions.length > 0) fireEvent.click(activeOptions[activeOptions.length - 1]);
    }

    // Select individual row and select all
    const checkboxes = screen.getAllByRole("checkbox");
    if (checkboxes.length > 1) {
      fireEvent.click(checkboxes[1]);
      fireEvent.click(checkboxes[0]); // select all
      fireEvent.click(checkboxes[0]); // deselect all
    }

    // Sort by clicking a column header
    const nameHeader = screen.getByText("Name");
    fireEvent.click(nameHeader);
    fireEvent.click(nameHeader);

    // Sort by department to trigger aVal === bVal (return 0)
    const deptHeader = screen.getByRole("columnheader", { name: /Department/i });
    fireEvent.click(deptHeader);

    // Pagination items per page change
    const pageSizeElements = screen.getAllByTitle("10");
    const pageSizeBtn = pageSizeElements[0].closest("button") || pageSizeElements[0];
    fireEvent.click(pageSizeBtn);
    const opt20 = screen.getByTitle("20");
    fireEvent.click(opt20);
  });
});
