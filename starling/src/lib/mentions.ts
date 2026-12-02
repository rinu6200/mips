/**
 * Utilities for parsing and handling @mentions in HTML content.
 *
 * Deliberately avoids DOMParser so this module can be imported on the
 * Next.js server / edge runtime as well as in the browser.
 */

export interface ParsedMention {
    username: string;
    userId: string;
}

/**
 * Parse HTML content and extract all @mentions.
 * Uses a regex instead of DOMParser for universal (client + server) compatibility.
 * Looks for `<span data-mention="…" data-user-id="…">` elements produced by
 * the MentionMark Tiptap extension.
 */
export function parseMentionsFromHTML(html: string): ParsedMention[] {
    const mentions: ParsedMention[] = [];

    // Match every opening span tag that carries both data-mention and data-user-id.
    // Attribute order is not guaranteed, so we match them independently.
    const spanPattern = /<span\s[^>]*data-mention[^>]*>/gi;
    let spanMatch: RegExpExecArray | null;

    while ((spanMatch = spanPattern.exec(html)) !== null) {
        const tag = spanMatch[0];

        const mentionMatch = /data-mention="([^"]+)"/.exec(tag);
        const userIdMatch = /data-user-id="([^"]+)"/.exec(tag);

        if (mentionMatch && userIdMatch) {
            mentions.push({
                username: mentionMatch[1],
                userId: userIdMatch[1],
            });
        }
    }

    return mentions;
}

/**
 * Extract unique mentioned user IDs from HTML content
 */
export function getUniqueUserIds(html: string): string[] {
    const mentions = parseMentionsFromHTML(html);
    return [...new Set(mentions.map(m => m.userId))];
}

/**
 * Convert plain mentions to HTML entities (for display)
 */
export function escapeMentionHTML(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
