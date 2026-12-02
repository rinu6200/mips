import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SavedFiltersModal } from "@/components/tickets/SavedFiltersModal";

jest.mock("@/components/ui/MultiSelectFilter/MultiSelectFilter", () => ({
  MultiSelectFilter: ({ label, value, options, onChange }: any) => (
    <div data-testid={`msf-${label}`}>
      <span>{label}:{(value || []).join(",")}</span>
      {options?.map((o: any, idx: number) => (
        <div key={idx}>{o.render ? o.render() : o.label}</div>
      ))}
      <button
        type="button"
        data-testid={`msf-change-${label}`}
        onClick={() => onChange(["val-1", "val-2"])}
      >
        Change {label}
      </button>
    </div>
  ),
}));

describe("SavedFiltersModal", () => {
  const mockFilters: any[] = [
    {
      id: "filter-1",
      name: "Critical Issues",
      tab: "All Requests",
      filters: {
        priorityFilter: "Critical",
        statusFilter: "Open",
      },
    },
    {
      id: "filter-2",
      name: "My Site IDs",
      tab: "My Site Id Requests",
      filters: {
        siteIdFilter: "SITE-123",
      },
    },
  ];

  it("renders list of saved filters with tab pills and applies filter", () => {
    const handleApply = jest.fn();
    const handleClose = jest.fn();

    render(
      <SavedFiltersModal
        isOpen={true}
        onClose={handleClose}
        filters={mockFilters}
        onApply={handleApply}
        onDelete={jest.fn()}
        onUpdate={jest.fn()}
      />
    );

    expect(screen.getByText("Saved Filters")).toBeInTheDocument();
    expect(screen.getByText("All (2)")).toBeInTheDocument();
    expect(screen.getByText("Critical Issues")).toBeInTheDocument();
    expect(screen.getByText("My Site IDs")).toBeInTheDocument();

    // Click Apply on first filter
    const applyBtns = screen.getAllByRole("button", { name: "Apply" });
    fireEvent.click(applyBtns[0]);

    expect(handleApply).toHaveBeenCalledWith(mockFilters[0]);
    expect(handleClose).toHaveBeenCalled();
  });

  it("deletes a filter", async () => {
    const handleDelete = jest.fn().mockResolvedValue(true);

    const { container } = render(
      <SavedFiltersModal
        isOpen={true}
        onClose={jest.fn()}
        filters={mockFilters}
        onApply={jest.fn()}
        onDelete={handleDelete}
        onUpdate={jest.fn()}
      />
    );

    // Click delete icon button
    const deleteBtns = container.querySelectorAll("button");
    // Find button containing Trash icon
    const trashBtn = Array.from(deleteBtns).find((b) => b.querySelector(".lucide-trash-2"));
    expect(trashBtn).toBeTruthy();

    fireEvent.click(trashBtn!);

    await waitFor(() => {
      expect(handleDelete).toHaveBeenCalledWith("filter-1");
    });
  });

  it("allows editing a filter name and saving", async () => {
    const handleUpdate = jest.fn().mockResolvedValue(true);
    const handleApply = jest.fn();
    const handleClose = jest.fn();

    const { container } = render(
      <SavedFiltersModal
        isOpen={true}
        onClose={handleClose}
        filters={mockFilters}
        onApply={handleApply}
        onDelete={jest.fn()}
        onUpdate={handleUpdate}
      />
    );

    // Find pencil icon button
    const pencilBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.querySelector(".lucide-pencil")
    );
    expect(pencilBtn).toBeTruthy();

    fireEvent.click(pencilBtn!);

    // Input appears with filter name
    const editInput = screen.getByDisplayValue("Critical Issues");
    fireEvent.change(editInput, { target: { value: "Updated Filter Name" } });

    // Save changes
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        "filter-1",
        "Updated Filter Name",
        expect.any(Object)
      );
      expect(handleApply).toHaveBeenCalled();
      expect(handleClose).toHaveBeenCalled();
    });
  });

  it("switches tab pills and formats assignee summary with object and string assignees", () => {
    const richFilters: any[] = [
      {
        id: "filter-1",
        name: "Assigned Filter",
        tab: "All Requests",
        filters: {
          assigneeFilter: "acc-1,Bob,unknown-id",
          organizationFilter: "Acme",
          productL1Filter: "MIPS",
          productL2Filter: "P8700",
          typeFilter: "Bug",
          labelFilter: "urgent,customer priority",
        },
      },
      {
        id: "filter-2",
        name: "My Site IDs",
        tab: "My Site Id Requests",
        filters: {
          siteIdFilter: "SITE-123",
        },
      },
    ];

    render(
      <SavedFiltersModal
        isOpen={true}
        onClose={jest.fn()}
        filters={richFilters}
        onApply={jest.fn()}
        onDelete={jest.fn()}
        onUpdate={jest.fn()}
        availableAssignees={[
          { name: "Alice", accountId: "acc-1" },
          "Bob",
        ]}
      />
    );

    expect(screen.getByText(/Alice, Bob, unknown-id/)).toBeInTheDocument();

    // Switch to specific tab pill
    fireEvent.click(screen.getByRole("button", { name: "My Site Id Requests (1)" }));
    expect(screen.getByText("My Site IDs")).toBeInTheDocument();
    expect(screen.queryByText("Assigned Filter")).not.toBeInTheDocument();

    // Switch back to All
    fireEvent.click(screen.getByRole("button", { name: "All (2)" }));
    expect(screen.getByText("Assigned Filter")).toBeInTheDocument();
    expect(screen.getByText("My Site IDs")).toBeInTheDocument();
  });

  it("supports keyboard Enter/Escape, Cancel button, and editing all MultiSelectFilter fields", async () => {
    const handleUpdate = jest.fn().mockResolvedValue(true);
    const richFilters: any[] = [
      {
        id: "filter-1",
        name: "All Req Filter",
        tab: "All Requests",
        filters: {
          statusFilter: "Open",
          priorityFilter: "High",
          assigneeFilter: "acc-1",
          organizationFilter: "Acme",
          productL1Filter: "MIPS",
          productL2Filter: "P8700",
          typeFilter: "Bug",
          labelFilter: "urgent,customer priority",
        },
      },
      {
        id: "filter-2",
        name: "Site Req Filter",
        tab: "My Site Id Requests",
        filters: {
          siteIdFilter: "SITE-123",
        },
      },
    ];

    const { container } = render(
      <SavedFiltersModal
        isOpen={true}
        onClose={jest.fn()}
        filters={richFilters}
        onApply={jest.fn()}
        onDelete={jest.fn()}
        onUpdate={handleUpdate}
        canViewInternalFilters={true}
        availableStatuses={["Open", "Closed"]}
        availablePriorities={["High", "Low"]}
        availableAssignees={[{ name: "Alice", accountId: "acc-1" }, "Bob"]}
        availableOrganizations={["Acme"]}
        availableProductL1s={["MIPS"]}
        availableProductL2s={["P8700"]}
        availableRequestTypes={[{ name: "Submit a request or incident" }, "Bug"]}
        availableSiteIds={["SITE-123"]}
        availableLabels={["urgent", "customer priority"]}
      />
    );

    const pencilBtns = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.querySelector(".lucide-pencil")
    );

    // Open edit on first filter, test Escape closes edit mode
    fireEvent.click(pencilBtns[0]);
    const inputEsc = screen.getByDisplayValue("All Req Filter");
    fireEvent.keyDown(inputEsc, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();

    // Re-open edit on first filter, test Cancel button
    fireEvent.click(
      Array.from(container.querySelectorAll("button")).filter((b) => b.querySelector(".lucide-pencil"))[0]
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();

    // Open edit on first filter, change all visible MultiSelectFilters, press Enter
    fireEvent.click(
      Array.from(container.querySelectorAll("button")).filter((b) => b.querySelector(".lucide-pencil"))[0]
    );
    fireEvent.click(screen.getByTestId("msf-change-Status"));
    fireEvent.click(screen.getByTestId("msf-change-Priority"));
    fireEvent.click(screen.getByTestId("msf-change-Assignee"));
    fireEvent.click(screen.getByTestId("msf-change-Organization"));
    fireEvent.click(screen.getByTestId("msf-change-Product L1"));
    fireEvent.click(screen.getByTestId("msf-change-Product L2"));
    fireEvent.click(screen.getByTestId("msf-change-Type"));
    fireEvent.click(screen.getByTestId("msf-change-Labels"));

    const inputEnter = screen.getByDisplayValue("All Req Filter");
    fireEvent.change(inputEnter, { target: { value: "Edited via Enter" } });
    fireEvent.keyDown(inputEnter, { key: "Enter" });

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        "filter-1",
        "Edited via Enter",
        expect.objectContaining({
          statusFilter: "val-1,val-2",
          priorityFilter: "val-1,val-2",
          assigneeFilter: "val-1,val-2",
          organizationFilter: "val-1,val-2",
          productL1Filter: "val-1,val-2",
          productL2Filter: "val-1,val-2",
          typeFilter: "val-1,val-2",
        })
      );
    });

    // Also edit second filter to cover Site ID MultiSelectFilter
    fireEvent.click(
      Array.from(container.querySelectorAll("button")).filter((b) => b.querySelector(".lucide-pencil"))[1]
    );
    fireEvent.click(screen.getByTestId("msf-change-Site ID"));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        "filter-2",
        "Site Req Filter",
        expect.objectContaining({ siteIdFilter: "val-1,val-2" })
      );
    });
  });
});

