import React from "react";
import { render, screen } from "@testing-library/react";
import { Heading, Text, Title } from "@/components/ui/Typography/Typography";

describe("Typography Components", () => {
  describe("Heading & Title", () => {
    it("renders Heading with default props as h1", () => {
      render(<Heading>Main Heading</Heading>);
      const heading = screen.getByRole("heading", { level: 1 });
      expect(heading).toHaveTextContent("Main Heading");
    });

    it("renders different levels, colors, margins, and tracking", () => {
      const { rerender } = render(
        <Heading level={2} color="primary" tracking="tight" margin={16}>
          Level 2 Primary
        </Heading>
      );
      let heading = screen.getByRole("heading", { level: 2 });
      expect(heading).toHaveClass("text-brand-primary");
      expect(heading).toHaveStyle("margin-bottom: 16px");

      rerender(<Heading level={3} color="neutral-500" tracking="tighter" margin="1rem">L3</Heading>);
      rerender(<Heading level={4} color="neutral-400" tracking="normal">L4</Heading>);
      rerender(<Heading level={5} color="default" tracking="wide">L5</Heading>);
      rerender(<Heading level={6} tracking="wider">L6</Heading>);
      rerender(<Heading tracking="widest">Widest</Heading>);

      expect(screen.getByText("Widest")).toBeInTheDocument();
    });

    it("verifies Title alias works identical to Heading", () => {
      render(<Title level={2}>Title Heading</Title>);
      expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Title Heading");
    });
  });

  describe("Text", () => {
    it("renders Text with default props as span", () => {
      render(<Text>Simple span text</Text>);
      const text = screen.getByText("Simple span text");
      expect(text.tagName.toLowerCase()).toBe("span");
    });

    it("renders different HTML tags with as prop", () => {
      const { rerender } = render(<Text as="p">Paragraph Text</Text>);
      expect(screen.getByText("Paragraph Text").tagName.toLowerCase()).toBe("p");

      rerender(<Text as="div">Div Text</Text>);
      expect(screen.getByText("Div Text").tagName.toLowerCase()).toBe("div");
    });

    it("renders various sizes, weights, leading, and tracking", () => {
      const { rerender } = render(
        <Text
          size="lg"
          weight="bold"
          leading="tight"
          tracking="wide"
          uppercase
          italic
          truncate
          maxWidth={250}
        >
          Styled Text
        </Text>
      );

      const el = screen.getByText("Styled Text");
      expect(el).toHaveClass("text-lg font-bold leading-tight tracking-wide uppercase italic truncate");
      expect(el).toHaveStyle("max-width: 250px");

      rerender(<Text size="xs" weight="medium" leading="none" tracking="tight">T1</Text>);
      rerender(<Text size="sm" weight="semibold" leading="snug" tracking="tighter">T2</Text>);
      rerender(<Text size="xl" weight="black" leading="normal" tracking="wider">T3</Text>);
      rerender(<Text size="2xl" leading="relaxed" tracking="widest">T4</Text>);
      rerender(<Text size="3xl" leading="loose" maxWidth="100%">T5</Text>);
      rerender(<Text size="4xl">T6</Text>);
      rerender(<Text size="5xl">T7</Text>);
      expect(screen.getByText("T7")).toBeInTheDocument();
    });

    it("renders all variant and color options", () => {
      const variants = [
        "default", "muted", "success", "warning", "danger", "info",
        "white", "primary", "purple", "blue", "violet", "teal", "amber"
      ] as const;

      variants.forEach((v) => {
        const { unmount } = render(<Text variant={v}>{v}</Text>);
        unmount();
      });

      const colors = [
        "neutral-900", "neutral-600", "neutral-500", "neutral-400",
        "neutral-300", "neutral-200", "neutral-100", "primary", "white",
        "success", "warning", "danger", "info", "purple", "blue",
        "violet", "teal", "amber", "red"
      ] as const;

      colors.forEach((c) => {
        const { unmount } = render(<Text color={c}>{c}</Text>);
        unmount();
      });
    });
  });
});

