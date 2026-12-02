import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter/MultiSelectFilter";
import { User } from "lucide-react";

describe("MultiSelectFilter Component", () => {
  const options = [
    { value: "opt1", label: "Option One" },
    { value: "opt2", label: "Option Two" },
    { value: "opt3", label: "Option Three" },
  ];

  beforeAll(() => {
    window.HTMLElement.prototype.getBoundingClientRect = jest.fn(() => ({
      top: 100,
      bottom: 140,
      left: 50,
      right: 250,
      width: 200,
      height: 40,
      x: 50,
      y: 100,
      toJSON: () => {},
    }));
  });

  it("renders with placeholder and label when no values selected", () => {
    const { container } = render(
      <MultiSelectFilter
        label="Test Filter"
        placeholder="Choose options..."
        options={options}
        value={[]}
      />
    );

    expect(screen.getByText("Test Filter")).toBeInTheDocument();
    expect(screen.getByText("Choose options...")).toBeInTheDocument();
    const trigger = container.querySelector("button");
    expect(trigger).toBeInTheDocument();
  });

  it("renders single and multiple selected options properly in trigger", () => {
    const { rerender, container } = render(
      <MultiSelectFilter
        options={options}
        value={["opt1"]}
      />
    );
    const triggerText = container.querySelector("span.text-brand-primary");
    expect(triggerText).toHaveTextContent("Option One");

    rerender(
      <MultiSelectFilter
        options={options}
        value={["opt1", "opt2"]}
      />
    );
    const triggerTextMultiple = container.querySelector("span.text-brand-primary");
    expect(triggerTextMultiple).toHaveTextContent("2 Selected");
  });

  it("renders with icon, required asterisk, and error message", () => {
    render(
      <MultiSelectFilter
        label="Required Field"
        required
        icon={User}
        error="This field is required"
        options={options}
        value={[]}
      />
    );

    expect(screen.getByText("This field is required")).toBeInTheDocument();
    expect(screen.getByText("*")).toBeInTheDocument();
  });

  it("opens portal dropdown on click, filters options with search, and toggles selection", () => {
    const handleChange = jest.fn();
    const { container } = render(
      <MultiSelectFilter
        options={options}
        value={["opt1"]}
        onChange={handleChange}
      />
    );

    const trigger = container.querySelector("button")!;
    fireEvent.click(trigger);

    const searchInput = screen.getByPlaceholderText("Search options...");
    expect(searchInput).toBeInTheDocument();

    const menu = searchInput.closest(".fixed")!;
    expect(menu).toHaveClass("opacity-100");

    // Filter to "Two"
    fireEvent.change(searchInput, { target: { value: "Two" } });
    expect(within(menu).queryByText("Option One")).not.toBeInTheDocument();
    expect(within(menu).getByText("Option Two")).toBeInTheDocument();

    // Click Option Two to toggle selection
    fireEvent.click(within(menu).getByText("Option Two"));
    expect(handleChange).toHaveBeenCalledWith(["opt1", "opt2"]);
  });

  it("allows deselecting an option when clicked again", () => {
    const handleChange = jest.fn();
    const { container } = render(
      <MultiSelectFilter
        options={options}
        value={["opt1"]}
        onChange={handleChange}
      />
    );

    const trigger = container.querySelector("button")!;
    fireEvent.click(trigger);

    const searchInput = screen.getByPlaceholderText("Search options...");
    const menu = searchInput.closest(".fixed")!;
    fireEvent.click(within(menu).getByText("Option One"));
    expect(handleChange).toHaveBeenCalledWith([]);
  });

  it("clears all selected values when Clear All button is clicked", () => {
    const handleChange = jest.fn();
    render(
      <MultiSelectFilter
        options={options}
        value={["opt1", "opt2"]}
        onChange={handleChange}
      />
    );

    const clearBtn = screen.getByTitle("Clear all");
    fireEvent.click(clearBtn);
    expect(handleChange).toHaveBeenCalledWith([]);
  });

  it("handles loading state and no matches found", () => {
    const { rerender, container } = render(
      <MultiSelectFilter
        options={options}
        value={[]}
        loading={false}
      />
    );

    const trigger = container.querySelector("button")!;
    fireEvent.click(trigger);

    const searchInput = screen.getByPlaceholderText("Search options...");
    fireEvent.change(searchInput, { target: { value: "NonExistent" } });
    expect(screen.getByText("No matches found")).toBeInTheDocument();

    rerender(
      <MultiSelectFilter
        options={[]}
        value={[]}
        loading={true}
      />
    );
    expect(screen.getByText("Finding options...")).toBeInTheDocument();
  });

  it("supports custom option render function and compactFilter variant", () => {
    const customOptions = [
      {
        value: "c1",
        label: "Custom 1",
        render: (opt: any) => <span data-testid="custom-label">{opt.label}!</span>,
      },
    ];

    const { container } = render(
      <MultiSelectFilter
        options={customOptions}
        variant="compactFilter"
        value={[]}
      />
    );

    const trigger = container.querySelector("button")!;
    fireEvent.click(trigger);

    expect(screen.getByTestId("custom-label")).toHaveTextContent("Custom 1!");
  });

  it("closes dropdown when clicked outside", () => {
    const { container } = render(
      <div>
        <div data-testid="outside">Outside Element</div>
        <MultiSelectFilter
          options={options}
          value={[]}
        />
      </div>
    );

    const trigger = container.querySelector("button")!;
    fireEvent.click(trigger);
    expect(screen.getByPlaceholderText("Search options...")).toBeInTheDocument();

    // Click outside
    fireEvent.mouseDown(screen.getByTestId("outside"));
    const dropdownMenu = screen.getByPlaceholderText("Search options...").closest(".fixed");
    expect(dropdownMenu).toHaveClass("invisible");

    // Reopen to test detached target (line 106) and stopPropagation on menu, input, options
    fireEvent.click(trigger);
    expect(dropdownMenu).toHaveClass("opacity-100");

    // Click/mousedown on menu (lines 222-223)
    fireEvent.mouseDown(dropdownMenu!);
    fireEvent.click(dropdownMenu!);

    // Click/mousedown on search input (lines 245-246)
    const searchInput = screen.getByPlaceholderText("Search options...");
    fireEvent.mouseDown(searchInput);
    fireEvent.click(searchInput);

    // Mousedown on an option button (line 282)
    const optOne = screen.getByText("Option One").closest("button")!;
    fireEvent.mouseDown(optOne);

    // Detached target (line 106)
    const detachedEl = document.createElement("div");
    fireEvent.mouseDown(document, { target: detachedEl });
    // Should still be open because target is not in document.body
    expect(dropdownMenu).toHaveClass("opacity-100");
  });
});
