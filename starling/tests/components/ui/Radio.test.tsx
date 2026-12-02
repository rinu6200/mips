import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { RadioGroup } from "@/components/ui/Radio/Radio";

describe("RadioGroup Component", () => {
  const options = [
    { label: "Option 1", value: "opt1" },
    { label: "Option 2", value: "opt2" },
    { label: "Disabled Option", value: "opt3", disabled: true },
  ];

  it("renders options with label and required star", () => {
    const handleChange = jest.fn();
    render(
      <RadioGroup
        label="Select One"
        required
        options={options}
        value="opt1"
        onChange={handleChange}
        direction="horizontal"
      />
    );

    expect(screen.getByText("Select One")).toBeInTheDocument();
    expect(screen.getByText("Option 1")).toBeInTheDocument();
    expect(screen.getByText("Option 2")).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    expect(radios[0]).toBeChecked();
    expect(radios[1]).not.toBeChecked();
    expect(radios[2]).toBeDisabled();
  });

  it("calls onChange when an enabled option is clicked", () => {
    const handleChange = jest.fn();
    render(
      <RadioGroup
        options={options}
        value="opt1"
        onChange={handleChange}
        error="Required field"
      />
    );

    expect(screen.getByText("Required field")).toBeInTheDocument();

    const radios = screen.getAllByRole("radio");
    fireEvent.click(radios[1]);
    expect(handleChange).toHaveBeenCalledWith("opt2");

    // Clicking disabled option does not call onChange
    fireEvent.click(radios[2]);
    expect(handleChange).not.toHaveBeenCalledWith("opt3");
  });
});

