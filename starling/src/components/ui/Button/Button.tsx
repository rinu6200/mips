import React from "react";
import { LucideIcon } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "action" | "success" | "default" | "info" | "violet";
  size?: "xs" | "sm" | "md" | "lg" | "header";
  icon?: LucideIcon;
  iconPosition?: "left" | "right";
  isLoading?: boolean;
  fullWidth?: boolean;
  pill?: boolean;
  withShadow?: boolean;
  uppercase?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  icon: Icon,
  iconPosition = "left",
  isLoading = false,
  fullWidth = false,
  pill = false,
  withShadow = false,
  uppercase = false,
  children,
  className = "",
  disabled,
  type = "button",
  ...props
}) => {
  const baseStyles = "inline-flex items-center justify-center font-bold transition-all active:scale-95 disabled:opacity-50 disabled:pointer-events-none";
  const variants = {
    primary: "bg-brand-primary border border-brand-primary text-white hover:opacity-90 shadow-sm transition-all duration-200 hover:shadow-[0_15px_10px_-10px_rgba(255,96,18,0.8)] dark:hover:shadow-[0_20px_10px_-10px_rgba(0,0,0,0.8)]",
    secondary: "bg-neutral-800 border border-neutral-800 dark:bg-neutral-200 border border-border text-white dark:text-neutral-800 hover:bg-neutral-900 shadow-sm",
    outline: "bg-card border border-brand-primary text-brand-primary hover:bg-neutral-10 shadow-sm",
    ghost: "bg-transparent border border-transparent text-neutral-600 hover:bg-neutral-10",
    success: "bg-green-600 border border-green-600 text-white hover:bg-green-700 shadow-sm",
    danger: "bg-red-600 border border-red-600 text-white hover:bg-red-700 shadow-sm",
    action: "bg-brand-primary/10 border border-brand-primary/10 text-brand-primary hover:bg-brand-primary/20",
    default: "bg-neutral-10 border border-border text-neutral-900 hover:bg-neutral-50",
    info: "bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 shadow-sm",
    violet: "bg-accent-violet/10 border border-accent-violet/20 text-accent-violet hover:bg-accent-violet/20 shadow-sm",
  };

  const sizes = {
    xs: "px-2 py-1 text-[10px] font-normal tracking-widest",
    sm: "px-4 py-2.5 text-xs",
    md: "px-6 py-2.5 text-sm",
    lg: "px-8 py-3 text-base",
    header: "px-6 py-2.5 text-sm rounded-xl font-bold",
  };

  const roundedClass = pill ? "rounded-full" : size === "header" ? "rounded-xl" : "rounded-lg";
  const shadowClass = withShadow ? "shadow-md hover:shadow-lg" : "";

  const isIconOnly = !children && !!Icon;

  return (
    <button
      className={cx(
        baseStyles,
        variants[variant],
        isIconOnly ? "px-2.5 py-2.5" : sizes[size],
        roundedClass,
        shadowClass,
        fullWidth ? "w-full" : "",
        uppercase ? "uppercase" : "",
        className
      )}
      disabled={disabled || isLoading}
      type={type}
      {...props}
    >
      {isLoading && (
        <span className={cx("w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin", !isIconOnly && "mr-2")} />
      )}
      {!isLoading && Icon && iconPosition === "left" && (
        <Icon className={cx("shrink-0", isIconOnly ? (size === "xs" ? "w-3 h-3" : "w-4 h-4") : (size === "xs" ? "w-3 h-3 mr-1" : "w-4 h-4 mr-2"))} />
      )}
      {children}
      {!isLoading && Icon && iconPosition === "right" && (
        <Icon className={cx("shrink-0", isIconOnly ? (size === "xs" ? "w-3 h-3" : "w-4 h-4") : (size === "xs" ? "w-3 h-3 ml-1" : "w-4 h-4 ml-2"))} />
      )}
    </button>
  );
};
