import { M8500_IP } from './M8500';
import { getCalculatedValue as m8500GetCalculatedValue } from './M8500/m8500_calculated';

type CalculatorFn = (
  questionId: string,
  values: Record<string, unknown>
) => string | number | undefined;

const calculators: Record<string, CalculatorFn> = {
  [M8500_IP.formId]: m8500GetCalculatedValue,
};

/**
 * Compute value for a calculated question. Used by FormRenderer to sync calculated
 * fields into form state. Returns undefined when the form or question has no calculator.
 */
export function getCalculatedValue(
  formId: string,
  questionId: string,
  values: Record<string, unknown>
): string | number | undefined {
  return calculators[formId]?.(questionId, values);
}
