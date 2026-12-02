import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Autocomplete } from "@/components/ui/Autocomplete/Autocomplete";

describe("Autocomplete Component", () => {
  const options = [
    { label: "Apple", value: "a1" },
    { label: "Banana", value: "b2" },
    { label: "Cherry", value: "c3" },
  ];

  it("renders with label, placeholder, and filters options on typing", () => {
    const handleSelect = jest.fn();
    render(
      <Autocomplete
        label="Fruits"
        placeholder="Type a fruit"
        options={options}
        onSelect={handleSelect}
        error="Fruit is required"
      />
    );

    expect(screen.getByText("Fruits")).toBeInTheDocument();
    expect(screen.getByText("Fruit is required")).toBeInTheDocument();

    const input = screen.getByPlaceholderText("Type a fruit");
    fireEvent.focus(input);
    expect(screen.getByText("Apple")).toBeInTheDocument();
    expect(screen.getByText("Banana")).toBeInTheDocument();

    // Type "an" to filter to Banana
    fireEvent.change(input, { target: { value: "an" } });
    expect(screen.queryByText("Apple")).not.toBeInTheDocument();
    expect(screen.getByText("Banana")).toBeInTheDocument();

    // Hover over Banana
    fireEvent.mouseEnter(screen.getByText("Banana"));

    // Click Banana
    fireEvent.click(screen.getByText("Banana"));
    expect(handleSelect).toHaveBeenCalledWith("b2");
    expect((input as HTMLInputElement).value).toBe("Banana");
    expect(screen.queryByText("Banana")).not.toBeInTheDocument(); // dropdown closed
  });

  it("supports keyboard navigation: ArrowDown, ArrowUp, Enter, and Escape", () => {
    const handleSelect = jest.fn();
    render(
      <Autocomplete
        options={options}
        onSelect={handleSelect}
      />
    );

    const input = screen.getByPlaceholderText("Search...");

    // 0. Other key when closed returns without opening
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(screen.queryByText("Apple")).not.toBeInTheDocument();

    // 1. ArrowDown when closed opens the dropdown
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByText("Apple")).toBeInTheDocument();

    // 2. Press Enter with no highlighted index (index = -1) -> does not select
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handleSelect).not.toHaveBeenCalled();

    // 3. ArrowDown navigates to first item (Apple)
    fireEvent.keyDown(input, { key: "ArrowDown" });
    // 4. ArrowDown again navigates to second item (Banana)
    fireEvent.keyDown(input, { key: "ArrowDown" });
    // 5. ArrowUp navigates back to first item (Apple)
    fireEvent.keyDown(input, { key: "ArrowUp" });

    // 6. Enter selects Apple
    fireEvent.keyDown(input, { key: "Enter" });
    expect(handleSelect).toHaveBeenCalledWith("a1");
    expect((input as HTMLInputElement).value).toBe("Apple");

    // 7. ArrowDown when closed opens again, then Escape closes
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByText("Apple")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByText("Apple")).not.toBeInTheDocument();
  });

  it("closes on click outside and ignores clicks inside container", () => {
    const { container } = render(
      <Autocomplete
        options={options}
        onSelect={jest.fn()}
      />
    );

    const input = screen.getByPlaceholderText("Search...");
    fireEvent.focus(input);
    expect(screen.getByText("Apple")).toBeInTheDocument();

    // Click inside container keeps it open
    fireEvent.mouseDown(input);
    expect(screen.getByText("Apple")).toBeInTheDocument();

    // Click outside closes it
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Apple")).not.toBeInTheDocument();
  });
});
