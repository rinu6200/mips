import { Heading, Text } from "../Typography/Typography";
import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  variant?: "default" | "flat" | "elevated" | "warning";
  fullHeight?: boolean;
  noBorder?: boolean;
  shadow?: "sm" | "md" | "lg" | "xl" | "none";
  flex?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = "default",
  fullHeight = false,
  noBorder = false,
  shadow = "none",
  flex = false,
  className = "",
  ...props
}) => {
  const baseStyles = "rounded-lg transition-all duration-300";
  const variants = {
    default: "bg-card dark:bg-card border-border dark:border-border",
    flat: "bg-neutral-50 dark:bg-card border-border dark:border-border",
    elevated: "bg-card dark:bg-card border-border dark:border-border",
    warning: "bg-[#FFFDE7] dark:bg-amber-950/30 border-amber-100/50 dark:border-amber-900/50 shadow-sm hover:shadow-md",
  };

  const shadowClasses = {
    none: "shadow-none",
    sm: "shadow-sm hover:shadow-md",
    md: "shadow-md hover:shadow-lg",
    lg: "shadow-lg hover:shadow-xl",
    xl: "shadow-xl hover:shadow-2xl",
  };

  return (
    <div
      className={cx(
        baseStyles,
        variants[variant],
        shadowClasses[shadow],
        fullHeight ? "h-full" : "",
        flex ? "flex flex-col" : "",
        noBorder ? "border-0" : "border",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const CardHeader: React.FC<{
  children: React.ReactNode;
  withBorder?: boolean;
  compact?: boolean;
  variant?: "default" | "flat";
  className?: string;
}> = ({
  children,
  withBorder = false,
  compact = false,
  variant = "default",
  className = ""
}) => {
    const variants = {
      default: "",
      flat: "bg-neutral-10 dark:bg-muted",
    };

    return (
      <div className={cx(
        "flex items-center justify-between gap-4 flex-wrap",
        variants[variant],
        compact ? "p-2.5" : "p-4",
        withBorder ? 'border-b border-border min-h-[75px]' : '',
        className
      )}>
        {children}
      </div>
    );
  };

export const CardTitle: React.FC<{
  children: React.ReactNode;
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  withBorder?: boolean;
  color?: "default" | "slate" | "amber";
  className?: string; // TODO: Refactor usage to standard props
}> = ({
  children,
  level = 4,
  withBorder = false,
  color = "default",
  className = ""
}) => {
    const borderStyle = withBorder ? 'pb-4 mb-4 border-b border-border' : '';
    const colorClasses = {
      default: "text-text-heading dark:text-neutral-800",
      slate: "text-neutral-800 dark:text-neutral-200",
      amber: "text-amber-800 dark:text-amber-200",
    };

    return (
      <Heading
        level={level}
        className={cx('m-0 font-bold', borderStyle, colorClasses[color], className)}
      >
        {children}
      </Heading>
    );
  };

export const CardContent: React.FC<{
  children: React.ReactNode;
  noPadding?: boolean;
  spacing?: "default" | "compact" | "loose" | "overview";
  layout?: "stack" | "flex" | "flex-center" | "flex-end" | "none";
  flex?: boolean;
  minHeight?: number | string;
  className?: string; // TODO: Refactor usage to standard props
}> = ({
  children,
  noPadding = false,
  spacing = "default",
  layout = "none",
  flex = false,
  minHeight,
  className = ""
}) => {
    const paddingClasses = noPadding ? "p-0" : {
      default: "p-4",
      compact: "p-4",
      loose: "p-8",
      overview: "pt-2 pb-10 px-6",
    }[spacing];

    const layoutClasses = {
      none: "",
      stack: "space-y-6",
      flex: "flex flex-col gap-6",
      "flex-center": "flex flex-col items-center",
      "flex-end": "flex flex-col justify-end",
    }[layout];

    return (
      <div
        className={cx(paddingClasses, layoutClasses, flex ? "flex-1 flex flex-col" : "", className)}
        style={minHeight ? { minHeight: typeof minHeight === 'number' ? `${minHeight}px` : minHeight } : {}}
      >
        {children}
      </div>
    );
  };

export const CardFooter: React.FC<{
  children: React.ReactNode;
  withBorder?: boolean;
  variant?: "default" | "flat";
}> = ({
  children,
  withBorder = true,
  variant = "default"
}) => {
    const variants = {
      default: "bg-card",
      flat: "bg-neutral-50 dark:bg-card",
    };

    return (
      <div className={cx(
        "px-4 md:px-6 py-4 flex items-center gap-3",
        variants[variant],
        withBorder ? 'border-t border-border dark:border-border' : ''
      )}>
        {children}
      </div>
    );
  };
