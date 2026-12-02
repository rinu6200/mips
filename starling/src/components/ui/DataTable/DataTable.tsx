"use client";

import React, { useState, useMemo, useRef } from "react";
import { ChevronDown, ChevronUp, MoreVertical } from "lucide-react";
import { THead, TBody, TH, TD, TR } from "../Table/Table";
import { Button } from "../Button/Button";
import { Select } from "../Select/Select";
import { Checkbox } from "../Checkbox/Checkbox";
import { Pagination } from "../Pagination/Pagination";
import { Empty } from "../Empty/Empty";
import { Spin } from "../Spin/Spin";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface Column<T> {
  label?: string;
  key?: keyof T | string;
  render?: (item: T) => React.ReactNode;
  sortable?: boolean;
  sticky?: boolean;
  minWidth?: string | number;
  // Backward compatibility fields
  header?: string;
  accessorKey?: string;
  cell?: (item: T) => React.ReactNode;
  width?: string | number;
}

interface DataTableProps<T> {
  variant?: "default" | "condensed";
  data: T[];
  columns: Column<T>[];
  loading?: boolean;
  selectedIds?: string[];
  onSelectRow?: (id: string) => void;
  onSelectAll?: () => void;
  onRowClick?: (item: T) => void;
  onSort?: (key: string) => void;
  sortConfig?: { key: string; direction: "asc" | "desc" } | null;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
    hasMore?: boolean;
    setPage?: (page: number) => void;
    setItemsPerPage?: (count: number) => void;
  };
  // Backward compatibility pagination props
  currentPage?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  totalItems?: number;

  // Backward compatibility selection props
  selectable?: boolean;
  onSelectionChange?: (ids: string[]) => void;

  actions?: ((item: T) => React.ReactNode) | null;
  noBorder?: boolean;
  shadow?: boolean;
  maxHeight?: string | number;
  fixedHeader?: boolean;
  infiniteScroll?: boolean;
  totalCount?: number;
  emptyState?: {
    heading?: string;
    message: string;
    icon?: any;
    action?: React.ReactNode;
  };
  actionsColumnWidth?: string | number;
  footer?: React.ReactNode;
}

