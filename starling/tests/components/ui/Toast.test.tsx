import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";

jest.unmock("@/components/ui/Toast/Toast");
import { ToastProvider, useToast } from "@/components/ui/Toast/Toast";

const ToastConsumer = () => {
  const { showToast } = useToast();
  return (
    <div>
      <button onClick={() => showToast("Success msg", "success")}>Show Success</button>
      <button onClick={() => showToast("Error msg", "error")}>Show Error</button>
      <button onClick={() => showToast("Warning msg", "warning")}>Show Warning</button>
      <button onClick={() => showToast("Info msg", "info")}>Show Info</button>
      <button onClick={() => showToast("Default msg")}>Show Default</button>
    </div>
  );
};

describe("Toast Component and ToastProvider", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("throws error when useToast is used outside ToastProvider", () => {
    const BadConsumer = () => {
      useToast();
      return null;
    };
    // Suppress expected console.error
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<BadConsumer />)).toThrow("useToast must be used within a ToastProvider");
    consoleSpy.mockRestore();
  });

  it("displays success, error, warning, info toasts and removes them manually", () => {
    render(
      <ToastProvider>
        <ToastConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Show Success" }));
    expect(screen.getByText("Success msg")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show Error" }));
    expect(screen.getByText("Error msg")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show Warning" }));
    expect(screen.getByText("Warning msg")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show Info" }));
    expect(screen.getByText("Info msg")).toBeInTheDocument();

    // Close one toast manually
    const closeButtons = screen.getAllByRole("button").filter((btn) => !btn.textContent);
    fireEvent.click(closeButtons[0]);
    expect(screen.queryByText("Success msg")).not.toBeInTheDocument();
  });

  it("automatically dismisses toasts after timeout", () => {
    render(
      <ToastProvider>
        <ToastConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Show Default" }));
    expect(screen.getByText("Default msg")).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(10050);
    });

    expect(screen.queryByText("Default msg")).not.toBeInTheDocument();
  });
});

