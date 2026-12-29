/** In-memory Entra JWT for Atlas Explorer. Never persist this. */

let configuratorAccessToken: string | null = null;
let configuratorAuthRevision = 0;
const authRevisionListeners = new Set<() => void>();

export const ATLAS_TOKEN_MESSAGE = 'atlasExplorer:token';
export const ATLAS_THEME_MESSAGE = 'atlasExplorer:theme';
export const ATLAS_GET_FORM_CONTEXT_MESSAGE = 'atlasExplorer:get-form-context';

export type EmbedColorTheme = 'light' | 'dark';

export function embedColorTheme(value: unknown): EmbedColorTheme | null {
  return value === 'light' || value === 'dark' ? value : null;
}

/** Applies the host theme without writing the portal's `starling-theme` preference. */
export function applyEmbedColorTheme(theme: EmbedColorTheme): void {
  const root = document.documentElement;
  root.classList.remove('light', 'dark');
  root.classList.add(theme);
}

export type StarlingEvent =
  | 'ready-for-token'
  | 'unauthorized'
  | 'ready'
  | 'dirty'
  | 'config'
  | 'saved'
  | 'save-failed'
  | 'deleted'
  | 'form-context';

export function setConfiguratorAccessToken(token: string | null): void {
  if (configuratorAccessToken === token) return;
  configuratorAccessToken = token;
  if (!token) return;
  configuratorAuthRevision += 1;
  authRevisionListeners.forEach((listener) => listener());
}

export function getConfiguratorAccessToken(): string | null {
  return configuratorAccessToken;
}

/** Bumps when a new embed token replaces the previous one. Failed loads subscribe and retry. */
export function getConfiguratorAuthRevision(): number {
  return configuratorAuthRevision;
}

export function subscribeConfiguratorAuthRevision(listener: () => void): () => void {
  authRevisionListeners.add(listener);
  return () => authRevisionListeners.delete(listener);
}

export function postStarling(type: StarlingEvent, extra?: Record<string, unknown>): void {
  if (typeof window === 'undefined' || window.parent === window) return;
  window.parent.postMessage({ type: `starling:${type}`, ...extra }, '*');
}

/** Same-origin, VS Code webview/desktop, and localhost in development. */
export function isAllowedEmbedParentOrigin(origin: string): boolean {
  if (typeof window !== 'undefined' && origin === window.location.origin) return true;
  if (origin.startsWith('vscode-webview:') || origin.startsWith('vscode-file:')) return true;
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/** Email from the JWT payload. The API still verifies the token. */
export function emailFromEntraAccessToken(token: string): string | null {
  try {
    const segment = token.split('.')[1];
    if (!segment) return null;
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(
      atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
    ) as Record<string, unknown>;
    for (const key of ['email', 'preferred_username', 'upn'] as const) {
      const value = claims[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  } catch {
    /* ignore malformed tokens */
  }
  return null;
}

export function isConfiguratorUnauthorizedError(error: unknown): boolean {
  return error instanceof Error && /\((401|403)\)/.test(error.message);
}
