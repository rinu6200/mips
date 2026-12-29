import React, { useState, useRef, useEffect, useId } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Input } from "../Input/Input";
import { Label } from "../Label/Label";
import { Button } from "../Button/Button";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface DatePickerProps {
  id?: string;
  value?: Date;
  onChange: (date: Date) => void;
  onClear?: () => void;
  placeholder?: string;
  label?: string;
  error?: string;
  className?: string;
  required?: boolean;
  clearable?: boolean;
  disabled?: boolean;
}

export const DatePicker: React.FC<DatePickerProps> = ({
  id,
  value,
  onChange,
  onClear,
  placeholder = "Select date...",
  label,
  error,
  className = "",
  required,
  clearable = true,
  disabled = false,
}) => {
  const generatedId = useId();
  const inputId = id || `datepicker-${generatedId}`;
  const validValue = value && !Number.isNaN(value.getTime()) ? value : undefined;

  const [isOpen, setIsOpen] = useState(false);
  const [viewDate, setViewDate] = useState(validValue || new Date());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (validValue) {
      setViewDate(validValue);
    }
  }, [validValue]);

  const daysInMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const firstDayOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getDay();

  const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectDate = (day: number) => {
    const newDate = new Date(viewDate.getFullYear(), viewDate.getMonth(), day);
    onChange(newDate);
    setIsOpen(false);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClear?.();
    setIsOpen(false);
  };

  const changeMonth = (offset: number) => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + offset, 1));
  };

  const isSelected = (day: number) => {
    return validValue &&
      validValue.getDate() === day &&
      validValue.getMonth() === viewDate.getMonth() &&
      validValue.getFullYear() === viewDate.getFullYear();
  };

  const isToday = (day: number) => {
    const today = new Date();
    return today.getDate() === day &&
      today.getMonth() === viewDate.getMonth() &&
      today.getFullYear() === viewDate.getFullYear();
  };

  const showClear = !disabled && clearable !== false && Boolean(validValue) && Boolean(onClear);

  return (
    <div
      className={cx("w-full", className)}
      ref={containerRef}
      onKeyDown={(e) => {
        if (e.key === "Escape" && isOpen) {
          e.preventDefault();
          setIsOpen(false);
        }
      }}
    >
      {label && (
        <Label htmlFor={inputId} required={required} className="mb-1.5">
          {label}
        </Label>
      )}
      <div className="relative">
        <Input
          id={inputId}
          value={validValue ? validValue.toLocaleDateString() : ""}
          readOnly
          disabled={disabled}
          onFocus={() => !disabled && setIsOpen(true)}
          onClick={() => !disabled && setIsOpen(true)}
          placeholder={placeholder}
          error={error}
          icon={CalendarIcon}
          aria-expanded={isOpen}
          className={cx("cursor-pointer !rounded-lg", showClear ? "pr-9" : "")}
        />

        {showClear && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear date"
            title="Clear date"
            className="absolute right-2.5 top-[21px] -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {isOpen && (
          <div
            role="dialog"
            aria-label="Choose date"
            className="absolute z-50 mt-2 p-4 bg-card border border-border rounded-lg shadow-2xl min-w-[300px] animate-fade-in text-neutral-900 dark:text-white"
          >
            <div className="flex items-center justify-between mb-4">
              <Button type="button" variant="ghost" size="sm" onClick={() => changeMonth(-1)} className="p-1" aria-label="Previous month">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="text-sm font-bold">
                {monthNames[viewDate.getMonth()]} {viewDate.getFullYear()}
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => changeMonth(1)} className="p-1" aria-label="Next month">
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-1 mb-2">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(d => (
                <div key={d} className="text-center text-[10px] uppercase font-bold text-neutral-400 py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstDayOfMonth }).map((_, i) => (
                <div key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const selected = Boolean(isSelected(day));
                return (
                  <button
                    type="button"
                    key={day}
                    aria-pressed={selected}
                    onClick={() => selectDate(day)}
                    className={cx(
                      "w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold transition-all",
                      selected ? "bg-brand-primary text-white shadow-md scale-110" :
                        isToday(day) ? "text-brand-primary font-extrabold bg-brand-primary/10 border border-brand-primary/20" :
                          "hover:bg-neutral-500"
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
