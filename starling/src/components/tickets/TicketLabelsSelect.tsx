"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Plus, Search, X } from "lucide-react";
import { Text } from "../ui/Typography/Typography";

const cx = (...classes: (string | undefined | null | false)[]) =>
  classes.filter(Boolean).join(" ");

export interface TicketLabelsSelectProps {
  value: string[];
  onChange: (labels: string[]) => void;
  availableLabels: string[];
  placeholder?: string;
  disabled?: boolean;
  loading?: boolean;
  maxLabels?: number;
  maxLengthPerLabel?: number;
  onError?: (errorMessage: string | null) => void;
}

export const TicketLabelsSelect: React.FC<TicketLabelsSelectProps> = ({
  value = [],
  onChange,
  availableLabels = [],
  placeholder = "Select or type to create label...",
  disabled = false,
  loading = false,
  maxLabels = 20,
  maxLengthPerLabel = 50,
  onError,
}) => {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (isOpen && triggerRef.current) {
      const updatePosition = () => {
        if (!triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const dropUp = spaceBelow < 250;
        setCoords({
          left: rect.left,
          top: dropUp ? rect.top - 8 : rect.bottom + 8,
          width: rect.width,
          dropUp,
        });
      };
      updatePosition();
      window.addEventListener("scroll", updatePosition, true);
      window.addEventListener("resize", updatePosition);
      return () => {
        window.removeEventListener("scroll", updatePosition, true);
        window.removeEventListener("resize", updatePosition);
      };
    }
  }, [isOpen, value.length]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const isOutsideContainer = containerRef.current && !containerRef.current.contains(event.target as Node);
      const isOutsideMenu = dropdownMenuRef.current && !dropdownMenuRef.current.contains(event.target as Node);
      if (isOutsideContainer && isOutsideMenu) {
        setIsOpen(false);
        setSearchTerm("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const reportError = (msg: string | null) => {
    setLocalError(msg);
    onError?.(msg);
  };

  const normalizedSearch = useMemo(() => searchTerm.replace(/\s+/g, " ").trim(), [searchTerm]);

  const allKnownLabels = useMemo(() => {
    const seen = new Set<string>();
    const merged: string[] = [];
    for (const lbl of [...availableLabels, ...value]) {
      const clean = (lbl || "").trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        merged.push(clean);
      }
    }
    return merged.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }, [availableLabels, value]);

  const filteredLabels = useMemo(() => {
    if (!normalizedSearch) return allKnownLabels;
    const lower = normalizedSearch.toLowerCase();
    return allKnownLabels.filter((lbl) => lbl.toLowerCase().includes(lower));
  }, [allKnownLabels, normalizedSearch]);

  const exactMatchExists = useMemo(() => {
    if (!normalizedSearch) return true;
    const lower = normalizedSearch.toLowerCase();
    return allKnownLabels.some((lbl) => lbl.toLowerCase() === lower);
  }, [allKnownLabels, normalizedSearch]);

  const isSelected = (label: string) => {
    const lower = label.toLowerCase();
    return value.some((v) => v.toLowerCase() === lower);
  };

  const handleToggleLabel = (label: string) => {
    if (disabled) return;
    reportError(null);
    const lower = label.toLowerCase();
    const alreadySelected = value.some((v) => v.toLowerCase() === lower);
    if (alreadySelected) {
      onChange(value.filter((v) => v.toLowerCase() !== lower));
    } else {
      if (value.length >= maxLabels) {
        reportError(`Maximum ${maxLabels} labels allowed per ticket.`);
        return;
      }
      onChange([...value, label]);
    }
  };

  const handleCreateLabel = () => {
    if (disabled || !normalizedSearch) return;
    if (normalizedSearch.length > maxLengthPerLabel) {
      reportError(`Label cannot exceed ${maxLengthPerLabel} characters.`);
      return;
    }
    if (normalizedSearch.includes(",") || normalizedSearch.includes('"') || normalizedSearch.includes("\\")) {
      reportError("Label cannot contain commas, quotes, or backslashes.");
      return;
    }
    const lower = normalizedSearch.toLowerCase();
    const existing = allKnownLabels.find((l) => l.toLowerCase() === lower);
    if (existing) {
      if (!isSelected(existing)) handleToggleLabel(existing);
      setSearchTerm("");
      return;
    }
    if (value.length >= maxLabels) {
      reportError(`Maximum ${maxLabels} labels allowed per ticket.`);
      return;
    }
    reportError(null);
    onChange([...value, normalizedSearch]);
    setSearchTerm("");
  };

  const handleRemoveChip = (e: React.MouseEvent, labelToRemove: string) => {
    e.stopPropagation();
    if (disabled) return;
    reportError(null);
    onChange(value.filter((v) => v.toLowerCase() !== labelToRemove.toLowerCase()));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (normalizedSearch) handleCreateLabel();
    } else if (e.key === "Backspace" && !searchTerm && value.length > 0) {
      onChange(value.slice(0, -1));
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div className="w-full space-y-1.5" ref={containerRef}>
      {/* ── Trigger ───────────────────────────────────────────────────────── */}
      <div
        ref={triggerRef}
        onClick={() => {
          if (!disabled) {
            setIsOpen(true);
            inputRef.current?.focus();
          }
        }}
        className={cx(
          "w-full border border-border rounded-lg text-left flex items-center justify-between",
          "bg-card transition-all py-1 px-3 min-h-[42px] pr-10 relative",
          disabled ? "bg-muted text-neutral-500 cursor-not-allowed" : "cursor-text",
          isOpen ? "ring-2 ring-brand-primary border-transparent" : "",
          localError ? "border-red-500" : ""
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5 w-full py-1">
          {/* Selected chips — MultiSelect style */}
          {value.map((lbl, idx) => (
            <span
              key={`${lbl}-${idx}`}
              className="bg-neutral-10 border border-border px-2 py-0.5 rounded flex items-center gap-1 text-xs font-normal break-all"
            >
              {lbl}
              {!disabled && (
                <X
                  className="w-3 h-3 hover:text-brand-primary cursor-pointer shrink-0"
                  onClick={(e) => handleRemoveChip(e, lbl)}
                />
              )}
            </span>
          ))}

          {/* Inline search / create input */}
          <input
            ref={inputRef}
            type="text"
            disabled={disabled}
            value={searchTerm}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              if (localError) reportError(null);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={value.length === 0 ? placeholder : "Add label..."}
            className="flex-1 min-w-[90px] bg-transparent border-none outline-none text-sm text-foreground placeholder-neutral-400 py-0.5"
          />
        </div>

        {/* Chevron / spinner */}
        <div
          onClick={(e) => {
            e.stopPropagation();
            if (!disabled) setIsOpen(!isOpen);
          }}
          className={cx(
            "absolute top-1/2 -translate-y-1/2 text-neutral-400 right-3 flex items-center cursor-pointer",
            isOpen ? "rotate-180" : ""
          )}
        >
          {loading ? (
            <div className="w-4 h-4 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
          ) : (
            <ChevronDown className="w-4 h-4 transition-transform duration-200" />
          )}
        </div>
      </div>

      {/* Error message */}
      {localError && (
        <Text size="xs" variant="danger">
          {localError}
        </Text>
      )}

      {/* ── Dropdown Portal ────────────────────────────────────────────────── */}
      {mounted && isOpen &&
        createPortal(
          <div
            ref={dropdownMenuRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={cx(
              "fixed bg-card border border-border rounded-xl shadow-xl z-[29] py-1 overflow-hidden transition-opacity duration-100",
              coords?.dropUp ? "-translate-y-full" : "",
              coords ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
            )}
            style={
              coords
                ? { top: coords.top, left: coords.left, width: coords.width }
                : { top: 0, left: 0 }
            }
          >
            {/* Sticky search header — matches MultiSelect */}
            <div className="px-3 py-2 sticky top-0 bg-card border-b border-border z-10">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                <input
                  type="text"
                  className="w-full pl-8 pr-3 py-1.5 text-sm bg-muted border-none rounded-md focus:ring-1 focus:ring-brand-primary focus:bg-card transition-all outline-none text-foreground placeholder-neutral-400"
                  placeholder="Search or create label..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    if (localError) reportError(null);
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={handleKeyDown}
                  autoFocus={isOpen}
                />
              </div>
            </div>

            <div className="max-h-[200px] overflow-y-auto custom-scrollbar">
              {/* Create new label row */}
              {!exactMatchExists && normalizedSearch && (
                <button
                  type="button"
                  onClick={handleCreateLabel}
                  className="w-full text-left flex items-center gap-3 px-4 py-2.5 text-sm font-medium text-brand-primary hover:bg-muted border-b border-border transition-colors cursor-pointer break-all"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Create &ldquo;{normalizedSearch}&rdquo;</span>
                </button>
              )}

              {/* Options list */}
              {loading && filteredLabels.length === 0 ? (
                <div className="px-4 py-6 text-center text-neutral-500 text-sm">
                  <div className="w-5 h-5 border-2 border-border border-t-brand-primary rounded-full animate-spin mx-auto mb-2" />
                  Loading labels...
                </div>
              ) : filteredLabels.length === 0 ? (
                !normalizedSearch ? (
                  <div className="px-4 py-6 text-center text-neutral-500 text-sm italic">
                    No existing labels. Type above to create a new label.
                  </div>
                ) : null
              ) : (
                filteredLabels.map((lbl, idx) => {
                  const selected = isSelected(lbl);
                  return (
                    <button
                      key={`${lbl}-${idx}`}
                      type="button"
                      onClick={() => handleToggleLabel(lbl)}
                      className={cx(
                        "w-full text-left flex items-center gap-3 px-4 py-2.5 text-sm transition-colors cursor-pointer break-all",
                        selected ? "text-brand-primary" : "text-foreground hover:bg-muted"
                      )}
                    >
                      <div
                        className={cx(
                          "w-4 h-4 shrink-0 border rounded flex items-center justify-center transition-colors",
                          selected ? "bg-brand-primary border-brand-primary" : "border-border bg-card"
                        )}
                      >
                        {selected && (
                          <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                            <path
                              d="M1 4L4 7L9 1"
                              stroke="white"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        )}
                      </div>
                      <span>{lbl}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
