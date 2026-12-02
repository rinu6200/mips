import React, { useState } from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  className?: string;
  /** Classes for the outer wrapper (e.g. `block w-full` so the anchor fills the parent). */
  wrapperClassName?: string;
  /** Stretch the tooltip to the wrapper width (e.g. a table cell). */
  matchWidth?: boolean;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  position = "top",
  className = "",
  wrapperClassName = "",
  matchWidth = false,
}) => {
  const [isVisible, setIsVisible] = useState(false);

  const positionClasses = {
    top: matchWidth
      ? "bottom-full inset-x-0 mb-2"
      : "bottom-full left-1/2 -translate-x-1/2 mb-2",
    bottom: matchWidth
      ? "top-full inset-x-0 mt-2"
      : "top-full left-1/2 -translate-x-1/2 mt-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
    right: "left-full top-1/2 -translate-y-1/2 ml-2",
  };

  const arrowClasses = {
    top: "top-full left-1/2 -translate-x-1/2 border-t-neutral-800 dark:border-t-neutral-100",
    bottom: "bottom-full left-1/2 -translate-x-1/2 border-b-neutral-800 dark:border-b-neutral-100",
    left: "left-full top-1/2 -translate-y-1/2 border-l-neutral-800 dark:border-l-neutral-100",
    right: "right-full top-1/2 -translate-y-1/2 border-r-neutral-800 dark:border-r-neutral-100",
  };

  return (
    <div
      className={cx(
        matchWidth ? "relative block w-full" : "relative inline-block",
        wrapperClassName
      )}
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={() => setIsVisible(true)}
      onBlur={() => setIsVisible(false)}
    >
      {children}
      {isVisible && (
        <div className={cx(
          "absolute z-[100] px-3 py-1.5 text-xs font-bold text-white bg-neutral-800 dark:text-neutral-900 dark:bg-neutral-100 rounded-lg shadow-xl animate-fade-in",
          matchWidth ? "w-full whitespace-normal" : "whitespace-nowrap",
          positionClasses[position],
          className
        )}>
          {content}
          <div className={cx(
            "absolute border-4 border-transparent",
            arrowClasses[position]
          )} />
        </div>
      )}
    </div>
  );
};

export interface RichTooltipProps extends TooltipProps {}

/**
 * RichTooltip — a wider, multi-line-friendly variant of Tooltip.
 *
 * Uses `position: fixed` + `getBoundingClientRect` so it correctly escapes
 * any parent with `overflow: hidden` or `overflow: auto` (e.g. modal scroll
 * containers). The tooltip panel never overlaps surrounding card borders.
 */
export const RichTooltip: React.FC<RichTooltipProps> = ({
  content,
  children,
  position = "top",
  className = "",
  wrapperClassName = "",
}) => {
  const [isVisible, setIsVisible] = React.useState(false);
  const [coords, setCoords] = React.useState({ top: 0, left: 0 });
  const wrapperRef = React.useRef<HTMLDivElement>(null);

  const GAP = 8; // px gap between trigger and tooltip panel

  const computeCoords = () => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    let top = 0;
    let left = 0;

    if (position === "top") {
      top = rect.top - GAP;     // shifted upward via -translate-y-full
      left = rect.left;
    } else if (position === "bottom") {
      top = rect.bottom + GAP;
      left = rect.left;
    } else if (position === "left") {
      top = rect.top;
      left = rect.left - GAP;   // shifted leftward via -translate-x-full
    } else {
      top = rect.top;
      left = rect.right + GAP;
    }

    setCoords({ top, left });
  };

  const handleMouseEnter = () => {
    computeCoords();
    setIsVisible(true);
  };

  const transformClasses: Record<string, string> = {
    top: "-translate-y-full",
    bottom: "",
    left: "-translate-x-full",
    right: "",
  };

  const arrowClasses: Record<string, string> = {
    top: "top-full left-4 border-t-neutral-800 dark:border-t-neutral-100",
    bottom: "bottom-full left-4 border-b-neutral-800 dark:border-b-neutral-100",
    left: "left-full top-3 border-l-neutral-800 dark:border-l-neutral-100",
    right: "right-full top-3 border-r-neutral-800 dark:border-r-neutral-100",
  };

  return (
    <div
      ref={wrapperRef}
      className={cx("relative inline-block", wrapperClassName)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={handleMouseEnter}
      onBlur={() => setIsVisible(false)}
    >
      {children}
      {isVisible && (
        <div
          style={{ position: "fixed", top: coords.top, left: coords.left, zIndex: 9999 }}
          className={cx(
            "px-3 py-2.5 text-xs text-white bg-neutral-800 dark:text-neutral-900 dark:bg-neutral-100 rounded-lg shadow-xl animate-fade-in w-max max-w-[300px] whitespace-normal pointer-events-none",
            transformClasses[position],
            className
          )}
        >
          {content}
          <div className={cx("absolute border-4 border-transparent", arrowClasses[position])} />
        </div>
      )}
    </div>
  );
};
