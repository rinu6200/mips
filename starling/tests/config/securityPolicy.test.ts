import { SECURITY_POLICY } from '@/config/securityPolicy';

describe('securityPolicy', () => {
  it('exports SECURITY_POLICY with expected configuration', () => {
    expect(SECURITY_POLICY).toBeDefined();
    expect(SECURITY_POLICY.RATE_LIMITING.MAX_REQUESTS).toBe(100);
    expect(SECURITY_POLICY.TOKEN_VALIDATION.REQUIRED_SCOPES).toContain('openid');
    expect(SECURITY_POLICY.INPUT_VALIDATION.EMAIL_REGEX.test('test@example.com')).toBe(true);
    expect(SECURITY_POLICY.API_PERMISSIONS.REQUIRED).toBeDefined();
    expect(SECURITY_POLICY.API_PERMISSIONS.FORBIDDEN).toBeDefined();
  });
});

