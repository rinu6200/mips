import {
  isValidWebsiteBasic,
  hasValidTld,
  isValidWebsite,
  getWebsiteValidationError,
  isRichContentEmpty,
  hasNewInlineImages,
  getSubmitDisabledState,
  TLD_ERROR_MESSAGE,
  FORMAT_ERROR_MESSAGE,
} from '../validation';
import { FormState } from '../../types/accessRequestTypes';

describe('validation utils', () => {
  describe('isValidWebsiteBasic', () => {
    it('returns false for empty, whitespace, or invalid inputs', () => {
      expect(isValidWebsiteBasic('')).toBe(false);
      expect(isValidWebsiteBasic('   ')).toBe(false);
      expect(isValidWebsiteBasic('email@domain.com')).toBe(false);
      expect(isValidWebsiteBasic('site with spaces.com')).toBe(false);
      expect(isValidWebsiteBasic('not-a-domain')).toBe(false);
    });

    it('returns true for valid domains and URLs', () => {
      expect(isValidWebsiteBasic('example.com')).toBe(true);
      expect(isValidWebsiteBasic('https://www.example.org/path')).toBe(true);
      expect(isValidWebsiteBasic('http://sub.domain.co.uk')).toBe(true);
    });
  });

  describe('hasValidTld', () => {
    it('returns false for non-string, empty, or invalid inputs', () => {
      expect(hasValidTld('')).toBe(false);
      expect(hasValidTld(null as any)).toBe(false);
      expect(hasValidTld('   ')).toBe(false);
      expect(hasValidTld('user@domain.com')).toBe(false);
      expect(hasValidTld('domain with space.com')).toBe(false);
      expect(hasValidTld('notadomain')).toBe(false);
      expect(hasValidTld('site.invalidfake123xyz')).toBe(false);
    });

    it('returns true for valid ICANN or private TLD domains', () => {
      expect(hasValidTld('google.com')).toBe(true);
      expect(hasValidTld('https://example.org')).toBe(true);
      expect(hasValidTld('company.co.uk')).toBe(true);
    });
  });

  describe('getWebsiteValidationError & isValidWebsite', () => {
    it('returns undefined for empty strings', () => {
      expect(getWebsiteValidationError('')).toBeUndefined();
    });

    it('catches leading whitespace', () => {
      expect(getWebsiteValidationError('  example.com')).toBe(
        'Company/Institution Website cannot start with spaces.'
      );
    });

    it('catches length over 255 chars', () => {
      const longUrl = 'https://' + 'a'.repeat(250) + '.com';
      expect(getWebsiteValidationError(longUrl)).toBe(
        "Company/Institution Website can't exceed 255 characters."
      );
    });

    it('catches spaces or @ signs in website', () => {
      expect(getWebsiteValidationError('test @site.com')).toBe(FORMAT_ERROR_MESSAGE);
      expect(getWebsiteValidationError('site .com')).toBe(FORMAT_ERROR_MESSAGE);
    });

    it('catches invalid basic website format', () => {
      expect(getWebsiteValidationError('htp:/broken')).toBe(FORMAT_ERROR_MESSAGE);
    });

    it('catches invalid TLDs', () => {
      expect(getWebsiteValidationError('example.faketldxyz')).toBe(TLD_ERROR_MESSAGE);
    });

    it('returns undefined for valid websites and isValidWebsite returns true', () => {
      expect(getWebsiteValidationError('https://www.mips.com')).toBeUndefined();
      expect(isValidWebsite('https://www.mips.com')).toBe(true);
      expect(isValidWebsite('')).toBe(false);
    });
  });

  describe('isRichContentEmpty', () => {
    it('returns false when attachments are present', () => {
      expect(isRichContentEmpty('', true)).toBe(false);
    });

    it('returns true when html is empty or only <p></p>', () => {
      expect(isRichContentEmpty('')).toBe(true);
      expect(isRichContentEmpty('   ')).toBe(true);
      expect(isRichContentEmpty('<p></p>')).toBe(true);
    });

    it('returns false when html has text content', () => {
      expect(isRichContentEmpty('<p>Hello world</p>')).toBe(false);
    });

    it('returns false when html has an image tag', () => {
      expect(isRichContentEmpty('<p><img src="test.jpg" /></p>')).toBe(false);
    });

    it('works in Node/SSR environment when window is undefined', () => {
      const originalWindow = global.window;
      // @ts-ignore
      delete global.window;
      try {
        expect(isRichContentEmpty('<p>Server text</p>')).toBe(false);
        expect(isRichContentEmpty('<p></p>')).toBe(true);
        expect(isRichContentEmpty('<img src="data:image/png..." />')).toBe(false);
      } finally {
        global.window = originalWindow;
      }
    });
  });

  describe('hasNewInlineImages', () => {
    it('returns false for empty input', () => {
      expect(hasNewInlineImages('')).toBe(false);
    });

    it('detects data: and blob: urls', () => {
      expect(hasNewInlineImages('<img src="data:image/png;base64,123" />')).toBe(true);
      expect(hasNewInlineImages('<img src="blob:http://localhost/xyz" />')).toBe(true);
      expect(hasNewInlineImages('<img src="https://example.com/pic.png" />')).toBe(false);
    });

    it('detects /api/jira/attachments/ when includeJiraProxy is true', () => {
      const html = '<img src="/api/jira/attachments/1001" />';
      expect(hasNewInlineImages(html, false)).toBe(false);
      expect(hasNewInlineImages(html, true)).toBe(true);
    });
  });

  describe('getSubmitDisabledState', () => {
    const baseFormState: FormState = {
      companyInstitutionName: 'Acme Corp',
      companyInstitutionWebsite: 'https://acme.com',
      product: 'MIPS I6400',
      evaluateDescription: 'Testing core',
      otherDescription: 'Prospective evaluation',
      accessDescription: 'Need access to board',
    };

    it('handles evaluate option without siteId', () => {
      expect(getSubmitDisabledState(false, 'evaluate', baseFormState)).toBe(false);

      expect(
        getSubmitDisabledState(false, 'evaluate', {
          ...baseFormState,
          evaluateDescription: '',
        })
      ).toBe(true);

      expect(
        getSubmitDisabledState(false, 'evaluate', {
          ...baseFormState,
          product: '',
        })
      ).toBe(true);

      expect(
        getSubmitDisabledState(false, 'evaluate', {
          ...baseFormState,
          companyInstitutionName: '',
        })
      ).toBe(true);

      expect(
        getSubmitDisabledState(false, 'evaluate', {
          ...baseFormState,
          companyInstitutionWebsite: 'invalid',
        })
      ).toBe(true);
    });

    it('handles other option without siteId', () => {
      expect(getSubmitDisabledState(false, 'other', baseFormState)).toBe(false);

      expect(
        getSubmitDisabledState(false, 'other', {
          ...baseFormState,
          otherDescription: '',
        })
      ).toBe(true);

      expect(
        getSubmitDisabledState(false, 'other', {
          ...baseFormState,
          companyInstitutionName: '',
        })
      ).toBe(true);
    });

    it('handles hasSiteId === true', () => {
      expect(getSubmitDisabledState(true, null, baseFormState)).toBe(false);
      expect(
        getSubmitDisabledState(true, null, {
          ...baseFormState,
          accessDescription: '',
        })
      ).toBe(true);
    });

    it('returns true for fallback unhandled combinations', () => {
      expect(getSubmitDisabledState(null, null, baseFormState)).toBe(true);
    });
  });
});
