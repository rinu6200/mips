import React from "react";
import { render, screen } from "@testing-library/react";
import { Flex } from "@/components/ui/Flex/Flex";
import { Space } from "@/components/ui/Space/Space";
import { Grid } from "@/components/ui/Grid/Grid";

describe("Layout Primitives (Flex, Space, Grid)", () => {
  describe("Flex", () => {
    it("renders with default props and children", () => {
      render(<Flex><div>Item 1</div><div>Item 2</div></Flex>);
      expect(screen.getByText("Item 1")).toBeInTheDocument();
      expect(screen.getByText("Item 2")).toBeInTheDocument();
    });

    it("applies align, justify, direction, wrap, and gap classes", () => {
      const { container, rerender } = render(
        <Flex
          align="center"
          justify="between"
          direction="column"
          wrap="wrap"
          gap="md"
          fullWidth
          scrollable
          maxHeight={300}
        >
          <span>Content</span>
        </Flex>
      );

      const el = container.firstChild as HTMLElement;
      expect(el).toHaveClass("items-center justify-between flex-col flex-wrap w-full");
      expect(el).toHaveStyle("max-height: 300px");

      rerender(
        <Flex
          align="start"
          justify="center"
          direction="row-reverse"
          wrap="wrap-reverse"
          gap="custom-gap"
          maxHeight="50vh"
        >
          <span>Content</span>
        </Flex>
      );
      const el2 = container.firstChild as HTMLElement;
      expect(el2).toHaveClass("items-start justify-center flex-row-reverse flex-wrap-reverse");

      rerender(
        <Flex align="end" justify="around" direction="column-reverse" wrap="nowrap" gap="xs">
          <span>Content</span>
        </Flex>
      );
      rerender(
        <Flex align="baseline" justify="evenly" gap="sm">
          <span>Content</span>
        </Flex>
      );
      rerender(
        <Flex align="stretch" justify="end" gap="lg">
          <span>Content</span>
        </Flex>
      );
      rerender(
        <Flex gap="xl">
          <span>Content</span>
        </Flex>
      );
      rerender(
        <Flex gap="xxl">
          <span>Content</span>
        </Flex>
      );
    });
  });

  describe("Space", () => {
    it("renders horizontal and vertical Space with different sizes", () => {
      const { container, rerender } = render(
        <Space direction="horizontal" size="sm" wrap fullWidth>
          <span>A</span>
          <span>B</span>
        </Space>
      );
      let el = container.firstChild as HTMLElement;
      expect(el).toHaveClass("flex flex-row flex-wrap w-full gap-2");

      rerender(<Space direction="vertical" size="md"><span>A</span></Space>);
      el = container.firstChild as HTMLElement;
      expect(el).toHaveClass("flex-col gap-4");

      rerender(<Space size="lg"><span>A</span></Space>);
      el = container.firstChild as HTMLElement;
      expect(el).toHaveClass("gap-6");

      rerender(<Space size={16}><span>A</span></Space>);
      el = container.firstChild as HTMLElement;
      expect(el).toHaveStyle("gap: 16px");

      rerender(<Space size="2rem"><span>A</span></Space>);
      el = container.firstChild as HTMLElement;
      expect(el).toHaveStyle("gap: 2rem");
    });
  });

  describe("Grid", () => {
    it("renders with numeric cols and aligns", () => {
      const { container, rerender } = render(
        <Grid cols={3} align="center" gap="md" padding={16}>
          <div>Cell 1</div>
        </Grid>
      );
      let el = container.querySelector(".grid");
      expect(el).toHaveClass("grid-cols-3 items-center");
      expect(el).toHaveStyle("padding: 16px");

      rerender(<Grid cols={12} align="start" gap="xs" padding="2rem"><div>Cell</div></Grid>);
      rerender(<Grid cols={7} align="end" gap="lg"><div>Cell</div></Grid>);
      rerender(<Grid align="stretch" gap="xl"><div>Cell</div></Grid>);
      rerender(<Grid gap="xxl"><div>Cell</div></Grid>);
      rerender(<Grid gap="10px"><div>Cell</div></Grid>);
    });

    it("renders with responsive cols object", () => {
      const { container } = render(
        <Grid cols={{ base: 1, sm: 2, md: 3, lg: 4, xl: 6 }}>
          <div>Col</div>
        </Grid>
      );
      const el = container.querySelector(".grid");
      expect(el).toHaveClass("grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6");
    });

    it("renders with string template and responsive template object", () => {
      const { container, rerender } = render(
        <Grid template="100px 1fr 2fr">
          <div>Item</div>
        </Grid>
      );
      let el = container.querySelector(".grid");
      expect(el).toHaveStyle("grid-template-columns: 100px 1fr 2fr");

      rerender(
        <Grid
          template={{
            base: "1fr",
            sm: "1fr 1fr",
            md: "1fr 2fr",
            lg: "1fr 1fr 1fr",
            xl: "repeat(4, 1fr)",
            "2xl": "repeat(6, 1fr)",
          }}
        >
          <div>Responsive Template</div>
        </Grid>
      );
      expect(container.querySelector("style")).toBeInTheDocument();
    });
  });
});

