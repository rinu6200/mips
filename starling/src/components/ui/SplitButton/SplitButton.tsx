"use client";

import React from "react";
import { ChevronDown, LucideIcon } from "lucide-react";
import { Dropdown } from "../Dropdown/Dropdown";

interface SplitButtonItem {
  label: string;
  onClick?: () => void;
  icon?: LucideIcon;
  variant?: "default" | "danger" | "brand";
}

interface SplitButtonProps {
  label: string;
  onClick?: () => void;
  variant?:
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
  | "orange"
  | "secondary"
  | "outline"
  | "ghost"
  | "action"
  | "default";
  size?: "xs" | "sm" | "md" | "lg";
  items: SplitButtonItem[];
  className?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  isLoading?: boolean;
  dropdownHeader?: string;
}

const badgeStyles: Record<string, string> = {
  primary: "text-brand-primary bg-brand-primary/10 border-brand-primary/30 hover:bg-brand-primary/20",
  success: "text-status-success bg-status-success/10 border-status-success/30 hover:bg-status-success/20",
  warning: "text-status-warning bg-status-warning/10 border-status-warning/30 hover:bg-status-warning/20",
  danger: "text-status-danger bg-status-danger/10 border-status-danger/30 hover:bg-status-danger/20",
  info: "text-status-info bg-status-info/10 border-status-info/30 hover:bg-status-info/20",
  neutral: "text-neutral-600 dark:text-white-100 bg-neutral-200/10 dark:bg-neutral-200/10 border-neutral-200 dark:border-neutral-200 hover:bg-neutral-200/20",
  purple: "text-accent-purple bg-accent-purple/10 border-accent-purple/30 hover:bg-accent-purple/20",
  violet: "text-accent-violet bg-accent-violet/10 border-accent-violet/30 hover:bg-accent-violet/20",
  pink: "text-accent-pink bg-accent-pink/10 border-accent-pink/30 hover:bg-accent-pink/20",
  blue: "text-accent-blue bg-accent-blue/10 border-accent-blue/30 hover:bg-accent-blue/20",
  teal: "text-accent-teal bg-accent-teal/10 border-accent-teal/30 hover:bg-accent-teal/20",
  amber: "text-status-warning bg-status-warning/10 border-status-warning/30 hover:bg-status-warning/20",
  dark: "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-700 border-neutral-300 dark:border-neutral-600 hover:bg-neutral-300 dark:hover:bg-neutral-600",
  orange: "text-orange-500 dark:text-orange-400 bg-orange-500/10 dark:bg-orange-500/10 border-orange-500/30 dark:border-orange-500/30 hover:bg-orange-500/20",

  // Fallbacks for standard button variants to badge-like styles
  secondary: "text-neutral-800 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700",
  outline: "text-brand-primary bg-transparent border-brand-primary hover:bg-brand-primary/10",
  ghost: "text-neutral-600 bg-transparent border-transparent hover:bg-neutral-100",
  action: "text-brand-primary bg-brand-primary/10 border-brand-primary/20 hover:bg-brand-primary/20",
  default: "text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700",
};

const sizes = {
  xs: "px-2 py-1 text-[10px] font-normal tracking-widest",
  sm: "px-4 py-2 text-xs",
  md: "px-6 py-2.5 text-sm",
  lg: "px-8 py-3 text-base",
};

export const SplitButton: React.FC<SplitButtonProps> = ({
  label,
  onClick,
  variant = "primary",
  size = "md",
  items,
  className = "",
  icon: Icon,
  disabled = false,
  isLoading = false,
  dropdownHeader,
}) => {
  const baseStyles = "inline-flex items-center justify-center font-bold transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none";
  const sizeClass = sizes[size] || sizes.md;
  const styleClass = badgeStyles[variant] || badgeStyles.primary;

  return (
    <div className={`inline-flex items-stretch transition-all ${className}`}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || isLoading}
        className={`${baseStyles} ${styleClass} ${sizeClass} rounded-r-none border-r-0 px-6 rounded-l-xl border`}
      >
        {isLoading && (
          <span className="w-4 h-4 mr-2 border-2 border-current border-t-transparent rounded-full animate-spin" />
        )}
        {!isLoading && Icon && (
          <Icon className={`shrink-0 ${size === "xs" ? "w-3 h-3 mr-1" : "w-4 h-4 mr-2"}`} />
        )}
        {label}
      </button>
      <Dropdown
        className="flex items-stretch"
        disabled={disabled}
        header={
          dropdownHeader ? (
            <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500 select-none">
              {dropdownHeader}
            </div>
          ) : undefined
        }
        trigger={
          <button
            type="button"
            disabled={disabled}
            className={`${baseStyles} ${styleClass} rounded-l-none px-2 rounded-r-xl border h-full flex items-center justify-center`}
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        }
        items={items.map((item) => ({
          ...item,
          onClick: item.onClick,
        }))}
      />
    </div>
  );
};
