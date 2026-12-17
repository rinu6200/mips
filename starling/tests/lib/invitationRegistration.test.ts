import { InvitationRegistrationSchema, passwordError } from '@/lib/schemas/invitationRegistration';

const VALID = {
  password: 'Str0ng!Pass',
  confirmPassword: 'Str0ng!Pass',
  displayName: 'Ada Lovelace',
  givenName: 'Ada',
  surname: 'Lovelace',
  jobTitle: 'Engineer',
  companyName: '1234',
  streetAddress: '1 Main St',
  city: 'London',
  state: 'LDN',
  postalCode: 'N1',
  country: 'United Kingdom',
};

describe('passwordError', () => {
  it.each(['Str0ng!Pass', 'lowerUPPER123', 'lower123!!!', 'UPPER!!!123'])('accepts %s', (password) => {
    expect(passwordError(password)).toBeNull();
  });

  it.each(['Sh0rt!', 'alllowercase', 'lowercase123', 'x'.repeat(257)])('rejects %s', (password) => {
    expect(passwordError(password)).not.toBeNull();
  });
});

describe('InvitationRegistrationSchema', () => {
  it('accepts a complete form', () => {
    expect(InvitationRegistrationSchema.safeParse(VALID).success).toBe(true);
  });

  it('requires every field', () => {
    for (const key of Object.keys(VALID).filter((k) => !k.toLowerCase().includes('password'))) {
      const result = InvitationRegistrationSchema.safeParse({ ...VALID, [key]: '   ' });
      expect(result.success).toBe(false);
    }
  });

  it('requires matching passwords', () => {
    const result = InvitationRegistrationSchema.safeParse({ ...VALID, confirmPassword: 'Other1!pass' });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0].path).toEqual(['confirmPassword']);
  });

  it('enforces Entra length limits', () => {
    expect(InvitationRegistrationSchema.safeParse({ ...VALID, givenName: 'x'.repeat(65) }).success).toBe(false);
  });
});
