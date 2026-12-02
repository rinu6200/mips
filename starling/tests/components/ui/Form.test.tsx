import React from "react";
import { render, screen } from "@testing-library/react";
import { Form, FormItem, FormSection } from "@/components/ui/Form/Form";

describe("Form Component Suite", () => {
  describe("Form", () => {
    it("renders with default props (vertical layout, empty className)", () => {
      const { container } = render(
        <Form>
          <input type="text" placeholder="username" />
        </Form>
      );
      const formEl = container.querySelector("form");
      expect(formEl).toBeInTheDocument();
      expect(formEl).toHaveClass("space-y-6");
      expect(screen.getByPlaceholderText("username")).toBeInTheDocument();
    });

    it("renders with custom layout and custom className and passes through HTML attributes", () => {
      const onSubmit = jest.fn();
      const { container } = render(
        <Form layout="horizontal" className="custom-form-class" onSubmit={onSubmit} data-testid="custom-form">
          <span>Child Element</span>
        </Form>
      );
      const formEl = container.querySelector("form");
      expect(formEl).toHaveClass("space-y-6");
      expect(formEl).toHaveClass("custom-form-class");
      expect(screen.getByTestId("custom-form")).toBeInTheDocument();
      expect(screen.getByText("Child Element")).toBeInTheDocument();
    });
  });

  describe("FormItem", () => {
    it("renders with all optional props provided", () => {
      const { container } = render(
        <FormItem
          label="Email Address"
          required={true}
          description="We will never share your email"
          error="Email is invalid"
          className="my-form-item"
        >
          <input type="email" />
        </FormItem>
      );

      expect(container.firstChild).toHaveClass("my-form-item");
      expect(screen.getByText("Email Address")).toBeInTheDocument();
      expect(screen.getByText("We will never share your email")).toBeInTheDocument();
      expect(screen.getByText("Email is invalid")).toBeInTheDocument();
    });

    it("renders without optional props", () => {
      const { container } = render(
        <FormItem>
          <input type="text" placeholder="bare-input" />
        </FormItem>
      );

      expect(container.querySelector("label")).toBeNull();
      expect(screen.getByPlaceholderText("bare-input")).toBeInTheDocument();
    });
  });

  describe("FormSection", () => {
    it("renders default props without title, description, and with noBorderTopOnDesktop=false", () => {
      const { container } = render(
        <FormSection>
          <div>Section content</div>
        </FormSection>
      );
      expect(screen.getByText("Section content")).toBeInTheDocument();
      expect(container.firstChild).not.toHaveClass("lg:border-t-0");
    });

    it("renders with title, description, noBorderTopOnDesktop=true, and custom className", () => {
      const { container } = render(
        <FormSection
          title="Section Title"
          description="Section Description"
          noBorderTopOnDesktop={true}
          className="section-custom"
        >
          <div>Section content</div>
        </FormSection>
      );

      expect(screen.getByText("Section Title")).toBeInTheDocument();
      expect(screen.getByText("Section Description")).toBeInTheDocument();
      expect(container.firstChild).toHaveClass("lg:border-t-0 lg:pt-0 lg:mt-0");
      expect(container.firstChild).toHaveClass("section-custom");
    });

    it("renders with noBorderTopOnDesktop=false explicitly", () => {
      const { container } = render(
        <FormSection noBorderTopOnDesktop={false}>
          <div>Section content</div>
        </FormSection>
      );
      expect(container.firstChild).not.toHaveClass("lg:border-t-0");
    });
  });
});
