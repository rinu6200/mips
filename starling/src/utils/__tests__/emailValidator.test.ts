import {
  validateEmailList,
  formatEmailListForJira,
  parseEmailListFromJira,
  getMaxEmailsLimit,
  getAllowedEmailDomains,
} from '@/utils/emailValidator';

describe('validateEmailList', () => {
  describe('empty / blank input', () => {
    it('returns valid with empty arrays for empty string', () => {
      expect(validateEmailList('')).toEqual({ valid: true, errors: [], normalizedEmails: [] });
    });

    it('returns valid with empty arrays for whitespace-only string', () => {
      expect(validateEmailList('   ')).toEqual({ valid: true, errors: [], normalizedEmails: [] });
    });
  });

  describe('valid emails', () => {
    it('accepts a single valid globalfoundries.com email', () => {
      const result = validateEmailList('user@globalfoundries.com');
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.normalizedEmails).toEqual(['user@globalfoundries.com']);
    });

    it('accepts a single valid gf.com email', () => {
      const result = validateEmailList('user@gf.com');
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toEqual(['user@gf.com']);
    });

    it('accepts a single valid mips.com email', () => {
      const result = validateEmailList('user@mips.com');
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toEqual(['user@mips.com']);
    });

    it('normalizes emails to lowercase', () => {
      const result = validateEmailList('User@MIPS.COM');
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toEqual(['user@mips.com']);
    });

    it('trims whitespace around emails', () => {
      const result = validateEmailList('  user@gf.com  ,  other@mips.com  ');
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toEqual(['user@gf.com', 'other@mips.com']);
    });

    it('deduplicates repeated emails', () => {
      const result = validateEmailList('user@gf.com,user@gf.com');
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toEqual(['user@gf.com']);
    });

    it('handles 10 emails (at the limit)', () => {
      const emails = Array.from({ length: 10 }, (_, i) => `user${i}@gf.com`).join(',');
      const result = validateEmailList(emails);
      expect(result.valid).toBe(true);
      expect(result.normalizedEmails).toHaveLength(10);
    });
  });

  describe('max count enforcement', () => {
    it('reports error when more than 10 emails are supplied', () => {
      const emails = Array.from({ length: 11 }, (_, i) => `user${i}@gf.com`).join(',');
      const result = validateEmailList(emails);
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('Maximum 10 emails allowed');
      expect(result.errors[0]).toContain('11');
    });
  });

  describe('invalid email format', () => {
    it('reports error for email missing @', () => {
      const result = validateEmailList('notanemail');
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('Invalid email format');
    });

    it('reports error for email with space', () => {
      const result = validateEmailList('user @gf.com');
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('Invalid email format');
    });

    it('skips adding invalid-format email to normalizedEmails', () => {
      const result = validateEmailList('bad,user@gf.com');
      expect(result.normalizedEmails).toEqual(['user@gf.com']);
    });
  });

  describe('domain restriction', () => {
    it('rejects email from disallowed domain', () => {
      const result = validateEmailList('user@gmail.com');
      expect(result.valid).toBe(false);
      expect(result.errors[0]).toContain('not allowed');
      expect(result.errors[0]).toContain('globalfoundries.com');
    });

    it('skips adding domain-invalid email to normalizedEmails', () => {
      const result = validateEmailList('user@gmail.com,valid@gf.com');
      expect(result.normalizedEmails).toEqual(['valid@gf.com']);
    });
  });

  describe('combined errors', () => {
    it('accumulates multiple errors from multiple bad emails', () => {
      const result = validateEmailList('bad,user@gmail.com');
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(2);
    });
  });
});

describe('formatEmailListForJira', () => {
  it('joins emails with ", "', () => {
    expect(formatEmailListForJira(['a@gf.com', 'b@gf.com'])).toBe('a@gf.com, b@gf.com');
  });

  it('returns empty string for empty array', () => {
    expect(formatEmailListForJira([])).toBe('');
  });

  it('returns single email without trailing separator', () => {
    expect(formatEmailListForJira(['a@gf.com'])).toBe('a@gf.com');
  });
});

describe('parseEmailListFromJira', () => {
  it('returns empty array for null', () => {
    expect(parseEmailListFromJira(null)).toEqual([]);
  });

  it('returns empty array for undefined', () => {
    expect(parseEmailListFromJira(undefined)).toEqual([]);
  });

  it('returns empty array for empty string', () => {
    expect(parseEmailListFromJira('')).toEqual([]);
  });

  it('parses comma-separated string', () => {
    expect(parseEmailListFromJira('A@GF.COM, B@MIPS.COM')).toEqual(['a@gf.com', 'b@mips.com']);
  });

  it('filters blank entries from string', () => {
    expect(parseEmailListFromJira('a@gf.com,,b@mips.com')).toEqual(['a@gf.com', 'b@mips.com']);
  });

  it('handles array input', () => {
    expect(parseEmailListFromJira(['A@GF.COM', 'B@MIPS.COM'])).toEqual(['a@gf.com', 'b@mips.com']);
  });

  it('filters blank entries from array', () => {
    expect(parseEmailListFromJira(['a@gf.com', '  ', 'b@mips.com'])).toEqual([
      'a@gf.com',
      'b@mips.com',
    ]);
  });

  it('trims whitespace from array elements', () => {
    expect(parseEmailListFromJira(['  a@gf.com  '])).toEqual(['a@gf.com']);
  });
});

describe('getMaxEmailsLimit', () => {
  it('returns 10', () => {
    expect(getMaxEmailsLimit()).toBe(10);
  });
});

describe('getAllowedEmailDomains', () => {
  it('returns the three allowed domain strings', () => {
    const domains = getAllowedEmailDomains();
    expect(domains).toContain('@globalfoundries.com');
    expect(domains).toContain('@gf.com');
    expect(domains).toContain('@mips.com');
    expect(domains).toHaveLength(3);
  });
});
