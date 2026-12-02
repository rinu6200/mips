import React from "react";
import {
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  X,
  LucideIcon
} from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface AlertProps {
  variant?: "success" | "warning" | "danger" | "info" | "neutral";
  title?: string;
  description?: string;
  onClose?: () => void;
  className?: string;
  children?: React.ReactNode;
}

const icons: Record<string, LucideIcon> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
  info: Info,
};

export const Alert: React.FC<AlertProps> = ({
  variant = "info",
  title,
  description,
  onClose,
  className = "",
  children
}) => {
  const Icon = icons[variant];

  const variantClasses = {
    success: "bg-status-success/10 border-status-success/20 text-status-success",
    warning: "bg-status-warning/10 border-status-warning/20 text-status-warning",
    danger: "bg-status-danger/10 border-status-danger/20 text-status-danger",
    info: "bg-status-info/10 border-status-info/20 text-status-info",
    neutral: "bg-neutral-10 border-neutral-200 text-neutral-900",
  };

  const iconClasses = {
    success: "text-status-success",
    warning: "text-status-warning",
    danger: "text-status-danger",
    info: "text-status-info",
    neutral: "text-neutral-900",
  }

  return (
    <div
      className={cx(
        "relative w-full rounded-2xl border p-4 transition-all duration-300",
        variantClasses[variant],
        className
      )}
      role="alert"
    >
      <div className="flex items-start gap-4">
        {Icon && (
          <div className="mt-0.5">
            <Icon className={cx("w-5 h-5", iconClasses[variant])} />
          </div>
        )}
        <div className="flex-1">
          {title && (
            <h5 className="mb-1 font-bold leading-none tracking-tight">
              {title}
            </h5>
          )}
          {description && (
            <div className="text-sm opacity-90 leading-relaxed font-medium">
              {description}
            </div>
          )}
          {children && (
            <div className="text-sm opacity-90 leading-relaxed mt-2 font-medium">
              {children}
            </div>
          )}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent hover:opacity-80 transition-opacity"
            aria-label="Close"
          >
            <X className="w-5 h-5 opacity-50" />
          </button>
        )}
      </div>
    </div>
  );
};
