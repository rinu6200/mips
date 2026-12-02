import React, { useState, useRef, useEffect } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Input } from "../Input/Input";
import { Label } from "../Label/Label";
import { Button } from "../Button/Button";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface DatePickerProps {
  value?: Date;
  onChange: (date: Date) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  className?: string;
  required?: boolean;
}

export const DatePicker: React.FC<DatePickerProps> = ({
  value,
  onChange,
  placeholder = "Select date...",
  label,
  error,
  className = "",
  required,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [viewDate, setViewDate] = useState(value || new Date());
  const containerRef = useRef<HTMLDivElement>(null);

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

  const changeMonth = (offset: number) => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + offset, 1));
  };

  const isSelected = (day: number) => {
    return value &&
      value.getDate() === day &&
      value.getMonth() === viewDate.getMonth() &&
      value.getFullYear() === viewDate.getFullYear();
  };

  const isToday = (day: number) => {
    const today = new Date();
    return today.getDate() === day &&
      today.getMonth() === viewDate.getMonth() &&
      today.getFullYear() === viewDate.getFullYear();
  };

  return (
    <div className={cx("w-full", className)} ref={containerRef}>
      {label && (
        <Label required={required} className="mb-1.5">
          {label}
        </Label>
      )}
      <div className="relative">
        <Input
          value={value ? value.toLocaleDateString() : ""}
          readOnly
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          error={error}
          icon={CalendarIcon}
          className="cursor-pointer !rounded-lg"
        />

        {isOpen && (
          <div className="absolute z-50 mt-2 p-4 bg-card border border-border rounded-lg shadow-2xl min-w-[300px] animate-fade-in text-neutral-900 dark:text-white">
            <div className="flex items-center justify-between mb-4">
              <Button type="button" variant="ghost" size="sm" onClick={() => changeMonth(-1)} className="p-1">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="text-sm font-bold text-text-heading">
                {monthNames[viewDate.getMonth()]} {viewDate.getFullYear()}
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => changeMonth(1)} className="p-1">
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
                return (
                  <button
                    type="button"
                    key={day}
                    onClick={() => selectDate(day)}
                    className={cx(
                      "w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold transition-all",
                      isSelected(day) ? "bg-brand-primary text-white shadow-md scale-110" :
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
