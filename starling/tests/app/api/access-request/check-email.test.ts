/**
 * @jest-environment node
 */

import { GET } from '@/app/api/access-request/check-email/route';
import { checkServerSession } from '@/lib/auth-server';
import { cookies } from 'next/headers';
import { isFeatureEnabled } from '@/lib/featureFlags';

jest.mock('@/lib/auth-server', () => ({
  checkServerSession: jest.fn(),
}));

jest.mock('next/headers', () => ({
  cookies: jest.fn().mockResolvedValue({
    get: jest.fn().mockReturnValue(undefined),
  }),
}));

jest.mock('@/lib/featureFlags', () => ({
  isFeatureEnabled: jest.fn().mockResolvedValue(false),
}));

function createMockRequest(urlStr: string, headersObj: Record<string, string> = {}) {
  const url = new URL(urlStr);
  return {
    nextUrl: url,
    headers: {
      get: (key: string) => headersObj[key.toLowerCase()] || headersObj[key] || null,
    },
  } as any;
}

describe('GET /api/access-request/check-email', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns isPrivateEmail: true for gmail.com email in session', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'user@gmail.com' });

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: true });
  });

  test('returns isPrivateEmail: true for case-insensitive and padded email (OUTLOOK.COM)', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue(null);

    const req = createMockRequest('http://localhost/api/access-request/check-email?email=%20TESTUSER@OUTLOOK.COM%20');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: true });
  });

  test('returns isPrivateEmail: false for official work email address (mips.com)', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'employee@mips.com' });

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: false });
  });

  test('returns isPrivateEmail: false when no email is provided', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue(null);

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: false });
  });

  test('returns isPrivateEmail: true for subdomain of gmail.com (mail.gmail.com)', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'user@mail.gmail.com' });

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: true });
  });

  test('returns isPrivateEmail: true for subdomain of zoho.com (mail.zoho.com)', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue(null);

    const req = createMockRequest('http://localhost/api/access-request/check-email?email=user@mail.zoho.com');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: true });
  });

  test('returns isPrivateEmail: false for a work domain that contains a private domain name as a substring', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'user@notgmail.com' });

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: false });
  });

  test('returns isPrivateEmail: false when email string has no @ symbol', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'invalid-email-no-domain' });

    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    const data = await res.json();

    expect(data).toEqual({ isPrivateEmail: false });
  });

  test('handles top-level exception and returns status 200 with isPrivateEmail: false', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'user@gmail.com' });
    const { cookies } = require('next/headers');
    (cookies as jest.Mock).mockRejectedValueOnce(new Error('Fatal cookie error'));

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const req = createMockRequest('http://localhost/api/access-request/check-email');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ isPrivateEmail: false });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  test('uses customer-view cookies for the private-email feature check', async () => {
    (checkServerSession as jest.Mock).mockResolvedValue({ email: 'customer@gmail.com' });
    const values: Record<string, string> = {
      user_session: 'admin-token',
      impersonation_session: 'customer-token',
      impersonate: 'customer-marker',
    };
    (cookies as jest.Mock).mockResolvedValueOnce({
      get: (name: string) => values[name] ? { value: values[name] } : undefined,
    });

    const response = await GET(createMockRequest('http://localhost/api/access-request/check-email'));

    expect(await response.json()).toEqual({ isPrivateEmail: true });
    expect(isFeatureEnabled).toHaveBeenCalledWith(
      'ALLOW_PRIVATE_EMAIL_ACCESS_REQUEST',
      'user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker'
    );
  });
});
