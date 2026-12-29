import {
  normalizeQuestionLabel,
  isLegacyCompanyAddressQuestion,
  isWebsiteQuestion,
  getCharacterLimitForQuestion,
  isRestrictedOsProduct,
  plainTextFromHtml,
  isEvalAnswerEmpty,
  getQuestionValidation,
  mandatoryFieldLabel,
  toFormAnswer,
  LEGACY_COMPANY_ADDRESS_LABEL,
} from '../evalFormUtils';

jest.mock('@/components/tickets/PhoneNumberInput', () => ({
  normalizePhone: jest.fn((val: string) => val.replace(/\D/g, '')),
  validatePhoneNumber: jest.fn((val: string) => {
    if (!val || val.length < 5) {
      return { hasError: true, message: 'Invalid phone number' };
    }
    return { hasError: false, message: undefined };
  }),
}));

describe('evalFormUtils', () => {
  describe('normalizeQuestionLabel', () => {
    it('strips asterisks, colons, and trailing spaces', () => {
      expect(normalizeQuestionLabel({ label: 'Company Name*: ' })).toBe('Company Name');
      expect(normalizeQuestionLabel({ description: 'Enter phone: ' })).toBe('Enter phone');
      expect(normalizeQuestionLabel({})).toBe('');
    });
  });

  describe('isLegacyCompanyAddressQuestion', () => {
    it('returns true only for legacy address label', () => {
      expect(isLegacyCompanyAddressQuestion({ label: LEGACY_COMPANY_ADDRESS_LABEL })).toBe(true);
      expect(isLegacyCompanyAddressQuestion({ label: 'Other Address' })).toBe(false);
    });
  });

  describe('isWebsiteQuestion', () => {
    it('returns true when label or description mentions website without phone', () => {
      expect(isWebsiteQuestion({ label: 'Official Website' })).toBe(true);
      expect(isWebsiteQuestion({ description: 'Provide institution website' })).toBe(true);
      expect(isWebsiteQuestion({ label: 'Website and Phone' })).toBe(false);
      expect(isWebsiteQuestion({ label: 'Phone Number' })).toBe(false);
    });
  });

  describe('getCharacterLimitForQuestion', () => {
    it('returns 255 for designated labels or website questions', () => {
      expect(getCharacterLimitForQuestion({ label: 'Full Legal Name for Company/Institution' })).toBe(255);
      expect(getCharacterLimitForQuestion({ label: 'Company/Institution City' })).toBe(255);
      expect(getCharacterLimitForQuestion({ label: 'Company Website' })).toBe(255);
      expect(getCharacterLimitForQuestion({ label: 'Host ID' })).toBe(255);
      expect(getCharacterLimitForQuestion({ label: 'Description' })).toBeNull();
    });
  });

  describe('isRestrictedOsProduct', () => {
    it('correctly checks restricted OS product prefixes', () => {
      expect(isRestrictedOsProduct('ASIP Programmer for VPU_Orin v1')).toBe(true);
      expect(isRestrictedOsProduct('ASIP Programmer for VPU_Thor v2')).toBe(true);
      expect(isRestrictedOsProduct('ARC nSIM Pro')).toBe(true);
      expect(isRestrictedOsProduct('nSIM Free Edition')).toBe(true);
      expect(isRestrictedOsProduct('Standard Core')).toBe(false);
    });
  });

  describe('plainTextFromHtml & isEvalAnswerEmpty', () => {
    it('extracts plain text from html', () => {
      expect(plainTextFromHtml('')).toBe('');
      expect(plainTextFromHtml('<p>Hello <strong>World</strong></p>')).toBe('Hello World');
    });

    it('extracts text using inert parsing without executing inline event handlers', () => {
      const createElementSpy = jest.spyOn(document, 'createElement');
      const result = plainTextFromHtml('<img src="x" onerror="window.__evalXss=1" /><p>Safe Text</p>');
      expect(result).toBe('Safe Text');
      expect((window as any).__evalXss).toBeUndefined();
      expect(createElementSpy).not.toHaveBeenCalledWith('div');
      createElementSpy.mockRestore();
    });

    it('works when document is undefined (SSR)', () => {
      const origDoc = global.document;
      // @ts-ignore
      delete global.document;
      try {
        expect(plainTextFromHtml('<p>Text</p>')).toBe('Text');
      } finally {
        global.document = origDoc;
      }
    });

    it('identifies empty eval answers', () => {
      expect(isEvalAnswerEmpty(undefined)).toBe(true);
      expect(isEvalAnswerEmpty(null)).toBe(true);
      expect(isEvalAnswerEmpty('')).toBe(true);
      expect(isEvalAnswerEmpty('   ')).toBe(true);
      expect(isEvalAnswerEmpty('<p></p>')).toBe(true);
      expect(isEvalAnswerEmpty(123)).toBe(false);
      expect(isEvalAnswerEmpty('<p>Real answer</p>')).toBe(false);
    });
  });

  describe('getQuestionValidation', () => {
    it('validates phone number question', () => {
      const q = { label: 'Company/Institution Phone Number' };
      expect(getQuestionValidation(q, '1234567')).toEqual({ hasError: false, message: undefined });
      expect(getQuestionValidation(q, '12')).toEqual({ hasError: true, message: 'Invalid phone number' });
    });

    it('validates website question', () => {
      const q = { label: 'Institution Website' };
      expect(getQuestionValidation(q, 'https://valid.com').hasError).toBe(false);
      expect(getQuestionValidation(q, 'invalid site').hasError).toBe(true);
    });

    it('checks leading space for company text fields', () => {
      const q = { label: 'Company/Institution State' };
      const res = getQuestionValidation(q, ' California');
      expect(res.hasError).toBe(true);
      expect(res.message).toBe('Company/Institution State cannot start with spaces.');
    });

    it('checks Host ID length', () => {
      const q = { label: 'Host ID' };
      const longId = 'A'.repeat(260);
      const res = getQuestionValidation(q, longId);
      expect(res.hasError).toBe(true);
      expect(res.message).toBe("Host ID can't exceed 255 characters.");
    });

    it('checks general maxLength limit if exceeded', () => {
      const q = { label: 'Company/Institution City' };
      const longCity = 'C'.repeat(260);
      const res = getQuestionValidation(q, longCity);
      expect(res.hasError).toBe(true);
      expect(res.message).toBe("Company/Institution City can't exceed 255 characters.");
    });

    it('returns no error for valid answers', () => {
      const q = { label: 'Company/Institution City' };
      expect(getQuestionValidation(q, 'San Jose')).toEqual({ hasError: false, message: undefined });
    });
  });

  describe('mandatoryFieldLabel', () => {
    it('formats display labels with sentences, abbreviations, and truncate', () => {
      expect(mandatoryFieldLabel({})).toBe('This field');
      expect(mandatoryFieldLabel({ label: 'Name' })).toBe('[Name] Name');
      expect(
        mandatoryFieldLabel({
          description: 'This is a long sentence that explains requirements. Additional text.',
        })
      ).toBe('This is a long sentence that explains requirements');
      const superLong = 'A'.repeat(100);
      expect(mandatoryFieldLabel({ description: superLong })).toBe(`${'A'.repeat(67)}...`);
    });
  });

  describe('toFormAnswer', () => {
    it('maps choice questions', () => {
      const q = { type: 'choice', choices: [{ id: 'opt-1', label: 'Option 1' }] };
      expect(toFormAnswer(q, 'Option 1')).toEqual({ choices: ['opt-1'] });
      expect(toFormAnswer(q, 'NonExistent')).toBeNull();
    });

    it('maps date questions', () => {
      expect(toFormAnswer({ type: 'date' }, '2025-05-01')).toEqual({ date: '2025-05-01' });
      expect(toFormAnswer({ type: 'da' }, '2025-05-02')).toEqual({ date: '2025-05-02' });
    });

    it('maps rich text / paragraph questions to ADF doc', () => {
      const res = toFormAnswer({ type: 'paragraph' }, 'Rich text info');
      expect(res).toEqual({
        adf: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Rich text info' }] }],
        },
      });
    });

    it('maps phone questions through normalizePhone', () => {
      const q = { label: 'Company/Institution Phone Number' };
      expect(toFormAnswer(q, '(555) 123-4567')).toEqual({ text: '5551234567' });
    });

    it('maps standard text fallback', () => {
      expect(toFormAnswer({ label: 'Project Name' }, 'Alpha')).toEqual({ text: 'Alpha' });
    });
  });
});

