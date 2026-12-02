import {
  CROSS_FIELD_VALIDATOR_KEYS,
  fieldHasValidationError,
  fieldHasBlockingValidationError,
  questionFailsCustomValidators,
  visibleQuestionsForValues,
} from '../formValidationState';
import { customValidators } from '../formValidatorRegistry';

jest.mock('../formValidatorRegistry', () => ({
  customValidators: {
    coreIocuSum: jest.fn((val, values) => {
      if ((val || 0) + ((values as any)?.iocu || 0) > 10) return 'Too high';
      return true;
    }),
  },
}));

describe('formValidationState', () => {
  it('exports CROSS_FIELD_VALIDATOR_KEYS', () => {
    expect(CROSS_FIELD_VALIDATOR_KEYS.has('coreIocuSum')).toBe(true);
    expect(CROSS_FIELD_VALIDATOR_KEYS.has('clicCorviIrqLimit')).toBe(true);
  });

  describe('fieldHasValidationError', () => {
    it('returns false when error is missing or has no message', () => {
      expect(fieldHasValidationError({}, 'field1')).toBe(false);
      expect(fieldHasValidationError({ field1: {} as any }, 'field1')).toBe(false);
      expect(fieldHasValidationError({ field1: { type: 'required', ref: {} } as any }, 'field1')).toBe(false);
    });

    it('returns true when error has a direct message', () => {
      expect(
        fieldHasValidationError({ field1: { message: 'Required field' } as any }, 'field1')
      ).toBe(true);
    });

    it('returns true when error has nested object message', () => {
      const errors = {
        field1: {
          coreIocuSum: { message: 'Sum exceeded' },
        } as any,
      };
      expect(fieldHasValidationError(errors, 'field1')).toBe(true);
    });

    it('ignores ignored keys in object error', () => {
      const errors = {
        field1: {
          type: 'someType',
          ref: {},
          root: {},
          types: {},
          message: '',
        } as any,
      };
      expect(fieldHasValidationError(errors, 'field1')).toBe(false);
    });
    it('handles non-object errors and nested values without message', () => {
      // primitive error
      expect(fieldHasValidationError({ field1: 'some-error' as any }, 'field1')).toBe(false);
      // nested value without message property
      expect(fieldHasValidationError({ field1: { subKey: 'primitive' } as any }, 'field1')).toBe(false);
      expect(fieldHasValidationError({ field1: { subKey: { otherProp: 1 } } as any }, 'field1')).toBe(false);
    });
  });

  describe('fieldHasBlockingValidationError', () => {
    it('returns false when field has no error', () => {
      expect(fieldHasBlockingValidationError({}, 'field1')).toBe(false);
    });

    it('ignores errors matching passingCustomKeys', () => {
      const errors = {
        field1: {
          type: 'coreIocuSum',
          message: 'Error',
        } as any,
      };
      expect(fieldHasBlockingValidationError(errors, 'field1', ['coreIocuSum'])).toBe(false);
    });

    it('ignores type "validate" when passingCustomKeys has entries', () => {
      const errors = {
        field1: {
          type: 'validate',
          message: 'Error',
        } as any,
      };
      expect(fieldHasBlockingValidationError(errors, 'field1', ['someRule'])).toBe(false);
    });

    it('returns true for normal unignored error message', () => {
      const errors = {
        field1: {
          type: 'required',
          message: 'This field is required',
        } as any,
      };
      expect(fieldHasBlockingValidationError(errors, 'field1', ['otherKey'])).toBe(true);
    });

    it('handles nested error objects with ignore list', () => {
      const errors = {
        field1: {
          customRule: { message: 'Custom failed' },
          type: 'someType',
          otherProp: 'primitive',
        } as any,
      };
      expect(fieldHasBlockingValidationError(errors, 'field1', ['customRule'])).toBe(false);
      expect(fieldHasBlockingValidationError(errors, 'field1', ['otherRule'])).toBe(true);

      // Primitive error
      expect(fieldHasBlockingValidationError({ field1: 'primitive-error' as any }, 'field1')).toBe(false);
      // Nested value without message property
      expect(fieldHasBlockingValidationError({ field1: { subKey: { noMessage: 123 } } as any }, 'field1')).toBe(false);
    });
  });

  describe('questionFailsCustomValidators', () => {
    it('returns false if question has no customValidate rules', () => {
      expect(questionFailsCustomValidators({ id: 'q1' } as any, {})).toBe(false);
    });

    it('evaluates single and array validator keys', () => {
      const q = {
        id: 'num_cores',
        validation: { customValidate: 'coreIocuSum' },
      };

      expect(questionFailsCustomValidators(q as any, { num_cores: 5, iocu: 2 })).toBe(false);
      expect(questionFailsCustomValidators(q as any, { num_cores: 8, iocu: 5 })).toBe(true);
    });

    it('returns false for unknown validator key', () => {
      const q = {
        id: 'num_cores',
        validation: { customValidate: 'unknownValidator' },
      };
      expect(questionFailsCustomValidators(q as any, {})).toBe(false);
    });
  });

  describe('visibleQuestionsForValues', () => {
    it('filters visible sections and questions based on showIf conditions', () => {
      const sections = [
        {
          id: 'sec1',
          showIf: [{ field: 'enableSec1', condition: '=', value: true }],
          questions: [
            { id: 'q1', showIf: [{ field: 'subFlag', condition: '=', value: 'yes' }] },
            { id: 'q2' },
          ],
        },
        {
          id: 'sec2',
          showIf: [{ field: 'enableSec2', condition: '=', value: true }],
          questions: [{ id: 'q3' }],
        },
      ];

      const flattenQuestions = (sec: any) => sec.questions || [];

      const values = {
        enableSec1: true,
        enableSec2: false,
        subFlag: 'yes',
      };

      const result = visibleQuestionsForValues(sections as any, values, flattenQuestions);
      expect(result.map((q) => q.id)).toEqual(['q1', 'q2']);
    });
  });
});
