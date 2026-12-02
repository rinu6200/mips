"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { ChevronDown } from "lucide-react";
import { Input, Label } from "../ui";

interface CountryCodeOption {
  readonly value: `+${string}`;
  readonly label: string;
}

const COUNTRY_CODES = [
  { value: "+1", label: "United States / Canada (+1)" },
  { value: "+7", label: "Russia / Kazakhstan (+7)" },
  { value: "+20", label: "Egypt (+20)" },
  { value: "+27", label: "South Africa (+27)" },
  { value: "+30", label: "Greece (+30)" },
  { value: "+31", label: "Netherlands (+31)" },
  { value: "+32", label: "Belgium (+32)" },
  { value: "+33", label: "France (+33)" },
  { value: "+34", label: "Spain (+34)" },
  { value: "+39", label: "Italy (+39)" },
  { value: "+41", label: "Switzerland (+41)" },
  { value: "+43", label: "Austria (+43)" },
  { value: "+44", label: "United Kingdom (+44)" },
  { value: "+45", label: "Denmark (+45)" },
  { value: "+46", label: "Sweden (+46)" },
  { value: "+47", label: "Norway (+47)" },
  { value: "+48", label: "Poland (+48)" },
  { value: "+49", label: "Germany (+49)" },
  { value: "+52", label: "Mexico (+52)" },
  { value: "+54", label: "Argentina (+54)" },
  { value: "+55", label: "Brazil (+55)" },
  { value: "+57", label: "Colombia (+57)" },
  { value: "+58", label: "Venezuela (+58)" },
  { value: "+60", label: "Malaysia (+60)" },
  { value: "+61", label: "Australia (+61)" },
  { value: "+62", label: "Indonesia (+62)" },
  { value: "+63", label: "Philippines (+63)" },
  { value: "+64", label: "New Zealand (+64)" },
  { value: "+65", label: "Singapore (+65)" },
  { value: "+66", label: "Thailand (+66)" },
  { value: "+81", label: "Japan (+81)" },
  { value: "+82", label: "South Korea (+82)" },
  { value: "+84", label: "Vietnam (+84)" },
  { value: "+86", label: "China (+86)" },
  { value: "+90", label: "Turkey (+90)" },
  { value: "+91", label: "India (+91)" },
  { value: "+92", label: "Pakistan (+92)" },
  { value: "+93", label: "Afghanistan (+93)" },
  { value: "+94", label: "Sri Lanka (+94)" },
  { value: "+95", label: "Myanmar (+95)" },
  { value: "+98", label: "Iran (+98)" },
  { value: "+212", label: "Morocco (+212)" },
  { value: "+213", label: "Algeria (+213)" },
  { value: "+216", label: "Tunisia (+216)" },
  { value: "+218", label: "Libya (+218)" },
  { value: "+234", label: "Nigeria (+234)" },
  { value: "+254", label: "Kenya (+254)" },
  { value: "+255", label: "Tanzania (+255)" },
  { value: "+256", label: "Uganda (+256)" },
  { value: "+351", label: "Portugal (+351)" },
  { value: "+352", label: "Luxembourg (+352)" },
  { value: "+353", label: "Ireland (+353)" },
  { value: "+358", label: "Finland (+358)" },
  { value: "+380", label: "Ukraine (+380)" },
  { value: "+420", label: "Czech Republic (+420)" },
  { value: "+421", label: "Slovakia (+421)" },
  { value: "+852", label: "Hong Kong (+852)" },
  { value: "+886", label: "Taiwan (+886)" },
  { value: "+966", label: "Saudi Arabia (+966)" },
  { value: "+971", label: "United Arab Emirates (+971)" },
  { value: "+972", label: "Israel (+972)" },
  { value: "+974", label: "Qatar (+974)" },
  { value: "+977", label: "Nepal (+977)" },
  { value: "+994", label: "Azerbaijan (+994)" },
  { value: "+995", label: "Georgia (+995)" },
  { value: "+998", label: "Uzbekistan (+998)" },
] as const satisfies readonly CountryCodeOption[];

type DialCode = (typeof COUNTRY_CODES)[number]["value"];

interface ParsedPhone {
  code: DialCode | "";
  number: string;
}

const DIAL_CODES: readonly DialCode[] = [...COUNTRY_CODES]
  .map((country) => country.value)
  .sort((a, b) => b.length - a.length);

