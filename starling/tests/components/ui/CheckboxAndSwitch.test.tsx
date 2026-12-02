import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Checkbox } from "@/components/ui/Checkbox/Checkbox";
import { Switch } from "@/components/ui/Switch/Switch";

describe("Checkbox and Switch Components", () => {
  describe("Checkbox", () => {
    it("renders label and toggles checked state", () => {
      const handleChange = jest.fn();
      render(<Checkbox label="Accept Terms" checked={false} onChange={handleChange} />);

      const checkbox = screen.getByLabelText("Accept Terms");
      expect(checkbox).not.toBeChecked();

      fireEvent.click(checkbox);
      expect(handleChange).toHaveBeenCalledWith(true);
    });

    it("renders disabled state without triggering onChange", () => {
      const handleChange = jest.fn();
      render(<Checkbox label="Disabled option" disabled onChange={handleChange} />);
      const checkbox = screen.getByLabelText("Disabled option");
      expect(checkbox).toBeDisabled();
    });

    it("renders without label and with custom id", () => {
      render(<Checkbox id="custom-chk" aria-label="Custom" checked={true} />);
      const checkbox = screen.getByRole("checkbox", { name: "Custom" });
      expect(checkbox).toBeChecked();
    });
  });

  describe("Switch", () => {
    it("renders unchecked switch and toggles on click", () => {
      const handleChange = jest.fn();
      render(<Switch checked={false} onChange={handleChange} />);

      const toggle = screen.getByRole("switch");
      expect(toggle).toHaveAttribute("aria-checked", "false");

      fireEvent.click(toggle);
      expect(handleChange).toHaveBeenCalledWith(true);
    });

    it("renders disabled switch and does not call onChange", () => {
      const handleChange = jest.fn();
      render(<Switch checked={true} disabled onChange={handleChange} />);

      const toggle = screen.getByRole("switch");
      expect(toggle).toBeDisabled();

      fireEvent.click(toggle);
      expect(handleChange).not.toHaveBeenCalled();
    });
  });
});

