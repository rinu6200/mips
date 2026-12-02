import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Select } from "@/components/ui/Select/Select";
import { MultiSelect } from "@/components/ui/MultiSelect/MultiSelect";
import { Filter } from "lucide-react";

describe("Select and MultiSelect Components", () => {
  describe("Select", () => {
    const options = [
      { value: "apple", label: "Apple" },
      { value: "banana", label: "Banana" },
      { value: "cherry", label: "Cherry" },
    ];

    it("renders with placeholder and options, opens dropdown, filters, selects option", () => {
      const handleValueChange = jest.fn();
      const handleChange = jest.fn();

      const { container } = render(
        <Select
          label="Favorite Fruit"
          placeholder="Choose fruit"
          options={options}
          onValueChange={handleValueChange}
          onChange={handleChange}
          name="fruit"
          icon={Filter}
        />
      );

      expect(screen.getByText("Favorite Fruit")).toBeInTheDocument();
      expect(screen.getByTitle("Choose fruit")).toBeInTheDocument();

      // Open dropdown by clicking the main trigger button
      const triggerBtn = container.querySelector("button")!;
      fireEvent.click(triggerBtn);

      // Search in dropdown
      const searchInput = screen.getByPlaceholderText("Search options...");
      fireEvent.click(searchInput);
      fireEvent.change(searchInput, { target: { value: "ban" } });

      // Click Banana
      const bananaBtn = screen.getByTitle("Banana");
      fireEvent.click(bananaBtn);

      expect(handleValueChange).toHaveBeenCalledWith("banana");
    });

    it("renders options passed as children", () => {
      const handleValueChange = jest.fn();
      render(
        <Select onValueChange={handleValueChange} defaultValue="dog">
          <option value="cat">Cat</option>
          <option value="dog">Dog</option>
        </Select>
      );

      expect(screen.getAllByTitle("Dog").length).toBeGreaterThan(0);
    });

    it("handles clearable button click", () => {
      const handleValueChange = jest.fn();
      render(
        <Select
          options={options}
          value="apple"
          clearable
          onValueChange={handleValueChange}
        />
      );

      expect(screen.getAllByTitle("Apple").length).toBeGreaterThan(0);

      const clearBtn = screen.getByTitle("Clear");
      fireEvent.click(clearBtn);
      expect(handleValueChange).toHaveBeenCalledWith("");
    });

    it("renders disabled and compact variants", () => {
      const { container } = render(
        <Select
          options={options}
          disabled
          variant="compact"
          placeholder="Disabled select"
        />
      );
      const button = container.querySelector("button")!;
      expect(button).toBeDisabled();
    });
  });

  describe("MultiSelect", () => {
    const multiOptions = [
      { value: "red", label: "Red" },
      { value: "green", label: "Green" },
      { value: "blue", label: "Blue" },
    ];

    it("renders placeholder, toggles options, and removes selected tags", () => {
      const handleChange = jest.fn();
      const { container } = render(
        <MultiSelect
          label="Colors"
          placeholder="Pick colors"
          options={multiOptions}
          value={["red"]}
          onChange={handleChange}
        />
      );

      expect(screen.getByText("Colors")).toBeInTheDocument();

      // Open menu
      const toggle = container.querySelector("button")!;
      fireEvent.click(toggle);

      // Search option
      const searchInput = screen.getByPlaceholderText("Search options...");
      fireEvent.change(searchInput, { target: { value: "gre" } });

      // Toggle green
      const greenOption = screen.getByText("Green");
      fireEvent.click(greenOption);
      expect(handleChange).toHaveBeenCalledWith(["red", "green"]);
    });

    it("handles removing tags from selection list", () => {
      const handleChange = jest.fn();
      const { container } = render(
        <MultiSelect
          options={multiOptions}
          value={["red", "blue"]}
          onChange={handleChange}
        />
      );

      // Click remove icon (svg with hover:text-brand-primary) on first badge
      const removeIcons = container.querySelectorAll("svg.cursor-pointer");
      expect(removeIcons.length).toBeGreaterThan(0);
      fireEvent.click(removeIcons[0]);
      expect(handleChange).toHaveBeenCalledWith(["blue"]);
    });

    it("renders disabled state", () => {
      const { container } = render(<MultiSelect options={multiOptions} disabled placeholder="Disabled multi" />);
      const btn = container.querySelector("button")!;
      expect(btn).toBeDisabled();
    });

    it("toggles off an already selected option, handles Select All / Deselect All, and stops propagation", () => {
      const handleChange = jest.fn();
      const { container, rerender } = render(
        <MultiSelect
          options={multiOptions}
          value={["red"]}
          onChange={handleChange}
          icon={Filter}
          error="Error text"
          variant="compact"
        />
      );

      const toggle = container.querySelector("button")!;
      fireEvent.click(toggle);

      // Deselect already-selected 'red'
      const redButtons = screen.getAllByRole("button", { name: /Red/i });
      const redOption = redButtons[redButtons.length - 1];
      fireEvent.mouseDown(redOption);
      fireEvent.click(redOption);
      expect(handleChange).toHaveBeenCalledWith([]);

      // Click Select All when not all are selected
      const selectAllBtn = screen.getByRole("button", { name: /Select All/i });
      fireEvent.mouseDown(selectAllBtn);
      fireEvent.click(selectAllBtn);
      expect(handleChange).toHaveBeenCalledWith(["red", "green", "blue"]);

      // Rerender with all selected -> Deselect All
      rerender(
        <MultiSelect
          options={multiOptions}
          value={["red", "green", "blue"]}
          onChange={handleChange}
        />
      );
      const deselectAllBtn = screen.getByRole("button", { name: /Deselect All/i });
      fireEvent.click(deselectAllBtn);
      expect(handleChange).toHaveBeenCalledWith([]);
    });

    it("closes dropdown and clears search on click outside, and handles portal/input events", () => {
      const { container } = render(
        <MultiSelect options={multiOptions} value={[]} onChange={jest.fn()} />
      );
      const toggle = container.querySelector("button")!;
      fireEvent.click(toggle);

      const searchInput = screen.getByPlaceholderText("Search options...");
      fireEvent.mouseDown(searchInput);
      fireEvent.click(searchInput);
      fireEvent.change(searchInput, { target: { value: "zzz" } });
      expect(screen.getByText("No matches found")).toBeInTheDocument();

      // Click inside portal menu container does not close
      const portalMenu = searchInput.closest("div.fixed")!;
      fireEvent.mouseDown(portalMenu);
      fireEvent.click(portalMenu);
      expect(screen.getByText("No matches found")).toBeInTheDocument();

      // MouseDown on toggle button does not trigger click-outside close
      fireEvent.mouseDown(toggle);
      expect(screen.getByText("No matches found")).toBeInTheDocument();

      // MouseDown outside closes and clears search
      fireEvent.mouseDown(document.body);
      expect(searchInput).toHaveValue("");
    });

    it("renders with default options when options prop is omitted", () => {
      render(<MultiSelect />);
      expect(screen.getByText("Select...")).toBeInTheDocument();
    });

    it("renders loading and empty states and dropUp positioning", () => {
      const { container, rerender } = render(
        <MultiSelect options={[]} loading value={[]} onChange={jest.fn()} />
      );
      const toggle = container.querySelector("button")!;
      jest.spyOn(toggle, "getBoundingClientRect").mockReturnValue({
        top: 700,
        bottom: 740,
        left: 10,
        right: 210,
        width: 200,
        height: 40,
        x: 10,
        y: 700,
        toJSON: () => {},
      });

      fireEvent.click(toggle);
      expect(screen.getByText("Finding colleagues...")).toBeInTheDocument();

      // Loading with options
      rerender(<MultiSelect options={multiOptions} loading value={[]} onChange={jest.fn()} />);
      expect(screen.getByText("Updating list...")).toBeInTheDocument();

      // Not loading with empty options
      rerender(<MultiSelect options={[]} loading={false} value={[]} onChange={jest.fn()} />);
      expect(screen.getByText("No users found")).toBeInTheDocument();
    });
  });
});
