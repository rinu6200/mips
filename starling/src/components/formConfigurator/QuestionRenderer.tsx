"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { QuestionSchema } from "@/types/configurator/formConfigurator/questionSchema";
import { evaluateShowIf } from "@/utils/formConfigurator/formLogic";
import { customValidators } from "@/utils/formConfigurator/formValidatorRegistry";
import { getDynamicOptions } from "@/data/formConfigurator/formDynamicOptionsRegistry";
import { useEffect } from "react";
import { InformationCircleIcon } from "@heroicons/react/24/outline";

export default function QuestionRenderer({
  question: q,
  formId,
}: {
  question: QuestionSchema;
  formId?: string;
}) {
  const { control, setValue } = useFormContext();
  const values = useWatch();
  const isConditionMet = evaluateShowIf(q.showIf, values);

  const shouldRestoreDefault = !isConditionMet && q.defaultValue !== undefined;

  const staticOptions = q.options ?? [];
  const dynamicOptions =
    formId != null
      ? getDynamicOptions(formId, q.id, values as Record<string, unknown>)
      : undefined;
  const options = dynamicOptions ?? staticOptions;

  /* Restore defaults when field becomes hidden */
  useEffect(() => {
    if (shouldRestoreDefault) {
      setValue(q.id, q.defaultValue, { shouldValidate: false });
    }
  }, [shouldRestoreDefault, q.defaultValue, q.id, setValue]);

  /* When dynamic options change and current value is not in the new list, reset to first option */
  useEffect(() => {
    if (!isConditionMet || (q.type !== "select" && q.type !== "radio") || options.length === 0) return;
    const current = values?.[q.id];
    if (current != null && current !== "" && !options.includes(String(current))) {
      setValue(q.id, options[0], { shouldValidate: false });
    }
  }, [isConditionMet, q.id, q.type, options, values, setValue]);

  if (!isConditionMet) return null;

  /** Build validation rules */
  function buildValidationRules(q: QuestionSchema, values: Record<string, any>) {
    const rules: any = {};
    if (q.validation?.required) rules.required = q.validation.required;
    if (q.validation?.min !== undefined)
      rules.min = { value: q.validation.min, message: `Value must be at least ${q.validation.min}` };
    if (q.validation?.max !== undefined)
      rules.max = { value: q.validation.max, message: `Value cannot exceed ${q.validation.max}` };
    if (q.validation?.minLength !== undefined)
      rules.minLength = { value: q.validation.minLength, message: `Min length ${q.validation.minLength}` };
    if (q.validation?.maxLength !== undefined)
      rules.maxLength = { value: q.validation.maxLength, message: `Max length ${q.validation.maxLength}` };
    if (q.validation?.pattern)
      rules.pattern = { value: new RegExp(q.validation.pattern), message: q.validation.message ?? "Invalid format" };

    // Custom validators
    if (q.validation?.customValidate) {
      const validators = Array.isArray(q.validation.customValidate)
        ? q.validation.customValidate
        : [q.validation.customValidate];

      const validateObj: Record<string, (value: any) => boolean | string> = {};

      validators.forEach((key) => {
        const fn = customValidators[key];
        // Merge the value under validation so cross-field rules aren't stale mid-change
        if (fn) validateObj[key] = (value) => fn(value, { ...values, [q.id]: value });
      });

      if (Object.keys(validateObj).length > 0) {
        rules.validate = validateObj;
      }
    }

    return rules;
  }

  const rules = q.type === "calculated" ? {} : buildValidationRules(q, values);

  const inputClassName =
    "w-full rounded border border-border bg-card p-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary/30";

  return (
    <div className="">

      {/* ------ ROW WRAPPER (Responsive: vertical on mobile, horizontal on desktop) ------ */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:gap-4">

        {/* LABEL */}
        <label className="sm:w-3/5 font-medium mb-2 sm:mb-0 pt-1 text-foreground flex items-center gap-1.5">
          <span>{q.label}</span>
          {q.infoText && (
            <span className="relative inline-flex flex-shrink-0 group/info">
              <InformationCircleIcon className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden />
              <span
                className="
                  pointer-events-none absolute left-1/2 top-full z-20 mt-2 w-max max-w-64
                  -translate-x-1/2

                  rounded-lg border border-border bg-card
                  px-3 py-2 text-xs text-muted-foreground shadow-lg

                  opacity-0 invisible transition
                  duration-200  delay-75 ease-out

                  group-hover/info:visible
                  group-hover/info:opacity-100
                "
              >
                {q.infoText}
              </span>
            </span>
          )}
        </label>

        {/* INPUT + ERROR + HELP */}
        <div className="sm:w-2/5">
          <Controller
            name={q.id}
            control={control}
            rules={rules}
            render={({ field, fieldState }) => {
              switch (q.type) {
                case "calculated":
                  return (
                    <input
                      type="text"
                      value={field.value ?? ""}
                      readOnly
                      disabled
                      className="w-full cursor-not-allowed rounded border border-border bg-muted p-2 text-muted-foreground dark:bg-neutral-200"
                      aria-label={q.label}
                    />
                  );

                case "select":
                  return (
                    <>
                      <select
                        {...field}
                        className={inputClassName}
                      >
                        <option value="">Select...</option>
                        {options.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>

                      {fieldState.error && (
                        <p className="text-destructive text-sm mt-1">
                          {fieldState.error.message}
                        </p>
                      )}
                    </>
                  );

                case "radio":
                  return (
                    <>
                      <div className="flex flex-wrap gap-4">
                        {options.map((opt) => (
                          <label key={opt} className="inline-flex items-center gap-2 text-foreground">
                            <input
                              type="radio"
                              value={opt}
                              checked={field.value === opt}
                              onChange={(e) => field.onChange(e.target.value)}
                              className="h-4 w-4 shrink-0 cursor-pointer accent-sky-600"
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>

                      {fieldState.error && (
                        <p className="text-destructive text-sm mt-1">
                          {fieldState.error.message}
                        </p>
                      )}
                    </>
                  );

                case "textarea":
                  return (
                    <>
                      <textarea
                        {...field}
                        placeholder={q.placeholder}
                        className={inputClassName}
                      />

                      {fieldState.error && (
                        <p className="text-destructive text-sm mt-1">
                          {fieldState.error.message}
                        </p>
                      )}
                    </>
                  );

                default:
                  // text, number, email, date, etc.
                  return (
                    <>
                      <div className={q.prefix || q.suffix ? "flex items-center gap-2" : undefined}>
                        {q.prefix ? (
                          <span className="shrink-0 font-mono text-sm text-muted-foreground">{q.prefix}</span>
                        ) : null}
                        <input
                          {...field}
                          value={field.value ?? ""}
                          type={q.type}
                          placeholder={q.placeholder}
                          className={q.prefix || q.suffix ? `${inputClassName} flex-1 font-mono` : inputClassName}
                        />
                        {q.suffix ? (
                          <span className="shrink-0 font-mono text-sm text-muted-foreground">{q.suffix}</span>
                        ) : null}
                      </div>

                      {fieldState.error && (
                        <p className="text-destructive text-sm mt-1">
                          {fieldState.error.message}
                        </p>
                      )}
                    </>
                  );
              }
            }}
          />

          {q.helpText && (
            <p className="text-xs text-muted-foreground mt-1">{q.helpText}</p>
          )}
        </div>
      </div>
    </div>
  );
}
