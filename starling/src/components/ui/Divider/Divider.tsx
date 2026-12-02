import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface DividerProps {
  orientation?: "horizontal" | "vertical";
  label?: React.ReactNode;
  labelPosition?: "left" | "center" | "right";
  className?: string;
  spacing?: number | string;
}

export const Divider: React.FC<DividerProps> = ({
  orientation = "horizontal",
  label,
  labelPosition = "center",
  className = "",
  spacing,
}) => {
  const isHorizontal = orientation === "horizontal";
  
  const orientationClasses = isHorizontal 
    ? "flex w-full flex-row items-center" 
    : "inline-flex h-full flex-col items-center self-stretch";

  const spacingStyle = spacing ? (isHorizontal ? { margin: `${spacing} 0` } : { margin: `0 ${spacing}` }) : {};

  return (
    <div 
      className={cx(orientationClasses, className)} 
      style={spacingStyle}
      role="separator"
      aria-orientation={orientation}
    >
      <div className={cx(
        "bg-neutral-100", 
        isHorizontal ? "h-[1px] flex-1" : "w-[1px] flex-1"
      )} />
      
      {label && isHorizontal && (
        <>
          <span className={cx(
            "px-3 text-xs font-bold text-neutral-400 whitespace-nowrap",
            labelPosition === "left" && "order-first pl-0",
            labelPosition === "right" && "order-last pr-0"
          )}>
            {label}
          </span>
          <div className="h-[1px] flex-1 bg-neutral-100" />
        </>
      )}
    </div>
  );
};
