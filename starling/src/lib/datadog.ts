import { LOGIN_SESSION_GUARD_KEY } from '@/config/constants';
import { datadogRum } from '@datadog/browser-rum';

let hasInitializedDatadog = false;

const parseSampleRate = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);

  if (Number.isNaN(parsed) || parsed < 0 || parsed > 100) {
    return fallback;
  }

  return parsed;
};

const getAllowedTracingUrls = () => {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  const tracingUrls = process.env.NEXT_PUBLIC_DATADOG_ALLOWED_TRACING_URLS;

  return [apiUrl, tracingUrls]
    .flatMap((value) => (value ? value.split(',') : []))
    .map((value) => value.trim())
    .filter(Boolean);
};

export const initDatadog = () => {
  if (typeof window === 'undefined') return; // Only run in browser

  if (hasInitializedDatadog) {
    return;
  }

  const appId = process.env.NEXT_PUBLIC_DATADOG_APPLICATION_ID;
  const clientToken = process.env.NEXT_PUBLIC_DATADOG_CLIENT_TOKEN;


  if (!appId || !clientToken) {
    console.warn('Datadog environment variables missing. Skipping RUM initialization.');
    return;
  }

  const allowedTracingUrls = getAllowedTracingUrls();
  const sessionReplaySampleRate = parseSampleRate(
    process.env.NEXT_PUBLIC_DATADOG_SESSION_REPLAY_SAMPLE_RATE,
    0
  );
  const enableSessionReplay =
    process.env.NEXT_PUBLIC_DATADOG_ENABLE_SESSION_REPLAY === 'true' &&
    sessionReplaySampleRate > 0;

  datadogRum.init({
    applicationId: appId,
    clientToken,
    site: 'datadoghq.com',
    service: process.env.NEXT_PUBLIC_DATADOG_SERVICE || 'starling-frontend',
    env: process.env.NEXT_PUBLIC_ENV || 'staging',
    version: '1.0.0',
    sessionSampleRate: 100,
    sessionReplaySampleRate,
    trackUserInteractions: true,
    trackResources: true,
    trackLongTasks: true,
    trackViewsManually: false,
    defaultPrivacyLevel: 'mask-user-input',
    allowedTracingUrls: allowedTracingUrls.length > 0 ? allowedTracingUrls : undefined,
  });

  hasInitializedDatadog = true;

  if (enableSessionReplay) {
    datadogRum.startSessionReplayRecording();
  }
};

type DatadogUser = {
  id?: string;
  name?: string;
  email?: string;
};

type DatadogActionContext = Record<string, string | number | boolean | null | undefined>;

export const setDatadogUser = (user: DatadogUser) => {
  if (!hasInitializedDatadog) {
    return;
  }

  datadogRum.setUser({
    id: user.id || user.email || user.name || 'anonymous',
    name: user.name,
    email: user.email,
  });
};

export const clearDatadogUser = () => {
  // NOTE: do NOT reset the login guard here. DatadogUserSync calls this on every
  // render with no resolved user, including transient empty states *during* the
  // login flow — clearing the guard there lets the login action fire twice.
  // The guard is reset explicitly on the /login page (resetLoginTracking).
  if (!hasInitializedDatadog) {
    return;
  }

  datadogRum.clearUser();
};

export const trackDatadogAction = (name: string, context?: DatadogActionContext) => {
  if (!hasInitializedDatadog) {
    return;
  }

  datadogRum.addAction(name, context);
};


/**
 * Resets the once-per-login guard so the next authenticated landing emits a
 * fresh `login_user_authenticated` action. Call this when a new login attempt
 * begins (the /login page mount) — that covers both the first login and any
 * re-login after logout in the same tab, without depending on transient
 * "no user" renders during the auth flow.
 */
export const resetLoginTracking = () => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(LOGIN_SESSION_GUARD_KEY);
  } catch {
    /* sessionStorage blocked — ignore */
  }
};

/**
 * Fires the `login_user_authenticated` RUM action once per browser session for a
 * given user. This is the signal the "STARLING-FRONTEND TICKETS" dashboard's
 * "Monthly Login Hits" / "Monthly Unique Login Users" widgets query
 * (`@action.name:login_user_authenticated`). It reuses the app-wide RUM init so
 * the action is tagged with the same application id the dashboard reads, and a
 * sessionStorage guard keeps it to one action per login session so refreshes and
 * in-app navigation do not re-count the same login.
 */
export const trackLoginOncePerSession = (user: DatadogUser) => {
  if (typeof window === 'undefined') return;

  const id = (user.id || user.email || user.name || '').toString().trim().toLowerCase();
  if (!id) return;

  initDatadog(); // idempotent — make sure RUM is up before we emit the action
  if (!hasInitializedDatadog) return; // env not configured; retry on a later session

  // Guard on *presence*, not on the id value. The caller can resolve the same
  // login through two different identity sources (MSAL `oid` vs. session
  // email/accountId), which produce different ids — guarding on the id would let
  // the second one through and double-count the login. One action per session is
  // enough; clearDatadogUser() resets this on logout so a re-login re-counts.
  try {
    if (window.sessionStorage.getItem(LOGIN_SESSION_GUARD_KEY) !== null) return;
    // Claim the guard *before* emitting so a near-simultaneous second call
    // (StrictMode re-mount / rapid re-render) sees it and bails out.
    window.sessionStorage.setItem(LOGIN_SESSION_GUARD_KEY, id);
  } catch {
    /* sessionStorage blocked (private mode) — fall through and just track once */
  }

  setDatadogUser(user);
  datadogRum.addAction('login_user_authenticated', {
    login_user_id: id,
    login_month: new Date().toISOString().slice(0, 7),
  });
};


export const trackDatadogError = (
  error: unknown,
  context?: DatadogActionContext
) => {
  if (!hasInitializedDatadog) {
    return;
  }

  const message = error instanceof Error ? error.message : String(error);

  datadogRum.addError(new Error(message), context);
};
