import { getJiraConfig } from "@/lib/jiraConfig";
import { cookies } from "next/headers";

jest.mock("next/headers", () => ({
  cookies: jest.fn(),
}));

describe("lib/jiraConfig", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test("returns null if session cookie is missing", async () => {
    (cookies as jest.Mock).mockResolvedValue({
      get: jest.fn().mockReturnValue(undefined),
    });

    const config = await getJiraConfig();
    expect(config).toBeNull();
  });

  test("returns parsed JSON config on successful response", async () => {
    (cookies as jest.Mock).mockResolvedValue({
      get: (name: string) => name === "user_session" ? { value: "sess-123" } : undefined,
    });

    const mockConfig = { baseUrl: "https://jira.example.com", projectKey: "STAR" };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => mockConfig,
    });

    const config = await getJiraConfig();
    expect(config).toEqual(mockConfig);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/jira/config"),
      expect.objectContaining({
        headers: { Cookie: "user_session=sess-123" },
      })
    );
  });

  test("forwards customer-view cookies to the Jira config endpoint", async () => {
    const values: Record<string, string> = {
      user_session: "admin-token",
      impersonation_session: "customer-token",
      impersonate: "customer-marker",
    };
    (cookies as jest.Mock).mockResolvedValue({
      get: (name: string) => values[name] ? { value: values[name] } : undefined,
    });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });

    await getJiraConfig();

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/jira/config"),
      expect.objectContaining({
        headers: { Cookie: "user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker" },
      })
    );
  });

  test("returns null on HTTP error or network failure", async () => {
    (cookies as jest.Mock).mockResolvedValue({
      get: jest.fn().mockReturnValue({ value: "sess-123" }),
    });

    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    let config = await getJiraConfig();
    expect(config).toBeNull();

    const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    global.fetch = jest.fn().mockRejectedValue(new Error("Network failure"));
    config = await getJiraConfig();
    expect(config).toBeNull();
    consoleSpy.mockRestore();
  });
});

