import {
  setImpersonation,
  clearImpersonation,
  getImpersonationStatus,
  logImpersonationPageView,
  fetchImpersonationAuditLogs,
  fetchImpersonationSessionTimeline,
} from "@/lib/api";

describe("api impersonation functions", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  describe("setImpersonation", () => {
    it("calls set-impersonation endpoint and updates sessionStorage", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: "ok" }),
      });

      await setImpersonation("customer@example.com");

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/set-impersonation",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
          body: JSON.stringify({ customer_id: "customer@example.com" }),
        })
      );
      expect(sessionStorage.getItem("impersonated_user_id")).toBe("customer@example.com");
    });

    it("throws error if set-impersonation fails", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
      });

      await expect(setImpersonation("bad@example.com")).rejects.toThrow("Failed to set impersonation");
    });
  });

  describe("clearImpersonation", () => {
    it("calls clear-impersonation without clearing the indicator before session verification", async () => {
      sessionStorage.setItem("impersonated_user_id", "cust@example.com");
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
      });

      await clearImpersonation();

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/clear-impersonation",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
        })
      );
      expect(sessionStorage.getItem("impersonated_user_id")).toBe("cust@example.com");
    });

    it("throws error if clear-impersonation fails", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
      });

      await expect(clearImpersonation()).rejects.toThrow("Failed to clear impersonation");
    });
  });

  describe("getImpersonationStatus", () => {
    it("returns status from backend", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ impersonated_user_id: "cust@example.com", isImpersonating: true }),
      });

      const res = await getImpersonationStatus();
      expect(res.impersonated_user_id).toBe("cust@example.com");
      expect(res.isImpersonating).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/impersonation/status",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });

    it("throws error on failure", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
      });

      await expect(getImpersonationStatus()).rejects.toThrow("Failed to get impersonation status");
    });
  });

  describe("logImpersonationPageView", () => {
    it("posts page view and swallows network errors silently", async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true });

      await logImpersonationPageView("/tickets", "Support Tickets");

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/admin/impersonation-audit/page-view",
        expect.objectContaining({
          method: "POST",
          credentials: "include",
          body: JSON.stringify({ path: "/tickets", title: "Support Tickets" }),
        })
      );

      // Network error test
      global.fetch = jest.fn().mockRejectedValue(new Error("Network failed"));
      await expect(logImpersonationPageView("/dashboard")).resolves.toBeUndefined();
    });
  });

  describe("fetchImpersonationAuditLogs", () => {
    it("constructs query string and fetches logs", async () => {
      const mockResult = { items: [{ sessionId: "123" }], isSuperAdmin: true };
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => mockResult,
      });

      const data = await fetchImpersonationAuditLogs({
        cae_email: "cae@mips.com",
        customer_email: "cust@domain.com",
        event_type: "SESSION_START",
        limit: 50,
      });

      expect(data).toEqual(mockResult);
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/admin/impersonation-audit?cae_email=cae%40mips.com&customer_email=cust%40domain.com&event_type=SESSION_START&limit=50",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });

    it("sends partial matching and the pagination cursor without caching audit results", async () => {
      const cursor = JSON.stringify({ pk: "SESSION#next", sk: "event" });
      global.fetch = jest.fn().mockResolvedValue({
        ok: true, json: async () => ({ items: [], nextKey: null }),
      });

      await fetchImpersonationAuditLogs({
        cae_email: "cae", customer_email: "@acme.com",
        partial_match: true, sessions_only: true, limit: 20, next_key: cursor,
      });

      const [url, options] = jest.mocked(global.fetch).mock.calls[0];
      const query = new URL(String(url), "https://portal.example.com").searchParams;
      expect(query.get("cae_email")).toBe("cae");
      expect(query.get("customer_email")).toBe("@acme.com");
      expect(query.get("partial_match")).toBe("true");
      expect(query.get("sessions_only")).toBe("true");
      expect(query.get("next_key")).toBe(cursor);
      expect(options).toMatchObject({ credentials: "include", cache: "no-store" });
    });

    it("throws detail error when response is not ok", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ detail: "Unauthorized" }),
      });

      await expect(fetchImpersonationAuditLogs()).rejects.toThrow("Unauthorized");
    });
  });

  describe("fetchImpersonationSessionTimeline", () => {
    it("continues timeline pages and bypasses cached responses", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true, json: async () => ({ items: [], nextKey: null }),
      });
      await fetchImpersonationSessionTimeline("session-1", '{"pk":"next"}');
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/admin/impersonation-audit/session-1?next_key=%7B%22pk%22%3A%22next%22%7D',
        expect.objectContaining({ cache: "no-store", credentials: "include" }),
      );
    });

    it("fetches timeline for a given session ID", async () => {
      const mockTimeline = { sessionId: "s-456", items: [] };
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => mockTimeline,
      });

      const data = await fetchImpersonationSessionTimeline("s-456");
      expect(data).toEqual(mockTimeline);
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/admin/impersonation-audit/s-456",
        expect.objectContaining({ method: "GET", credentials: "include" })
      );
    });

    it("throws error when timeline fetch fails", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ detail: "Timeline not found" }),
      });

      await expect(fetchImpersonationSessionTimeline("bad-id")).rejects.toThrow("Timeline not found");
    });
  });
});
