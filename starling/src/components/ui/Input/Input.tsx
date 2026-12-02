import { Heading, Text } from "../Typography/Typography";
import React from "react";
import { LucideIcon } from "lucide-react";
import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  error?: string;
  icon?: LucideIcon;
  iconPosition?: "left" | "right";
  containerClassName?: string;
  required?: boolean;
  size?: "sm" | "md" | "lg";
}

export const Input: React.FC<InputProps> = ({
  label,
  error,
  icon: Icon,
  iconPosition = "left",
  containerClassName = "",
  className = "",
  required,
  size = "md",
  ...props
}) => {
  const sizeClasses = {
    sm: {
      input: cx("py-2.5 px-3 text-xs rounded-lg", Icon && iconPosition === "left" ? "pl-9" : "", Icon && iconPosition === "right" ? "pr-9" : ""),
      iconContainer: iconPosition === "left" ? "left-3" : "right-3",
      icon: "w-3.5 h-3.5",
    },
    md: {
      input: cx("py-2.5 px-4 text-sm rounded-xl", Icon && iconPosition === "left" ? "pl-11" : "", Icon && iconPosition === "right" ? "pr-11" : ""),
      iconContainer: iconPosition === "left" ? "left-3.5" : "right-3.5",
      icon: "w-4 h-4",
    },
    lg: {
      input: cx("py-3.5 px-5 text-base rounded-2xl", Icon && iconPosition === "left" ? "pl-12" : "", Icon && iconPosition === "right" ? "pr-12" : ""),
      iconContainer: iconPosition === "left" ? "left-4" : "right-4",
      icon: "w-5 h-5",
    },
  };

  const currentSize = sizeClasses[size];

  return (
    <div className={cx("space-y-1.5", containerClassName)}>
      {label && (
        <Label required={required}>
          {label}
        </Label>
      )}
      <div className="relative group">
        {Icon && iconPosition === "left" && (
          <div className={cx("absolute top-1/2 -translate-y-1/2 pointer-events-none transition-colors group-focus-within:text-brand-primary", currentSize.iconContainer)}>
            <Icon className={cx("text-neutral-400", currentSize.icon)} />
          </div>
        )}
        <input
          className={cx(
            "w-full bg-card border border-border",
            currentSize.input,
            "focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary",
            "placeholder:text-neutral-400 transition-all text-foreground",
            "disabled:bg-muted disabled:text-neutral-500 disabled:cursor-not-allowed",
            error ? "border-status-danger focus:ring-status-danger/20 focus:border-status-danger" : "",
            className
          )}
          {...props}
        />
        {Icon && iconPosition === "right" && (
          <div className={cx("absolute top-1/2 -translate-y-1/2 pointer-events-none transition-colors group-focus-within:text-brand-primary", currentSize.iconContainer)}>
            <Icon className={cx("text-neutral-400", currentSize.icon)} />
          </div>
        )}
      </div>
      {error && (
        <Text variant="danger" size="xs" className="ml-1 font-bold">
          {error}
        </Text>
      )}
    </div>
  );
};
