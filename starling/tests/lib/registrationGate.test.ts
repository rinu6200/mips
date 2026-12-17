import { safeReturnPath } from "@/lib/registrationGate";

describe("safeReturnPath", () => {
  it.each([
    ["/tickets", "/tickets"],
    ["/tickets?tab=open#comments", "/tickets?tab=open#comments"],
    ["/knowledge-base/articles/KB-1", "/knowledge-base/articles/KB-1"],
    // Relative paths resolve against the current origin
    ["tickets", "/tickets"],
    [`${window.location.origin}/tickets`, "/tickets"],
  ])("keeps same-origin path %j", (value, expected) => {
    expect(safeReturnPath(value)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "https://evil.com",
    "javascript:alert(1)",
    "//evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "/\r/evil.com",
    "/\\/evil.com",
    "/%5Cevil.com".replace("%5C", "\\"),
    "/complete-registration",
    "/complete-registration?returnUrl=/tickets",
  ])("falls back to the dashboard for %j", (value) => {
    expect(safeReturnPath(value)).toBe("/dashboard");
  });

  it("returns the normalised path, not the raw input", () => {
    expect(safeReturnPath("/tickets/../admin")).toBe("/admin");
  });
});
