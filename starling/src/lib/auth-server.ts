import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { isFeatureEnabled } from './featureFlags';
import { buildSessionCookieHeader } from './session-cookies';

export interface ServerSession {
  authenticated: boolean;
  email: string;
  groups: string[];
  displayName?: string;
  accountType?: string;
  accountId?: string;
  canViewTrainingVideos?: boolean;
  canAccessTropos?: boolean;
  isImpersonating?: boolean;
  impersonatedUserId?: string | null;
}

/**
 * Server-side authentication check
 * Call this in Server Components to verify user is authenticated
 * Automatically redirects to /login if not authenticated
 */
export async function getServerSession(intendedPath?: string): Promise<ServerSession> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('user_session');

  if (!sessionCookie) {
    console.log('No session cookie found - redirecting to login');
    // Redirect with returnUrl query parameter
    if (intendedPath) {
      redirect(`/login?returnUrl=${encodeURIComponent(intendedPath)}`);
    }
    redirect('/login');
  }

  // Verify session with backend
  const backendUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.dev.starling.mips.com';

  try {
    const response = await fetch(`${backendUrl}/api/auth/session`, {
      method: 'GET',
      headers: {
        'Cookie': buildSessionCookieHeader(cookieStore),
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      console.log(`Session validation failed: ${response.status} - redirecting to login`);
      if (intendedPath) {
        redirect(`/login?returnUrl=${encodeURIComponent(intendedPath)}`);
      }
      redirect('/login');
    }

    const sessionData: ServerSession = await response.json();
    console.log(`Session validated for user: ${sessionData.email}`);
    return sessionData;

  } catch (error) {
    console.error('Session verification error:', error);
    if (intendedPath) {
      redirect(`/login?returnUrl=${encodeURIComponent(intendedPath)}`);
    }
    redirect('/login');
  }
}

export async function requireFeatureFlag(feature: string, redirectTo: string = '/dashboard'): Promise<void> {
  const cookieStore = await cookies();
  const cookieHeader = buildSessionCookieHeader(cookieStore);
  const enabled = await isFeatureEnabled(feature, cookieHeader);
  if (!enabled) {
    redirect(redirectTo);
  }
}

/**
 * Optional: Check session without redirect
 * Useful if you want to handle unauthenticated state differently
 */
export async function checkServerSession(): Promise<ServerSession | null> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get('user_session');

  if (!sessionCookie) {
    return null;
  }

  const backendUrl = process.env.NEXT_PUBLIC_API_URL || 'https://api.dev.starling.mips.com';

  try {
    const response = await fetch(`${backendUrl}/api/auth/session`, {
      method: 'GET',
      headers: {
        'Cookie': buildSessionCookieHeader(cookieStore),
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Session check error:', error);
    return null;
  }
}