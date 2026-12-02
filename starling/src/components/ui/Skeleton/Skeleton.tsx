import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  circle?: boolean;
  className?: string;
  count?: number;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  width,
  height,
  circle = false,
  className = "",
  count = 1,
}) => {
  const elements = Array.from({ length: count });

  return (
    <div className="flex flex-col gap-2">
      {elements.map((_, i) => (
        <div
          key={i}
          className={cx(
            "animate-pulse bg-neutral-100",
            circle ? "rounded-full" : "rounded-xl",
            className
          )}
          style={{ width, height: height || (circle ? width : undefined) }}
        />
      ))}
    </div>
  );
};
