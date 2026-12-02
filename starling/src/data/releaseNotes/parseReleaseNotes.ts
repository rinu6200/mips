import { ReleaseNoteEntry, ReleaseNoteType, ReleaseNoteVisibility } from "@/types/releaseNotes";

// Matches an entry heading attempt: "## <date> | <type> | <visibility>".
// Deliberately loose on each field's content so malformed values (bad date
// format, unknown type/visibility) are still recognized as a heading and can
// be validated + warned about individually, rather than silently swallowed
// into the previous entry's text.
const HEADING_PATTERN = /^##\s+(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES: ReleaseNoteType[] = ["bugfix", "enhancement"];
const VALID_VISIBILITIES: ReleaseNoteVisibility[] = ["customer", "agent", "both"];

interface PendingEntry {
  date: string;
  type: string;
  visibility: string;
  textLines: string[];
}

export function parseReleaseNotesMarkdown(raw: string): ReleaseNoteEntry[] {
  // Strip HTML comments first — the instructions block at the top of
  // RELEASE_NOTES.md contains a commented-out sample entry that also
  // matches HEADING_PATTERN, and must not be parsed as a real entry.
  const withoutComments = raw.replace(/<!--[\s\S]*?-->/g, "");
  const lines = withoutComments.split("\n");

  const entries: ReleaseNoteEntry[] = [];
  let current: PendingEntry | null = null;

  const flush = () => {
    if (!current) return;
    const { date, type, visibility, textLines } = current;
    current = null;

    const text = textLines.join("\n").trim();

    if (!DATE_PATTERN.test(date)) {
      console.warn(`[release-notes] Skipping entry with invalid date "${date}"`);
      return;
    }
    if (!VALID_TYPES.includes(type as ReleaseNoteType)) {
      console.warn(`[release-notes] Skipping entry with invalid type "${type}" (${date})`);
      return;
    }
    if (!VALID_VISIBILITIES.includes(visibility as ReleaseNoteVisibility)) {
      console.warn(`[release-notes] Skipping entry with invalid visibility "${visibility}" (${date})`);
      return;
    }
    if (!text) {
      console.warn(`[release-notes] Skipping entry with empty text (${date})`);
      return;
    }

    entries.push({
      id: `${date}-${entries.length}`,
      date,
      type: type as ReleaseNoteType,
      visibility: visibility as ReleaseNoteVisibility,
      text,
    });
  };

  for (const line of lines) {
    const match = line.match(HEADING_PATTERN);
    if (match) {
      flush();
      const [, date, type, visibility] = match;
      current = { date, type: type.toLowerCase(), visibility: visibility.toLowerCase(), textLines: [] };
    } else if (current) {
      current.textLines.push(line);
    }
  }
  flush();

  return entries;
}
