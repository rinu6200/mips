import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProfileDropdown } from "@/components/layout/ProfileDropdown";
import { useUserSession, clearSessionCache } from "@/hooks/useUserSession";
import { useMsal } from "@azure/msal-react";
import { useRouter } from "next/navigation";
import { buildCiamLogoutUrl } from "@/lib/ciam";

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
  clearSessionCache: jest.fn(),
}));
jest.mock("@azure/msal-react", () => ({ useMsal: jest.fn() }));
jest.mock("next/navigation", () => ({ useRouter: jest.fn() }));
jest.mock("@/lib/ciam", () => ({
  buildCiamLogoutUrl: jest.fn(),
  purgeCiamMsalCache: jest.fn(),
}));
jest.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => <div data-testid="theme-toggle" /> }));
jest.mock("@/components/ui", () => ({
  Avatar: ({ name, src }: any) => <div data-testid="avatar" data-name={name} data-src={src ?? ""} />,
  Flex: ({ children }: any) => <div>{children}</div>,
  Text: ({ children }: any) => <span>{children}</span>,
  Dropdown: ({ header, footer, trigger, items }: any) => (
    <div>
      {trigger}
      {header}
      <nav>
        {items.map((item: any) =>
          item.href ? (
            <a key={item.label} href={item.href}>
              {item.label}
            </a>
          ) : (
            <button key={item.label} onClick={item.onClick}>
              {item.label}
            </button>
          )
        )}
      </nav>
      {footer}
    </div>
  ),
}));

const mockPush = jest.fn();
const mockLogoutRedirect = jest.fn();
let originalFetch: typeof global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  originalFetch = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
  (useMsal as jest.Mock).mockReturnValue({
    accounts: [],
    instance: {
      logoutRedirect: mockLogoutRedirect,
      getConfiguration: () => ({ auth: { authority: "https://tenant.ciamlogin.com/policy" } }),
    },
  });
  (useRouter as jest.Mock).mockReturnValue({ push: mockPush });
  (buildCiamLogoutUrl as jest.Mock).mockReturnValue(null);
});

afterEach(() => {
  global.fetch = originalFetch;
});

test.each(["alice@mips.com", "alice@globalfoundries.com"])("offers request access for %s with existing groups", (email) => {
  (useUserSession as jest.Mock).mockReturnValue({ user: { name: "Alice", email, username: email, groups: ["existing"] }, loading: false });
  render(<ProfileDropdown />);
  expect(screen.getByRole("link", { name: "Request Access" })).toHaveAttribute("href", "/request-access");
  expect(screen.getByRole("link", { name: "Account Settings" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Logout" })).toBeInTheDocument();
});

test("does not offer the internal permission form to external users", () => {
  (useUserSession as jest.Mock).mockReturnValue({ user: { name: "Alice", email: "alice@example.com" }, loading: false });
  render(<ProfileDropdown />);
  expect(screen.queryByRole("link", { name: "Request Access" })).not.toBeInTheDocument();
});

test("renders loading skeleton when loading or user is null", () => {
  (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: true });
  const { container, rerender } = render(<ProfileDropdown />);
  expect(container.firstChild).toHaveAttribute("aria-hidden", "true");

  (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: false });
  rerender(<ProfileDropdown />);
  expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
});

test("falls back to username when email is missing and passes profileImage to Avatar", () => {
  (useUserSession as jest.Mock).mockReturnValue({
    user: {
      name: "Bob",
      username: "bob@mips.com",
      profileImage: "https://example.com/bob.png",
      initials: "B",
    },
    loading: false,
  });
  render(<ProfileDropdown />);
  expect(screen.getByRole("link", { name: "Request Access" })).toBeInTheDocument();
  expect(screen.getByTestId("avatar")).toHaveAttribute("data-src", "https://example.com/bob.png");
});

test("handleLogout calls MSAL logoutRedirect when accounts exist", async () => {
  const account = { username: "msal@mips.com", environment: "tenant.ciamlogin.com" };
  (useMsal as jest.Mock).mockReturnValue({
    accounts: [account],
    instance: {
      logoutRedirect: mockLogoutRedirect.mockResolvedValue(undefined),
      getConfiguration: () => ({ auth: { authority: "https://tenant.ciamlogin.com/policy" } }),
    },
  });
  (useUserSession as jest.Mock).mockReturnValue({
    user: { name: "Alice", email: "alice@mips.com", username: "alice@mips.com" },
    loading: false,
  });

  render(<ProfileDropdown />);
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));

  await waitFor(() => {
    expect(clearSessionCache).toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/auth/session"),
      expect.objectContaining({ method: "DELETE", credentials: "include" })
    );
    expect(mockLogoutRedirect).toHaveBeenCalledWith({
      account,
      logoutHint: "msal@mips.com",
      postLogoutRedirectUri: `${ window.location.origin }/login`,
    });
  });
  expect(mockPush).not.toHaveBeenCalled();
});

test("handleLogout redirects to CIAM logout URL when no MSAL accounts and buildCiamLogoutUrl returns a URL", async () => {
  (buildCiamLogoutUrl as jest.Mock).mockReturnValue("https://ciam.example.com/logout");
  (useUserSession as jest.Mock).mockReturnValue({
    user: { name: "Alice", email: "alice@example.com", username: "alice@example.com" },
    loading: false,
  });

  render(<ProfileDropdown />);
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));

  await waitFor(() => {
    expect(buildCiamLogoutUrl).toHaveBeenCalledWith("/login", "alice@example.com");
  });
  expect(mockPush).not.toHaveBeenCalled();
});

test("handleLogout falls back to router.push('/login') when no MSAL accounts and no CIAM URL", async () => {
  (useUserSession as jest.Mock).mockReturnValue({
    user: { name: "Alice", email: "alice@example.com", username: "alice@example.com" },
    loading: false,
  });

  render(<ProfileDropdown />);
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));

  await waitFor(() => {
    expect(mockPush).toHaveBeenCalledWith("/login");
  });
});

test("shows logout failure without redirecting", async () => {
  const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => { });
  const alertSpy = jest.spyOn(window, "alert").mockImplementation(() => { });
  const originalFetch = global.fetch;
  global.fetch = jest.fn().mockRejectedValue(new Error("Network error"));
  (buildCiamLogoutUrl as jest.Mock).mockImplementationOnce(() => {
    throw new Error("CIAM URL construction failed");
  });
  (useUserSession as jest.Mock).mockReturnValue({
    user: { name: "Alice", email: "alice@example.com", username: "alice@example.com" },
    loading: false,
  });

  render(<ProfileDropdown />);
  fireEvent.click(screen.getByRole("button", { name: "Logout" }));

  await waitFor(() => {
    expect(consoleSpy).toHaveBeenCalledWith("Logout error:", expect.any(Error));
    expect(alertSpy).toHaveBeenCalledWith("Logout could not be completed. Please try again.");
  });
  expect(mockPush).not.toHaveBeenCalled();
  global.fetch = originalFetch;
  alertSpy.mockRestore();
  consoleSpy.mockRestore();
});