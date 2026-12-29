import DOMPurify from "dompurify";

const HTML_ESCAPE_MAP: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const SAFE_URL_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const SAFE_HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_NAMED_COLOR_REGEX = /^[a-zA-Z]{1,32}$/;
const SAFE_FUNCTION_COLOR_REGEX = /^(?:rgba?|hsla?)\(\s*[\d.%\s,/+-]+\)$/;

/** Escape plain text for safe interpolation into HTML text nodes and double-quoted attributes. */
export function escapeHtml(value: string): string {
    if (!value) return "";
    return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

/** Escape HTML tag/attribute delimiters in ADF text without rewriting literal `&` characters. */
export function escapeHtmlTagsAndQuotes(value: string): string {
    if (!value) return "";
    return value.replace(/[<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

/** Escape attribute delimiters in validated URLs without rewriting query-string `&` separators. */
export function escapeUrlAttribute(url: string): string {
    if (!url) return "";
    return url.replace(/["'<>`]/g, (ch) => (ch === "`" ? "&#96;" : HTML_ESCAPE_MAP[ch] || ch));
}

/** Allow only safe external/contact URL schemes and single-slash same-origin paths. */
export function sanitizeHref(rawHref: unknown): string | null {
    if (typeof rawHref !== "string") return null;
    const trimmed = rawHref.trim();
    if (!trimmed || CONTROL_CHAR_REGEX.test(trimmed)) return null;

    // Allow same-origin paths like /api/..., but block protocol-relative //evil.com and /\evil.com.
    if (trimmed.startsWith("/")) {
        return trimmed.startsWith("//") || trimmed.startsWith("/\\") ? null : trimmed;
    }

    const compact = trimmed.replace(/[\s]+/g, "");
    const schemeMatch = compact.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (!schemeMatch) return null;

    return SAFE_URL_SCHEMES.has(schemeMatch[1].toLowerCase()) ? trimmed : null;
}

/** Validate CSS color values before interpolating into an inline style attribute. */
export function sanitizeCssColor(rawColor: unknown): string | null {
    if (typeof rawColor !== "string") return null;
    const trimmed = rawColor.trim();
    if (!trimmed) return null;

    if (
        SAFE_HEX_COLOR_REGEX.test(trimmed) ||
        SAFE_NAMED_COLOR_REGEX.test(trimmed) ||
        SAFE_FUNCTION_COLOR_REGEX.test(trimmed)
    ) {
        return trimmed;
    }

    return null;
}

/** Sanitize untrusted HTML while preserving Jira formatting elements, links, inline images, and colors. */
export function sanitizeRichHtml(html: string): string {
    if (!html) return "";

    const purify = DOMPurify as unknown as {
        sanitize?: (dirty: string, config?: Record<string, unknown>) => string;
    };

    if (typeof window === "undefined" || typeof purify?.sanitize !== "function") {
        return escapeHtml(html);
    }

    return purify.sanitize(html, {
        ADD_ATTR: ["target", "download"],
        FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "form", "base", "meta"],
    });
}

/** Convert HTML to plain text safely using an inert DOMParser document instead of detached innerHTML. */
export function htmlToPlainText(value: string): string {
    if (!value) return "";
    if (typeof window === "undefined" || typeof DOMParser === "undefined") {
        return value.replace(/<[^>]+>/g, " ").trim();
    }

    const doc = new DOMParser().parseFromString(value, "text/html");
    return (doc.body?.textContent || "").trim();
}
