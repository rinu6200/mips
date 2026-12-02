import { isGtcUser } from '../gtcAuth';

describe('gtcAuth utils', () => {
  const originalEnv = process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;

  afterEach(() => {
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = originalEnv;
  });

  it('returns false for falsy or non-string emails', () => {
    expect(isGtcUser('')).toBe(false);
    expect(isGtcUser(null)).toBe(false);
    expect(isGtcUser(undefined)).toBe(false);
    expect(isGtcUser(123 as any)).toBe(false);
  });

  it('returns false when NEXT_PUBLIC_TRADE_COMPLIANCE_USERS is empty', () => {
    delete process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;
    expect(isGtcUser('user@mips.com')).toBe(false);
  });

  it('correctly matches allowed emails case-insensitively and with whitespace', () => {
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = ' gtc.admin@mips.com , Compliance@mips.com ';
    expect(isGtcUser('gtc.admin@mips.com')).toBe(true);
    expect(isGtcUser('GTC.ADMIN@MIPS.COM')).toBe(true);
    expect(isGtcUser('COMPLIANCE@mips.com')).toBe(true);
    expect(isGtcUser('regular.user@mips.com')).toBe(false);
  });
});

