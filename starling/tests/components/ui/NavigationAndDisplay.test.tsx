import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Tooltip, RichTooltip } from "@/components/ui/Tooltip/Tooltip";
import { Breadcrumb, BreadcrumbItem, BreadcrumbSeparator } from "@/components/ui/Breadcrumb/Breadcrumb";
import { Pagination } from "@/components/ui/Pagination/Pagination";
import { Accordion, AccordionItem } from "@/components/ui/Accordion/Accordion";

describe("Navigation and Display UI Primitives", () => {
  describe("Tooltip and RichTooltip", () => {
    it("renders Tooltip on hover/focus and hides on mouseleave/blur", () => {
      render(
        <Tooltip content="Tooltip Text" position="bottom">
          <button>Hover me</button>
        </Tooltip>
      );

      const trigger = screen.getByRole("button", { name: "Hover me" });
      expect(screen.queryByText("Tooltip Text")).not.toBeInTheDocument();

      fireEvent.mouseEnter(trigger.parentElement!);
      expect(screen.getByText("Tooltip Text")).toBeInTheDocument();

      fireEvent.mouseLeave(trigger.parentElement!);
      expect(screen.queryByText("Tooltip Text")).not.toBeInTheDocument();

      fireEvent.focus(trigger.parentElement!);
      expect(screen.getByText("Tooltip Text")).toBeInTheDocument();

      fireEvent.blur(trigger.parentElement!);
      expect(screen.queryByText("Tooltip Text")).not.toBeInTheDocument();
    });

    it("renders Tooltip with left and right positions", () => {
      const { rerender } = render(
        <Tooltip content="Left tip" position="left">
          <span>Target</span>
        </Tooltip>
      );
      fireEvent.mouseEnter(screen.getByText("Target").parentElement!);
      expect(screen.getByText("Left tip")).toBeInTheDocument();

      rerender(
        <Tooltip content="Right tip" position="right">
          <span>Target</span>
        </Tooltip>
      );
      fireEvent.mouseEnter(screen.getByText("Target").parentElement!);
      expect(screen.getByText("Right tip")).toBeInTheDocument();
    });

    it("renders RichTooltip with coordinates and different positions", () => {
      const { rerender } = render(
        <RichTooltip content="Rich Top" position="top">
          <button>Rich trigger</button>
        </RichTooltip>
      );

      const trigger = screen.getByRole("button", { name: "Rich trigger" }).parentElement!;
      fireEvent.mouseEnter(trigger);
      expect(screen.getByText("Rich Top")).toBeInTheDocument();
      fireEvent.mouseLeave(trigger);

      rerender(
        <RichTooltip content="Rich Bottom" position="bottom">
          <button>Rich trigger</button>
        </RichTooltip>
      );
      fireEvent.focus(trigger);
      expect(screen.getByText("Rich Bottom")).toBeInTheDocument();
      fireEvent.blur(trigger);

      rerender(
        <RichTooltip content="Rich Left" position="left">
          <button>Rich trigger</button>
        </RichTooltip>
      );
      fireEvent.mouseEnter(trigger);
      expect(screen.getByText("Rich Left")).toBeInTheDocument();

      rerender(
        <RichTooltip content="Rich Right" position="right">
          <button>Rich trigger</button>
        </RichTooltip>
      );
      fireEvent.mouseEnter(trigger);
      expect(screen.getByText("Rich Right")).toBeInTheDocument();
    });
  });

  describe("Breadcrumb", () => {
    it("renders breadcrumb list and handles links, onClick and active items", () => {
      const handleClick = jest.fn();
      render(
        <Breadcrumb>
          <BreadcrumbItem href="/home">Home</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem onClick={handleClick}>Category</BreadcrumbItem>
          <BreadcrumbSeparator>{">"}</BreadcrumbSeparator>
          <BreadcrumbItem active>Current Page</BreadcrumbItem>
        </Breadcrumb>
      );

      expect(screen.getByText("Home")).toBeInTheDocument();
      expect(screen.getByText("/")).toBeInTheDocument();
      expect(screen.getByText(">")).toBeInTheDocument();
      expect(screen.getByText("Current Page")).toBeInTheDocument();

      fireEvent.click(screen.getByText("Category"));
      expect(handleClick).toHaveBeenCalledTimes(1);
    });
  });

  describe("Pagination", () => {
    it("renders pages, handles navigation, and manages disabled boundaries", () => {
      const handleChange = jest.fn();
      const { rerender } = render(
        <Pagination currentPage={1} totalPages={10} onChange={handleChange} />
      );

      // Previous button should be disabled on first page
      const prevBtn = screen.getAllByRole("button")[0];
      expect(prevBtn).toBeDisabled();

      // Click page 2
      fireEvent.click(screen.getByRole("button", { name: "2" }));
      expect(handleChange).toHaveBeenCalledWith(2);

      // Re-render at page 5 with gaps
      rerender(
        <Pagination currentPage={5} totalPages={10} onChange={handleChange} hasMore />
      );
      expect(screen.getAllByText("...").length).toBeGreaterThan(0);

      // Previous button should now be enabled and clickable
      const prevBtnEnabled = screen.getAllByRole("button")[0];
      expect(prevBtnEnabled).not.toBeDisabled();
      fireEvent.click(prevBtnEnabled);
      expect(handleChange).toHaveBeenCalledWith(4);

      // Next button should be enabled
      const buttons = screen.getAllByRole("button");
      const nextBtn = buttons[buttons.length - 1];
      expect(nextBtn).not.toBeDisabled();
      fireEvent.click(nextBtn);
      expect(handleChange).toHaveBeenCalledWith(6);
    });
  });

  describe("Accordion", () => {
    it("renders accordion and toggles items", () => {
      const handleToggle = jest.fn();
      const { rerender } = render(
        <Accordion>
          <AccordionItem id="1" title="Header 1" isExpanded={false} onToggle={handleToggle}>
            Body 1
          </AccordionItem>
        </Accordion>
      );

      expect(screen.getByText("Header 1")).toBeInTheDocument();
      expect(screen.queryByText("Body 1")).not.toBeInTheDocument();

      fireEvent.click(screen.getByText("Header 1"));
      expect(handleToggle).toHaveBeenCalledTimes(1);

      rerender(
        <Accordion>
          <AccordionItem id="1" title="Header 1" isExpanded={true} variant="gray">
            Body 1
          </AccordionItem>
        </Accordion>
      );
      expect(screen.getByText("Body 1")).toBeInTheDocument();
    });
  });
});
