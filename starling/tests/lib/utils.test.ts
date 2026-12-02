import {
  cn,
  formatUpdatedTime,
  formatDistanceToNow,
  toProperCase,
  calcTicketUpdateDuration,
} from "@/lib/utils";

describe("lib/utils", () => {
  describe("cn", () => {
    test("merges class names and resolves tailwind collisions", () => {
      expect(cn("px-2 py-1", "bg-red-500", { "text-white": true, "opacity-50": false })).toBe(
        "px-2 py-1 bg-red-500 text-white"
      );
      expect(cn("px-2", "px-4")).toBe("px-4");
    });
  });

  describe("formatUpdatedTime", () => {
    test("formats recent timestamp as days, hours, minutes, seconds", () => {
      const now = Date.now();
      expect(formatUpdatedTime(new Date(now - 86400 * 2 * 1000).toISOString())).toBe("Updated 2 days ago");
      expect(formatUpdatedTime(new Date(now - 86400 * 1000).toISOString())).toBe("Updated 1 day ago");
      expect(formatUpdatedTime(new Date(now - 3600 * 3 * 1000).toISOString())).toBe("Updated 3 hours ago");
      expect(formatUpdatedTime(new Date(now - 60 * 5 * 1000).toISOString())).toBe("Updated 5 minutes ago");
      expect(formatUpdatedTime(new Date(now - 10 * 1000).toISOString())).toBe("Updated 10 seconds ago");
      expect(formatUpdatedTime(new Date(now).toISOString())).toBe("Updated just now");
    });
  });

  describe("formatDistanceToNow", () => {
    test("returns just now for differences under 60 seconds", () => {
      const now = Date.now();
      expect(formatDistanceToNow(now - 10000)).toBe("just now");
      expect(formatDistanceToNow(now - 10000, { addSuffix: true })).toBe("just now");
    });

    test("formats minutes, hours, days with or without suffix", () => {
      const now = Date.now();
      expect(formatDistanceToNow(now - 120 * 1000, { addSuffix: true })).toBe("2 minutes ago");
      expect(formatDistanceToNow(now - 60 * 1000, { addSuffix: false })).toBe("1 minute");
      expect(formatDistanceToNow(now - 3600 * 1000, { addSuffix: true })).toBe("1 hour ago");
      expect(formatDistanceToNow(now - 86400 * 3 * 1000, { addSuffix: true })).toBe("3 days ago");
    });
  });

  describe("toProperCase", () => {
    test("capitalizes words separated by space, dot, underscore, or hyphen", () => {
      expect(toProperCase("john.doe")).toBe("John Doe");
      expect(toProperCase("jane_smith-jones foo")).toBe("Jane Smith Jones Foo");
      expect(toProperCase("SINGLE")).toBe("Single");
    });
  });

  describe("calcTicketUpdateDuration", () => {
    test("calculates duration in hours rounded to 1 decimal place", () => {
      const past = new Date(Date.now() - 3.5 * 3600 * 1000).toISOString();
      expect(calcTicketUpdateDuration(past)).toBe(3.5);
    });

    test("returns 0 for invalid date strings", () => {
      expect(calcTicketUpdateDuration("invalid-date")).toBe(0);
    });
  });
});

