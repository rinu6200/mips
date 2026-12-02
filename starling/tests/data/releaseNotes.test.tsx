jest.unmock("@/data/releaseNotes/useReleaseNotes");
import { parseReleaseNotesMarkdown } from "@/data/releaseNotes/parseReleaseNotes";
import { useReleaseNotes } from "@/data/releaseNotes/useReleaseNotes";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

describe("releaseNotes (parser and hook)", () => {
  describe("parseReleaseNotesMarkdown", () => {
    it("parses valid release notes markdown with comments stripped", () => {
      const markdown = `
<!-- This is an instruction comment that should be ignored -->
<!-- ## 2026-01-01 | bugfix | both
Sample commented entry
-->

## 2026-02-15 | bugfix | customer
Fixed ticket loading bug.

## 2026-02-20 | enhancement | both
Added real-time chat updates.
      `;

      const entries = parseReleaseNotesMarkdown(markdown);
      expect(entries).toHaveLength(2);
      expect(entries[0].date).toBe("2026-02-15");
      expect(entries[0].type).toBe("bugfix");
      expect(entries[0].visibility).toBe("customer");
      expect(entries[0].text).toBe("Fixed ticket loading bug.");

      expect(entries[1].date).toBe("2026-02-20");
      expect(entries[1].type).toBe("enhancement");
      expect(entries[1].visibility).toBe("both");
    });

    it("skips invalid dates, invalid types, invalid visibilities, or empty text with warnings", () => {
      const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

      const invalidMarkdown = `
## bad-date | bugfix | both
Text here

## 2026-01-01 | unknown-type | both
Text here

## 2026-01-02 | bugfix | unknown-vis
Text here

## 2026-01-03 | bugfix | both

      `;

      const entries = parseReleaseNotesMarkdown(invalidMarkdown);
      expect(entries).toHaveLength(0);
      expect(warnSpy).toHaveBeenCalledTimes(4);
      warnSpy.mockRestore();
    });
  });

  describe("useReleaseNotes", () => {
    it("does not fetch when enabled is omitted", () => {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const fetchSpy = jest.spyOn(global, "fetch");
      const { result } = renderHook(() => useReleaseNotes(), { wrapper });

      expect(result.current.fetchStatus).toBe("idle");
      expect(fetchSpy).not.toHaveBeenCalled();
      fetchSpy.mockRestore();
    });

    it("fetches release notes from /api/release-notes", async () => {
      const mockNotes = [
        { id: "1", date: "2026-01-01", type: "bugfix", visibility: "both", text: "Fix" },
      ];

      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => mockNotes,
      });

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useReleaseNotes(true), { wrapper });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(result.current.data).toEqual(mockNotes);
    });

    it("handles fetch failure", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      );

      const { result } = renderHook(() => useReleaseNotes(true), { wrapper });

      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.error?.message).toBe("Failed to load release notes");
    });
  });
});
