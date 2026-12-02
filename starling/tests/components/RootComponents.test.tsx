import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import AccessDenied from "@/components/AccessDenied";
import AdminWithDashboard from "@/components/AdminWithDashboard";
import { DatadogInit } from "@/components/DatadogInit";
import { DatadogUserSync } from "@/components/DatadogUserSync";
import { MipsLogo } from "@/components/MipsLogo";
import PathModal from "@/components/PathModel";
import Providers from "@/components/Providers";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useMsal } from "@azure/msal-react";
import { initDatadog, setDatadogUser, clearDatadogUser } from "@/lib/datadog";
import { useUserSession } from "@/hooks/useUserSession";
import { useTheme } from "@/context/ThemeContext";

const mockBack = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack }),
}));

jest.mock("@azure/msal-react", () => ({
  useMsal: jest.fn(),
}));

jest.mock("@/lib/datadog", () => ({
  initDatadog: jest.fn(),
  setDatadogUser: jest.fn(),
  clearDatadogUser: jest.fn(),
  trackLoginOncePerSession: jest.fn(),
}));

jest.mock("@/hooks/useUserSession", () => ({
  useUserSession: jest.fn(),
}));

jest.mock("@/context/ThemeContext", () => ({
  useTheme: jest.fn(),
  ThemeProvider: ({ children }: any) => <div>{children}</div>,
}));

jest.mock("@/components/AdminPanel", () => ({
  __esModule: true,
  default: () => <div data-testid="admin-panel">Admin Panel Component</div>,
}));

jest.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock("@/app/msal/MsalProviderWrapper", () => ({
  __esModule: true,
  default: ({ children }: any) => <div>{children}</div>,
}));

