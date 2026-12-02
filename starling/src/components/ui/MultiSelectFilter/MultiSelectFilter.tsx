"use client";

import { Text } from "../Typography/Typography";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LucideIcon, X, Search, Check } from "lucide-react";
import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface MultiSelectFilterOption {
  value: string;
  label: string;
  render?: (option: MultiSelectFilterOption) => React.ReactNode;
}

interface MultiSelectFilterProps {
  label?: string;
  error?: string;
  icon?: LucideIcon;
  options?: MultiSelectFilterOption[];
  variant?: "default" | "compact" | "compactFilter";
  value?: string[];
  onChange?: (values: string[]) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}

export const MultiSelectFilter: React.FC<MultiSelectFilterProps> = ({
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
      const target = event.target as Node;
      if (!target) return;

      const path = event.composedPath ? event.composedPath() : [];

      const isInsideButton = dropdownRef.current && (
        dropdownRef.current.contains(target) || path.includes(dropdownRef.current)
      );
      const isInsideMenu = dropdownMenuRef.current && (
        dropdownMenuRef.current.contains(target) || path.includes(dropdownMenuRef.current)
      );

      if (!isInsideButton && !isInsideMenu) {
        // If the click target is no longer attached to document body (unmounted during click), do not close
        if (!document.body.contains(target)) {
          return;
        }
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

  const selectedOptions = options.filter(opt => value.includes(opt.value));

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return options;
    const lowerSearch = searchTerm.toLowerCase();
    return options.filter(opt =>
      opt.label.toLowerCase().includes(lowerSearch)
    );
  }, [options, searchTerm]);

  // Constrained to exact height properties depending on variant
  const variantClasses = {
    default: "py-1 px-3 min-h-[42px]",
    compact: "py-1 px-2 min-h-[32px] text-xs",
    compactFilter: "py-1 px-2 min-h-[42px] text-xs",
  }[variant];

  const hasSelected = Boolean(value && value.length > 0);

  return (
    <div className="space-y-1.5" ref={dropdownRef}>
      {label && <Label required={required}>{label}</Label>}

      <div className="relative">
        <button
          ref={buttonRef}
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={cx(
            "w-full border rounded-lg text-left flex items-center justify-between",
            "focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent",
            "bg-card transition-all pr-10 font-medium",
            hasSelected ? "border-brand-primary text-brand-primary" : "border-border text-foreground",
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
              <Icon className={cx("w-4 h-4", hasSelected ? "text-brand-primary" : "text-neutral-400")} />
            </div>
          )}

          <div className="flex items-center gap-1.5 py-1 px-1 overflow-hidden min-w-0 flex-1 pr-3">
            {selectedOptions.length === 0 && (!value || value.length === 0) ? (
              <span className="text-neutral-400 font-normal text-sm truncate">
                {placeholder || "Select..."}
              </span>
            ) : selectedOptions.length === 1 ? (
              <span className="text-brand-primary font-medium text-sm truncate">
                {selectedOptions[0].label}
              </span>
            ) : selectedOptions.length > 1 ? (
              <span className="text-brand-primary font-medium text-sm truncate">
                {selectedOptions.length} Selected
              </span>
            ) : (
              <span className="text-brand-primary font-medium text-sm truncate">
                {value.length === 1 ? value[0] : `${value.length} Selected`}
              </span>
            )}
          </div>

          <div
            className={cx(
              "absolute top-1/2 -translate-y-1/2 right-3 flex items-center gap-1.5 whitespace-nowrap",
              hasSelected ? "text-brand-primary" : "text-neutral-400"
            )}
          >
            {hasSelected && !disabled && (
              <div
                role="button"
                tabIndex={0}
                className="p-0.5 hover:opacity-80 rounded transition-colors cursor-pointer text-brand-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange?.([]);
                }}
                title="Clear all"
              >
                <X className="w-3.5 h-3.5" />
              </div>
            )}
            {loading ? (
              <div className="w-4 h-4 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
            ) : (
              <ChevronDown className={cx("w-4 h-4 transition-transform duration-200", isOpen ? "rotate-180" : "")} />
            )}
          </div>
        </button>

        {mounted && createPortal(
          <div
            ref={dropdownMenuRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className={cx(
              "fixed bg-card border border-border rounded-xl shadow-xl z-[9999] py-1 overflow-hidden transition-opacity duration-100 min-w-[200px]",
              coords?.dropUp ? "-translate-y-full" : "",
              isOpen && coords ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
            )}
            style={coords ? {
              top: coords.top,
              left: coords.left,
              // width: coords.width,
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
              <div className="max-h-60 overflow-y-auto custom-scrollbar">

                {loading && filteredOptions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-neutral-500 text-sm">
                    <div className="w-5 h-5 border-2 border-border border-t-brand-primary rounded-full animate-spin mx-auto mb-2" />
                    Finding options...
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-neutral-500 text-sm italic">
                    {searchTerm ? "No matches found" : "No options found"}
                  </div>
                ) : (
                  <>
                    {loading && (
                      <div className="px-4 py-2 bg-muted flex items-center gap-2 text-xs font-semibold text-neutral-500 border-b border-border">
                        <div className="w-3 h-3 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
                        Updating list...
                      </div>
                    )}
                    {filteredOptions.map((option) => {
                      const isSelected = value.includes(option.value);
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={cx(
                            "group w-full text-left flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors cursor-pointer",
                            isSelected
                              ? "bg-brand-primary/10 text-brand-primary font-medium"
                              : "text-foreground hover:bg-muted"
                          )}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleToggleOption(option.value);
                          }}
                        >
                          <div className="flex-1">
                            {option.render ? option.render(option) : option.label}
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-brand-primary shrink-0 ml-2" />
                          )}
                        </button>
                      );
                    })}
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
