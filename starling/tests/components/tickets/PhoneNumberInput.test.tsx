import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { PhoneNumberInput, validatePhoneNumber, normalizePhone } from "@/components/tickets/PhoneNumberInput";

describe("PhoneNumberInput & validatePhoneNumber", () => {
  describe("normalizePhone", () => {
    it("strips non-digit characters while preserving country dial code", () => {
      expect(normalizePhone("+1 (555) 123-4567")).toBe("+15551234567");
      expect(normalizePhone("555-123-4567")).toBe("5551234567");
    });
  });

  describe("validatePhoneNumber", () => {
    it("returns hasError: false for empty string", () => {
      expect(validatePhoneNumber("").hasError).toBe(false);
    });

    it("validates letters", () => {
      const res = validatePhoneNumber("+1234abc");
      expect(res.hasError).toBe(true);
      expect(res.message).toBe("Phone number cannot contain letters.");
    });

    it("validates plus signs", () => {
      expect(validatePhoneNumber("++1234").hasError).toBe(true);
      expect(validatePhoneNumber("1234+").hasError).toBe(true);
    });

    it("validates spaces, invalid characters, missing digits, and total length limits", () => {
      // Space inside national number -> line 152
      const spaceRes = validatePhoneNumber("+1 234 567890");
      expect(spaceRes.hasError).toBe(true);
      expect(spaceRes.message).toBe("Phone number cannot contain spaces.");

      // Missing country code -> line 156
      expect(validatePhoneNumber("2345678901").message).toBe("Select a valid country code.");

      // Invalid symbols in national number -> line 160
      const invalidCharRes = validatePhoneNumber("+1 234@5678");
      expect(invalidCharRes.hasError).toBe(true);
      expect(invalidCharRes.message).toContain("digits, hyphens (-), and parentheses");

      // Punctuation only -> line 168
      const noDigitsRes = validatePhoneNumber("+1 ---()");
      expect(noDigitsRes.hasError).toBe(true);
      expect(noDigitsRes.message).toBe("Phone number must contain digits.");

      // Total digits < 7 and > 15 -> line 173
      expect(validatePhoneNumber("+1 123").hasError).toBe(true);
      expect(validatePhoneNumber("+1 123456789012345").hasError).toBe(true);
    });

    it("validates repeated digits", () => {
      expect(validatePhoneNumber("+11111111111").hasError).toBe(true);
    });

    it("validates country specific rules (US, India, UK, and countries without specific rules)", () => {
      // US starts with 2-9
      expect(validatePhoneNumber("+11234567890").hasError).toBe(true);
      expect(validatePhoneNumber("+12345678901").hasError).toBe(false);

      // India 10 digits starting with 6-9 (non-repeated digit < 6 triggers line 190, 9 digits triggers line 187)
      expect(validatePhoneNumber("+91 5123456789").hasError).toBe(true);
      expect(validatePhoneNumber("+91 912345678").hasError).toBe(true);
      expect(validatePhoneNumber("+919876543210").hasError).toBe(false);

      // UK cannot start with 0
      expect(validatePhoneNumber("+440123456789").hasError).toBe(true);
      expect(validatePhoneNumber("+442079460912").hasError).toBe(false);

      // Germany (+49) has no strict national length rule -> line 131 returns null
      expect(validatePhoneNumber("+49 1701234567").hasError).toBe(false);
    });
  });

  describe("PhoneNumberInput Component", () => {
    it("renders label, country code combobox, and phone input", () => {
      const handleChange = jest.fn();
      const { container } = render(
        <PhoneNumberInput
          label="Work Phone"
          value="+1 (555) 123-4567"
          onChange={handleChange}
          required
        />
      );

      expect(screen.getByText("Work Phone")).toBeInTheDocument();
      const countryInput = screen.getByLabelText("Country code");
      expect(countryInput).toHaveValue("+1");

      const telInput = container.querySelector('input[type="tel"]') as HTMLInputElement;
      expect(telInput).toHaveValue("(555) 123-4567");

      // Type in phone number
      fireEvent.change(telInput, { target: { value: "5559876543" } });
      expect(handleChange).toHaveBeenCalled();
    });

    it("opens country code dropdown on focus and handles mouse interactions and filtering", () => {
      const handleChange = jest.fn();
      render(
        <PhoneNumberInput
          label="Mobile"
          value="+1 5551234567"
          onChange={handleChange}
        />
      );

      const countryInput = screen.getByLabelText("Country code");
      fireEvent.focus(countryInput);

      // Hover over India option (line 380-381) and click
      const indiaOption = screen.getByTitle(/India/i);
      fireEvent.mouseEnter(indiaOption);
      fireEvent.mouseDown(indiaOption);
      fireEvent.click(indiaOption);

      expect(handleChange).toHaveBeenCalledWith("+91 5551234567");

      // Type non-matching query to show "No matches"
      fireEvent.focus(countryInput);
      fireEvent.change(countryInput, { target: { value: "zzzzzz" } });
      expect(screen.getByText("No matches")).toBeInTheDocument();
    });

    it("handles keyboard navigation (ArrowDown, ArrowUp, Enter, Escape, Tab)", () => {
      const handleChange = jest.fn();
      render(
        <PhoneNumberInput
          label="Mobile"
          value="+1 5551234567"
          onChange={handleChange}
        />
      );

      const countryInput = screen.getByLabelText("Country code");

      // ArrowDown when closed opens dropdown
      fireEvent.keyDown(countryInput, { key: "ArrowDown" });
      expect(countryInput).toHaveAttribute("aria-expanded", "true");

      // ArrowDown when open navigates forward, ArrowUp navigates backward
      fireEvent.change(countryInput, { target: { value: "" } });
      fireEvent.keyDown(countryInput, { key: "ArrowDown" });
      fireEvent.keyDown(countryInput, { key: "Enter" });
      expect(handleChange).toHaveBeenCalled();

      // Re-open, test ArrowUp and exact match +91 Enter -> selects and focuses tel input
      fireEvent.focus(countryInput);
      fireEvent.keyDown(countryInput, { key: "ArrowDown" });
      fireEvent.keyDown(countryInput, { key: "ArrowUp" });
      fireEvent.change(countryInput, { target: { value: "+91" } });
      fireEvent.keyDown(countryInput, { key: "Enter" });
      expect(handleChange).toHaveBeenCalledWith("+91 5551234567");

      // Open again and press Escape
      fireEvent.focus(countryInput);
      fireEvent.keyDown(countryInput, { key: "Escape" });
      expect(countryInput).toHaveAttribute("aria-expanded", "false");

      // Open, type query, press Tab
      fireEvent.focus(countryInput);
      fireEvent.change(countryInput, { target: { value: "44" } });
      fireEvent.keyDown(countryInput, { key: "Tab" });
      expect(handleChange).toHaveBeenCalled();
    });

    it("handles click outside with exact match selection and without match dismissal", () => {
      const handleChange = jest.fn();
      render(
        <div>
          <span data-testid="outside">Outside Element</span>
          <PhoneNumberInput
            label="Mobile"
            value="+1 5551234567"
            onChange={handleChange}
          />
        </div>
      );

      const countryInput = screen.getByLabelText("Country code");
      fireEvent.focus(countryInput);
      fireEvent.change(countryInput, { target: { value: "44" } });

      // Click outside with matching code "44" -> selects +44
      fireEvent.mouseDown(screen.getByTestId("outside"));
      expect(handleChange).toHaveBeenCalledWith("+44 5551234567");

      // Open with non-exact query, click outside -> closes without selecting
      fireEvent.focus(countryInput);
      fireEvent.change(countryInput, { target: { value: "nomatchquery" } });
      fireEvent.mouseDown(screen.getByTestId("outside"));
      expect(countryInput).toHaveAttribute("aria-expanded", "false");
    });

    it("displays error message if passed", () => {
      render(
        <PhoneNumberInput
          label="Mobile"
          value=""
          onChange={jest.fn()}
          error="Invalid mobile number"
        />
      );

      expect(screen.getByText("Invalid mobile number")).toBeInTheDocument();
    });
  });
});
