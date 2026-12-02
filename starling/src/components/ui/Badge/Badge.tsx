import React from "react";
import { LucideIcon } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export type BadgeVariant =
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral"
  | "purple"
  | "violet"
  | "pink"
  | "blue"
  | "teal"
  | "amber"
  | "dark"
  // Light / pastel variants
  | "primary-light"
  | "success-light"
  | "warning-light"
  | "danger-light"
  | "info-light"
  | "violet-light"
  | "blue-light"
  | "teal-light"
  | "amber-light";

interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  icon?: LucideIcon;
  className?: string; // Keep for internal use only
  size?: "xs" | "sm" | "md" | "lg";
  uppercase?: boolean;
  noBorder?: boolean;
  style?: React.CSSProperties;
  notification?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = "neutral",
  icon: Icon,
  className = "whitespace-nowrap",
  size = "md",
  uppercase = false,
  noBorder = false,
  style,
  notification = false
}) => {
  const variants: Record<BadgeVariant, string> = {
    primary: "text-white bg-brand-primary border-brand-primary",
    success: "text-white bg-status-success border-status-success",
    warning: "text-white bg-status-warning border-status-warning",
    danger: "text-white bg-status-danger border-status-danger",
    info: "text-white bg-status-info border-status-info",
    neutral: "text-neutral-700 bg-neutral-50 border-neutral-200",
    purple: "text-white bg-accent-purple border-accent-purple",
    violet: "text-white bg-accent-violet border-accent-violet",
    pink: "text-white bg-accent-pink border-accent-pink",
    blue: "text-white bg-accent-blue border-accent-blue",
    teal: "text-white bg-accent-teal border-accent-teal",
    amber: "text-white bg-status-warning border-status-warning",
    dark: "text-white bg-neutral-700 border-neutral-700",
    // Light / pastel variants
    "primary-light": "text-brand-primary bg-brand-primary/10 border-brand-primary/20 dark:text-brand-primary dark:bg-brand-primary/20 dark:border-brand-primary/30",
    "success-light": "text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-950/30 dark:border-emerald-800/30",
    "warning-light": "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/30 dark:border-amber-800/30",
    "danger-light": "text-red-600 bg-red-50 border-red-200 dark:text-red-400 dark:bg-red-950/30 dark:border-red-900/30",
    "info-light": "text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-400 dark:bg-sky-950/30 dark:border-sky-800/30",
    "violet-light": "text-violet-700 bg-violet-50 border-violet-200 dark:text-violet-400 dark:bg-violet-950/30 dark:border-violet-800/30",
    "blue-light": "text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-400 dark:bg-blue-950/30 dark:border-blue-800/30",
    "teal-light": "text-teal-700 bg-teal-50 border-teal-200 dark:text-teal-400 dark:bg-teal-950/30 dark:border-teal-800/30",
    "amber-light": "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-400 dark:bg-amber-950/30 dark:border-amber-800/30",
  };

  const sizes = {
    xs: "px-1.5 py-0.5 text-[9px] tracking-wider",
    sm: "px-2.5 py-0.5 text-[10px]",
    md: "px-3 py-1 text-xs",
    lg: "px-4 py-1.5 text-sm font-semibold",
  };

  return (
    <span
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-full font-bold",
        noBorder ? "" : "border",
        variants[variant],
        sizes[notification ? "xs" : size],
        uppercase ? "uppercase" : "",
        notification ? "absolute -top-2 -right-2 ring-2 ring-white shadow-sm z-10" : "",
        className
      )}
      style={style}
    >
      {Icon && <Icon className={size === "xs" ? "w-2.5 h-2.5" : "w-3 h-3"} />}
      {typeof children === "string"
        ? children.replace(/\b\w+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        : children}
    </span>
  );
};
