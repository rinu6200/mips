import { getServerSession, requireFeatureFlag, checkServerSession } from '@/lib/auth-server';
import { isFeatureEnabled } from '@/lib/featureFlags';

const mockRedirect = jest.fn();
jest.mock('next/navigation', () => ({
    redirect: (url: string) => {
        mockRedirect(url);
        throw new Error(`REDIRECT_TO_${url}`);
    },
}));

const mockCookieGet = jest.fn();
jest.mock('next/headers', () => ({
    cookies: jest.fn(async () => ({
        get: mockCookieGet,
    })),
}));

jest.mock('@/lib/featureFlags', () => ({
    isFeatureEnabled: jest.fn(),
}));

describe('auth-server utility functions', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        jest.clearAllMocks();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    describe('getServerSession', () => {
        it('redirects to /login when no session cookie is present', async () => {
            mockCookieGet.mockReturnValue(undefined);

            await expect(getServerSession()).rejects.toThrow('REDIRECT_TO_/login');
            expect(mockRedirect).toHaveBeenCalledWith('/login');
        });

        it('redirects to /login with encoded returnUrl when intendedPath is provided', async () => {
            mockCookieGet.mockReturnValue(undefined);

            await expect(getServerSession('/settings?tab=profile')).rejects.toThrow(
                'REDIRECT_TO_/login?returnUrl=%2Fsettings%3Ftab%3Dprofile'
            );
            expect(mockRedirect).toHaveBeenCalledWith('/login?returnUrl=%2Fsettings%3Ftab%3Dprofile');
        });

        it('redirects to /login when backend session validation returns non-200', async () => {
            mockCookieGet.mockReturnValue({ value: 'invalid_cookie' });
            global.fetch = jest.fn().mockResolvedValue({
                ok: false,
                status: 401,
            });

            await expect(getServerSession('/dashboard')).rejects.toThrow(
                'REDIRECT_TO_/login?returnUrl=%2Fdashboard'
            );
            expect(mockRedirect).toHaveBeenCalledWith('/login?returnUrl=%2Fdashboard');
        });

        it('redirects to /login without intendedPath when backend validation fails', async () => {
            mockCookieGet.mockReturnValue({ value: 'invalid_cookie' });
            global.fetch = jest.fn().mockResolvedValue({
                ok: false,
                status: 401,
            });

            await expect(getServerSession()).rejects.toThrow('REDIRECT_TO_/login');
            expect(mockRedirect).toHaveBeenCalledWith('/login');
        });

        it('redirects to /login when fetch throws a network error', async () => {
            mockCookieGet.mockReturnValue({ value: 'some_cookie' });
            global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

            await expect(getServerSession()).rejects.toThrow('REDIRECT_TO_/login');
            expect(mockRedirect).toHaveBeenCalledWith('/login');
        });

        it('returns session data successfully when valid', async () => {
            mockCookieGet.mockImplementation((name: string) =>
                name === 'user_session' ? { value: 'valid_cookie' } : undefined
            );
            const mockSession = {
                authenticated: true,
                email: 'user@example.com',
                groups: ['mips-users'],
                displayName: 'Test User',
            };
            global.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => mockSession,
            });

            const session = await getServerSession();
            expect(session).toEqual(mockSession);
            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('/api/auth/session'),
                expect.objectContaining({ headers: { Cookie: 'user_session=valid_cookie' } })
            );
        });
    });

    describe('requireFeatureFlag', () => {
        it('redirects to custom URL when feature flag is disabled', async () => {
            mockCookieGet.mockImplementation((name: string) =>
                name === 'user_session' ? { value: 'my_cookie' } : undefined
            );
            (isFeatureEnabled as jest.Mock).mockResolvedValue(false);

            await expect(requireFeatureFlag('my_feature', '/not-allowed')).rejects.toThrow(
                'REDIRECT_TO_/not-allowed'
            );
            expect(mockRedirect).toHaveBeenCalledWith('/not-allowed');
            expect(isFeatureEnabled).toHaveBeenCalledWith('my_feature', 'user_session=my_cookie');
        });

        it.each([getServerSession, checkServerSession])(
            '%p forwards customer-view cookies and returns the customer session',
            async (getSession) => {
                const values: Record<string, string> = {
                    user_session: 'admin-token',
                    impersonation_session: 'customer-token',
                    impersonate: 'customer-marker',
                    unrelated: 'do-not-forward',
                };
                mockCookieGet.mockImplementation((name: string) =>
                    values[name] ? { value: values[name] } : undefined
                );
                const customer = {
                    authenticated: true, email: 'customer@example.com',
                    groups: ['customer-group'], isImpersonating: true,
                };
                global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => customer });

                expect(await getSession()).toEqual(customer);
                expect(global.fetch).toHaveBeenCalledWith(
                    expect.stringContaining('/api/auth/session'),
                    expect.objectContaining({
                        headers: { Cookie: 'user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker' },
                        cache: 'no-store',
                    })
                );
            }
        );

        it('forwards customer-view cookies for feature checks', async () => {
            const values: Record<string, string> = {
                user_session: 'admin-token',
                impersonation_session: 'customer-token',
                impersonate: 'customer-marker',
            };
            mockCookieGet.mockImplementation((name: string) => ({ value: values[name] }));
            (isFeatureEnabled as jest.Mock).mockResolvedValue(false);

            await expect(requireFeatureFlag('KNOWLEDGE_BASE')).rejects.toThrow('REDIRECT_TO_/dashboard');
            expect(isFeatureEnabled).toHaveBeenCalledWith(
                'KNOWLEDGE_BASE',
                'user_session=admin-token; impersonation_session=customer-token; impersonate=customer-marker'
            );
        });

        it.each(['impersonation_session', 'impersonate'])(
            'does not forward an incomplete impersonation pair missing %s',
            async (missingCookie) => {
                mockCookieGet.mockImplementation((name: string) =>
                    name === missingCookie ? undefined : { value: 'token' }
                );
                global.fetch = jest.fn().mockResolvedValue({
                    ok: true, json: async () => ({ authenticated: true }),
                });

                await getServerSession();
                expect(global.fetch).toHaveBeenCalledWith(
                    expect.any(String),
                    expect.objectContaining({ headers: { Cookie: 'user_session=token' } })
                );
            }
        );

        it('does not redirect when feature flag is enabled', async () => {
            mockCookieGet.mockReturnValue(undefined);
            (isFeatureEnabled as jest.Mock).mockResolvedValue(true);

            await expect(requireFeatureFlag('my_feature')).resolves.toBeUndefined();
            expect(mockRedirect).not.toHaveBeenCalled();
            expect(isFeatureEnabled).toHaveBeenCalledWith('my_feature', '');
        });
    });

    describe('checkServerSession', () => {
        it('returns null when no session cookie is present', async () => {
            mockCookieGet.mockReturnValue(null);
            const res = await checkServerSession();
            expect(res).toBeNull();
        });

        it('returns null when backend responds with error', async () => {
            mockCookieGet.mockReturnValue({ value: 'bad_token' });
            global.fetch = jest.fn().mockResolvedValue({
                ok: false,
                status: 403,
            });

            const res = await checkServerSession();
            expect(res).toBeNull();
        });

        it('returns null when fetch throws', async () => {
            mockCookieGet.mockReturnValue({ value: 'bad_token' });
            global.fetch = jest.fn().mockRejectedValue(new Error('Connection refused'));

            const res = await checkServerSession();
            expect(res).toBeNull();
        });

        it('returns session data when valid', async () => {
            mockCookieGet.mockReturnValue({ value: 'valid_token' });
            const mockSession = {
                authenticated: true,
                email: 'admin@mips.com',
                groups: ['admins'],
            };
            global.fetch = jest.fn().mockResolvedValue({
                ok: true,
                json: async () => mockSession,
            });

            const res = await checkServerSession();
            expect(res).toEqual(mockSession);
        });
    });
});
