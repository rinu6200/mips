import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface FlexProps extends React.HTMLAttributes<HTMLDivElement> {
  align?: "start" | "center" | "end" | "baseline" | "stretch";
  justify?: "start" | "center" | "end" | "between" | "around" | "evenly";
  direction?: "row" | "column" | "row-reverse" | "column-reverse";
  wrap?: "wrap" | "nowrap" | "wrap-reverse";
  gap?: "xs" | "sm" | "md" | "lg" | "xl" | "xxl" | string;
  fullWidth?: boolean;
  scrollable?: boolean;
  maxHeight?: string | number;
}

export const Flex: React.FC<FlexProps> = ({
  children,
  align = "stretch",
  justify = "start",
  direction = "row",
  wrap = "nowrap",
  gap,
  fullWidth = false,
  scrollable = false,
  maxHeight,
  className = "",
  style,
  ...props
}) => {
  const alignClasses = {
    start: "items-start",
    center: "items-center",
    end: "items-end",
    baseline: "items-baseline",
    stretch: "items-stretch",
  };

  const justifyClasses = {
    start: "justify-start",
    center: "justify-center",
    end: "justify-end",
    between: "justify-between",
    around: "justify-around",
    evenly: "justify-evenly",
  };

  const directionClasses = {
    row: "flex-row",
    column: "flex-col",
    "row-reverse": "flex-row-reverse",
    "column-reverse": "flex-col-reverse",
  };

  const wrapClasses = {
    wrap: "flex-wrap",
    nowrap: "flex-nowrap",
    "wrap-reverse": "flex-wrap-reverse",
  };

  const gapSizes: Record<string, string> = {
    xs: "0.25rem",
    sm: "0.5rem",
    md: "1rem",
    lg: "1.5rem",
    xl: "2rem",
    xxl: "3rem",
  };
  const computedGap = gap ? (gapSizes[gap as string] || gap) : undefined;

  return (
    <div
      className={cx(
        "flex",
        "min-w-0",
        alignClasses[align],
        justifyClasses[justify],
        directionClasses[direction],
        wrapClasses[wrap],
        fullWidth ? "w-full" : "",
        scrollable ? "overflow-y-auto" : "",
        className
      )}
      style={{
        gap: computedGap,
        maxHeight: typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight,
        ...style
      }}
      {...props}
    >
      {children}
    </div>
  );
};
