import React, { ElementType, HTMLAttributes } from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface HeadingProps extends HTMLAttributes<HTMLHeadingElement> {
  level?: 1 | 2 | 3 | 4 | 5 | 6;
  color?: "neutral-900" | "neutral-500" | "neutral-400" | "primary" | "default";
  margin?: string | number;
  tracking?: "tighter" | "tight" | "normal" | "wide" | "wider" | "widest";
}

export const Heading: React.FC<HeadingProps> = ({
  level = 1,
  color = "neutral-900",
  margin,
  tracking,
  className = "",
  children,
  ...props
}) => {
  const Component: ElementType = `h${level}`;

  const sizeClasses: Record<number, string> = {
    1: "text-xl md:text-2xl",
    2: "text-lg md:text-xl",
    3: "text-md md:text-lg",
    4: "text-sm md:text-base",
    5: "text-xs md:text-sm",
    6: "text-xs md:text-xs",
  };

  const colorClasses = {
    "neutral-900": "text-neutral-900 dark:text-neutral-800",
    "neutral-500": "text-neutral-500 dark:text-muted-foreground",
    "neutral-400": "text-neutral-400 dark:text-muted-foreground",
    "primary": "text-brand-primary",
    "default": "text-text-heading dark:text-neutral-800",
  }[color];

  const trackingClasses = tracking ? {
    tighter: "tracking-tighter",
    tight: "tracking-tight",
    normal: "tracking-normal",
    wide: "tracking-wide",
    wider: "tracking-wider",
    widest: "tracking-widest",
  }[tracking] : "";

  return (
    <Component
      className={cx("font-medium m-0", sizeClasses[level], colorClasses, trackingClasses, className)}
      style={margin ? { marginBottom: typeof margin === 'number' ? `${margin}px` : margin } : {}}
      {...props}
    >
      {children}
    </Component>
  );
};

export interface TextProps extends HTMLAttributes<HTMLElement> {
  variant?: "default" | "muted" | "success" | "warning" | "danger" | "info" | "white" | "primary" | "purple" | "blue" | "violet" | "teal" | "amber";
  color?: "neutral-900" | "neutral-600" | "neutral-500" | "neutral-400" | "neutral-300" | "neutral-200" | "neutral-100" | "primary" | "white" | "success" | "warning" | "danger" | "info" | "purple" | "blue" | "violet" | "teal" | "amber" | "red";
  as?: "p" | "span" | "div";
  size?: "xs" | "sm" | "base" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "5xl";
  weight?: "normal" | "medium" | "semibold" | "bold" | "black";
  display?: "block" | "inline-block" | "inline" | "flex";
  leading?: "none" | "tight" | "snug" | "normal" | "relaxed" | "loose";
  tracking?: "tighter" | "tight" | "normal" | "wide" | "wider" | "widest";
  uppercase?: boolean;
  italic?: boolean;
  maxWidth?: string | number;
  truncate?: boolean;
}

export const Text: React.FC<TextProps> = ({
  variant = "default",
  color,
  as: Component = "span",
  size = "base",
  weight = "normal",
  display,
  leading,
  tracking,
  uppercase = false,
  italic = false,
  maxWidth,
  truncate = false,
  className = "",
  children,
  ...props
}) => {
  const variantClasses: Record<string, string> = {
    default: "text-neutral-900 dark:text-neutral-800",
    muted: "text-neutral-400 dark:text-muted-foreground",
    success: "text-status-success",
    warning: "text-status-warning",
    danger: "text-status-danger",
    info: "text-status-info",
    white: "text-white",
    primary: "text-brand-primary",
    purple: "text-accent-purple",
    blue: "text-accent-blue",
    violet: "text-accent-violet",
    teal: "text-accent-teal",
    amber: "text-amber-700",
  };

  const colorClasses = color ? {
    "neutral-900": "text-neutral-900 dark:text-neutral-800",
    "neutral-600": "text-neutral-600 dark:text-neutral-400",
    "neutral-500": "text-neutral-500 dark:text-muted-foreground",
    "neutral-400": "text-neutral-400 dark:text-muted-foreground",
    "neutral-300": "text-neutral-300 dark:text-neutral-500",
    "neutral-200": "text-neutral-200 dark:text-neutral-600",
    "neutral-100": "text-neutral-100 dark:text-neutral-700",
    "primary": "text-brand-primary",
    "white": "text-white",
    "success": "text-status-success",
    "warning": "text-status-warning",
    "danger": "text-status-danger",
    "info": "text-status-info",
    "purple": "text-accent-purple",
    "blue": "text-accent-blue",
    "violet": "text-accent-violet",
    "teal": "text-accent-teal",
    "amber": "text-amber-700",
    "red": "text-red-500",
  }[color] : "";

  const sizeClasses: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    base: "text-base",
    lg: "text-lg",
    xl: "text-xl",
    "2xl": "text-2xl",
    "3xl": "text-3xl",
    "4xl": "text-4xl",
    "5xl": "text-5xl",
  };

  const weightClasses = {
    normal: "font-normal",
    medium: "font-medium",
    semibold: "font-semibold",
    bold: "font-bold",
    black: "font-black",
  }[weight];

  const leadingClasses = leading ? {
    none: "leading-none",
    tight: "leading-tight",
    snug: "leading-snug",
    normal: "leading-normal",
    relaxed: "leading-relaxed",
    loose: "leading-loose",
  }[leading] : "";

  const trackingClasses = tracking ? {
    tighter: "tracking-tighter",
    tight: "tracking-tight",
    normal: "tracking-normal",
    wide: "tracking-wide",
    wider: "tracking-wider",
    widest: "tracking-widest",
  }[tracking] : "";

  return (
    <Component
      className={cx(
        "m-0",
        sizeClasses[size],
        colorClasses || variantClasses[variant],
        weightClasses,
        leadingClasses,
        trackingClasses,
        display,
        uppercase ? "uppercase" : "",
        italic ? "italic" : "",
        truncate ? "truncate" : "",
        className
      )}
      style={maxWidth ? { maxWidth: typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth } : {}}
      {...props}
    >
      {children}
    </Component>
  );
};

export const Title = Heading;