const COUNTRY_CODE_OPTIONS = [...COUNTRY_CODES].sort((a, b) =>
  a.label.localeCompare(b.label)
);

function parsePhone(value: string): ParsedPhone {
  const raw = value ?? "";

  for (const code of DIAL_CODES) {
    if (!raw.startsWith(code)) continue;

    const rest = raw.slice(code.length);
    if (rest === "" || /^[\s\d\-()]/.test(rest)) {
      return { code, number: rest.replace(/^\s/, "") };
    }
  }

  return { code: "", number: raw };
}

function formatPhone(code: string, number: string): string {
  return [code, number].filter(Boolean).join(" ");
}

export function normalizePhone(value: string): string {
  const { code, number } = parsePhone(value);
  const digits = number.replace(/\D/g, "");
  return code ? `${code}${digits}` : digits;
}

function getNationalLengthRule(code: DialCode): { min: number; max: number; message: string } | null {
  if (code === "+91") {
    return { min: 10, max: 10, message: "Indian numbers must be 10 digits and start with 6–9." };
  }
  if (code === "+1") {
    return { min: 10, max: 10, message: "US/Canada numbers must be 10 digits (area code cannot start with 0 or 1)." };
  }
  if (code === "+44") {
    return { min: 9, max: 10, message: "UK numbers must be 9–10 digits after +44." };
  }
  return null;
}

export function validatePhoneNumber(value: string): { hasError: boolean; message?: string } {
  if (!value) return { hasError: false };

  if (/[a-zA-Z]/.test(value)) {
    return { hasError: true, message: "Phone number cannot contain letters." };
  }

  const plusCount = (value.match(/\+/g) || []).length;
  if (plusCount > 1) {
    return { hasError: true, message: "Phone number can contain only one + at the beginning." };
  }
  if (plusCount === 1 && !value.startsWith("+")) {
    return { hasError: true, message: "+ is only allowed at the beginning of the country code." };
  }

  const { code, number } = parsePhone(value);

  if (/\s/.test(number)) {
    return { hasError: true, message: "Phone number cannot contain spaces." };
  }

  if (!code) {
    return { hasError: true, message: "Select a valid country code." };
  }

  if (/[^\d\-()]/.test(number)) {
    return {
      hasError: true,
      message: "Phone number can only contain digits, hyphens (-), and parentheses.",
    };
  }

  const nationalDigits = number.replace(/\D/g, "");
  if (!nationalDigits) {
    return { hasError: true, message: "Phone number must contain digits." };
  }

  const totalDigits = code.slice(1).length + nationalDigits.length;
  if (totalDigits < 7 || totalDigits > 15) {
    return {
      hasError: true,
      message: "Enter a valid phone number with 7–15 digits including the country code.",
    };
  }

  if (nationalDigits.length >= 7 && /^(.)\1+$/.test(nationalDigits)) {
    return { hasError: true, message: "Enter a valid phone number. Repeated digits are not allowed." };
  }

  const nationalRule = getNationalLengthRule(code);
  if (nationalRule) {
    const { min, max, message } = nationalRule;
    if (nationalDigits.length < min || nationalDigits.length > max) {
      return { hasError: true, message };
    }
    if (code === "+91" && !/^[6-9]/.test(nationalDigits)) {
      return { hasError: true, message };
    }
    if (code === "+1" && !/^[2-9]/.test(nationalDigits)) {
      return { hasError: true, message };
    }
    if (code === "+44" && nationalDigits.startsWith("0")) {
      return { hasError: true, message };
    }
  }

  return { hasError: false };
}

interface PhoneNumberInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
}

