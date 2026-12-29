import React, { useId } from "react";
import { Label } from "../Label/Label";
import { Text } from "../Typography/Typography";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface RadioOption {
  label: string;
  value: any;
  disabled?: boolean;
}

export interface RadioGroupProps {
  id?: string;
  name?: string;
  label?: string;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  required?: boolean;
  error?: string;
  options: RadioOption[];
  value: any;
  onChange: (value: any) => void;
  direction?: "horizontal" | "vertical";
  className?: string;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({
  id,
  name,
  label,
  ariaLabelledBy,
  ariaLabel,
  required,
  error,
  options,
  value,
  onChange,
  direction = "vertical",
  className = "",
}) => {
  const generatedId = useId();
  const groupName = name || id || `radio-${generatedId}`;
  const labelId = `${groupName}-label`;

  return (
    <div className={cx("space-y-1.5", className)}>
      {label && <Label id={labelId} required={required}>{label}</Label>}
      <div
        id={id}
        role="radiogroup"
        aria-labelledby={label ? labelId : ariaLabelledBy}
        aria-label={!label && !ariaLabelledBy ? ariaLabel : undefined}
        aria-required={required || undefined}
        className={cx(
          "flex gap-4",
          direction === "vertical" ? "flex-col" : "flex-row"
        )}
      >
        {options.map((option, idx) => (
          <Label
            key={idx}
            htmlFor={`${groupName}-${idx}`}
            className={cx(
              "flex items-center gap-2 cursor-pointer group transition-all",
              option.disabled && "opacity-50 cursor-not-allowed"
            )}
          >
            <div className="relative">
              <input
                id={`${groupName}-${idx}`}
                name={groupName}
                type="radio"
                className="sr-only"
                checked={value === option.value}
                onChange={() => !option.disabled && onChange(option.value)}
                disabled={option.disabled}
              />

              {/* Outer Circle */}
              <div
                className={cx(
                  "w-5 h-5 rounded-full border-2 transition-all duration-200",
                  value === option.value
                    ? "border-brand-primary bg-card ring-4 ring-brand-primary/10 shadow-sm shadow-brand-primary/20  dark:ring-brand-primary/20"
                    : "border-border bg-card group-hover:border-brand-primary/50 dark:group-hover:border-brand-primary/60"
                )}
              />

              {/* Inner Dot */}
              <div
                className={cx(
                  "absolute inset-0 m-auto w-2 h-2 rounded-full transition-transform duration-200",
                  value === option.value
                    ? "bg-brand-primary scale-100"
                    : "scale-0"
                )}
              />
            </div>
            {option.label}
          </Label>
        ))}
      </div>
      {error && (
        <Text variant="danger" size="xs" className="ml-1 font-bold">
          {error}
        </Text>
      )}
    </div>
  );
};