import {
    rateLimit,
    getClientIP,
    isValidEmail,
    sanitizeInput,
} from '@/utils/security';

describe('security utilities', () => {
    describe('rateLimit', () => {
        beforeEach(() => {
            jest.useFakeTimers();
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('allows requests within limit and blocks when exceeded', () => {
            const ip = 'user-test-ip-1';
            expect(rateLimit(ip, 2, 1000)).toBe(true);
            expect(rateLimit(ip, 2, 1000)).toBe(true);
            expect(rateLimit(ip, 2, 1000)).toBe(false);
        });

        it('works with default parameters', () => {
            expect(rateLimit('default-test-ip')).toBe(true);
        });

        it('resets rate limit window after windowMs passes', () => {
            const ip = 'user-test-ip-reset';
            expect(rateLimit(ip, 1, 1000)).toBe(true);
            expect(rateLimit(ip, 1, 1000)).toBe(false);

            // Fast forward time beyond windowMs
            jest.advanceTimersByTime(1500);

            expect(rateLimit(ip, 1, 1000)).toBe(true);
        });
    });

    describe('getClientIP', () => {
        const createMockRequest = (headers: Record<string, string> = {}) => ({
            headers: {
                get: (name: string) => headers[name.toLowerCase()] ?? null,
            },
        } as unknown as Request);

        it('extracts IP from x-forwarded-for header', () => {
            const req = createMockRequest({ 'x-forwarded-for': '192.168.1.1, 10.0.0.1' });
            expect(getClientIP(req)).toBe('192.168.1.1');
        });

        it('extracts IP from x-real-ip header when x-forwarded-for is missing', () => {
            const req = createMockRequest({ 'x-real-ip': '10.0.0.5' });
            expect(getClientIP(req)).toBe('10.0.0.5');
        });

        it('extracts IP from cf-connecting-ip header when other headers are missing', () => {
            const req = createMockRequest({ 'cf-connecting-ip': '172.16.0.2' });
            expect(getClientIP(req)).toBe('172.16.0.2');
        });

        it('returns "unknown" when no IP headers are present', () => {
            const req = createMockRequest();
            expect(getClientIP(req)).toBe('unknown');
        });
    });

    describe('isValidEmail', () => {
        it('validates proper email format and length', () => {
            expect(isValidEmail('test@example.com')).toBe(true);
            expect(isValidEmail('invalid-email')).toBe(false);
            expect(isValidEmail('test@')).toBe(false);
            expect(isValidEmail(`${'a'.repeat(320)}@test.com`)).toBe(false);
        });
    });

    describe('sanitizeInput', () => {
        it('removes < and > characters and trims input', () => {
            expect(sanitizeInput('  <script>alert("xss")</script>  ')).toBe('scriptalert("xss")/script');
        });

        it('truncates inputs longer than 1000 chars', () => {
            const longInput = 'a'.repeat(1200);
            expect(sanitizeInput(longInput).length).toBe(1000);
        });
    });
});
