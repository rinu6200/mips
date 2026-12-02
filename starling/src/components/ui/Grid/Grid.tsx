import React from "react";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

const colMap: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
  12: "grid-cols-12",
};

/** Tailwind's default breakpoints */
const breakpoints: Record<string, string> = {
  sm: "640px",
  md: "768px",
  lg: "1024px",
  xl: "1280px",
  "2xl": "1536px",
};

type ResponsiveTemplate = {
  base?: string;
  sm?: string;
  md?: string;
  lg?: string;
  xl?: string;
  "2xl"?: string;
};

let gridIdCounter = 0;

export interface GridProps extends React.HTMLAttributes<HTMLDivElement> {
  cols?: number | { base?: number; sm?: number; md?: number; lg?: number; xl?: number };
  template?: string | ResponsiveTemplate;
  gap?: number | string;
  align?: "start" | "center" | "end" | "stretch";
  padding?: string | number;
}

export const Grid: React.FC<GridProps> = ({
  children,
  cols = 1,
  template,
  gap,
  align,
  padding,
  className = "",
  style,
  ...props
}) => {
  // Stable ID per component instance (not per render)
  const gridId = React.useRef(`grid-r${++gridIdCounter}`).current;

  const alignClasses = align
    ? ({
      start: "items-start",
      center: "items-center",
      end: "items-end",
      stretch: "items-stretch",
    } as Record<string, string>)[align]
    : "";

  const getColClasses = () => {
    if (typeof cols === "number") {
      return colMap[cols] || `grid-cols-${cols}`;
    }
    return cx(
      cols.base !== undefined && (colMap[cols.base] || `grid-cols-${cols.base}`),
      cols.sm !== undefined && `sm:grid-cols-${cols.sm}`,
      cols.md !== undefined && `md:grid-cols-${cols.md}`,
      cols.lg !== undefined && `lg:grid-cols-${cols.lg}`,
      cols.xl !== undefined && `xl:grid-cols-${cols.xl}`
    );
  };

  /** Build a scoped <style> block for responsive template objects */
  const buildResponsiveStyle = (t: ResponsiveTemplate): string => {
    const lines: string[] = [];
    if (t.base) {
      lines.push(`#${gridId} { grid-template-columns: ${t.base}; }`);
    }
    for (const [bp, value] of Object.entries(t)) {
      if (bp === "base" || !value) continue;
      const minWidth = breakpoints[bp];
      if (minWidth) {
        lines.push(
          `@media (min-width: ${minWidth}) { #${gridId} { grid-template-columns: ${value}; } }`
        );
      }
    }
    return lines.join("\n");
  };

  const isResponsiveTemplate = !!template && typeof template === "object";
  const isStringTemplate = !!template && typeof template === "string";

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
    <>
      {isResponsiveTemplate && (
        <style
          dangerouslySetInnerHTML={{
            __html: buildResponsiveStyle(template as ResponsiveTemplate),
          }}
        />
      )}
      <div
        id={isResponsiveTemplate ? gridId : undefined}
        className={cx(
          "grid",
          !isResponsiveTemplate && !isStringTemplate ? getColClasses() : undefined,
          alignClasses,
          className
        )}
        style={{
          gap: computedGap,
          gridTemplateColumns: isStringTemplate ? (template as string) : undefined,
          padding:
            padding !== undefined
              ? typeof padding === "number"
                ? `${padding}px`
                : padding
              : undefined,
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    </>
  );
};