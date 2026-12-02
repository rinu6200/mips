import { PublicClientApplication } from "@azure/msal-browser";
import { clearSessionCache } from "@/hooks/useUserSession";
import { logoutIpdbMsal } from "@/utils/configurator/ppa/acquireIpdbToken";
import { logoutPortal } from "@/utils/auth/logoutPortal";

jest.mock("@azure/msal-browser", () => ({
  PublicClientApplication: jest.fn().mockImplementation(() => ({
    getConfiguration: () => ({ auth: { authority: "https://login.microsoftonline.com/common" } }),
  })),
}));
jest.mock("@/hooks/useUserSession", () => ({ clearSessionCache: jest.fn() }));
jest.mock("@/lib/ciam", () => ({ buildCiamLogoutUrl: jest.fn(() => null) }));
jest.mock("@/utils/configurator/ppa/acquireIpdbToken", () => ({
  logoutIpdbMsal: jest.fn().mockResolvedValue(undefined),
}));

describe("logoutPortal", () => {
  const instance = new PublicClientApplication({
    auth: { clientId: "test", authority: "https://login.microsoftonline.com/common" },
  });
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.setItem("impersonated_user_id", "customer@example.com");
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("clears the impersonation indicator after backend logout succeeds", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true });

    await expect(logoutPortal({ instance, accounts: [] })).resolves.toBe("complete");

    expect(sessionStorage.getItem("impersonated_user_id")).toBeNull();
    expect(clearSessionCache).toHaveBeenCalled();
    expect(logoutIpdbMsal).toHaveBeenCalled();
  });

  it.each([
    ["network failure", () => Promise.reject(new Error("network error"))],
    ["server failure", () => Promise.resolve({ ok: false, status: 500 })],
  ])("does not claim logout succeeded on %s", async (_description, response) => {
    global.fetch = jest.fn().mockImplementation(response);

    await expect(logoutPortal({ instance, accounts: [] })).rejects.toThrow();

    expect(sessionStorage.getItem("impersonated_user_id")).toBe("customer@example.com");
    expect(clearSessionCache).not.toHaveBeenCalled();
    expect(logoutIpdbMsal).not.toHaveBeenCalled();
  });
});
