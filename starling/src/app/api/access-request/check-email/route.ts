import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { checkServerSession } from '@/lib/auth-server';
import { isFeatureEnabled } from '@/lib/featureFlags';
import privateDomains from '@/config/privateEmailDomains.json';
import { buildSessionCookieHeader } from '@/lib/session-cookies';

export async function GET(request: NextRequest) {
  try {
    let email: string | null | undefined = null;

    // 1. Try to retrieve email from server session
    try {
      const session = await checkServerSession();
      if (session?.email) {
        email = session.email;
      }
    } catch {
      // Session retrieval error ignored, fallback to query / headers
    }

    // 2. Fallback to query parameter or custom header if not found in session
    if (!email) {
      email = request.nextUrl.searchParams.get('email') || request.headers.get('x-user-email');
    }

    if (!email || typeof email !== 'string') {
      return NextResponse.json({ isPrivateEmail: false });
    }

    // 3. Clean email and extract domain
    const trimmedEmail = email.trim();
    const parts = trimmedEmail.split('@');
    if (parts.length < 2) {
      return NextResponse.json({ isPrivateEmail: false });
    }

    const domain = parts[parts.length - 1].trim().toLowerCase();

    // 4. Compare against configured domain list (case-insensitive & trimmed).
    // Also blocks subdomains, e.g. mail.gmail.com or mail.zoho.com.
    const normalizedDomains = (privateDomains as string[]).map((d) => d.trim().toLowerCase());
    const isPrivateDomain = normalizedDomains.some(
      (d) => domain === d || domain.endsWith(`.${d}`)
    );

    if (!isPrivateDomain) {
      return NextResponse.json({ isPrivateEmail: false });
    }

    // 5. Allow private email users when ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST is enabled (staging).
    const cookieStore = await cookies();
    const cookieHeader = buildSessionCookieHeader(cookieStore);
    const allowPrivateEmailAccess = await isFeatureEnabled(
      "ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST",
      cookieHeader
    );

    return NextResponse.json({ isPrivateEmail: !allowPrivateEmailAccess });
  } catch (error) {
    console.error('[check-email] Error evaluating email domain:', error);
    return NextResponse.json({ isPrivateEmail: false }, { status: 200 });
  }
}
