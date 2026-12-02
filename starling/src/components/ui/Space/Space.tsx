import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface SpaceProps extends React.HTMLAttributes<HTMLDivElement> {
  direction?: "horizontal" | "vertical";
  size?: "sm" | "md" | "lg" | number | string;
  wrap?: boolean;
  fullWidth?: boolean;
}

export const Space: React.FC<SpaceProps> = ({
  children,
  direction = "horizontal",
  size = "md",
  wrap = false,
  fullWidth = false,
  className = "",
  style,
  ...props
}) => {
  const sizeMap: Record<string, string> = {
    sm: "gap-2",
    md: "gap-4",
    lg: "gap-6",
  };

  const getGap = () => {
    if (typeof size === "string" && sizeMap[size]) {
      return sizeMap[size];
    }
    return "";
  };

  const customGap = typeof size === "number" || (typeof size === "string" && !sizeMap[size]) ? size : undefined;

  return (
    <div
      className={cx(
        "flex",
        direction === "vertical" ? "flex-col" : "flex-row",
        wrap && "flex-wrap",
        fullWidth && "w-full",
        getGap(),
        className
      )}
      style={{ gap: customGap, ...style }}
      {...props}
    >
      {children}
    </div>
  );
};
