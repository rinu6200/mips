import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { TagInput } from "@/components/ui/TagInput/TagInput";
import { EmailChipInput } from "@/components/ui/EmailChipInput/EmailChipInput";

describe("TagInput and EmailChipInput Components", () => {
  describe("TagInput", () => {
    it("renders tags, adds new tag on Enter, and handles tag deletion", () => {
      const handleChange = jest.fn();
      const { rerender } = render(
        <TagInput value={["React", "TypeScript"]} onChange={handleChange} />
      );

      expect(screen.getByText("React")).toBeInTheDocument();
      expect(screen.getByText("TypeScript")).toBeInTheDocument();

      const input = screen.getByRole("textbox");
      fireEvent.change(input, { target: { value: "Jest" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(handleChange).toHaveBeenCalledWith(["React", "TypeScript", "Jest"]);

      // Avoid adding duplicates or empty string
      fireEvent.change(input, { target: { value: "React" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(handleChange).not.toHaveBeenCalledWith(["React", "TypeScript", "React"]);

      // Delete a tag
      const deleteIcons = screen.getAllByRole("textbox")[0].parentElement!.querySelectorAll("svg");
      fireEvent.click(deleteIcons[0]);
      expect(handleChange).toHaveBeenCalledWith(["TypeScript"]);
    });

    it("handles default props without value and onChange, placeholder, and non-Enter keys", () => {
      // Test default value = [], default placeholder, and missing onChange
      const { rerender } = render(<TagInput />);
      const input = screen.getByRole("textbox");
      expect(input).toHaveAttribute("placeholder", "Type and press enter...");

      // Non-Enter keydown
      fireEvent.keyDown(input, { key: "a" });

      // Enter key with empty input and no onChange
      fireEvent.keyDown(input, { key: "Enter" });

      // Enter key with text and no onChange
      fireEvent.change(input, { target: { value: "NewTag" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input).toHaveValue("");

      // Rerender with custom placeholder and empty value
      rerender(<TagInput placeholder="Custom placeholder" value={[]} />);
      expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "Custom placeholder");

      // Rerender with tags present without onChange, deleting tag should not throw
      rerender(<TagInput value={["Tag1"]} />);
      expect(screen.getByRole("textbox")).toHaveAttribute("placeholder", "");
      const deleteIcon = screen.getByRole("textbox").parentElement!.querySelector("svg")!;
      fireEvent.click(deleteIcon);
    });
  });

  describe("EmailChipInput", () => {
    it("renders existing emails, adds valid email on Enter/comma/space/blur, and handles remove", () => {
      const handleChange = jest.fn();
      const handleError = jest.fn();

      const { rerender } = render(
        <EmailChipInput
          value={["alice@mips.com"]}
          onChange={handleChange}
          onError={handleError}
          maxEmails={3}
        />
      );

      expect(screen.getByText("alice@mips.com")).toBeInTheDocument();
      expect(screen.getByText("1/3 email added")).toBeInTheDocument();

      const input = screen.getByPlaceholderText("Add another email...");

      // Add valid email via enter
      fireEvent.change(input, { target: { value: "bob@mips.com" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(handleChange).toHaveBeenCalledWith(["alice@mips.com", "bob@mips.com"]);

      // Add with comma
      fireEvent.change(input, { target: { value: "carol@mips.com," } });
      fireEvent.keyDown(input, { key: "," });
      expect(handleChange).toHaveBeenCalledWith(["alice@mips.com", "carol@mips.com"]);

      // Add with space
      fireEvent.change(input, { target: { value: "dan@mips.com " } });
      fireEvent.keyDown(input, { key: " " });
      expect(handleChange).toHaveBeenCalledWith(["alice@mips.com", "dan@mips.com"]);

      // Add via blur
      fireEvent.change(input, { target: { value: "eve@mips.com" } });
      fireEvent.blur(input);
      expect(handleChange).toHaveBeenCalledWith(["alice@mips.com", "eve@mips.com"]);

      // Add via check button
      fireEvent.change(input, { target: { value: "frank@mips.com" } });
      const checkBtn = screen.getByLabelText("Add email");
      fireEvent.click(checkBtn);
      expect(handleChange).toHaveBeenCalledWith(["alice@mips.com", "frank@mips.com"]);

      // Clear input via clear button
      fireEvent.change(input, { target: { value: "clearme" } });
      const clearBtn = screen.getByLabelText("Clear input");
      fireEvent.click(clearBtn);
      expect(input).toHaveValue("");
    });

    it("handles invalid email, duplicate email, and max limit errors", () => {
      const handleChange = jest.fn();
      const handleError = jest.fn();

      const { rerender } = render(
        <EmailChipInput
          value={["alice@mips.com", "bob@mips.com"]}
          onChange={handleChange}
          onError={handleError}
          maxEmails={2}
        />
      );

      const input = screen.getByPlaceholderText("Add another email...");

      // Invalid format
      fireEvent.change(input, { target: { value: "not-an-email" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(handleError).toHaveBeenCalled();

      // Duplicate
      fireEvent.change(input, { target: { value: "alice@mips.com" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(screen.getByText("This email is already added")).toBeInTheDocument();

      // Max emails limit reached
      fireEvent.change(input, { target: { value: "new@mips.com" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(screen.getByText("Maximum 2 emails allowed")).toBeInTheDocument();

      // Removing an email
      const deleteIcon = screen.getByText("alice@mips.com").parentElement!.querySelector("svg")!;
      fireEvent.click(deleteIcon);
      expect(handleChange).toHaveBeenCalledWith(["bob@mips.com"]);
    });
  });
});
