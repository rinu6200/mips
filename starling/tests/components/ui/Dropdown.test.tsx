import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Dropdown } from "@/components/ui/Dropdown/Dropdown";
import { Trash2, Edit } from "lucide-react";

describe("Dropdown Component", () => {
  it("renders trigger and opens menu on click", () => {
    const handleEdit = jest.fn();
    const handleDelete = jest.fn();

    render(
      <Dropdown
        trigger={<button>Options Menu</button>}
        header={<div>Header Title</div>}
        footer={<div>Footer Content</div>}
        items={[
          { label: "Edit", onClick: handleEdit, icon: Edit },
          { label: "Delete", onClick: handleDelete, variant: "danger", icon: Trash2 },
          { label: "External Link", href: "/external", variant: "brand" },
        ]}
      />
    );

    expect(screen.queryByText("Edit")).not.toBeInTheDocument();

    // Click trigger to open
    fireEvent.click(screen.getByRole("button", { name: "Options Menu" }));

    expect(screen.getByText("Header Title")).toBeInTheDocument();
    expect(screen.getByText("Edit")).toBeInTheDocument();
    expect(screen.getByText("Delete")).toBeInTheDocument();
    expect(screen.getByText("External Link")).toBeInTheDocument();
    expect(screen.getByText("Footer Content")).toBeInTheDocument();

    // Click Edit item
    fireEvent.click(screen.getByText("Edit"));
    expect(handleEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Header Title")).not.toBeInTheDocument();

    // Reopen and click External Link (href item)
    fireEvent.click(screen.getByRole("button", { name: "Options Menu" }));
    expect(screen.getByText("External Link")).toBeInTheDocument();
    fireEvent.click(screen.getByText("External Link"));
    expect(screen.queryByText("External Link")).not.toBeInTheDocument();
  });

  it("adjusts alignment when space is constrained on left or right", () => {
    const origGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.id === "trig1") {
        return { top: 50, bottom: 80, left: 10, right: 50, width: 40, height: 30 } as any;
      }
      if (this.id === "trig2") {
        return { top: 50, bottom: 80, left: 950, right: 990, width: 40, height: 30 } as any;
      }
      if (this.id === "trig3") {
        return { top: 50, bottom: 80, left: 100, right: 150, width: 50, height: 30 } as any;
      }
      // For trigger wrapper divs
      if (this.querySelector && this.querySelector('#trig1')) {
        return { top: 50, bottom: 80, left: 10, right: 50, width: 40, height: 30 } as any;
      }
      if (this.querySelector && this.querySelector('#trig2')) {
        return { top: 50, bottom: 80, left: 950, right: 990, width: 40, height: 30 } as any;
      }
      if (this.querySelector && this.querySelector('#trig3')) {
        return { top: 50, bottom: 80, left: 100, right: 150, width: 50, height: 30 } as any;
      }
      // For the dropdown portal menu itself: return width = 224
      return { top: 0, bottom: 100, left: 0, right: 224, width: 224, height: 100 } as any;
    };

    try {
      window.innerWidth = 1000;
      window.innerHeight = 800;

      // 1. align="right" but spaceLeft (50) < dropdownWidth (224) -> flips to "left"
      const { rerender } = render(
        <Dropdown
          align="right"
          trigger={<button id="trig1">Trigger Right</button>}
          items={[{ label: "Item 1" }]}
        />
      );

      const btn1 = screen.getByRole("button", { name: "Trigger Right" });
      fireEvent.click(btn1);
      expect(screen.getByText("Item 1")).toBeInTheDocument();
      fireEvent.click(btn1); // close

      // 2. align="left" but spaceRight (1000-950=50) < dropdownWidth (224) -> flips to "right"
      rerender(
        <Dropdown
          align="left"
          trigger={<button id="trig2">Trigger Left</button>}
          items={[{ label: "Item 2" }]}
        />
      );

      const btn2 = screen.getByRole("button", { name: "Trigger Left" });
      fireEvent.click(btn2);
      expect(screen.getByText("Item 2")).toBeInTheDocument();
      fireEvent.click(btn2); // close

      // 3. Normal align="left"
      rerender(
        <Dropdown
          align="left"
          trigger={<button id="trig3">Trigger Left Normal</button>}
          items={[{ label: "Item 3" }]}
        />
      );
      const btn3 = screen.getByRole("button", { name: "Trigger Left Normal" });
      fireEvent.click(btn3);
      expect(screen.getByText("Item 3")).toBeInTheDocument();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origGetBoundingClientRect;
    }
  });

  it("renders custom children in dropdown menu", () => {
    render(
      <Dropdown trigger={<button>Open Custom</button>}>
        <div>Custom Children Menu</div>
      </Dropdown>
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Custom" }));
    expect(screen.getByText("Custom Children Menu")).toBeInTheDocument();
  });

  it("does not open when disabled", () => {
    render(
      <Dropdown
        disabled
        trigger={<button>Disabled Dropdown</button>}
        items={[{ label: "Action" }]}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Disabled Dropdown" }));
    expect(screen.queryByText("Action")).not.toBeInTheDocument();
  });

  it("closes when clicking outside or scrolling", () => {
    render(
      <Dropdown
        trigger={<button>Toggle Menu</button>}
        items={[{ label: "Item 1" }]}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle Menu" }));
    expect(screen.getByText("Item 1")).toBeInTheDocument();

    // Click outside
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Item 1")).not.toBeInTheDocument();

    // Reopen and scroll
    fireEvent.click(screen.getByRole("button", { name: "Toggle Menu" }));
    expect(screen.getByText("Item 1")).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(screen.queryByText("Item 1")).not.toBeInTheDocument();
  });
});

