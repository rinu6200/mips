"use client";

import { Title, Text } from "../Typography/Typography";
import React, { useState, useRef, useEffect, useMemo, useId } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, LucideIcon, Search, X, Check } from "lucide-react";
import { Label } from "../Label/Label";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface Option {
  value: string;
  label: string;
  disabled?: boolean;
  render?: (option: Option) => React.ReactNode;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> {
  label?: string;
  error?: string;
  icon?: LucideIcon;
  options?: Option[];
  variant?: "default" | "compact";
  onValueChange?: (value: string) => void;
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  placeholder?: string;
  required?: boolean;
  loading?: boolean;
  searchable?: boolean;
  clearable?: boolean;
  additionalClassName?: string;
  renderOption?: (option: Option, isSelected: boolean) => React.ReactNode;
}

export const Select: React.FC<SelectProps> = ({
  label,
  error,
  icon: Icon,
  options = [],
  variant = "default",
  className = "",
  children,
  onValueChange,
  onChange,
  placeholder,
  required,
  value: propValue,
  defaultValue,
  name,
  disabled,
  loading,
  searchable = true,
  clearable = true,
  additionalClassName,
  renderOption,
  ...props
}) => {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [internalValue, setInternalValue] = useState<string>(
    (propValue as string) || (defaultValue as string) || ""
  );
  const [searchTerm, setSearchTerm] = useState("");

  const [coords, setCoords] = useState<{ top: number; left: number; width: number; dropUp: boolean } | null>(null);

  const generatedId = useId();
  const { id: propId, ...restProps } = props;
  const triggerId = propId || `select-${generatedId}`;
  const listboxId = `${triggerId}-listbox`;

  const dropdownRef = useRef<HTMLDivElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  const hiddenSelectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (propValue !== undefined) {
      setInternalValue(propValue as string);
    }
  }, [propValue]);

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

  const handleSelect = (val: string) => {
    if (propValue === undefined) {
      setInternalValue(val);
    }
    setIsOpen(false);

    if (onValueChange) onValueChange(val);

    if (onChange && hiddenSelectRef.current) {
      hiddenSelectRef.current.value = val;
      const event = new Event("change", { bubbles: true });
      hiddenSelectRef.current.dispatchEvent(event);
      onChange({
        target: { value: val, name: name },
        currentTarget: { value: val, name: name }
      } as any);
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleSelect("");
  };

  const variantClasses = {
    default: "py-2.5 px-4 text-sm h-[42px]",
    compact: "py-1.5 px-3 text-xs h-[33.6px] min-w-[80px]",
  }[variant];

  const resolvedOptions = useMemo(() => {
    if (children) {
      const childOptions: Option[] = [];
      React.Children.forEach(children, (child) => {
        if (React.isValidElement(child) && child.type === "option") {
          const childElement = child as React.ReactElement<any>;
          const val = childElement.props.value;
          const label = childElement.props.children;
          if (val && val !== "") {
            childOptions.push({ value: val as string, label: label as string });
          }
        }
      });
      return [...options, ...childOptions];
    }
    return options;
  }, [children, options]);

  const filteredOptions = useMemo(() => {
    if (!searchTerm) return resolvedOptions;
    const lowerSearch = searchTerm.toLowerCase();
    return resolvedOptions.filter(opt =>
      opt.label.toLowerCase().includes(lowerSearch)
    );
  }, [resolvedOptions, searchTerm]);

  useEffect(() => {
    if (!isOpen) {
      setActiveIndex(-1);
      return;
    }
    if (filteredOptions.length === 0) {
      setActiveIndex(-1);
      return;
    }
    const selectedIdx = filteredOptions.findIndex((opt) => opt.value === internalValue && !opt.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : filteredOptions.findIndex((opt) => !opt.disabled));
  }, [isOpen, searchTerm, filteredOptions, internalValue]);

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
    }
  }, [isOpen, activeIndex]);

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setSearchTerm("");
    if (restoreFocus) buttonRef.current?.focus();
  };

  // Next enabled option index in the given direction, wrapping around; -1 when none are enabled.
  const nextEnabledIndex = (from: number, step: 1 | -1) => {
    const count = filteredOptions.length;
    for (let i = 1; i <= count; i++) {
      const idx = (((from + step * i) % count) + count) % count;
      if (!filteredOptions[idx].disabled) return idx;
    }
    return -1;
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => nextEnabledIndex(prev < 0 ? -1 : prev, 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredOptions.length === 0) return;
      setActiveIndex((prev) => nextEnabledIndex(prev < 0 ? 0 : prev, -1));
      return;
    }
    if (e.key === "Enter" && activeIndex >= 0 && filteredOptions[activeIndex] && !filteredOptions[activeIndex].disabled) {
      e.preventDefault();
      handleSelect(filteredOptions[activeIndex].value);
      buttonRef.current?.focus();
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setIsOpen(true);
      return;
    }
    if (isOpen) {
      handleMenuKeyDown(e);
    }
  };

  const selectedOption = resolvedOptions.find((opt) => opt.value === internalValue);
  const displayLabel = selectedOption ? selectedOption.label : (placeholder || "");

  return (
    <div className={additionalClassName ? additionalClassName : " w-full"} ref={dropdownRef}>
      {label && <Label htmlFor={triggerId} required={required}>{label}</Label>}

      <select
        ref={hiddenSelectRef}
        name={name}
        value={internalValue}
        onChange={(e) => { }}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        disabled={disabled}
        {...restProps}
      >
        {placeholder && <option value="" disabled />}
        {onChange
          ? resolvedOptions.map((opt, index) => (
              <option key={`${String(opt.value)}-${index}`} value={typeof opt.value === 'object' ? JSON.stringify(opt.value) : opt.value} />
            ))
          : selectedOption && (
              <option value={typeof selectedOption.value === 'object' ? JSON.stringify(selectedOption.value) : selectedOption.value} />
            )}
      </select>

      <div className={cx("relative w-full", className)}>
        <button
          ref={buttonRef}
          id={triggerId}
          type="button"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-haspopup="listbox"
          aria-invalid={error ? true : undefined}
          onClick={() => setIsOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
          className={cx(
            "w-full border border-border rounded-lg text-left flex items-center justify-between",
            "focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent",
            "bg-card transition-all text-foreground",
            disabled ? "bg-muted text-neutral-500 cursor-not-allowed" : "cursor-pointer",
            Icon ? "pl-10" : "",
            error ? "border-red-500 focus:ring-red-500" : "",
            variantClasses,
            !disabled && clearable !== false && internalValue
              ? (variant === "compact" ? "!pr-[44px]" : "!pr-[48px]")
              : (variant === "compact" ? "!pr-8" : "!pr-10")
          )}
          disabled={disabled}
        >
          {Icon && (
            <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <Icon className="w-4 h-4 text-neutral-400" />
            </div>
          )}

          <span
            title={displayLabel}
            className={cx(
              "block truncate min-w-0 flex-1",
              !selectedOption && placeholder ? "text-neutral-400 font-normal" : ""
            )}
          >
            {selectedOption?.render ? selectedOption.render(selectedOption) : displayLabel}
          </span>

          <div
            className={cx(
              "absolute top-1/2 -translate-y-1/2 text-neutral-400 right-3 flex items-center gap-2 pointer-events-none",
              variant === "compact" ? "right-2" : "right-3",
              isOpen ? "rotate-180" : ""
            )}
          >
            {loading ? (
              <div className="w-4 h-4 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
            ) : (
              <ChevronDown className={variant === "compact" ? "w-3 h-3 transition-transform duration-200" : "w-4 h-4 transition-transform duration-200"} />
            )}
          </div>
        </button>

        {!disabled && clearable !== false && internalValue && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear selection"
            title="Clear"
            className={cx(
              "absolute top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800",
              variant === "compact" ? "right-6" : "right-7"
            )}
          >
            <X className={variant === "compact" ? "w-3 h-3" : "w-3.5 h-3.5"} />
          </button>
        )}

        {mounted && isOpen && createPortal(
          <div
            ref={dropdownMenuRef}
            onKeyDown={handleMenuKeyDown}
            className={cx(
              "fixed bg-card border border-border rounded-xl shadow-xl z-[1001] py-1 overflow-hidden transition-opacity duration-100",
              coords?.dropUp ? "-translate-y-full" : "",
              coords ? "opacity-100 visible" : "opacity-0 invisible pointer-events-none"
            )}
            style={coords ? {
              top: coords.top,
              left: coords.left,
              width: coords.width,
            } : { top: 0, left: 0 }}
          >
            {searchable && (
              <div className="px-3 py-2 sticky top-0 bg-card border-b border-border z-10">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
                  <input
                    type="text"
                    aria-label="Search options"
                    aria-controls={listboxId}
                    aria-activedescendant={activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined}
                    className="w-full pl-8 pr-3 py-1.5 text-sm bg-muted border-none rounded-md focus:ring-1 focus:ring-brand-primary focus:bg-card transition-all outline-none text-foreground placeholder-neutral-400"
                    placeholder="Search options..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    autoFocus
                  />
                </div>
              </div>
            )}
            <div id={listboxId} role="listbox" className="max-h-60 overflow-y-auto custom-scrollbar">

              {loading && filteredOptions.length === 0 ? (
                <div className="px-4 py-8 text-center text-neutral-500 text-sm">
                  <div className="w-5 h-5 border-2 border-border border-t-brand-primary rounded-full animate-spin mx-auto mb-2" />
                  Loading options...
                </div>
              ) : filteredOptions.length === 0 ? (
                <div className="px-4 py-8 text-center text-neutral-500 text-sm italic">
                  {searchTerm ? "No matches found" : "No options available"}
                </div>
              ) : (
                <>
                  {loading && (
                    <div className="px-4 py-2 bg-muted flex items-center gap-2 text-xs font-semibold text-neutral-500 border-b border-border">
                      <div className="w-3 h-3 border-2 border-border border-t-brand-primary rounded-full animate-spin" />
                      Updating options...
                    </div>
                  )}

                  {filteredOptions.map((option, index) => {
                    const isSelected = internalValue === option.value;
                    const isDisabled = option.disabled === true;
                    const isActive = index === activeIndex;
                    return (
                      <button
                        ref={(el) => { optionRefs.current[index] = el; }}
                        id={`${listboxId}-opt-${index}`}
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={isDisabled || undefined}
                        key={`${String(option.value)}-${index}`}
                        type="button"
                        disabled={isDisabled}
                        className={cx(
                          "w-full text-left flex items-center gap-3 px-4 py-2.5 text-sm transition-colors",
                          isDisabled
                            ? "text-neutral-400 cursor-not-allowed opacity-60"
                            : isSelected
                              ? "text-brand-primary cursor-pointer"
                              : "text-foreground hover:bg-muted cursor-pointer",
                          isActive && !isDisabled && "bg-muted"
                        )}
                        onMouseEnter={() => { if (!isDisabled) setActiveIndex(index); }}
                        onClick={() => !isDisabled && handleSelect(option.value)}
                      >
                        {renderOption ? (
                          renderOption(option, isSelected)
                        ) : (
                          <>
                            <span className="flex-1 whitespace-normal break-words min-w-0" title={option.label}>
                              {option.render ? option.render(option) : option.label}
                            </span>
                            {isSelected && !isDisabled && (
                              <Check className="w-4 h-4 text-brand-primary shrink-0" />
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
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
