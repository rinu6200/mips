import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { checkServerSession } from "@/lib/auth-server";
import { isInternalAccount } from "@/lib/accountRole";
import { parseReleaseNotesMarkdown } from "@/data/releaseNotes/parseReleaseNotes";

const MAX_ENTRIES = 10;

export async function GET() {
  try {
    let accountType: string | null = null;
    let sessionEmail: string | null = null;
    let sessionGroups: string[] = [];
    try {
      const session = await checkServerSession();
      accountType = session?.accountType ?? null;
      sessionEmail = session?.email ?? null;
      sessionGroups = session?.groups ?? [];
    } catch {
      // Unresolved session degrades to the more restrictive customer-only view below.
    }
    const isAgent = isInternalAccount(accountType, sessionEmail, sessionGroups);

    const raw = await readFile(path.join(process.cwd(), "RELEASE_NOTES.md"), "utf-8");
    const entries = parseReleaseNotesMarkdown(raw);

    const visible = entries.filter(
      (entry) =>
        entry.visibility === "both" ||
        (isAgent ? entry.visibility === "agent" : entry.visibility === "customer")
    );

    const sorted = visible
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, MAX_ENTRIES);

    return NextResponse.json(sorted);
  } catch (error) {
    console.error("[release-notes] Failed to load release notes:", error);
    return NextResponse.json([], { status: 200 });
  }
}
