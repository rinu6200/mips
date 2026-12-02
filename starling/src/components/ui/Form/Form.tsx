import React from "react";
import { Heading, Text } from "../Typography/Typography";

import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface FormProps extends React.FormHTMLAttributes<HTMLFormElement> {
  layout?: "vertical" | "horizontal";
}

export const Form: React.FC<FormProps> = ({ children, layout = "vertical", className = "", ...props }) => {
  return (
    <form className={cx("space-y-6", className)} {...props}>
      {children}
    </form>
  );
};

export const FormItem: React.FC<{
  label?: string;
  error?: string;
  description?: string;
  required?: boolean;
  className?: string; // Keep for internal use only
  children: React.ReactNode;
}> = ({ label, error, description, required, className = "", children }) => (
  <div className={cx("space-y-1.5 w-full", className)}>
    {label && (
      <Label required={required}>
        {label}
      </Label>
    )}
    <div className="w-full">
      {children}
    </div>
    {description && (
      <Text size="xs" color="neutral-400" weight="medium" className="ml-1 block">
        {description}
      </Text>
    )}
    {error && (
      <Text variant="danger" size="xs" weight="bold" className="ml-1 block">
        {error}
      </Text>
    )}
  </div>
);

export const FormSection: React.FC<{
  title?: string;
  description?: string;
  children: React.ReactNode;
  noBorderTopOnDesktop?: boolean;
  className?: string;
}> = ({ title, description, children, noBorderTopOnDesktop = false, className = "" }) => (
  <div className={cx(
    "space-y-4 border-t border-border pt-6 mt-6 first:border-0 first:pt-0 first:mt-0",
    noBorderTopOnDesktop ? "lg:border-t-0 lg:pt-0 lg:mt-0" : "",
    className
  )}>
    {title && <Heading level={4}>{title}</Heading>}
    {description && <Text variant="muted" size="sm" className="mb-4 block">{description}</Text>}
    <div className="space-y-6">
      {children}
    </div>
  </div>
);
