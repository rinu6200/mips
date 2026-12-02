import React from "react";
import { Heading, Text } from "../Typography/Typography";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface TableColumn<T> {
  header: React.ReactNode;
  key: string;
  render?: (item: T) => React.ReactNode;
  align?: "left" | "center" | "right";
  width?: string;
}

export interface SimpleTableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  className?: string;
  emptyState?: React.ReactNode;
}

export const SimpleTable = <T extends any>({
  columns,
  data,
  className = "",
  emptyState,
}: SimpleTableProps<T>) => {
  return (
    <div className={cx("w-full overflow-hidden border border-border rounded-2xl", className)}>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-neutral-20 dark:bg-neutral-10 border-b border-border">
              {columns.map((col, idx) => (
                <th
                  key={idx}
                  className={cx(
                    "px-3 py-2.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 uppercase tracking-wider border-b border-border/60 border-r border-border/40",
                    col.align === "center" && "text-center",
                    col.align === "right" && "text-right"
                  )}
                  style={{ width: col.width }}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-card">
            {data.length > 0 ? (
              data.map((item, rowIdx) => (
                <tr key={rowIdx} className="hover:bg-neutral-10 dark:hover:bg-neutral-50 transition-colors">
                  {columns.map((col, colIdx) => (
                    <td
                      key={colIdx}
                      className={cx(
                        "px-3 py-2.5 text-sm text-foreground border-r border-border/40 border-b border-border/40",
                        col.align === "center" && "text-center",
                        col.align === "right" && "text-right"
                      )}
                    >
                      {col.render ? col.render(item) : (item as any)[col.key]}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="px-6 py-12 text-center">
                  {emptyState || (
                    <div className="flex flex-col items-center gap-2">
                      <Text variant="muted">No data available in this view.</Text>
                    </div>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