export function DataTable<T extends { id: string }>({
  variant = "default",
  data,
  columns,
  loading = false,
  selectedIds = [],
  onSelectRow,
  onSelectAll,
  onRowClick,
  onSort,
  sortConfig,
  pagination,
  actions,
  noBorder = false,
  shadow = true,
  maxHeight,
  fixedHeader = true,
  infiniteScroll = false,
  // Flattened props for compatibility
  currentPage: flatPage,
  pageSize: flatSize,
  onPageChange,
  onPageSizeChange,
  totalItems: flatTotal,
  selectable,
  onSelectionChange,
  emptyState,
  actionsColumnWidth = "60px",
  totalCount,
  footer
}: DataTableProps<T>) {
  // Use flattened props if pagination object is missing
  const effectivePage = pagination?.currentPage || flatPage || 1;
  const effectiveSize = pagination?.itemsPerPage || flatSize || 10;
  const effectiveTotal = pagination?.totalItems || flatTotal || data.length;
  const effectiveTotalPages = pagination?.totalPages || Math.ceil(effectiveTotal / effectiveSize) || 1;

  const isAllSelected = data.length > 0 && selectedIds.length === data.length;

  const handleSelectRowInternal = (id: string) => {
    if (onSelectRow) {
      onSelectRow(id);
    } else if (onSelectionChange) {
      const newSelected = selectedIds.includes(id)
        ? selectedIds.filter(i => i !== id)
        : [...selectedIds, id];
      onSelectionChange(newSelected);
    }
  };

  const handleSelectAllInternal = () => {
    if (onSelectAll) {
      onSelectAll();
    } else if (onSelectionChange) {
      const newSelected = selectedIds.length === data.length ? [] : data.map(d => d.id);
      onSelectionChange(newSelected);
    }
  };

  const getSortIcon = (key: string) => {
    if (sortConfig?.key !== key) return <ChevronDown className="w-3.5 h-3.5 opacity-30 shrink-0" />;
    return sortConfig.direction === "asc" ? (
      <ChevronUp className="w-3.5 h-3.5 text-foreground shrink-0" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 text-foreground shrink-0" />
    );
  };

  const showSelection = Boolean(onSelectRow || onSelectionChange || selectable);

  // Desktop screen check for sticky columns
  const [isDesktop, setIsDesktop] = useState(true);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(media.matches);
    update();
    if (media.addEventListener) {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
  }, []);

  // Column resizing state
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const animFrameRef = useRef<number | null>(null);

  const parseWidth = (w?: string | number, fallback = 150): number => {
    if (typeof w === "number") return w;
    if (typeof w === "string") {
      const p = parseInt(w, 10);
      if (!isNaN(p)) return p;
    }
    return fallback;
  };

  const getColWidth = (col: Column<T>, idx: number) => {
    const key = (col.key || col.accessorKey || idx) as string;
    const configuredWidth = parseWidth(col.width, 150);
    const configuredMinWidth = col.minWidth ? parseWidth(col.minWidth, 60) : 60;
    const currentWidth = colWidths[key] ?? configuredWidth;
    return Math.max(configuredMinWidth, currentWidth);
  };

  const handleResizeStart = (e: React.MouseEvent, colKey: string, initialWidth: number, minW = 60) => {
    e.stopPropagation();
    e.preventDefault();
    startXRef.current = e.clientX;
    startWidthRef.current = initialWidth;
    isDraggingRef.current = false;

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startXRef.current;
      if (Math.abs(deltaX) > 2) {
        isDraggingRef.current = true;
      }
      const newWidth = Math.max(minW, startWidthRef.current + deltaX);

      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      animFrameRef.current = requestAnimationFrame(() => {
        setColWidths((prev) => {
          if (prev[colKey] === newWidth) return prev;
          return { ...prev, [colKey]: newWidth };
        });
      });
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      upEvent.stopPropagation();
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);

      // Keep isDraggingRef true for a short moment so click event on TH does not trigger sort
      setTimeout(() => {
        isDraggingRef.current = false;
      }, 100);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  // Sticky offsets calculation (desktop only)
  const selectionWidth = 32; // px
  const hasStickyColumns = columns.some((c) => c.sticky);
  const stickyEnabled = hasStickyColumns && isDesktop;

  const stickyOffsets = useMemo(() => {
    if (!stickyEnabled) return columns.map(() => null);
    let currentLeft = showSelection ? selectionWidth : 0;
    return columns.map((col, idx) => {
      if (col.sticky) {
        const offset = currentLeft;
        const width = getColWidth(col, idx);
        currentLeft += width;
        return offset;
      }
      return null;
    });
  }, [columns, showSelection, colWidths, stickyEnabled]);

  const lastStickyIndex = useMemo(() => {
    if (!stickyEnabled) return -1;
    for (let i = columns.length - 1; i >= 0; i--) {
      if (columns[i].sticky) return i;
    }
    /* istanbul ignore next */
    return -1;
  }, [columns, stickyEnabled]);

  return (
    <div className={cx(
      "bg-card rounded-xl overflow-hidden flex flex-col relative border border-border/80",
      noBorder ? "" : "border border-border",
      shadow ? "shadow-md" : ""
    )}>
      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-card/50 backdrop-blur-[1px]">
          <Spin size="lg" />
        </div>
      )}
      <div
        className="w-full overflow-auto custom-scrollbar"
        style={{
          maxHeight: maxHeight || (fixedHeader ? 'auto' : undefined),
          scrollbarGutter: 'stable'
        }}
      >
        <table className="w-max min-w-full border-collapse relative table-fixed">
          <THead className={cx(
            "bg-neutral-20 dark:bg-neutral-10",
            fixedHeader ? "sticky top-0 z-20 shadow-[0_1px_0_0_#e5e7eb] dark:shadow-[0_1px_0_0_#262626]" : ""
          )}>
            <TR>
              {showSelection && (
                <TH
                  variant={variant}
                  className={cx(
                    "w-12 border-r border-border/40",
                    fixedHeader ? "bg-neutral-20 dark:bg-neutral-10" : "",
                    stickyEnabled ? "sticky left-0 z-30 bg-neutral-20 dark:bg-neutral-10" : ""
                  )}
                  style={{ width: `${selectionWidth}px`, minWidth: `${selectionWidth}px`, maxWidth: `${selectionWidth}px` }}
                >
                  <Checkbox
                    checked={isAllSelected}
                    onChange={handleSelectAllInternal}
                  />
                </TH>
              )}
              {columns.map((col, i) => {
                const columnKey = (col.key || col.accessorKey || i) as string;
                const columnLabel = col.label || col.header || "";
                const isSticky = stickyEnabled && col.sticky && stickyOffsets[i] !== null;
                const stickyLeft = stickyOffsets[i];
                const widthPx = getColWidth(col, i);
                const minWidthPx = col.minWidth ? parseWidth(col.minWidth, 60) : 60;
                const isLastSticky = i === lastStickyIndex;

                return (
                  <TH
                    variant={variant}
                    key={columnKey}
                    className={cx(
                      "relative select-none border-r border-border/40",
                      col.sortable ? "cursor-pointer group" : "",
                      fixedHeader ? "bg-neutral-20 dark:bg-neutral-10" : "",
                      isSticky ? "sticky top-0 z-30 bg-neutral-20 dark:bg-neutral-10" : "",
                      isLastSticky ? "shadow-[12px_0_24px_-2px_rgba(0,0,0,0.05)] dark:shadow-[12px_0_10px_-2px_rgba(0,0,0,0.15)] border-r-2 border-border/80" : ""
                    )}
                    style={{
                      width: `${widthPx}px`,
                      minWidth: `${minWidthPx}px`,
                      maxWidth: `${widthPx}px`,
                      left: isSticky && stickyLeft !== null ? `${stickyLeft}px` : undefined,
                    }}
                    onClick={() => {
                      if (isDraggingRef.current) return;
                      if (col.sortable) onSort?.(columnKey);
                    }}
                  >
                    <div className="flex items-center justify-between gap-1.5 group-hover:text-foreground transition-colors overflow-hidden pr-2">
                      <span className="truncate whitespace-nowrap" title={typeof columnLabel === "string" ? columnLabel : undefined}>
                        {columnLabel}
                      </span>
                      {col.sortable && columnKey && getSortIcon(columnKey)}
                    </div>
                    {/* Column resize handle */}
                    <div
                      className="absolute right-0 top-0 bottom-0 w-5 cursor-col-resize group-hover:border-r-2 border-neutral-200 active:bg-brand-primary transition-colors z-40"
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onMouseDown={(e) => handleResizeStart(e, columnKey, widthPx, minWidthPx)}
                      title="Resize Column"
                    />
                  </TH>
                );
              })}
              {actions !== null && (
                <TH
                  variant={variant}
                  className={cx(
                    "border-r border-border/40",
                    fixedHeader ? "bg-neutral-20 dark:bg-neutral-10" : ""
                  )}
                  style={{ width: actionsColumnWidth, minWidth: actionsColumnWidth, maxWidth: actionsColumnWidth }}
                ></TH>
              )}
            </TR>
          </THead>
          <TBody>
            {data.length === 0 ? (
              <TR>
                <TD colSpan={columns.length + (showSelection ? 1 : 0) + (actions !== null ? 1 : 0)} className="p-0 border-none">
                  {!loading && (
                    <Empty
                      containerClassName="bg-transparent border-none p-12 min-h-[400px]"
                      heading={emptyState?.heading || "No entries yet"}
                      message={emptyState?.message || "There are no entries to display at the moment."}
                      icon={emptyState?.icon}
                      action={emptyState?.action}
                    />
                  )}
                  {loading && <div className="min-h-[400px]" />}
                </TD>
              </TR>
            ) : (
              data.map((item) => {
                const isSelected = selectedIds.includes(item.id);
                return (
                  <TR
                    key={item.id}
                    onClick={onRowClick ? () => onRowClick(item) : undefined}
                    className={cx(
                      "group transition-colors h-12",
                      isSelected ? "bg-neutral-20 group-hover:bg-neutral-100 dark:group-hover:bg-neutral-10/60" : "hover:bg-neutral-10 dark:hover:bg-neutral-50"
                    )}
                  >
                    {showSelection && (
                      <TD
                        variant={variant}
                        className={cx(
                          "w-12 border-r border-border/40",
                          stickyEnabled
                            ? cx(
                              "sticky left-0 z-10",
                              isSelected
                                ? "bg-neutral-20 dark:bg-neutral-50 group-hover:bg-neutral-100 dark:group-hover:bg-neutral-10/60"
                                : "bg-card group-hover:bg-neutral-10 dark:group-hover:bg-neutral-50"
                            )
                            : ""
                        )}
                        style={{ width: `${selectionWidth}px`, minWidth: `${selectionWidth}px`, maxWidth: `${selectionWidth}px` }}
                        onClick={(e: React.MouseEvent) => e.stopPropagation()}
                      >
                        <Checkbox
                          checked={isSelected}
                          onChange={() => handleSelectRowInternal(item.id)}
                        />
                      </TD>
                    )}
                    {columns.map((col, k) => {
                      const columnKey = (col.key || col.accessorKey) as keyof T;
                      const renderFn = col.render || col.cell;
                      const isSticky = stickyEnabled && col.sticky && stickyOffsets[k] !== null;
                      const stickyLeft = stickyOffsets[k];
                      const widthPx = getColWidth(col, k);
                      const minWidthPx = col.minWidth ? parseWidth(col.minWidth, 60) : 60;
                      const isLastSticky = k === lastStickyIndex;

                      return (
                        <TD
                          variant={variant}
                          key={k}
                          className={cx(
                            "border-r border-border/40 whitespace-nowrap overflow-hidden",
                            isSticky
                              ? cx(
                                "sticky z-10",
                                isSelected
                                  ? "bg-neutral-20 dark:bg-neutral-50 group-hover:bg-neutral-100 dark:group-hover:bg-neutral-10/60"
                                  : "bg-card group-hover:bg-neutral-10 dark:group-hover:bg-neutral-50"
                              )
                              : "",
                            isLastSticky ? "shadow-[12px_0_24px_-2px_rgba(0,0,0,0.05)] dark:shadow-[12px_0_10px_-2px_rgba(0,0,0,0.15)] border-r-2 border-border/80" : ""
                          )}
                          style={{
                            width: `${widthPx}px`,
                            minWidth: `${minWidthPx}px`,
                            maxWidth: `${widthPx}px`,
                            left: isSticky && stickyLeft !== null ? `${stickyLeft}px` : undefined,
                          }}
                        >
                          <div className="truncate max-w-full whitespace-nowrap">
                            {renderFn ? renderFn(item) : (item[columnKey] as unknown as React.ReactNode)}
                          </div>
                        </TD>
                      );
                    })}
                    {actions !== null && (
                      <TD
                        variant={variant}
                        className="border-r border-border/40"
                        onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        align="right"
                        style={{ width: actionsColumnWidth, minWidth: actionsColumnWidth, maxWidth: actionsColumnWidth }}
                      >
                        {actions ? actions(item) : (
                          <Button variant="ghost" size="sm" icon={MoreVertical} />
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })
            )}
          </TBody>
        </table>
        {footer}
      </div>

      {(pagination || effectivePage > 0) && !infiniteScroll && (
        <div className="flex flex-col sm:flex-row items-center justify-between px-6 py-4 border-t border-border gap-4 bg-muted/50">
          <div className="text-xs text-muted-foreground font-medium">
            Showing <span className="font-bold text-foreground">{(effectivePage - 1) * effectiveSize + 1}</span> to <span className="font-bold text-foreground">{Math.min(effectivePage * effectiveSize, effectiveTotal)}</span> of <span className="font-bold text-foreground">{effectiveTotal}{pagination?.hasMore ? "+" : ""}</span> items
          </div>

          <div className="flex items-center gap-1.5">
            <Pagination
              currentPage={effectivePage}
              totalPages={effectiveTotalPages}
              onChange={(page) => (pagination?.setPage || onPageChange)?.(page)}
              hasMore={pagination?.hasMore}
            />
          </div>

          <div className="flex items-center gap-3">
            <Select
              value={effectiveSize.toString()}
              onValueChange={(val) => (pagination?.setItemsPerPage || onPageSizeChange)?.(Number(val))}
              variant="compact"
              searchable={false}
              clearable={false}
              options={[
                { value: "10", label: "10" },
                { value: "20", label: "20" },
                { value: "50", label: "50" },
              ]}
            />
            <span className="text-xs text-muted-foreground font-medium whitespace-nowrap">Rows per page</span>
          </div>
        </div>
      )}

      {infiniteScroll && data.length > 0 && (
        <div className="flex items-center justify-center px-6 py-4 border-t border-border bg-muted/50">
          <div className="text-sm text-muted-foreground font-medium">
            Showing <span className="font-bold text-foreground">{data.length}</span>
            {totalCount !== undefined && totalCount > 0 ? (
              <> of <span className="font-bold text-foreground">{totalCount}</span></>
            ) : null}
            {" "}items
          </div>
        </div>
      )}
    </div>
  );
}

