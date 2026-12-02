import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { ButtonGroup } from "@/components/ui/ButtonGroup/ButtonGroup";
import { IconBadge } from "@/components/ui/IconBadge/IconBadge";
import { InfoRow } from "@/components/ui/InfoRow/InfoRow";
import { InlineLink } from "@/components/ui/InlineLink/InlineLink";
import { Label } from "@/components/ui/Label/Label";
import { ListItem } from "@/components/ui/ListItem/ListItem";
import { Logo } from "@/components/ui/Logo/Logo";
import { SplitButton } from "@/components/ui/SplitButton/SplitButton";
import { Spin } from "@/components/ui/Spin/Spin";
import { colors } from "@/components/ui/theme/colors";
import { Shield, Settings, Info, Star } from "lucide-react";

describe("Remaining UI Primitives", () => {
  describe("ButtonGroup", () => {
    it("renders children with responsive margins and defaults", () => {
      const { container, rerender } = render(
        <ButtonGroup>
          <button>Default Btn</button>
        </ButtonGroup>
      );
      expect(container.firstChild).toHaveClass("md:ml-4");

      rerender(
        <ButtonGroup marginLeft={true} className="custom-btn-group">
          <button>Btn 1</button>
          <button>Btn 2</button>
        </ButtonGroup>
      );
      expect(container.firstChild).toHaveClass("md:ml-4");
      expect(screen.getByText("Btn 1")).toBeInTheDocument();

      rerender(
        <ButtonGroup marginLeft={false}>
          <button>Btn 3</button>
        </ButtonGroup>
      );
      expect(container.firstChild).not.toHaveClass("md:ml-4");
    });
  });

  describe("IconBadge", () => {
    it("renders icon inside colored badge", () => {
      const { container } = render(
        <IconBadge icon={Shield} color="text-red-500" bgColor="bg-red-100" />
      );
      expect(container.firstChild).toHaveClass("bg-red-100");
      expect(container.querySelector("svg")).toHaveClass("text-red-500");
    });
  });

  describe("InfoRow", () => {
    it("renders label, icon, modified tag, and children", () => {
      render(
        <InfoRow label="License" icon={Info} modified={true}>
          <span>Evaluation 30 Days</span>
        </InfoRow>
      );

      expect(screen.getByText("License")).toBeInTheDocument();
      expect(screen.getByText("Modified")).toBeInTheDocument();
      expect(screen.getByText("Evaluation 30 Days")).toBeInTheDocument();
    });

    it("renders without icon and with modified false (default)", () => {
      render(
        <InfoRow label="Description">
          <span>Some content</span>
        </InfoRow>
      );

      expect(screen.getByText("Description")).toBeInTheDocument();
      expect(screen.queryByText("Modified")).not.toBeInTheDocument();
      expect(screen.getByText("Some content")).toBeInTheDocument();
    });
  });

  describe("InlineLink", () => {
    it("renders as button when no href is given", () => {
      const handleClick = jest.fn();
      render(<InlineLink onClick={handleClick}>Click here</InlineLink>);

      const btn = screen.getByRole("button", { name: "Click here" });
      fireEvent.click(btn);
      expect(handleClick).toHaveBeenCalledTimes(1);
    });

    it("renders as anchor tag when href is given", () => {
      render(
        <InlineLink href="https://example.com" target="_blank" size="md">
          External Docs
        </InlineLink>
      );

      const link = screen.getByRole("link", { name: "External Docs" });
      expect(link).toHaveAttribute("href", "https://example.com");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });
  });

  describe("Label", () => {
    it("renders label text with required star", () => {
      render(<Label required htmlFor="input-1">Username</Label>);
      expect(screen.getByText("Username")).toBeInTheDocument();
      expect(screen.getByText("*")).toBeInTheDocument();
    });
  });

  describe("ListItem", () => {
    it("renders title, subtitle, description, icon and action", () => {
      const handleClick = jest.fn();
      render(
        <ListItem
          icon={Settings}
          title="Security Settings"
          subtitle="Manage credentials"
          description="Detailed info"
          action={<button>Edit</button>}
          variant="amber"
          spacing="wide"
          align="start"
          onClick={handleClick}
        />
      );

      expect(screen.getByText("Security Settings")).toBeInTheDocument();
      expect(screen.getByText("Manage credentials")).toBeInTheDocument();
      expect(screen.getByText("Detailed info")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();

      fireEvent.click(screen.getByText("Security Settings"));
      expect(handleClick).toHaveBeenCalled();
    });

    it("renders with plain variant and non-interactive", () => {
      render(
        <ListItem
          title="Plain Item"
          interactive={false}
          variant="plain"
          spacing="compact"
        />
      );
      expect(screen.getByText("Plain Item")).toBeInTheDocument();
    });
  });

  describe("Logo", () => {
    it("renders default svg logo", () => {
      const { container } = render(<Logo />);
      expect(container.querySelector("svg")).toBeInTheDocument();
    });

    it("renders with default size", () => {
      const { container } = render(<Logo width={150} height={34} withText />);
      expect(container.querySelector("svg")).toBeInTheDocument();
    });
  });

  describe("SplitButton", () => {
    it("renders split button with main action and dropdown items", () => {
      const handleMainClick = jest.fn();
      const handleItemClick = jest.fn();

      render(
        <SplitButton
          label="Save"
          onClick={handleMainClick}
          variant="primary"
          items={[
            { label: "Save and Close", onClick: handleItemClick, icon: Star },
            { label: "Save as Draft", variant: "brand" },
          ]}
        />
      );

      const mainBtn = screen.getByRole("button", { name: "Save" });
      fireEvent.click(mainBtn);
      expect(handleMainClick).toHaveBeenCalledTimes(1);

      // Open dropdown via Chevron button
      const buttons = screen.getAllByRole("button");
      fireEvent.click(buttons[1]);

      expect(screen.getByText("Save and Close")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Save and Close"));
      expect(handleItemClick).toHaveBeenCalledTimes(1);
    });

    it("renders disabled state", () => {
      render(<SplitButton label="Disabled Split" disabled items={[]} />);
      const btn = screen.getByRole("button", { name: "Disabled Split" });
      expect(btn).toBeDisabled();
    });

    it("renders with size xs, icon, isLoading, and dropdownHeader", () => {
      const { rerender } = render(
        <SplitButton
          label="XS With Icon"
          size="xs"
          icon={Star}
          dropdownHeader="Header options"
          items={[{ label: "Action 1" }]}
        />
      );
      expect(screen.getByText("XS With Icon")).toBeInTheDocument();
      // Dropdown header rendered when opening dropdown
      const buttons = screen.getAllByRole("button");
      fireEvent.click(buttons[1]);
      expect(screen.getByText("Header options")).toBeInTheDocument();

      // Test size other than xs with Icon (e.g. size="md")
      rerender(
        <SplitButton
          label="MD With Icon"
          size="md"
          icon={Star}
          items={[]}
        />
      );
      expect(screen.getByText("MD With Icon")).toBeInTheDocument();

      // Test size fallback when size is invalid/not found in sizes map
      rerender(
        <SplitButton
          label="Fallback Size"
          size={"invalid-size" as any}
          variant={"invalid-variant" as any}
          items={[]}
        />
      );
      expect(screen.getByText("Fallback Size")).toBeInTheDocument();

      // Test isLoading branch (hides icon, shows spinner)
      rerender(
        <SplitButton
          label="Loading Split"
          isLoading={true}
          icon={Star}
          size="md"
          items={[]}
        />
      );
      expect(screen.getByText("Loading Split")).toBeInTheDocument();
      const mainBtn = screen.getByRole("button", { name: "Loading Split" });
      expect(mainBtn).toBeDisabled();
      expect(mainBtn.querySelector(".animate-spin")).toBeInTheDocument();
    });
  });

  describe("Spin", () => {
    it("renders with default props and specified props", () => {
      const { container, rerender } = render(<Spin />);
      const statusEl = screen.getByRole("status");
      expect(statusEl).toBeInTheDocument();
      expect(statusEl).toHaveClass("w-8 h-8 border-[3px]");
      expect(statusEl).toHaveStyle({ borderTopColor: "#FF6012" });

      rerender(<Spin size="sm" color="#000000" className="custom-spin" />);
      expect(statusEl).toHaveClass("w-4 h-4 border-2");
      expect(statusEl).toHaveClass("custom-spin");
      expect(statusEl).toHaveStyle({ borderTopColor: "#000000" });

      rerender(<Spin size="lg" />);
      expect(statusEl).toHaveClass("w-12 h-12 border-4");
    });
  });

  describe("colors theme", () => {
    it("exports color tokens", () => {
      expect(colors.brand.primary).toBe("#FF6012");
      expect(colors.text.heading).toBe("#101820");
    });
  });
});
