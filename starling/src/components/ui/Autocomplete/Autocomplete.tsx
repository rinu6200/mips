import React, { useState, useRef, useEffect } from "react";
import { Search, X, ChevronDown } from "lucide-react";
import { Input } from "../Input/Input";

const cx = (...classes: (string | undefined | null | false)[]) => {
  return classes.filter(Boolean).join(" ");
};

export interface AutocompleteOption {
  label: string;
  value: any;
}

export interface AutocompleteProps {
  options: AutocompleteOption[];
  onSelect: (value: any) => void;
  placeholder?: string;
  defaultValue?: string;
  className?: string;
  error?: string;
  label?: string;
}

export const Autocomplete: React.FC<AutocompleteProps> = ({
  options,
  onSelect,
  placeholder = "Search...",
  defaultValue = "",
  className = "",
  error,
  label,
}) => {
  const [inputValue, setInputValue] = useState(defaultValue);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const filteredOptions = options.filter(opt =>
    opt.label.toLowerCase().includes(inputValue.toLowerCase())
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === "ArrowDown") setIsOpen(true);
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        setHighlightedIndex(prev => (prev + 1) % filteredOptions.length);
        break;
      case "ArrowUp":
        setHighlightedIndex(prev => (prev - 1 + filteredOptions.length) % filteredOptions.length);
        break;
      case "Enter":
        if (highlightedIndex >= 0) {
          selectOption(filteredOptions[highlightedIndex]);
        }
        break;
      case "Escape":
        setIsOpen(false);
        break;
    }
  };

  const selectOption = (opt: AutocompleteOption) => {
    setInputValue(opt.label);
    onSelect(opt.value);
    setIsOpen(false);
  };

  return (
    <div className={cx("relative w-full", className)} ref={containerRef}>
      <Input
        label={label}
        value={inputValue}
        onChange={(e) => {
          setInputValue(e.target.value);
          setIsOpen(true);
          setHighlightedIndex(-1);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        error={error}
        icon={Search}
        className="pr-10"
      />

      {isOpen && filteredOptions.length > 0 && (
        <div className="absolute z-50 w-full mt-2 py-1 bg-card border border-border rounded-xl shadow-xl max-h-60 overflow-y-auto anima-fade-in">
          {filteredOptions.map((opt, idx) => (
            <button
              key={idx}
              className={cx(
                "w-full px-4 py-2.5 text-left text-sm font-medium transition-colors",
                idx === highlightedIndex ? "bg-brand-primary/10 text-brand-primary" : "text-text-body hover:bg-neutral-50"
              )}
              onClick={() => selectOption(opt)}
              onMouseEnter={() => setHighlightedIndex(idx)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
