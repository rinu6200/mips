// Invited users who skipped the invitation form (e.g. set a password via "Forgot password")
// are signed in with a restricted session until they complete registration here.
// The backend refuses their API calls with 403 + REGISTRATION_INCOMPLETE_CODE.

export const COMPLETE_REGISTRATION_PATH = "/complete-registration";

export const REGISTRATION_INCOMPLETE_CODE = "REGISTRATION_INCOMPLETE";

/** Full page navigation (kept separate so tests can observe it; jsdom's window.location cannot be mocked). */
export function navigateTo(href: string): void {
  window.location.href = href;
}

const DEFAULT_RETURN_PATH = "/dashboard";

/**
 * Same-origin path to continue to after registration; anything else falls back to the dashboard.
 * Resolved against the current origin with the URL parser (as the browser would) instead of string
 * checks, because browsers strip tabs/newlines and treat "\" as "/": "/\evil.com" means //evil.com.
 */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || typeof window === "undefined") return DEFAULT_RETURN_PATH;

  let url: URL;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    return DEFAULT_RETURN_PATH;
  }
  if (url.origin !== window.location.origin || url.pathname.startsWith(COMPLETE_REGISTRATION_PATH)) {
    return DEFAULT_RETURN_PATH;
  }
  // The normalised path, not the raw input, so the browser cannot reinterpret it
  return url.pathname + url.search + url.hash;
}
