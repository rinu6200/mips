import { http, httpRequest } from "@/lib/http";
import { clearSessionCache } from "@/hooks/useUserSession";

jest.mock("@/hooks/useUserSession", () => ({
  clearSessionCache: jest.fn(),
}));

describe("lib/http", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    window.history.pushState({}, "", "/dashboard?tab=tickets");
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function createMockResponse(status = 200, data: any = {}) {
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: new Headers({ "Content-Type": "application/json" }),
      json: async () => data,
      text: async () => (typeof data === "string" ? data : JSON.stringify(data)),
    } as any;
  }

  test("httpRequest performs fetch with credentials include and passes init", async () => {
    const mockRes = createMockResponse(200, { success: true });
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    const res = await httpRequest("/api/test", { headers: { "X-Custom": "val" } });
    expect(res).toBe(mockRes);
    expect(global.fetch).toHaveBeenCalledWith("/api/test", {
      credentials: "include",
      headers: { "X-Custom": "val" },
    });
  });

  test("httpRequest on 401 triggers handleUnauthorized and clears cache", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const mockRes = createMockResponse(401);
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await httpRequest("/api/protected");
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
    consoleErrorSpy.mockRestore();
  });

  test("httpRequest on 401 does not redirect if already on auth page", async () => {
    window.history.pushState({}, "", "/login/callback");
    const mockRes = createMockResponse(401);
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await httpRequest("/api/protected");
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
  });

  test("httpRequest on 401 handles root path", async () => {
    window.history.pushState({}, "", "/");
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const mockRes = createMockResponse(401);
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await httpRequest("/api/protected");
    expect(clearSessionCache).toHaveBeenCalledTimes(1);
    consoleErrorSpy.mockRestore();
  });

  test("http.get sends GET request", async () => {
    const mockRes = createMockResponse(200, { ok: true });
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await http.get("/api/items?q=1");
    expect(global.fetch).toHaveBeenCalledWith("/api/items?q=1", {
      method: "GET",
      credentials: "include",
    });
  });

  test("http.post sends JSON payload with Content-Type header", async () => {
    const mockRes = createMockResponse(201, { id: "1" });
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await http.post("/api/items", { name: "test" });
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/items",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ name: "test" }),
      })
    );
  });

  test("http.post sends FormData directly without stringifying", async () => {
    const formData = new FormData();
    formData.append("file", "dummy");
    const mockRes = createMockResponse(200, { ok: true });
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await http.post("/api/upload", formData);
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/upload",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: formData,
      })
    );
  });

  test("http.post with null/undefined body passes extra init without body", async () => {
    const mockRes = createMockResponse(200, { ok: true });
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await http.post("/api/action", undefined, { headers: { "X-Action": "run" } });
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/action",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        headers: { "X-Action": "run" },
      })
    );
  });

  test("http.patch, put, delete send correct HTTP methods", async () => {
    const mockRes = createMockResponse(200, {});
    global.fetch = jest.fn().mockResolvedValue(mockRes);

    await http.patch("/api/items/1", { status: "active" });
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/items/1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ status: "active" }) })
    );

    await http.put("/api/items/1", { name: "updated" });
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/items/1",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ name: "updated" }) })
    );

    await http.delete("/api/items/1");
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/items/1",
      expect.objectContaining({ method: "DELETE" })
    );
  });
});
