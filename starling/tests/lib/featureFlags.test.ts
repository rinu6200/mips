import { isFeatureEnabled } from "@/lib/featureFlags";

describe("lib/featureFlags", () => {
  const originalEnv = process.env;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
  });

  test("returns true/false directly from env when ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST is set", async () => {
    process.env.NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST = "true";
    let enabled = await isFeatureEnabled("ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST");
    expect(enabled).toBe(true);

    process.env.NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST = "false";
    enabled = await isFeatureEnabled("ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST");
    expect(enabled).toBe(false);

    delete process.env.NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST;
    global.fetch = jest.fn().mockResolvedValue({
      json: async () => ({ result: { status: 1 } }),
    });
    enabled = await isFeatureEnabled("ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST");
    expect(enabled).toBe(true);
  });

  test("fetches backend flag when env is undefined or for other features", async () => {
    delete process.env.NEXT_PUBLIC_ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST;
    global.fetch = jest.fn().mockResolvedValue({
      json: async () => ({ result: { status: 1 } }),
    });

    const enabled = await isFeatureEnabled("NEW_DASHBOARD", "session_id=123");
    expect(enabled).toBe(true);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/feature-flags/"),
      expect.objectContaining({
        headers: { cookie: "session_id=123" },
        cache: "no-store",
      })
    );
  });

  test("returns false when backend status is not 1", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      json: async () => ({ result: { status: 0 } }),
    });

    const enabled = await isFeatureEnabled("BETA_FEATURE");
    expect(enabled).toBe(false);
  });
});
