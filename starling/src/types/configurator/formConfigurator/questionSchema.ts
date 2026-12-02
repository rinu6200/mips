import { FieldType } from "./fieldTypes";
import { ShowIfCondition } from "../showIfConditionSchema";
import { ValidationRule } from "./validationRuleSchema";

export interface QuestionSchema {
  id: string;
  label: string;
  type: FieldType;
  options?: string[];
  showIf?: ShowIfCondition[];
  validation?: ValidationRule;
  visibilityMode?: "hidden" | "disabled";
  placeholder?: string;
  helpText?: string;
  infoText?: string;
  /** Static adornment before the control (e.g. "0x"). */
  prefix?: string;
  /** Static adornment after the control (e.g. "0000"). */
  suffix?: string;
  defaultValue?: string | number | boolean | null;
  exportType?: "string" | "number" | "yesno";
  exportedHiddenValue?: string | number | boolean | null;
  /** For type "calculated": field ids used to compute this value. Formula lives in formCalculationsRegistry. */
  dependsOn?: string[];
}