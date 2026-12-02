"use client";

import React from 'react';

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface ListItemProps {
  icon?: React.ReactNode | React.ElementType;
  iconColor?: string;
  iconBgColor?: string;
  iconClassName?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  actionClassName?: string;
  rightElement?: React.ReactNode; // backwards compatibility
  interactive?: boolean;
  variant?: "divider" | "amber" | "plain";
  spacing?: "default" | "compact" | "wide";
  align?: "center" | "start";
  onClick?: () => void;
  className?: string; // backwards compatibility
  truncateTitle?: boolean;
}

export const ListItem: React.FC<ListItemProps> = ({
  icon,
  iconColor = "text-brand-primary",
  iconBgColor = "bg-brand-primary/10",
  iconClassName,
  title,
  subtitle,
  description,
  action,
  actionClassName,
  rightElement,
  interactive = true,
  variant = "divider",
  spacing = "default",
  align = "center",
  onClick,
  className,
  truncateTitle = true
}) => {
  const renderIcon = () => {
    if (!icon) return null;

    // If it's a React element (not a component type)
    if (React.isValidElement(icon)) {
      return (
        <div className={cx(
          "p-1.5 sm:p-2 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-lg shrink-0 transition-transform group-hover:scale-105",
          iconBgColor,
          iconClassName
        )}>
          {icon}
        </div>
      );
    }

    // If it's a component type (like a Lucide icon or a functional component)
    const Icon = icon as React.ElementType;
    return (
      <div className={cx(
        "p-1.5 sm:p-2 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center rounded-lg shrink-0 transition-transform group-hover:scale-105",
        iconBgColor,
        iconClassName
      )}>
        <Icon className={cx("w-4 h-4 sm:w-5 sm:h-5", iconColor)} />
      </div>
    );
  };

  const spacingClasses = {
    default: "py-2 sm:py-2.5",
    compact: "py-1.5 sm:py-2.5",
    wide: "py-3 sm:py-5",
  }[spacing];

  const variantClasses = {
    divider: "border-b border-border last:border-0 hover:bg-neutral-10",
    amber: "border-b border-amber-200/30 last:border-0 hover:bg-amber-100/30",
    plain: "border-0 hover:bg-neutral-50",
  }[variant];

  return (
    <div
      className={cx(
        "flex flex-col sm:flex-row sm:justify-between px-3 sm:px-4 transition-all duration-200 group",
        align === "center" ? "sm:items-center" : "sm:items-start",
        spacingClasses,
        variantClasses,
        interactive ? "cursor-pointer active:scale-[0.98]" : "",
        className
      )}
      onClick={onClick}
    >
      <div className={cx(
        "flex gap-3 sm:gap-4 flex-1 min-w-0",
        align === "center" ? "items-center" : "items-start"
      )}>
        {renderIcon()}
        <div className="flex-1 min-w-0">
          <div className={cx(
            "flex flex-wrap gap-1.5 sm:gap-2 min-w-0",
            align === "center" ? "items-center" : "items-start"
          )}>
            <div className={cx(
              "text-xs sm:text-sm font-bold transition-colors",
              truncateTitle ? "truncate" : "whitespace-normal",
              variant === "amber" ? "text-amber-900" : "text-neutral-800"
            )}>
              {title}
            </div>
            {subtitle && (
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-brand-primary bg-brand-primary/10 px-1.5 py-0.5 rounded border border-brand-primary/20 shrink-0">
                {subtitle}
              </div>
            )}
          </div>
          {description && (
            <div className={cx(
              "text-[11px] sm:text-xs mt-0.5 truncate",
              variant === "amber" ? "text-amber-700/60" : "text-neutral-400"
            )}>
              {description}
            </div>
          )}
        </div>
      </div>
      {(action || rightElement) && (
        <div className={cx(
          "mt-2 sm:mt-0 sm:ml-4 shrink-0 sm:transition-transform sm:group-hover:translate-x-1",
          icon ? "pl-11 sm:pl-0" : "",
          actionClassName
        )}>
          {action || rightElement}
        </div>
      )}
    </div>
  );
};

