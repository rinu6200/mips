import { buildCiamAuthorizeUrl } from '@/lib/ciam';

describe('buildCiamAuthorizeUrl', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXT_PUBLIC_CIAM_TENANT_NAME: 'starlingext',
      NEXT_PUBLIC_CIAM_TENANT_ID: 'tenant-id',
      NEXT_PUBLIC_CIAM_CLIENT_ID: 'client-id',
      NEXT_PUBLIC_CIAM_POLICY: 'signin',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('adds login_hint when an email is given', () => {
    const url = new URL(buildCiamAuthorizeUrl('/dashboard', ' new+test@acme.com ')!);

    expect(url.searchParams.get('login_hint')).toBe('new+test@acme.com');
    expect(url.searchParams.get('state')).toBe('/dashboard');
  });

  it('omits login_hint when no email is given', () => {
    const url = new URL(buildCiamAuthorizeUrl('/dashboard')!);

    expect(url.searchParams.has('login_hint')).toBe(false);
  });

  it('returns null when CIAM is not configured', () => {
    delete process.env.NEXT_PUBLIC_CIAM_POLICY;

    expect(buildCiamAuthorizeUrl('/dashboard', 'a@acme.com')).toBeNull();
  });
});
