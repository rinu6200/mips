export type ReleaseNoteType = "bugfix" | "enhancement";
export type ReleaseNoteVisibility = "customer" | "agent" | "both";

export interface ReleaseNoteEntry {
  id: string;
  date: string; // ISO 8601, e.g. "2026-08-01"
  text: string;
  type: ReleaseNoteType;
  visibility: ReleaseNoteVisibility;
}
