import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { Alert, AlertProps } from "@/components/ui/Alert/Alert";

describe("Alert Component", () => {
  it("renders with default props and children", () => {
    render(<Alert>Default Alert Message</Alert>);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Default Alert Message")).toBeInTheDocument();
  });

  it("renders title, description, and custom className", () => {
    render(
      <Alert
        title="Notice"
        description="This is an informative notice."
        className="custom-alert"
      />
    );
    expect(screen.getByText("Notice")).toBeInTheDocument();
    expect(screen.getByText("This is an informative notice.")).toBeInTheDocument();
  });

  it("calls onClose when close button is clicked", () => {
    const handleClose = jest.fn();
    render(
      <Alert title="Dismissible" onClose={handleClose}>
        Content
      </Alert>
    );
    const closeBtn = screen.getByRole("button", { name: /close/i });
    fireEvent.click(closeBtn);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it("renders different variants", () => {
    const variants: AlertProps["variant"][] = ["success", "warning", "danger", "info", "neutral"];
    variants.forEach((v) => {
      const { unmount } = render(<Alert variant={v} title={`Alert ${v}`} />);
      expect(screen.getByText(`Alert ${v}`)).toBeInTheDocument();
      unmount();
    });
  });
});

