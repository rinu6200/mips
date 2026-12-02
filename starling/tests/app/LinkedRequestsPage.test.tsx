import React from "react";
import { render, screen } from "@testing-library/react";
import LinkedRequestsPage from "@/app/tickets/linked-requests/page";
import { getServerSession } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";

jest.mock("next/navigation", () => ({
  redirect: jest.fn(),
}));

jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}));

jest.mock("@/lib/auth-server", () => ({
  getServerSession: jest.fn(),
}));

jest.mock("@/components/tickets/LinkedRequestsView", () => ({
  LinkedRequestsView: () => <div data-testid="linked-requests-view">Linked Requests Component</div>,
}));

describe("LinkedRequestsPage (app/tickets/linked-requests)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (cookies as jest.Mock).mockResolvedValue({
      get: (name: string) => name === "user_session" ? { value: "test-cookie" } : undefined,
    });
  });

  it("renders LinkedRequestsView directly for agent/internal accounts", async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "agent_full",
      email: "agent@mips.com",
    });

    const Component = await LinkedRequestsPage();
    render(Component);
    expect(screen.getByTestId("linked-requests-view")).toBeInTheDocument();
  });

  it("allows customer with active site IDs", async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, site_ids: ["SITE-001"] }),
    });

    const Component = await LinkedRequestsPage();
    render(Component);
    expect(screen.getByTestId("linked-requests-view")).toBeInTheDocument();
  });

  it("redirects customer with no site IDs to /tickets", async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, site_ids: [] }),
    });

    await LinkedRequestsPage();
    expect(redirect).toHaveBeenCalledWith("/tickets");
  });

  it("handles missing session cookie gracefully", async () => {
    (cookies as jest.Mock).mockResolvedValueOnce({
      get: () => undefined,
    });
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, site_ids: ["SITE-001"] }),
    });

    const Component = await LinkedRequestsPage();
    render(Component);
    expect(screen.getByTestId("linked-requests-view")).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: {
          Cookie: "",
        },
      })
    );
  });

  it("checks site IDs using the customer-view cookies rather than only the admin cookie", async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer", email: "cust@corp.com", isImpersonating: true,
    });
    const values: Record<string, string> = {
      user_session: "admin-token",
      impersonation_session: "customer-token",
      impersonate: "customer-marker",
    };
    (cookies as jest.Mock).mockResolvedValueOnce({
      get: (name: string) => values[name] ? { value: values[name] } : undefined,
    });
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true, json: async () => ({ success: true, site_ids: [] }),
    });

    await LinkedRequestsPage();

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/jira/user/site-ids"),
      expect.objectContaining({
        headers: { Cookie: "user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker" },
      })
    );
    expect(redirect).toHaveBeenCalledWith("/tickets");
  });
  it("redirects customer on non-ok fetch response, generic fetch error, and re-throws NEXT_REDIRECT", async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    await LinkedRequestsPage();
    expect(redirect).toHaveBeenCalledWith("/tickets");

    // Generic error (line 37)
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("Generic fetch failure"));
    await LinkedRequestsPage();
    expect(redirect).toHaveBeenCalledWith("/tickets");

    // Test NEXT_REDIRECT re-throw (lines 34-35)
    (getServerSession as jest.Mock).mockResolvedValueOnce({
      accountType: "customer",
      email: "cust@corp.com",
    });
    const redirectErr: any = new Error("NEXT_REDIRECT");
    redirectErr.digest = "NEXT_REDIRECT;replace;/tickets";
    (global.fetch as jest.Mock).mockRejectedValueOnce(redirectErr);

    await expect(LinkedRequestsPage()).rejects.toThrow("NEXT_REDIRECT");
  });
});

