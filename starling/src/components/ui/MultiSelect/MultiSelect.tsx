"use client";

import { Text } from "../Typography/Typography";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LucideIcon, X, Search } from "lucide-react";
import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface MultiSelectOption {
  value: string;
  label: string;
}

interface MultiSelectProps {
  label?: string;
  error?: string;
  icon?: LucideIcon;
  options?: MultiSelectOption[];
  variant?: "default" | "compact";
  value?: string[];
  onChange?: (values: string[]) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export const MultiSelect: React.FC<MultiSelectProps> = ({
  label,
  error,
  icon: Icon,
  options = [],
  variant = "default",
  className = "",
  value = [],
  onChange,
  placeholder,
  required,
  disabled,
  loading,
}) => {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const updatePosition = () => {
        if (!buttonRef.current) return;
        const rect = buttonRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        const dropUp = spaceBelow < 250;

        setCoords({
          left: rect.left,
          top: dropUp ? rect.top - 8 : rect.bottom + 8,
          width: rect.width,
          dropUp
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
  }, [isOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const isOutsideButton = dropdownRef.current && !dropdownRef.current.contains(event.target as Node);
      const isOutsideMenu = dropdownMenuRef.current && !dropdownMenuRef.current.contains(event.target as Node);

      if (isOutsideButton && isOutsideMenu) {
        setIsOpen(false);
        setSearchTerm("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleToggleOption = (val: string) => {
    const newValue = value.includes(val)
      ? value.filter(v => v !== val)
      : [...value, val];

    onChange?.(newValue);
  };

  const removeItem = (e: React.MouseEvent, val: string) => {
    e.stopPropagation();
    onChange?.(value.filter(v => v !== val));
  };

  const selectedOptions = options.filter(opt => value.includes(opt.value));

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    const lowerSearch = searchTerm.toLowerCase();
    return options.filter(opt =>
      opt.label.toLowerCase().includes(lowerSearch)
    );
  }, [options, searchTerm]);

  const allFilteredSelected =
    filteredOptions.length > 0 &&
    filteredOptions?.every((opt) => value.includes(opt.value));

  const handleToggleSelectAll = () => {
    const filteredValues = filteredOptions.map((o) => o.value);
    if (allFilteredSelected) {
      onChange?.(value.filter((v) => !filteredValues.includes(v)));
    } else {
      onChange?.(Array.from(new Set([...value, ...filteredValues])));
    }
  };
  const variantClasses = {
    default: "py-1 px-3 min-h-[42px]",
    compact: "py-1 px-2 min-h-[32px] text-xs",
  }[variant];

  return (
    <div className="w-full space-y-1.5" ref={dropdownRef}>
      {label && <Label required={required}>{label}</Label>}

      <div className="relative">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={cx(
            "w-full border border-border rounded-lg text-left flex items-center justify-between",
            "focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent",
            "bg-card transition-all pr-10 font-medium text-foreground",
            disabled ? "bg-muted text-neutral-500 cursor-not-allowed" : "cursor-pointer",
            Icon ? "pl-10" : "",
            error ? "border-red-500 focus:ring-red-500" : "",
            variantClasses,
            className
          )}
          disabled={disabled}
        >
          {Icon && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <Icon className="w-4 h-4 text-neutral-400" />
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 py-1">
            {selectedOptions.length > 0 ? (
              selectedOptions.map(opt => (
                <span
                  key={opt.value}
                  className="bg-neutral-10 border border-border px-2 py-0.5 rounded flex items-center gap-1 text-xs font-normal break-all"
                >
                  {opt.label}
                  {!disabled && (
                    <X
                      className="w-3 h-3 hover:text-brand-primary cursor-pointer"
                      onClick={(e) => removeItem(e, opt.value)}
                    />
                  )}
                </span>
              ))
            ) : (
              <span className="text-neutral-400 font-normal text-sm">
                {placeholder || "Select..."}
              </span>
            )}
          </div>

          <div
            className={cx(
              "absolute top-1/2 -translate-y-1/2 text-neutral-400 right-3 flex items-center gap-2",
              isOpen ? "rotate-180" : ""
            )}
          >
            {loading ? (
              <div className="w-4 h-4 border-2 border-border border-t-brand-primary rounded-full animate-spin mr-1" />
            ) : (
              <ChevronDown className="w-4 h-4 transition-transform duration-200" />
            )}
          </div>
        </button>

        {mounted && createPortal(
          <div
            ref={dropdownMenuRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={cx(
              "fixed bg-card border border-border rounded-xl shadow-xl z-[29] py-1 overflow-hidden transition-opacity duration-100",
              coords?.dropUp ? "-translate-y-full" : "",
              isOpen && coords ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
            )}
            style={coords ? {
              top: coords.top,
              left: coords.left,
              width: coords.width,
            } : { top: 0, left: 0 }}
          >
            <div>
              <div className="px-3 py-2 sticky top-0 bg-card border-b border-border z-10">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                  <input
                    type="text"
                    className="w-full pl-8 pr-3 py-1.5 text-sm bg-muted border-none rounded-md focus:ring-1 focus:ring-brand-primary focus:bg-card transition-all outline-none text-foreground placeholder-neutral-400"
                    placeholder="Search options..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    autoFocus
                  />
                </div>
              </div>
              <div className="max-h-[200px] overflow-y-auto custom-scrollbar">

                {loading && filteredOptions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-neutral-500 text-sm">
                    <div className="w-5 h-5 border-2 border-border border-t-brand-primary rounded-full animate-spin mx-auto mb-2" />
                    Finding colleagues...
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-neutral-500 text-sm italic">
                    {searchTerm ? "No matches found" : "No users found"}
                  </div>
                ) : (
                  <>
                    {loading && (
                      <div className="px-4 py-2 bg-muted flex items-center gap-2 text-xs font-semibold text-neutral-500 border-b border-border">
                        <div className="w-3 h-3 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
                        Updating list...
                      </div>
                    )}
                    {filteredOptions.length > 0 && (
                      <button
                        type="button"
                        className="w-full text-left flex items-center gap-3 px-4 py-2.5 text-sm font-semibold border-b border-border text-foreground hover:bg-muted"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleToggleSelectAll();
                        }}
                      >
                        <div
                          className={cx(
                            "w-4 h-4 shrink-0 border rounded flex items-center justify-center transition-colors",
                            allFilteredSelected
                              ? "bg-brand-primary border-brand-primary"
                              : "border-border bg-card"
                          )}
                        >
                          {allFilteredSelected && (
                            <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                              <path d="M1 4L4 7L9 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </div>
                        {allFilteredSelected ? "Deselect All" : "Select All"}
                      </button>
                    )}
                    {filteredOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={cx(
                          "w-full text-left flex items-center gap-3 px-4 py-2.5 text-sm transition-colors cursor-pointer break-all",
                          value.includes(option.value)
                            ? "text-brand-primary"
                            : "text-foreground hover:bg-muted"
                        )}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleToggleOption(option.value);
                        }}
                      >
                        <div className={cx(
                          "w-4 h-4 shrink-0 border rounded flex items-center justify-center transition-colors",
                          value.includes(option.value)
                            ? "bg-brand-primary border-brand-primary"
                            : "border-border bg-card"
                        )}>
                          {value.includes(option.value) && (
                            <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                              <path d="M1 4L4 7L9 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </div>
                        {option.label}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
      </div>
      {error && (
        <Text size="xs" variant="danger">
          {error}
        </Text>
      )}
    </div>
  );
};