import { Heading, Text } from "../Typography/Typography";
import React from "react";
import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  containerClassName?: string;
  required?: boolean;
}

export const Textarea: React.FC<TextareaProps> = ({
  label,
  error,
  containerClassName = "",
  className = "",
  required,
  ...props
}) => {
  return (
    <div className={cx("space-y-1.5", containerClassName)}>
      {label && (
        <Label required={required}>
          {label}
        </Label>
      )}
      <div className="relative group">
        <textarea
          className={cx(
            "w-full py-2.5 px-4 text-sm bg-card border border-border rounded-xl",
            "focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary",
            "placeholder:text-neutral-400 transition-all text-foreground min-h-[100px]",
            "disabled:bg-muted disabled:text-neutral-500 disabled:cursor-not-allowed",
            "resize-none",
            error ? "border-status-danger focus:ring-status-danger/20 focus:border-status-danger" : "",
            className
          )}
          {...props}
        />
      </div>
      {error && (
        <Text variant="danger" size="xs" className="ml-1 font-bold">
          {error}
        </Text>
      )}
    </div>
  );
};
