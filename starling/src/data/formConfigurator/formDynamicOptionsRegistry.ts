import { M8500_IP } from './M8500';
import {
  dynamicDependsOn as m8500DynamicDependsOn,
  getDynamicOptions as m8500GetDynamicOptions,
} from './M8500/m8500_dynamicOptions';
import { S8200_IP } from './S8200';
import {
  dynamicDependsOn as s8200DynamicDependsOn,
  getDynamicOptions as s8200GetDynamicOptions,
} from './S8200/s8200_dynamicOptions';

type DynamicOptionsFn = (
  questionId: string,
  values: Record<string, unknown>
) => string[] | undefined;

const dynamicOptionsByForm: Record<string, DynamicOptionsFn> = {
  [M8500_IP.formId]: m8500GetDynamicOptions,
  [S8200_IP.formId]: s8200GetDynamicOptions,
};

const dynamicDependsOnByForm: Record<string, Record<string, string[]>> = {
  [M8500_IP.formId]: m8500DynamicDependsOn,
  [S8200_IP.formId]: s8200DynamicDependsOn,
};

/**
 * Get options for a question when it uses dynamic options (e.g. depends on another field).
 * Returns undefined when the form or question has no dynamic options; caller should use static options.
 */
export function getDynamicOptions(
  formId: string,
  questionId: string,
  values: Record<string, unknown>
): string[] | undefined {
  return dynamicOptionsByForm[formId]?.(questionId, values);
}

/**
 * Get the field IDs that control the dynamic options for a given question.
 * Returns undefined when the question has no dynamic options.
 */
export function getDynamicDependsOn(
  formId: string,
  questionId: string
): string[] | undefined {
  return dynamicDependsOnByForm[formId]?.[questionId];
}
