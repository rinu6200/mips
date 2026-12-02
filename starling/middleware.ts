import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { buildSessionCookieHeader } from '@/lib/session-cookies';

console.log('🚀 MIDDLEWARE FILE LOADED');

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  console.log('🔍 MIDDLEWARE TRIGGERED FOR:', pathname);

  // Skip middleware only for truly public/static routes
  const publicPaths = ['/login', '/auth/callback', '/auth/ppa', '/login/callback', '/api/auth', '/_next', '/favicon.ico', '/customerportal', '/debug', '/embed/configurator'];
  if (publicPaths.some(path => pathname.startsWith(path))) {
    console.log('⏭️  SKIPPING - Public path');
    return NextResponse.next();
  }

  // Check for session cookie
  const sessionCookie = request.cookies.get('user_session');

  if (!sessionCookie) {
    console.log('No session cookie found, redirecting to login');
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('returnUrl', pathname);
    console.log('🔗 REDIRECTING TO:', loginUrl.toString());
    return NextResponse.redirect(loginUrl);
  }

  // Verify session with backend
  const cookieHeader = buildSessionCookieHeader(request.cookies);
  try {
    const backendUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';
    const response = await fetch(`${backendUrl}/api/auth/session`, {
      method: 'GET',
      headers: {
        'Cookie': cookieHeader,
      },
      cache: 'no-store',
    });

    if (!response.ok) {
      console.log('Session validation failed, redirecting to login');
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('returnUrl', pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Check feature flag for Knowledge Base routes
    if (pathname.startsWith('/knowledge-base')) {
      let kbEnabled = false;
      try {
        kbEnabled = await isFeatureEnabled('KNOWLEDGE_BASE', cookieHeader);
      } catch (error) {
        console.error('Knowledge Base feature verification failed:', error);
      }

      if (!kbEnabled) {
        return NextResponse.redirect(new URL('/dashboard', request.url));
      }
    }

    // Session is valid, allow request and inject pathname
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-invoke-path', pathname);
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      }
    });
  } catch (error) {
    console.error('Session validation error:', error);
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('returnUrl', pathname);
    return NextResponse.redirect(loginUrl);
  }
}

export const config = {
  matcher: [
    '/((?!login|api|_next/static|_next/image|favicon.ico).*)',
  ],
};