export function PhoneNumberInput({
  label,
  required,
  value,
  onChange,
  error,
}: PhoneNumberInputProps) {
  const { code, number } = parsePhone(value);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
  const codeRef = useRef<HTMLDivElement>(null);

  const setActiveIndexImmediate = (idx: number) => {
    activeIndexRef.current = idx;
    setActiveIndex(idx);
  };

  const filteredCodes = useMemo(() => {
    const term = query.trim().toLowerCase().replace(/^\+/, "");
    if (!term) return COUNTRY_CODE_OPTIONS;
    return COUNTRY_CODE_OPTIONS.filter((country) => {
      const dial = country.value.toLowerCase().replace("+", "");
      return dial.includes(term) || country.label.toLowerCase().includes(term);
    });
  }, [query]);

  const handleCodeChange = (nextCode: string) => {
    onChange(formatPhone(nextCode, number.replace(/[^\d\s\-()]/g, "")));
    setIsOpen(false);
    setQuery("");
  };

  const stateRef = useRef({ isOpen, query, filteredCodes, handleCodeChange });
  useEffect(() => {
    stateRef.current = { isOpen, query, filteredCodes, handleCodeChange };
  });

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (codeRef.current && !codeRef.current.contains(event.target as Node)) {
        const { isOpen: open, query: q, filteredCodes: codes, handleCodeChange: onSelect } = stateRef.current;
        if (open && q.trim()) {
          const clean = q.trim().replace(/^\+/, "").toLowerCase();
          const match = codes.find(
            (c) =>
              c.value.toLowerCase().replace(/^\+/, "") === clean ||
              c.label.toLowerCase() === q.trim().toLowerCase()
          );
          if (match) {
            onSelect(match.value);
            return;
          }
        }
        setIsOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const getSelectedCode = () => {
    if (filteredCodes.length === 0) return null;
    const cleanQuery = query.trim().replace(/^\+/, "").toLowerCase();
    const exactMatch = filteredCodes.find(
      (c) =>
        c.value.toLowerCase().replace(/^\+/, "") === cleanQuery ||
        c.label.toLowerCase() === query.trim().toLowerCase()
    );
    if (activeIndexRef.current === 0 && exactMatch) {
      return exactMatch.value;
    }
    return filteredCodes[activeIndexRef.current]?.value || exactMatch?.value || filteredCodes[0]?.value;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
      } else if (filteredCodes.length > 0) {
        const next = (activeIndexRef.current + 1) % filteredCodes.length;
        setActiveIndexImmediate(next);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (isOpen && filteredCodes.length > 0) {
        const next = (activeIndexRef.current - 1 + filteredCodes.length) % filteredCodes.length;
        setActiveIndexImmediate(next);
      }
    } else if (event.key === "Enter") {
      if (isOpen && filteredCodes.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        const selected = getSelectedCode();
        if (selected) {
          handleCodeChange(selected);
          const container = codeRef.current?.parentElement;
          const numberInput = container?.querySelector<HTMLInputElement>("input[type='tel']");
          numberInput?.focus();
        }
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
      setQuery("");
    } else if (event.key === "Tab") {
      if (isOpen && filteredCodes.length > 0 && query.trim()) {
        const selected = getSelectedCode();
        if (selected) {
          handleCodeChange(selected);
        }
      }
    }
  };

  const handleNumberChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange(formatPhone(code, event.target.value));
  };

  const isCodeError = Boolean(error && (!code || error.toLowerCase().includes("country code")));

  return (
    <div className="flex flex-col gap-2">
      <Label required={required}>{label}</Label>
      <div className="flex items-start gap-2">
        <div ref={codeRef} className="relative w-[80px] shrink-0">
          <input
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-label="Country code"
            placeholder="Code"
            value={isOpen ? query : code}
            onFocus={() => {
              setQuery(code);
              setIsOpen(true);
              setActiveIndexImmediate(0);
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setIsOpen(true);
              setActiveIndexImmediate(0);
            }}
            onKeyDown={handleKeyDown}
            className={`w-full bg-card border rounded-xl py-2.5 pl-3 pr-8 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary ${
              isCodeError ? "border-status-danger" : "border-border"
            } ${!code && !query ? "placeholder:text-neutral-400" : ""}`}
          />
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          {isOpen && (
            <div className="absolute z-20 mt-1 max-h-44 w-full overflow-y-auto rounded-lg border border-border bg-card py-0.5 shadow-md">
              {filteredCodes.length === 0 ? (
                <div className="px-2 py-1.5 text-xs italic text-neutral-500">No matches</div>
              ) : (
                filteredCodes.map((country, index) => (
                  <button
                    key={country.value}
                    type="button"
                    title={country.label}
                    className={`w-full truncate px-2 py-1 text-left text-xs ${
                      index === activeIndex
                        ? "bg-brand-primary/10 text-brand-primary font-medium"
                        : country.value === code
                        ? "bg-brand-primary/5 text-brand-primary"
                        : "text-foreground hover:bg-muted"
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleCodeChange(country.value)}
                  >
                    {country.value}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <Input
          type="tel"
          inputMode="tel"
          placeholder=""
          value={number}
          maxLength={20}
          containerClassName="flex-1 min-w-0"
          error={error}
          onChange={handleNumberChange}
        />
      </div>
    </div>
  );
}
