import React from "react";
import { render, screen } from "@testing-library/react";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/Card/Card";

describe("Card Component", () => {
  it("renders Card with default props", () => {
    render(<Card>Card Content</Card>);
    expect(screen.getByText("Card Content")).toBeInTheDocument();
  });

  it("renders with different variants, shadows, fullHeight, and flex", () => {
    const { rerender } = render(
      <Card variant="flat" shadow="sm" fullHeight flex noBorder className="custom-card">
        Test
      </Card>
    );
    let el = screen.getByText("Test");
    expect(el).toHaveClass("h-full");
    expect(el).toHaveClass("flex flex-col");
    expect(el).toHaveClass("border-0");
    expect(el).toHaveClass("custom-card");

    rerender(<Card variant="elevated" shadow="md">Elevated</Card>);
    expect(screen.getByText("Elevated")).toBeInTheDocument();

    rerender(<Card variant="warning" shadow="lg">Warning</Card>);
    expect(screen.getByText("Warning")).toBeInTheDocument();

    rerender(<Card shadow="xl">XL Shadow</Card>);
    expect(screen.getByText("XL Shadow")).toBeInTheDocument();

    rerender(<Card shadow="none">No Shadow</Card>);
    expect(screen.getByText("No Shadow")).toBeInTheDocument();
  });

  it("renders CardHeader with border, compact, and variants", () => {
    const { rerender } = render(
      <CardHeader withBorder compact variant="flat" className="header-custom">
        <span>Header Content</span>
      </CardHeader>
    );
    expect(screen.getByText("Header Content")).toBeInTheDocument();

    rerender(
      <CardHeader withBorder={false} compact={false} variant="default">
        <span>Default Header</span>
      </CardHeader>
    );
    expect(screen.getByText("Default Header")).toBeInTheDocument();
  });

  it("renders CardTitle with different levels and colors", () => {
    const { rerender } = render(
      <CardTitle level={2} withBorder color="slate" className="title-custom">
        Title 2
      </CardTitle>
    );
    expect(screen.getByText("Title 2")).toBeInTheDocument();

    rerender(<CardTitle level={4} color="amber">Amber Title</CardTitle>);
    expect(screen.getByText("Amber Title")).toBeInTheDocument();

    rerender(<CardTitle color="default">Default Title</CardTitle>);
    expect(screen.getByText("Default Title")).toBeInTheDocument();
  });

  it("renders CardContent with various padding, layouts, and minHeight", () => {
    const { rerender } = render(
      <CardContent noPadding spacing="compact" layout="stack" flex minHeight={200}>
        Content 1
      </CardContent>
    );
    expect(screen.getByText("Content 1")).toBeInTheDocument();

    rerender(
      <CardContent spacing="loose" layout="flex" minHeight="150px">
        Content 2
      </CardContent>
    );
    expect(screen.getByText("Content 2")).toBeInTheDocument();

    rerender(
      <CardContent spacing="overview" layout="flex-center">
        Content 3
      </CardContent>
    );
    expect(screen.getByText("Content 3")).toBeInTheDocument();

    rerender(
      <CardContent spacing="default" layout="flex-end">
        Content 4
      </CardContent>
    );
    expect(screen.getByText("Content 4")).toBeInTheDocument();

    rerender(
      <CardContent layout="none">
        Content 5
      </CardContent>
    );
    expect(screen.getByText("Content 5")).toBeInTheDocument();
  });

  it("renders CardFooter with variants and withBorder", () => {
    const { rerender } = render(
      <CardFooter withBorder variant="flat">
        Footer Flat
      </CardFooter>
    );
    expect(screen.getByText("Footer Flat")).toBeInTheDocument();

    rerender(
      <CardFooter withBorder={false} variant="default">
        Footer Default
      </CardFooter>
    );
    expect(screen.getByText("Footer Default")).toBeInTheDocument();
  });
});

