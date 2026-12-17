/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { middleware } from '../middleware';
import { isFeatureEnabled } from '@/lib/featureFlags';

jest.mock('@/lib/featureFlags', () => ({ isFeatureEnabled: jest.fn() }));

function pageRequest(path: string, cookie = 'session-jwt') {
  return new NextRequest(`http://localhost:3000${path}`, {
    headers: cookie ? { cookie: `user_session=${cookie}` } : {},
  });
}

function sessionResponse(body: Record<string, unknown>, setCookie?: string) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (setCookie) headers.set('set-cookie', setCookie);
  return new Response(JSON.stringify(body), { status: 200, headers });
}

describe('middleware registration gate', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    (isFeatureEnabled as jest.Mock).mockResolvedValue(true);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('sends a pending user to /complete-registration from any page, keeping where they were going', async () => {
    global.fetch = jest.fn().mockResolvedValue(sessionResponse({ authenticated: true, registrationPending: true }));

    const res = await middleware(pageRequest('/tickets?tab=open'));

    const location = new URL(res.headers.get('location') as string);
    expect(res.status).toBe(307);
    expect(location.pathname).toBe('/complete-registration');
    expect(location.searchParams.get('returnUrl')).toBe('/tickets?tab=open');
  });

  it('lets a pending user open /complete-registration', async () => {
    global.fetch = jest.fn().mockResolvedValue(sessionResponse({ authenticated: true, registrationPending: true }));

    const res = await middleware(pageRequest('/complete-registration'));

    expect(res.headers.get('location')).toBeNull();
  });

  it('sends a registered user away from /complete-registration', async () => {
    global.fetch = jest.fn().mockResolvedValue(sessionResponse({ authenticated: true, registrationPending: false }));

    const res = await middleware(pageRequest('/complete-registration'));

    expect(new URL(res.headers.get('location') as string).pathname).toBe('/dashboard');
  });

  it('lets a registered user through and passes on a re-issued session cookie', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      sessionResponse({ authenticated: true, registrationPending: false }, 'user_session=new-jwt; Path=/; HttpOnly')
    );

    const res = await middleware(pageRequest('/dashboard'));

    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('set-cookie')).toContain('user_session=new-jwt');
  });

  it('still sends users without a session to login', async () => {
    global.fetch = jest.fn();

    const res = await middleware(pageRequest('/complete-registration', ''));

    expect(new URL(res.headers.get('location') as string).pathname).toBe('/login');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('middleware customer-view access', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    global.fetch = jest
      .fn()
      .mockImplementation(() => Promise.resolve(sessionResponse({ authenticated: true, registrationPending: false })));
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('validates the customer identity and does not reuse the admin feature decision', async () => {
    (isFeatureEnabled as jest.Mock).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const adminRequest = new NextRequest('https://portal.example.com/knowledge-base', {
      headers: { Cookie: 'user_session=admin-token' },
    });
    expect((await middleware(adminRequest)).status).toBe(200);

    const customerCookies = 'user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker';
    const customerRequest = new NextRequest('https://portal.example.com/knowledge-base', {
      headers: { Cookie: customerCookies },
    });
    const response = await middleware(customerRequest);

    expect(global.fetch).toHaveBeenLastCalledWith(
      expect.stringContaining('/api/auth/session'),
      expect.objectContaining({ headers: { Cookie: customerCookies }, cache: 'no-store' })
    );
    expect(isFeatureEnabled).toHaveBeenLastCalledWith('KNOWLEDGE_BASE', customerCookies);
    expect(response.headers.get('location')).toBe('https://portal.example.com/dashboard');
  });

  it('still requires the original login cookie', async () => {
    const request = new NextRequest('https://portal.example.com/tickets', {
      headers: { Cookie: 'impersonation_session=customer-token; impersonate=customer-marker' },
    });

    const response = await middleware(request);

    expect(response.headers.get('location')).toBe('https://portal.example.com/login?returnUrl=%2Ftickets');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
