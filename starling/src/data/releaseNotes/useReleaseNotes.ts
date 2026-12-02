"use client";

import { useQuery } from "@tanstack/react-query";
import { ReleaseNoteEntry } from "@/types/releaseNotes";

async function fetchReleaseNotes(): Promise<ReleaseNoteEntry[]> {
  const res = await fetch("/api/release-notes");
  if (!res.ok) {
    throw new Error("Failed to load release notes");
  }
  return res.json();
}

// Visibility filtering and the top-10 cap happen server-side in
// /api/release-notes (session.accountType via the shared accountRole helpers).
export function useReleaseNotes(enabled: boolean = false) {
  return useQuery<ReleaseNoteEntry[], Error>({
    queryKey: ["releaseNotes"],
    queryFn: fetchReleaseNotes,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 0,
    enabled,
  });
}