describe("Root and Shared Components", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useMsal as jest.Mock).mockReturnValue({
      accounts: [{ username: "bob@mips.com", name: "Bob Jones" }],
    });
    (useUserSession as jest.Mock).mockReturnValue({
      user: { username: "bob@mips.com", name: "Bob Jones", accountId: "acc-123" },
      loading: false,
    });
    (useTheme as jest.Mock).mockReturnValue({
      theme: "light",
      setTheme: jest.fn(),
    });
  });

  describe("AccessDenied", () => {
    it("renders access denied view with user email and back button", () => {
      render(<AccessDenied requiredGroup="MIPS Admins" />);

      expect(screen.getByText("Access Denied")).toBeInTheDocument();
      expect(screen.getByText("bob@mips.com")).toBeInTheDocument();
      expect(screen.getByText("MIPS Admins")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Go Back/i }));
      expect(mockBack).toHaveBeenCalled();
    });

    it("uses fallback account text and a custom access message", () => {
      (useMsal as jest.Mock).mockReturnValue({ accounts: [] });

      render(<AccessDenied message="Ask your manager for access." />);

      expect(screen.getByText("your account")).toBeInTheDocument();
      expect(screen.getByText("Ask your manager for access.")).toBeInTheDocument();
    });
  });

  describe("AdminWithDashboard", () => {
    it("renders AdminPanel wrapped in DashboardLayout", () => {
      render(<AdminWithDashboard />);
      expect(screen.getByTestId("admin-panel")).toBeInTheDocument();
      expect(screen.getByTestId("dashboard-layout")).toBeInTheDocument();
    });
  });

  describe("DatadogInit", () => {
    it("calls initDatadog on mount", () => {
      render(<DatadogInit />);
      expect(initDatadog).toHaveBeenCalled();
    });
  });

  describe("DatadogUserSync", () => {
    it("sets datadog user profile when session user is present", () => {
      render(<DatadogUserSync />);
      expect(setDatadogUser).toHaveBeenCalledWith({
        id: "acc-123",
        name: "Bob Jones",
        email: "bob@mips.com",
      });
    });

    it("falls back to the session username when accountId is missing", () => {
      (useUserSession as jest.Mock).mockReturnValue({
        user: { username: "fallback@mips.com", name: "Fallback User", accountId: "" },
        loading: false,
      });

      render(<DatadogUserSync />);

      expect(setDatadogUser).toHaveBeenCalledWith({
        id: "fallback@mips.com",
        name: "Fallback User",
        email: "fallback@mips.com",
      });
    });

    it("clears datadog user when no user or msal account is present", () => {
      (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: false });
      (useMsal as jest.Mock).mockReturnValue({ accounts: [] });

      render(<DatadogUserSync />);
      expect(clearDatadogUser).toHaveBeenCalled();
    });

    it("returns early when loading is true (line 14)", () => {
      (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: true });
      (setDatadogUser as jest.Mock).mockClear();
      (clearDatadogUser as jest.Mock).mockClear();

      render(<DatadogUserSync />);
      expect(setDatadogUser).not.toHaveBeenCalled();
      expect(clearDatadogUser).not.toHaveBeenCalled();
    });

    it("syncs datadog user from MSAL account fallback (lines 32-44)", () => {
      (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: false });
      (useMsal as jest.Mock).mockReturnValue({
        accounts: [
          {
            homeAccountId: "msal-home-1",
            username: "msal-user@corp.com",
            name: "MSAL User",
            idTokenClaims: { oid: "oid-999" },
          },
        ],
      });

      render(<DatadogUserSync />);
      expect(setDatadogUser).toHaveBeenCalledWith({
        id: "oid-999",
        name: "MSAL User",
        email: "msal-user@corp.com",
      });
    });

    it("uses each fallback in the MSAL profile and allows missing optional profile data", () => {
      (useUserSession as jest.Mock).mockReturnValue({ user: null, loading: false });

      const cases = [
        {
          account: { idTokenClaims: { sub: "sub-id" }, username: "sub-user" },
          profile: { id: "sub-id", name: undefined, email: "sub-user" },
        },
        {
          account: { homeAccountId: "home-id", username: "home-user" },
          profile: { id: "home-id", name: undefined, email: "home-user" },
        },
        {
          account: { username: "username-id" },
          profile: { id: "username-id", name: undefined, email: "username-id" },
        },
        {
          account: {},
          profile: { id: undefined, name: undefined, email: undefined },
        },
      ];

      for (const { account, profile } of cases) {
        (useMsal as jest.Mock).mockReturnValue({ accounts: [account] });
        const { unmount } = render(<DatadogUserSync />);
        expect(setDatadogUser).toHaveBeenLastCalledWith(profile);
        unmount();
      }
    });
  });

  describe("MipsLogo", () => {
    it("renders SVG logo with width and height props", () => {
      const { container } = render(<MipsLogo width="60" height="60" className="mips-custom" />);
      const svg = container.querySelector("svg");
      expect(svg).toHaveAttribute("width", "60");
      expect(svg).toHaveClass("mips-custom");
    });

    it("uses default dimensions and class name", () => {
      const { container } = render(<MipsLogo />);
      const svg = container.querySelector("svg");

      expect(svg).toHaveAttribute("width", "40");
      expect(svg).toHaveAttribute("height", "40");
      expect(svg).toHaveAttribute("class", "");
    });
  });

  describe("PathModal", () => {
    it("renders modal with paths and product table data", () => {
      const handleClose = jest.fn();
      render(
        <PathModal
          open={true}
          onClose={handleClose}
          paths={["/opt/mips/bin", "/opt/mips/lib"]}
          productTableData={[{ partId: "P-100", name: "Core IP", category: "Hardware" }]}
        />
      );

      expect(screen.getByText("Folder Paths")).toBeInTheDocument();
      expect(screen.getByText("/opt/mips/bin")).toBeInTheDocument();
      expect(screen.getByText("P-100")).toBeInTheDocument();
      expect(screen.getByText("Core IP")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button"));
      expect(handleClose).toHaveBeenCalled();
    });

    it("returns null when open is false", () => {
      const { container } = render(
        <PathModal
          open={false}
          onClose={jest.fn()}
          paths={[]}
          productTableData={[]}
        />
      );
      expect(container).toBeEmptyDOMElement();
    });
  });

  describe("ThemeToggle", () => {
    it("renders theme toggle buttons and switches theme", () => {
      const mockSetTheme = jest.fn();
      (useTheme as jest.Mock).mockReturnValue({
        theme: "light",
        setTheme: mockSetTheme,
      });

      const { rerender } = render(<ThemeToggle />);

      expect(screen.getByTitle("Light Mode")).toHaveClass("bg-card");
      expect(screen.getByTitle("System Theme")).not.toHaveClass("bg-card");
      expect(screen.getByTitle("Dark Mode")).not.toHaveClass("bg-card");

      fireEvent.click(screen.getByTitle("Dark Mode"));
      expect(mockSetTheme).toHaveBeenCalledWith("dark");

      fireEvent.click(screen.getByTitle("System Theme"));
      expect(mockSetTheme).toHaveBeenCalledWith("system");

      fireEvent.click(screen.getByTitle("Light Mode"));
      expect(mockSetTheme).toHaveBeenCalledWith("light");

      (useTheme as jest.Mock).mockReturnValue({ theme: "system", setTheme: mockSetTheme });
      rerender(<ThemeToggle />);
      expect(screen.getByTitle("System Theme")).toHaveClass("bg-card");

      (useTheme as jest.Mock).mockReturnValue({ theme: "dark", setTheme: mockSetTheme });
      rerender(<ThemeToggle />);
      expect(screen.getByTitle("Dark Mode")).toHaveClass("bg-card");
    });
  });

  describe("Providers", () => {
    it("renders children inside providers", () => {
      render(
        <Providers>
          <div data-testid="app-content">App Body</div>
        </Providers>
      );
      expect(screen.getByTestId("app-content")).toBeInTheDocument();
    });
  });
});

