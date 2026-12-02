import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import ImpersonationBanner from "@/components/ImpersonationBanner";
import { clearSessionCache, useUserSession } from "@/hooks/useUserSession";
import { usePathname } from "next/navigation";
import * as api from "@/lib/api";

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
  clearSessionCache: jest.fn(),
}));

jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
}));

jest.mock("@/lib/api", () => ({
  clearImpersonation: jest.fn(),
  getImpersonationStatus: jest.fn(),
  logImpersonationPageView: jest.fn(),
}));

describe("ImpersonationBanner", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
    (usePathname as jest.Mock).mockReturnValue("/tickets");
    (api.getImpersonationStatus as jest.Mock).mockResolvedValue({
      impersonated_user_id: null,
      isImpersonating: false,
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("does not render when user is not impersonating", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: false, email: "user@mips.com" },
    });

    await act(async () => {
      render(<ImpersonationBanner />);
    });
    expect(screen.queryByRole("status", { name: "Customer Impersonation Active" })).not.toBeInTheDocument();
  });

  it("renders banner when user.isImpersonating is true", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        isImpersonating: true,
        impersonatedUserId: "customer@example.com",
        name: "Jane Customer",
        company: "Customer Inc",
      },
    });

    await act(async () => {
      render(<ImpersonationBanner />);
    });

    expect(screen.getByRole("status", { name: "Customer Impersonation Active" })).toBeInTheDocument();
    expect(screen.getByText("Customer View")).toBeInTheDocument();
    expect(screen.getByText("Jane Customer")).toBeInTheDocument();
    expect(screen.getByText("(customer@example.com)")).toBeInTheDocument();
    expect(screen.getByText("Customer Inc")).toBeInTheDocument();
  });

  it("renders banner when sessionStorage contains impersonated_user_id", async () => {
    sessionStorage.setItem("impersonated_user_id", "cached@example.com");
    (api.getImpersonationStatus as jest.Mock).mockResolvedValue({
      impersonated_user_id: "cached@example.com",
      isImpersonating: true,
    });
    (useUserSession as jest.Mock).mockReturnValue({
      user: null,
    });

    await act(async () => {
      render(<ImpersonationBanner />);
    });

    expect(screen.getByText("(cached@example.com)")).toBeInTheDocument();
  });

  it("logs page view on route changes and deduplicates duplicate pathnames", async () => {
    jest.useFakeTimers();
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });

    let rendered: any;
    act(() => {
      rendered = render(<ImpersonationBanner />);
    });

    // Fast-forward debounce timer
    act(() => {
      jest.advanceTimersByTime(250);
    });

    expect(api.logImpersonationPageView).toHaveBeenCalledWith("/tickets", expect.any(String));
    expect(api.logImpersonationPageView).toHaveBeenCalledTimes(1);

    // Re-rendering with same pathname should NOT log again
    act(() => {
      rendered.rerender(<ImpersonationBanner />);
    });
    act(() => {
      jest.advanceTimersByTime(250);
    });
    expect(api.logImpersonationPageView).toHaveBeenCalledTimes(1);

    // Unmount and render new route
    act(() => {
      rendered.unmount();
    });
    (usePathname as jest.Mock).mockReturnValue("/knowledge-base");
    act(() => {
      render(<ImpersonationBanner />);
    });
    act(() => {
      jest.advanceTimersByTime(250);
    });
    expect(api.logImpersonationPageView).toHaveBeenCalledWith("/knowledge-base", expect.any(String));
    expect(api.logImpersonationPageView).toHaveBeenCalledTimes(2);

    jest.useRealTimers();
  });

  it("verifies the restored session before clearing the customer cache", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });
    sessionStorage.setItem("impersonated_user_id", "cust@domain.com");
    (api.clearImpersonation as jest.Mock).mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: true, isImpersonating: false }),
    });

    await act(async () => {
      render(<ImpersonationBanner />);
    });

    const exitBtn = screen.getByRole("button", { name: /exit customer view/i });
    const spyConsole = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      await act(async () => {
        fireEvent.click(exitBtn);
      });
    } catch {
      // JSDOM navigation error
    } finally {
      spyConsole.mockRestore();
    }

    expect(api.clearImpersonation).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/auth/session",
      { credentials: "include", cache: "no-store" },
    );
    expect(sessionStorage.getItem("impersonated_user_id")).toBeNull();
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
  });

  it("preserves customer view on failure and permits a successful retry", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });
    sessionStorage.setItem("impersonated_user_id", "cust@domain.com");
    sessionStorage.setItem("starling_backend_user", "customer session");
    (api.clearImpersonation as jest.Mock)
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: true, isImpersonating: false }),
    });
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => { render(<ImpersonationBanner />); });
    const exitBtn = screen.getByRole("button", { name: /exit customer view/i });
    await act(async () => { fireEvent.click(exitBtn); });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not exit customer view");
    expect(exitBtn).not.toBeDisabled();
    expect(sessionStorage.getItem("impersonated_user_id")).toBe("cust@domain.com");
    expect(sessionStorage.getItem("starling_backend_user")).toBe("customer session");
    expect(clearSessionCache).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(exitBtn); });
    expect(api.clearImpersonation).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem("impersonated_user_id")).toBeNull();
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
    consoleSpy.mockRestore();
  });

  it.each([
    ["an impersonated session", { ok: true, json: async () => ({ authenticated: true, isImpersonating: true }) }],
    ["an unconfirmed session", { ok: true, json: async () => ({ authenticated: true }) }],
    ["a server error", { ok: false, status: 500 }],
  ])("keeps the banner when verification returns %s", async (_description, response) => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });
    sessionStorage.setItem("impersonated_user_id", "cust@domain.com");
    (api.clearImpersonation as jest.Mock).mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue(response);
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => { render(<ImpersonationBanner />); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /exit customer view/i })); });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not exit customer view");
    expect(screen.getByRole("button", { name: /exit customer view/i })).not.toBeDisabled();
    expect(sessionStorage.getItem("impersonated_user_id")).toBe("cust@domain.com");
    expect(clearSessionCache).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it("asks the user to sign in again if the original session has expired", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });
    (api.clearImpersonation as jest.Mock).mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });

    await act(async () => { render(<ImpersonationBanner />); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /exit customer view/i })); });

    expect(screen.getByRole("alert")).toHaveTextContent("Your session could not be verified");
    expect(screen.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/login");
    expect(clearSessionCache).not.toHaveBeenCalled();
  });

  it("keeps the banner if the impersonation marker is still present", async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { isImpersonating: true, impersonatedUserId: "cust@domain.com" },
    });
    sessionStorage.setItem("impersonated_user_id", "cust@domain.com");
    (api.clearImpersonation as jest.Mock).mockResolvedValue(undefined);
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ authenticated: true, isImpersonating: false }),
    });
    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

    await act(async () => { render(<ImpersonationBanner />); });
    (api.getImpersonationStatus as jest.Mock).mockResolvedValue({
      impersonated_user_id: "cust@domain.com", isImpersonating: true,
    });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /exit customer view/i })); });

    expect(screen.getByRole("alert")).toHaveTextContent("Could not exit customer view");
    expect(sessionStorage.getItem("impersonated_user_id")).toBe("cust@domain.com");
    expect(clearSessionCache).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
