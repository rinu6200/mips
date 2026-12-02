import { renderHook, waitFor } from "@testing-library/react";
import { useFeatureFlag } from "@/hooks/useFeatureFlag";

describe("useFeatureFlag", () => {
  let originalFetch: any;

  beforeEach(() => {
    sessionStorage.clear();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("reads cached enabled flag from sessionStorage synchronously", () => {
    sessionStorage.setItem("flag_my_feature", "true");
    global.fetch = jest.fn().mockImplementation(() => new Promise(() => {})); // never resolves immediately

    const { result } = renderHook(() => useFeatureFlag("my_feature"));
    expect(result.current.enabled).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("fetches flag status from backend when uncached and updates to enabled", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        result: { status: 1 },
      }),
    });

    const { result } = renderHook(() => useFeatureFlag("new_ui"));

    expect(result.current.loading).toBe(true);
    expect(result.current.enabled).toBe(false);

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.enabled).toBe(true);
    expect(sessionStorage.getItem("flag_new_ui")).toBe("true");
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/feature-flags/new_ui/"),
      expect.objectContaining({ credentials: "include" })
    );
  });

  it("sets enabled to false when status is not 1", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        result: { status: 0 },
      }),
    });

    const { result } = renderHook(() => useFeatureFlag("beta_table"));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.enabled).toBe(false);
    expect(sessionStorage.getItem("flag_beta_table")).toBe("false");
  });

  it("handles fetch network failure by defaulting to enabled: false", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("API offline"));

    const { result } = renderHook(() => useFeatureFlag("experimental"));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.enabled).toBe(false);
  });

  it("uses the development environment when NEXT_PUBLIC_ENV is empty", async () => {
    const originalEnv = process.env.NEXT_PUBLIC_ENV;
    process.env.NEXT_PUBLIC_ENV = "";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: { status: 0 } }),
    });

    try {
      const { result } = renderHook(() => useFeatureFlag("development_flag"));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(global.fetch).toHaveBeenCalledWith(
        "/api/feature-flags/development_flag/development",
        expect.any(Object)
      );
    } finally {
      if (originalEnv === undefined) {
        delete process.env.NEXT_PUBLIC_ENV;
      } else {
        process.env.NEXT_PUBLIC_ENV = originalEnv;
      }
    }
  });
});

