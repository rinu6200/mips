import React from "react";

interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
    label?: React.ReactNode;
    onChange?: (checked: boolean) => void;
    containerClassName?: string;
}

export const Checkbox: React.FC<CheckboxProps> = ({
    label,
    checked,
    onChange,
    className = "",
    containerClassName = "",
    id,
    disabled,
    ...props
}) => {
    const checkboxId = id || (typeof label === "string" ? label.replace(/\s+/g, "-").toLowerCase() : undefined);

    return (
        <label
            className={`flex items-center gap-2.5 group cursor-pointer ${disabled ? "opacity-50 cursor-not-allowed" : ""} ${containerClassName}`}
            htmlFor={checkboxId}
        >
            <div className="relative flex items-center justify-center">
                <input
                    id={checkboxId}
                    type="checkbox"
                    className={`
 peer appearance-none w-4 h-4 border border-border rounded bg-card
 checked:bg-brand-primary checked:border-brand-primary 
 transition-all cursor-pointer 
 disabled:cursor-not-allowed
 focus:outline-none focus:ring-2 focus:ring-brand-primary focus:ring-offset-1
 ${className}
 `}
                    checked={checked}
                    onChange={(e) => onChange?.(e.target.checked)}
                    disabled={disabled}
                    {...props}
                />
                <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    className="absolute w-3 h-3 text-white pointer-events-none hidden peer-checked:block"
                    stroke="currentColor"
                    strokeWidth="4"
                >
                    <path d="M20 6L9 17L4 12" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </div>
            {label && (
                <span className="text-sm font-medium text-neutral-600 group-hover:text-neutral-900 transition-colors">
                    {label}
                </span>
            )}
        </label>
    );
};
