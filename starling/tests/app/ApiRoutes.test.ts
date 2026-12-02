/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { GET as getIP } from "@/app/api/ip/route";
import { GET as getReleaseNotes } from "@/app/api/release-notes/route";
import { POST as postMentions } from "@/app/api/notifications/mentions/route";
import {
  GET as getAttachment,
  POST as postAttachment,
  PATCH as patchAttachment,
  DELETE as deleteAttachment,
} from "@/app/api/jira/attachments/[...path]/route";
import { checkServerSession } from "@/lib/auth-server";

jest.mock("@/lib/auth-server", () => ({
  checkServerSession: jest.fn(),
}));

global.fetch = jest.fn();

describe("Next.js API Route Handlers", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("GET /api/ip", () => {
    it("returns empty location for localhost or unknown IP", async () => {
      const req = new NextRequest("http://localhost/api/ip");
      const res = await getIP(req);
      const data = await res.json();
      expect(data).toEqual({ location: "" });
    });

    it("fetches geo-location from ip-api when external IP is provided", async () => {
      const req = new NextRequest("http://localhost/api/ip", {
        headers: { "x-forwarded-for": "8.8.8.8" },
      });

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: "success",
          city: "Mountain View",
          regionName: "California",
          country: "United States",
        }),
      });

      const res = await getIP(req);
      const data = await res.json();
      expect(data.location).toBe("Mountain View, California, United States");
    });

    it("handles fetch exception gracefully returning empty location", async () => {
      const req = new NextRequest("http://localhost/api/ip", {
        headers: { "x-forwarded-for": "8.8.8.8" },
      });

      (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("Network fail"));

      const res = await getIP(req);
      const data = await res.json();
      expect(data.location).toBe("");
    });

    it("returns empty location when fetch res.ok is false", async () => {
      const req = new NextRequest("http://localhost/api/ip", {
        headers: { "x-forwarded-for": "8.8.8.8" },
      });

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
      });

      const res = await getIP(req);
      const data = await res.json();
      expect(data.location).toBe("");
    });

    it("returns empty location when data.status is not success", async () => {
      const req = new NextRequest("http://localhost/api/ip", {
        headers: { "x-forwarded-for": "8.8.8.8" },
      });

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: "fail", message: "invalid query" }),
      });

      const res = await getIP(req);
      const data = await res.json();
      expect(data.location).toBe("");
    });
  });

  describe("GET /api/release-notes", () => {
    it("loads, parses, and returns visible release notes", async () => {
      const fs = require("fs/promises");
      const readSpy = jest.spyOn(fs, "readFile").mockResolvedValueOnce(`
## 2026-09-02 | enhancement | both
Feature for both.

## 2026-09-01 | bugfix | agent
Internal agent fix.

## 2026-08-31 | bugfix | customer
Customer bug fix.
      `);

      (checkServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "atlassian",
        email: "agent@mips.com",
        groups: [],
      });

      const res = await getReleaseNotes();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.some((e: any) => e.visibility === "agent")).toBe(true);
      expect(data.some((e: any) => e.visibility === "customer")).toBe(false);
      readSpy.mockRestore();
    });

    it("handles error gracefully and returns empty list", async () => {
      const fs = require("fs/promises");
      const readSpy = jest.spyOn(fs, "readFile").mockRejectedValueOnce(new Error("FS error"));
      const res = await getReleaseNotes();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data).toEqual([]);
      readSpy.mockRestore();
    });

    it("filters customer-only release notes when user is not internal/agent", async () => {
      const fs = require("fs/promises");
      const readSpy = jest.spyOn(fs, "readFile").mockResolvedValueOnce(`
## 2026-09-02 | enhancement | both
Feature for both.

## 2026-09-01 | bugfix | agent
Internal agent fix.

## 2026-08-31 | bugfix | customer
Customer bug fix.
      `);

      (checkServerSession as jest.Mock).mockResolvedValueOnce({
        accountType: "customer",
        email: "customer@external.com",
        groups: ["Customer Group"],
      });

      const res = await getReleaseNotes();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      expect(data.some((e: any) => e.visibility === "customer")).toBe(true);
      expect(data.some((e: any) => e.visibility === "agent")).toBe(false);
      readSpy.mockRestore();
    });

    it("handles session resolution failure and falls back to customer view", async () => {
      (checkServerSession as jest.Mock).mockRejectedValueOnce(new Error("Session error"));

      const res = await getReleaseNotes();
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(Array.isArray(data)).toBe(true);
      data.forEach((entry: any) => {
        expect(["both", "customer"]).toContain(entry.visibility);
      });
    });
  });

  describe("POST /api/notifications/mentions", () => {
    it("returns 400 if mentionedUserIds is missing or empty", async () => {
      const req = new NextRequest("http://localhost/api/notifications/mentions", {
        method: "POST",
        body: JSON.stringify({}),
      });

      const res = await postMentions(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("mentionedUserIds must be a non-empty array");
    });

    it("returns dev mode success when BACKEND_API_URL is not set", async () => {
      delete process.env.BACKEND_API_URL;

      const payload = {
        mentionedUserIds: ["user-1", "user-2"],
        mentionedBy: "alice",
        contextType: "ticket",
        contextId: "TCK-100",
        contextTitle: "Help Needed",
        preview: "Hey check this",
        htmlContent: "<p>Hey</p>",
        contextUrl: "/tickets/TCK-100",
      };

      const req = new NextRequest("http://localhost/api/notifications/mentions", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const res = await postMentions(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.sentTo).toEqual(["user-1", "user-2"]);
    });

    it("forwards to backend when BACKEND_API_URL is configured", async () => {
      process.env.BACKEND_API_URL = "https://backend.mips.com";

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, sentTo: ["user-1"] }),
      });

      const payload = {
        mentionedUserIds: ["user-1"],
        mentionedBy: "alice",
        contextType: "ticket",
        contextId: "TCK-100",
        contextTitle: "Help Needed",
        preview: "Hey check this",
        htmlContent: "<p>Hey</p>",
        contextUrl: "/tickets/TCK-100",
      };

      const req = new NextRequest("http://localhost/api/notifications/mentions", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const res = await postMentions(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);

      delete process.env.BACKEND_API_URL;
    });

    it("returns 502 when backend responds with an error", async () => {
      process.env.BACKEND_API_URL = "https://backend.mips.com";

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () => "Internal Server Error",
      });

      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});

      const payload = {
        mentionedUserIds: ["user-1"],
      };

      const req = new NextRequest("http://localhost/api/notifications/mentions", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const res = await postMentions(req);
      expect(res.status).toBe(502);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.message).toBe("Backend returned 500");
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
      delete process.env.BACKEND_API_URL;
    });

    it("returns 500 on unexpected exceptions", async () => {
      const errorReq = {
        json: async () => {
          throw new Error("JSON parse failure");
        },
      } as any;

      const consoleSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const res = await postMentions(errorReq);
      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toBe("Internal server error");
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();
    });
  });

  describe("/api/jira/attachments/[...path]", () => {
    it("GET proxies to backend with Cookie header, strips user_session from URL, and forwards 307 S3 redirect", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 307,
        headers: new Headers({ location: "https://s3.us-west-2.amazonaws.com/bucket/PROJ-1/file.pdf" }),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/s3/download?id=123", {
        headers: {
          cookie: "user_session=my-session-token",
        },
      });
      const res = await getAttachment(req, {
        params: Promise.resolve({ path: ["s3", "download"] }),
      });

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://s3.us-west-2.amazonaws.com/bucket/PROJ-1/file.pdf");
      const [fetchedUrl, fetchOpts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(fetchedUrl).not.toContain("user_session=");
      expect((fetchOpts.headers as Headers).get("cookie")).toContain("user_session=my-session-token");
    });

    it("GET promotes legacy user_session query param to Cookie header and removes it from target URL", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 307,
        headers: new Headers({ location: "https://s3.us-west-2.amazonaws.com/bucket/PROJ-1/file.pdf" }),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/s3/download?id=123&user_session=existing-param");
      const res = await getAttachment(req, {
        params: Promise.resolve({ path: ["s3", "download"] }),
      });

      expect(res.status).toBe(307);
      const [fetchedUrl, fetchOpts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(fetchedUrl).toContain("id=123");
      expect(fetchedUrl).not.toContain("user_session");
      expect((fetchOpts.headers as Headers).get("cookie")).toContain("user_session=existing-param");
    });

    it("GET normalizes backend /login redirect to current request origin and proxies non-redirect responses", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 307,
        headers: new Headers({ location: "http://localhost:3000/login?returnTo=%2Fapi%2Fjira%2Fattachments" }),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("https://staging.starling.mips.com/api/jira/attachments/s3/download");
      const res = await getAttachment(req, {
        params: Promise.resolve({ path: ["s3", "download"] }),
      });

      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe(
        "https://staging.starling.mips.com/login?returnTo=%2Fapi%2Fjira%2Fattachments"
      );

      // Non-redirect 200 response streaming fallback
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        body: new ReadableStream(),
      });

      const req2 = new NextRequest("https://staging.starling.mips.com/api/jira/attachments/s3/download");
      const res2 = await getAttachment(req2, {
        params: Promise.resolve({ path: ["s3", "download"] }),
      });
      expect(res2.status).toBe(200);
    });

    it("GET for Jira attachment requests 60s ticket with ticketKey, sends only auth headers, and returns non-cacheable 302", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ticket: "signed-ticket-abc", expiresIn: 60 }),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/12345?filename=doc.pdf&ticketKey=PROJ-10", {
        headers: {
          cookie: "user_session=my-session",
          "x-unrelated-header": "should-not-forward-to-ticket",
          accept: "application/pdf",
        },
      });
      const res = await getAttachment(req, {
        params: Promise.resolve({ path: ["12345"] }),
      });

      expect(res.status).toBe(302);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("location")).toContain("/api/jira/attachments/12345");
      expect(res.headers.get("location")).toContain("ticket=signed-ticket-abc");
      expect(res.headers.get("location")).toContain("ticketKey=PROJ-10");
      expect(res.headers.get("location")).toContain("filename=doc.pdf");
      expect(res.headers.get("location")).not.toContain("user_session=");

      const [ticketUrl, ticketInit] = (global.fetch as jest.Mock).mock.calls[0];
      expect(ticketUrl).toContain("/api/jira/attachments/12345/ticket?ticketKey=PROJ-10");
      expect(ticketInit.method).toBe("POST");
      const sentHeaders = ticketInit.headers as Headers;
      expect(sentHeaders.get("cookie")).toContain("user_session=my-session");
      expect(sentHeaders.get("x-unrelated-header")).toBeNull();
      expect(sentHeaders.get("accept")).toBeNull();
    });

    it("GET immediately returns 401/403/404 from /ticket without making a second fallback GET", async () => {
      for (const status of [400, 401, 403, 404]) {
        (global.fetch as jest.Mock).mockReset();
        (global.fetch as jest.Mock).mockResolvedValueOnce({
          ok: false,
          status,
          headers: new Headers({
            "content-type": "application/json",
            "content-encoding": "gzip",
            "content-length": "99",
            "transfer-encoding": "chunked",
          }),
          body: JSON.stringify({ detail: `err-${status}` }),
        });

        const req = new NextRequest("http://localhost/api/jira/attachments/12345?ticketKey=PROJ-10", {
          headers: { cookie: "user_session=my-session" },
        });
        const res = await getAttachment(req, {
          params: Promise.resolve({ path: ["12345"] }),
        });

        expect(res.status).toBe(status);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(res.headers.get("content-encoding")).toBeNull();
        expect(res.headers.get("content-length")).toBeNull();
        expect(res.headers.get("transfer-encoding")).toBeNull();
      }
    });

    it("strips compression/length headers on fallback stream and rejects .. traversal", async () => {
      // Traversal check across handlers
      const badReq = new NextRequest("http://localhost/api/jira/attachments/12345");
      const badRes = await getAttachment(badReq, {
        params: Promise.resolve({ path: ["..", "admin"] }),
      });
      expect(badRes.status).toBe(400);
      expect(global.fetch).not.toHaveBeenCalled();

      // 500 on /ticket falls back to streaming GET and strips compression/length headers
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({ ok: false, status: 502, headers: new Headers(), body: null })
        .mockResolvedValueOnce({
          status: 200,
          headers: new Headers({
            "content-type": "application/octet-stream",
            "content-encoding": "gzip",
            "content-length": "123",
            "transfer-encoding": "chunked",
          }),
          body: new ReadableStream(),
        });

      const req = new NextRequest("http://localhost/api/jira/attachments/12345?ticketKey=PROJ-10");
      const res = await getAttachment(req, {
        params: Promise.resolve({ path: ["12345"] }),
      });

      expect(res.status).toBe(200);
      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(res.headers.get("content-length")).toBeNull();
      expect(res.headers.get("transfer-encoding")).toBeNull();
    });

    it("POST, PATCH, and DELETE strip content-encoding, content-length, and transfer-encoding headers", async () => {
      const encodedHeaders = new Headers({
        "content-type": "application/json",
        "content-encoding": "gzip",
        "content-length": "42",
        "transfer-encoding": "chunked",
      });
      (global.fetch as jest.Mock)
        .mockResolvedValueOnce({ status: 200, headers: encodedHeaders, arrayBuffer: async () => new ArrayBuffer(0) })
        .mockResolvedValueOnce({ status: 200, headers: encodedHeaders, arrayBuffer: async () => new ArrayBuffer(0) })
        .mockResolvedValueOnce({ status: 200, headers: encodedHeaders, arrayBuffer: async () => new ArrayBuffer(0) });

      const rPost = await postAttachment(new NextRequest("http://localhost/api/jira/attachments/upload", { method: "POST" }), { params: Promise.resolve({ path: ["upload"] }) });
      const rPatch = await patchAttachment(new NextRequest("http://localhost/api/jira/attachments/log-event", { method: "PATCH" }), { params: Promise.resolve({ path: ["log-event"] }) });
      const rDel = await deleteAttachment(new NextRequest("http://localhost/api/jira/attachments/123", { method: "DELETE" }), { params: Promise.resolve({ path: ["123"] }) });

      for (const r of [rPost, rPatch, rDel]) {
        expect(r.headers.get("content-encoding")).toBeNull();
        expect(r.headers.get("content-length")).toBeNull();
        expect(r.headers.get("transfer-encoding")).toBeNull();
      }
    });

    it("POST forwards request body and headers to backend", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 201,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/upload", {
        method: "POST",
        body: JSON.stringify({ file: "test.txt" }),
      });

      const res = await postAttachment(req, {
        params: Promise.resolve({ path: ["upload"] }),
      });

      expect(res.status).toBe(201);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/attachments/upload"),
        expect.objectContaining({ method: "POST" })
      );
    });

    it("POST forwards undefined body when request body is empty", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 201,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/upload", {
        method: "POST",
      });

      const res = await postAttachment(req, {
        params: Promise.resolve({ path: ["upload"] }),
      });

      expect(res.status).toBe(201);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/attachments/upload"),
        expect.objectContaining({ method: "POST", body: undefined })
      );
    });

    it("PATCH forwards request to backend", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/events/123", {
        method: "PATCH",
        body: JSON.stringify({ viewed: true }),
      });

      const res = await patchAttachment(req, {
        params: Promise.resolve({ path: ["events", "123"] }),
      });

      expect(res.status).toBe(200);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/attachments/events/123"),
        expect.objectContaining({ method: "PATCH" })
      );
    });

    it("PATCH forwards undefined body when request body is empty", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/events/123", {
        method: "PATCH",
      });

      const res = await patchAttachment(req, {
        params: Promise.resolve({ path: ["events", "123"] }),
      });

      expect(res.status).toBe(200);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/attachments/events/123"),
        expect.objectContaining({ method: "PATCH", body: undefined })
      );
    });

    it("DELETE forwards request to backend", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        status: 200,
        headers: new Headers(),
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      const req = new NextRequest("http://localhost/api/jira/attachments/123", {
        method: "DELETE",
      });

      const res = await deleteAttachment(req, {
        params: Promise.resolve({ path: ["123"] }),
      });

      expect(res.status).toBe(200);
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/jira/attachments/123"),
        expect.objectContaining({ method: "DELETE" })
      );
    });
  });
});
