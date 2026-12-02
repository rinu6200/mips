import React from "react";
import { LucideIcon } from "lucide-react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export type IconVariant =
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "neutral"
  | "bittersweet"
  | "mint"
  | "blue"
  | "lavender"
  | "pink"
  | "skin"
  | "orange";

interface IconProps {
  icon: LucideIcon;
  variant?: IconVariant;
  className?: string; // Keep for internal use only
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  withBackground?: boolean;
}

export const Icon: React.FC<IconProps> = ({
  icon: IconComponent,
  variant = "neutral",
  size = "md",
  withBackground = false,
  className = "",
}) => {
  const wrapperVariants = {
    primary: "text-brand-primary bg-brand-primary/10 border-brand-primary/20",
    success: "text-status-success bg-status-success/10 border-status-success/20",
    warning: "text-status-warning bg-status-warning/10 border-status-warning/20",
    danger: "text-status-danger bg-status-danger/10 border-status-danger/20",
    info: "text-status-info bg-status-info/10 border-status-info/20",
    neutral: "text-neutral-600 bg-neutral-100 border-neutral-200",
    bittersweet: "text-palette-bittersweet bg-palette-bittersweet/10 border-palette-bittersweet/20",
    mint: "text-palette-mint bg-palette-mint/10 border-palette-mint/20",
    blue: "text-palette-blue bg-palette-blue/10 border-palette-blue/20",
    lavender: "text-palette-lavender bg-palette-lavender/10 border-palette-lavender/20",
    pink: "text-palette-pink bg-palette-pink/10 border-palette-pink/20",
    skin: "text-palette-skin bg-palette-skin/10 border-palette-skin/20",
    orange: "text-white bg-[#ff6012] border-[#ff6012]",
  };

  const textVariants = {
    primary: "text-brand-primary",
    success: "text-status-success",
    warning: "text-status-warning",
    danger: "text-status-danger",
    info: "text-status-info",
    neutral: "text-neutral-600",
    bittersweet: "text-palette-bittersweet",
    mint: "text-palette-mint",
    blue: "text-palette-blue",
    lavender: "text-palette-lavender",
    pink: "text-palette-pink",
    skin: "text-palette-skin",
    orange: "text-[#ff6012]",
  };

  const wrapperSizes = {
    xs: "w-6 h-6",
    sm: "w-8 h-8",
    md: "w-10 h-10",
    lg: "w-12 h-12",
    xl: "w-14 h-14",
  };

  const iconSizes = {
    xs: 12,
    sm: 16,
    md: 20,
    lg: 24,
    xl: 28,
  };

  if (withBackground) {
    return (
      <div
        className={cx(
          "inline-flex items-center justify-center rounded-lg border",
          wrapperVariants[variant],
          wrapperSizes[size],
          className
        )}
      >
        <IconComponent size={iconSizes[size]} strokeWidth={2} />
      </div>
    );
  }

  return (
    <IconComponent
      size={iconSizes[size]}
      className={cx(textVariants[variant], className)}
      strokeWidth={2}
    />
  );
};
