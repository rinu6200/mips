/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { isFeatureEnabled } from "@/lib/featureFlags";

jest.mock("@/lib/featureFlags", () => ({ isFeatureEnabled: jest.fn() }));

describe("middleware customer-view access", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn().mockResolvedValue({ ok: true });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("validates the customer identity and does not reuse the admin feature decision", async () => {
    (isFeatureEnabled as jest.Mock).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const adminRequest = new NextRequest("https://portal.example.com/knowledge-base", {
      headers: { Cookie: "user_session=admin-token" },
    });
    expect((await middleware(adminRequest)).status).toBe(200);

    const customerCookies = "user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker";
    const customerRequest = new NextRequest("https://portal.example.com/knowledge-base", {
      headers: { Cookie: customerCookies },
    });
    const response = await middleware(customerRequest);

    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/auth/session"),
      expect.objectContaining({ headers: { Cookie: customerCookies }, cache: "no-store" })
    );
    expect(isFeatureEnabled).toHaveBeenLastCalledWith("KNOWLEDGE_BASE", customerCookies);
    expect(response.headers.get("location")).toBe("https://portal.example.com/dashboard");
  });

  it("still requires the original login cookie", async () => {
    const request = new NextRequest("https://portal.example.com/tickets", {
      headers: { Cookie: "impersonation_session=customer-token; impersonate=customer-marker" },
    });

    const response = await middleware(request);

    expect(response.headers.get("location")).toBe("https://portal.example.com/login?returnUrl=%2Ftickets");
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
