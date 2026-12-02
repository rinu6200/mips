import React from "react";
import { render, screen, act, fireEvent, renderHook } from "@testing-library/react";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";

function TestConsumer() {
  const { theme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-value">{theme}</span>
      <button onClick={() => setTheme("dark")}>Set Dark</button>
      <button onClick={() => setTheme("light")}>Set Light</button>
      <button onClick={() => setTheme("system")}>Set System</button>
    </div>
  );
}

describe("ThemeContext", () => {
  let listeners: ((e: any) => void)[] = [];
  let matchesDark = false;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
    listeners = [];
    matchesDark = false;

    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: matchesDark,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn((event: string, cb: (e: any) => void) => {
        if (event === "change") listeners.push(cb);
      }),
      removeEventListener: jest.fn((event: string, cb: (e: any) => void) => {
        if (event === "change") {
          listeners = listeners.filter((l) => l !== cb);
        }
      }),
      dispatchEvent: jest.fn(),
    }));
  });

  it("returns initial state when useTheme is used outside of ThemeProvider", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("system");
    expect(typeof result.current.setTheme).toBe("function");
    // Verify default setTheme does not throw
    expect(() => result.current.setTheme("dark")).not.toThrow();
  });

  it("defaults to system theme and applies dark mode if matchMedia matches", () => {
    matchesDark = true;
    render(
      <ThemeProvider>
        <TestConsumer />
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme-value")).toHaveTextContent("system");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);
  });

  it("defaults to system theme and applies light mode if matchMedia does not match", () => {
    matchesDark = false;
    render(
      <ThemeProvider>
        <TestConsumer />
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme-value")).toHaveTextContent("system");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("loads saved theme from localStorage", () => {
    localStorage.setItem("starling-theme", "dark");
    render(
      <ThemeProvider>
        <TestConsumer />
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme-value")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("uses custom storageKey if provided", () => {
    localStorage.setItem("custom-key", "light");
    render(
      <ThemeProvider storageKey="custom-key">
        <TestConsumer />
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme-value")).toHaveTextContent("light");
  });

  it("updates theme to light and dark when setTheme is called", () => {
    render(
      <ThemeProvider defaultTheme="light">
        <TestConsumer />
      </ThemeProvider>
    );

    expect(screen.getByTestId("theme-value")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);

    fireEvent.click(screen.getByText("Set Dark"));
    expect(screen.getByTestId("theme-value")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("starling-theme")).toBe("dark");

    fireEvent.click(screen.getByText("Set Light"));
    expect(screen.getByTestId("theme-value")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(localStorage.getItem("starling-theme")).toBe("light");
  });

  it("responds to system color scheme changes when theme is system", () => {
    const { unmount } = render(
      <ThemeProvider defaultTheme="system">
        <TestConsumer />
      </ThemeProvider>
    );

    expect(listeners.length).toBeGreaterThan(0);

    // Trigger media query change to dark
    act(() => {
      listeners.forEach((listener) => listener({ matches: true } as MediaQueryListEvent));
    });
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // Trigger media query change to light
    act(() => {
      listeners.forEach((listener) => listener({ matches: false } as MediaQueryListEvent));
    });
    expect(document.documentElement.classList.contains("light")).toBe(true);

    unmount();
    expect(listeners.length).toBe(0);
  });
});
