import {
  PublicClientApplication,
  type AccountInfo,
  type IPublicClientApplication,
} from '@azure/msal-browser';
import { ciamMsalConfig, ipdbApiRequest } from '@/authConfig';
import { purgeCiamMsalCache } from '@/lib/ciam';

let instancePromise: Promise<PublicClientApplication> | null = null;
let instance: PublicClientApplication | null = null;
let pendingAuthorize: Promise<string> | null = null;

/** Silent acquisition failed; the user must authorize PPA from a click. */
export class IpdbAuthorizationRequiredError extends Error {
  readonly errorCode?: string;

  constructor(errorCode?: string) {
    super('Connect your account to load PPA analytics.');
    this.name = 'IpdbAuthorizationRequiredError';
    this.errorCode = errorCode;
  }
}

/** Separate from the app-wide `MsalProvider` (internal tenant, no PPA scope). */
export function getIpdbMsalInstance(): Promise<PublicClientApplication> {
  if (!instancePromise) {
    const pca = new PublicClientApplication(ciamMsalConfig);
    instancePromise = pca.initialize().then(() => {
      instance = pca;
      return pca;
    });
  }
  return instancePromise;
}

export async function logoutIpdbMsal(): Promise<void> {
  try {
    if (instancePromise) {
      const pca = await getIpdbMsalInstance();
      pca.setActiveAccount(null);
      await pca.clearCache();
    }
  } catch {
    // Portal logout should continue even if PPA cache clear fails.
  }
  instance = null;
  instancePromise = null;
  pendingAuthorize = null;
  if (typeof window !== 'undefined') {
    purgeCiamMsalCache(window.localStorage);
    purgeCiamMsalCache(window.sessionStorage);
  }
}

export function hasCachedIpdbAccount(): boolean {
  return Boolean(instance?.getAllAccounts().length);
}

function findAccount(
  pca: IPublicClientApplication,
  loginHint?: string
): AccountInfo | undefined {
  const active = pca.getActiveAccount();
  if (active) return active;
  const accounts = pca.getAllAccounts();
  if (!loginHint) return accounts[0];
  const hint = loginHint.toLowerCase();
  return accounts.find((account) => account.username?.toLowerCase() === hint) ?? accounts[0];
}

export async function acquireIpdbAccessToken(loginHint?: string): Promise<string> {
  if (pendingAuthorize) {
    try {
      return await pendingAuthorize;
    } catch {
      throw new IpdbAuthorizationRequiredError('interactive_failed');
    }
  }

  const pca = await getIpdbMsalInstance();
  const account = findAccount(pca, loginHint);
  if (!account) throw new IpdbAuthorizationRequiredError('no_cached_account');

  try {
    const result = await pca.acquireTokenSilent({ ...ipdbApiRequest, account });
    if (result.account) pca.setActiveAccount(result.account);
    return result.accessToken;
  } catch (error) {
    throw new IpdbAuthorizationRequiredError(errorCodeOf(error));
  }
}

/** Call from a click handler so the browser treats the popup as user-initiated. */
export function authorizeIpdbAccess(loginHint?: string): Promise<string> {
  if (pendingAuthorize) return pendingAuthorize;

  const popup = (pca: PublicClientApplication) =>
    pca
      .acquireTokenPopup({ ...ipdbApiRequest, loginHint })
      .then((result) => {
        if (result.account) pca.setActiveAccount(result.account);
        return result.accessToken;
      })
      .catch((error: unknown) => {
        throw toAuthorizationError(error);
      });

  pendingAuthorize = (instance ? popup(instance) : getIpdbMsalInstance().then(popup)).finally(
    () => {
      pendingAuthorize = null;
    }
  );
  return pendingAuthorize;
}

function errorCodeOf(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('errorCode' in error)) return undefined;
  const code = (error as { errorCode: unknown }).errorCode;
  return code ? String(code) : undefined;
}

function toAuthorizationError(error: unknown): Error {
  const code = errorCodeOf(error);
  if (code === 'user_cancelled') return new Error('PPA authorization was cancelled.');
  if (code === 'popup_window_error') {
    return new Error('Allow popups for this site to authorize PPA analytics.');
  }
  const detail = error instanceof Error ? error.message : '';
  return new Error(`PPA authorization failed${code ? ` [${code}]` : ''}. ${detail}`.trim());
}
