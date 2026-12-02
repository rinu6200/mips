import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

interface AvatarProps {
  name?: string;
  src?: string;
  image?: string;
  initials?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
  variant?:
  | "brand"
  | "neutral"
  | "purple"
  | "violet"
  | "pink"
  | "blue"
  | "teal"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | string;
  backgroundColor?: string;
  title?: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
}

export const Avatar: React.FC<AvatarProps> = ({
  name = "U",
  src,
  image,
  initials,
  size = "md",
  className = "",
  variant,
  backgroundColor,
  title,
  onClick
}) => {
  const finalSrc = src || image;
  const getInitials = (n: string) => {
    const parts = n.trim().split(/\s+/);
    const res = parts.length >= 2 ? (parts[0][0] + parts[1][0]) : n.slice(0, 2);
    return res.trim().toUpperCase() || "U";
  };

  const finalInitials = initials || (name ? getInitials(name) : "U");

  const sizes = {
    xs: "w-6 h-6 text-[10px]",
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-12 h-12 text-base",
    xl: "w-16 h-16 text-lg",
  };

  const variants: Record<string, string> = {
    brand: "bg-brand-primary text-white",
    neutral: "bg-neutral-100 text-neutral-600",
    purple: "bg-accent-purple text-white",
    violet: "bg-accent-violet text-white",
    pink: "bg-accent-pink text-white",
    blue: "bg-accent-blue text-white",
    teal: "bg-accent-teal text-white",
    success: "bg-status-success text-white",
    warning: "bg-status-warning text-white",
    danger: "bg-status-danger text-white",
    info: "bg-status-info text-white",
  };

  // Generate a consistent variant based on initials if variant is not provided
  const getVariantFromName = (str: string) => {
    const colorVariants = ["brand", "purple", "violet", "pink", "blue", "teal"];
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    const index = Math.abs(hash) % colorVariants.length;
    return colorVariants[index];
  };

  const isUnassigned = (name.toLowerCase() === "unassigned" || name === "U") && finalInitials === "U";
  const finalVariant = variant || (isUnassigned ? "neutral" : getVariantFromName(name !== "U" ? name : finalInitials));

  const bgStyles = (backgroundColor && !isUnassigned)
    ? "text-white"
    : (variants[finalVariant] || variants.brand);
  const baseStyles = "rounded-full flex items-center justify-center font-medium overflow-hidden shrink-0 transition-all duration-200 active:scale-95";

  return (
    <div
      className={cx(baseStyles, sizes[size], bgStyles, className)}
      style={{ backgroundColor: isUnassigned ? undefined : backgroundColor }}
      title={title}
      onClick={onClick}
    >
      {finalSrc ? (
        <img src={finalSrc} alt={name} className="w-full h-full object-cover" />
      ) : (
        <span>{finalInitials}</span>
      )}
    </div>
  );
};

export const AvatarGroup: React.FC<{
  children: React.ReactNode;
  className?: string;
  isExpanded?: boolean;
}> = ({ children, className = "", isExpanded = false }) => (
  <div className={cx("flex transition-all duration-300", isExpanded ? "space-x-1" : "-space-x-3 hover:space-x-1", className)}>
    {children}
  </div>
);
