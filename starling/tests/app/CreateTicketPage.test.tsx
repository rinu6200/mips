import React from "react";
import { render, screen } from "@testing-library/react";
import CreateTicketPage, { generateMetadata } from "@/app/tickets/new/page";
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

jest.mock("@/components/tickets/CreateTicketClient", () => () => (
  <div data-testid="create-support-ticket">Create Support Ticket Component</div>
));

jest.mock("@/components/tickets/CreateEvalTicketClient", () => () => (
  <div data-testid="create-eval-ticket">Create Eval Ticket Component</div>
));

jest.mock("@/components/tickets/CreateGFEvalTicketClient", () => () => (
  <div data-testid="create-gf-eval-ticket">Create GF Eval Ticket Component</div>
));

jest.mock("@/hooks/useFeatureFlag", () => ({
  useFeatureFlag: () => ({ enabled: false, loading: false }),
}));

describe("CreateTicketPage (app/tickets/new)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (cookies as jest.Mock).mockResolvedValue({
      get: (key: string) => (key === "user_session" ? { value: "test-cookie" } : undefined),
    });
  });

  describe("generateMetadata", () => {
    it("returns metadata titles for each type", async () => {
      expect(await generateMetadata({ searchParams: Promise.resolve({ type: "eval" }) })).toEqual({
        title: "Atlas Portal Create Eval Request",
      });
      expect(await generateMetadata({ searchParams: Promise.resolve({ type: "gf-eval" }) })).toEqual({
        title: "Atlas Portal Create GF-initiated Eval Request",
      });
      expect(await generateMetadata({ searchParams: Promise.resolve({}) })).toEqual({
        title: "Atlas Portal Create Support Request",
      });
    });
  });

  describe("CreateTicketPage routing & guards", () => {
    it("redirects read-only agent accounts to unauthorized", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "readonlyagent",
        email: "agent@mips.com",
      });

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("renders CreateEvalTicketClient when type is eval and user has groups", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
        groups: ["Customers"],
      });

      const Component = await CreateTicketPage({ searchParams: Promise.resolve({ type: "eval" }) });
      render(Component);
      expect(screen.getByTestId("create-eval-ticket")).toBeInTheDocument();
    });

    it("redirects eval request when user has no groups", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
        groups: [],
      });

      await CreateTicketPage({ searchParams: Promise.resolve({ type: "eval" }) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("redirects gf-eval because SHOW_GF_EVAL is false", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "internal",
        email: "internal@mips.com",
      });

      await CreateTicketPage({ searchParams: Promise.resolve({ type: "gf-eval" }) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("renders CreateTicketClient for full-access agent accounts", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "agent_full",
        email: "agent@mips.com",
      });

      const Component = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(Component);
      expect(screen.getByTestId("create-support-ticket")).toBeInTheDocument();
    });

    it("checks customer Jira account and organization before allowing support ticket", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });

      // Mock Jira account type lookup
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-123", userCategory: "external" }),
        })
        // Mock Organization lookup
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ organizations: ["org-1"] }),
        });

      const Component = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(Component);
      expect(screen.getByTestId("create-support-ticket")).toBeInTheDocument();
    });

    it("redirects customer with no organizations", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-123" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ organizations: [] }),
        });

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("handles fetchAccountTypeData failure (line 58) and checkSupportAccess error (line 120)", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });

      // Global fetch throws error inside fetchAccountTypeData
      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("Network failed"));

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("allows support ticket when user is full-access agent via checkSupportAccess (line 88)", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "atlassian",
        email: "agent@mips.com",
      });

      const Component = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(Component);
      expect(screen.getByTestId("create-support-ticket")).toBeInTheDocument();
    });

    it("handles unexpected error thrown in checkSupportAccess (line 120)", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          accountId: "acc-1",
        }),
      }).mockImplementationOnce(() => {
        throw new Error("Crash in org fetch");
      });

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("handles fetchAccountTypeData returning !res.ok and handles missing session cookie", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (cookies as jest.Mock).mockResolvedValueOnce({
        get: () => undefined,
      });

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("handles orgRes not ok", async () => {
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });

      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ account_id: "acc-123", user_category: "external" }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        });

      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });

    it("handles orgData with organizationIds, values, array, and empty accountId", async () => {
      // 1. empty accountId
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ accountId: "", account_type: "external" }),
      });
      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");

      // 2. orgData with organizationIds
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-1", type: "external" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ organizationIds: ["org-id-1"] }),
        });
      const c1 = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(c1);

      // 3. orgData with values
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-1" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ values: ["org-val-1"] }),
        });
      const c2 = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(c2);

      // 4. orgData as direct array
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-1" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => {
            const arr = [{ id: "org-1" }];
            (arr as any).values = undefined;
            return arr;
          },
        });
      const c3 = await CreateTicketPage({ searchParams: Promise.resolve({}) });
      render(c3);

      // 4b. orgData as empty direct array
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-1" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [],
        });
      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");

      // 5. orgData as empty object fallback to []
      (getServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@corp.com",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ accountId: "acc-1" }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ someOtherProp: 123 }),
        });
      await CreateTicketPage({ searchParams: Promise.resolve({}) });
      expect(redirect).toHaveBeenCalledWith("/unauthorized?reason=submit_request");
    });
  });
});

