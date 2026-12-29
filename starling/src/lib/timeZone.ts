/** The browser's IANA time zone (e.g. "Asia/Kolkata"), or undefined when unavailable. */
export function requesterTimeZone(): string | undefined {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
        return undefined;
    }
}
