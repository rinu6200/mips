/**
 * @jest-environment node
 */
import { initDatadog, setDatadogUser, clearDatadogUser, trackDatadogAction } from "@/lib/datadog";

describe("datadog SSR (typeof window === 'undefined')", () => {
  it("no-ops safely when window is undefined", () => {
    expect(typeof window).toBe("undefined");
    expect(() => initDatadog()).not.toThrow();
    expect(() => setDatadogUser({ id: "1", email: "a@b.com" })).not.toThrow();
    expect(() => clearDatadogUser()).not.toThrow();
    expect(() => trackDatadogAction("test_action", { foo: "bar" })).not.toThrow();
  });
});
