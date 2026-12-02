import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface SpinProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  color?: string;
}

export const Spin: React.FC<SpinProps> = ({
  size = "md",
  className = "",
  color = "#FF6012"
}) => {
  const sizes = {
    sm: "w-4 h-4 border-2",
    md: "w-8 h-8 border-[3px]",
    lg: "w-12 h-12 border-4",
  };

  return (
    <div
      className={cx(
        "inline-block animate-spin rounded-full border-solid border-border border-t-current",
        sizes[size],
        className
      )}
      style={{ borderColor: "rgba(0,0,0,0.1)", borderTopColor: color }}
      role="status"
    >
      <span className="sr-only">Loading...</span>
    </div>
  );
};
