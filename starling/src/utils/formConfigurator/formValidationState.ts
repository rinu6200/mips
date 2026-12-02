import type { FieldErrors } from 'react-hook-form';
import type { QuestionSchema } from '@/types/configurator/formConfigurator/questionSchema';
import { customValidators } from '@/utils/formConfigurator/formValidatorRegistry';
import { evaluateShowIf } from '@/utils/formConfigurator/formLogic';

/** Validators that depend on multiple fields; re-trigger all linked fields when any changes. */
export const CROSS_FIELD_VALIDATOR_KEYS = new Set(['coreIocuSum', 'clicCorviIrqLimit']);

/**
 * react-hook-form stores object-style `validate` rules as nested errors
 * (e.g. `errors.num_cores.coreIocuSum.message`), not always at `errors[id].message`.
 */
export function fieldHasValidationError(
  errors: FieldErrors,
  fieldId: string
): boolean {
  const error = errors[fieldId];
  if (!error) return false;

  if (typeof error.message === 'string' && error.message.length > 0) {
    return true;
  }

  if (typeof error === 'object') {
    return Object.entries(error).some(([key, value]) => {
      if (key === 'type' || key === 'ref' || key === 'root' || key === 'types' || key === 'message') {
        return false;
      }
      if (value && typeof value === 'object' && 'message' in value) {
        return Boolean((value as { message?: string }).message);
      }
      return false;
    });
  }

  return false;
}

/**
 * Like fieldHasValidationError, but ignores stale RHF errors for custom validators
 * that currently pass when evaluated against live values (banner source of truth).
 */
export function fieldHasBlockingValidationError(
  errors: FieldErrors,
  fieldId: string,
  passingCustomKeys: string[] = []
): boolean {
  const error = errors[fieldId];
  if (!error) return false;

  const ignore = new Set(passingCustomKeys);

  if (typeof error.message === 'string' && error.message.length > 0) {
    const type = typeof error.type === 'string' ? error.type : '';
    // Single custom rule often lands as type "validate" or the rule key
    if (ignore.has(type) || (type === 'validate' && ignore.size > 0)) return false;
    return true;
  }

  if (typeof error === 'object') {
    return Object.entries(error).some(([key, value]) => {
      if (key === 'type' || key === 'ref' || key === 'root' || key === 'types' || key === 'message') {
        return false;
      }
      if (ignore.has(key)) return false;
      if (value && typeof value === 'object' && 'message' in value) {
        return Boolean((value as { message?: string }).message);
      }
      return false;
    });
  }

  return false;
}

/** Evaluate schema custom validators against current values (for cross-field rules before blur). */
export function questionFailsCustomValidators(
  q: QuestionSchema,
  values: Record<string, unknown>
): boolean {
  const custom = q.validation?.customValidate;
  if (!custom) return false;

  const keys = Array.isArray(custom) ? custom : [custom];
  return keys.some((key) => {
    const fn = customValidators[key];
    if (!fn) return false;
    const result = fn(values[q.id], values);
    return result !== true;
  });
}

export function visibleQuestionsForValues(
  flatSections: { showIf?: QuestionSchema['showIf'] }[],
  values: Record<string, unknown>,
  flattenQuestions: (sec: { questions?: QuestionSchema[]; subsections?: unknown[] }) => QuestionSchema[]
): QuestionSchema[] {
  return flatSections
    .filter((s) => evaluateShowIf(s.showIf, values))
    .flatMap((s) =>
      flattenQuestions(s as { questions?: QuestionSchema[]; subsections?: unknown[] }).filter((q) =>
        evaluateShowIf(q.showIf, values)
      )
    );
}
