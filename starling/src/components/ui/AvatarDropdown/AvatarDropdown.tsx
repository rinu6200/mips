import React, { useState, useEffect, useRef } from 'react';
import { Avatar, AvatarGroup } from '../Avatar/Avatar';

export interface AvatarDropdownOption {
    name: string;
    value?: string;
    email?: string;
    emailAddress?: string;
    label?: string;
    initials?: string;
    assignToMe?: boolean;
}

export interface AvatarDropdownProps {
    value: string | string[];
    onChange: (val: any) => void;
    options: AvatarDropdownOption[];
    placeholder?: string;
    multiple?: boolean;
    loading?: boolean;
}

export const AvatarDropdown: React.FC<AvatarDropdownProps> = ({ value, onChange, options, placeholder = "Search...", multiple = false, loading = false }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [dropUp, setDropUp] = useState(false);
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (isOpen && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const spaceNeeded = 300; // matching max-h-[300px]
            if (spaceBelow < spaceNeeded && rect.top > spaceNeeded) {
                setDropUp(true);
            } else {
                setDropUp(false);
            }
        }
    }, [isOpen]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
                setSearch("");
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const getInitials = (n: string) => (n || '').split(' ').filter(Boolean).map((x: string) => x[0]).join('').substring(0, 2).toUpperCase() || 'U';

    const matchOption = (opt: AvatarDropdownOption, val: string) => {
        if (!val) return false;
        return opt.value === val ||
            opt.name === val ||
            opt.label === val ||
            (opt.email && opt.email === val) ||
            (opt.emailAddress && opt.emailAddress === val);
    };

    const selectedAssignee = !multiple
        ? (options.find((a) => matchOption(a, value as string)) || { name: value as string, email: '' })
        : null;

    const selectedOptions = multiple && Array.isArray(value)
        ? value.map(v => options.find(o => matchOption(o, v)) || { name: v, email: '' })
        : [];

    const filteredOptions = search.trim() ? options.filter(a =>
        a.name.toLowerCase().includes(search.toLowerCase()) ||
        (a.email && a.email.toLowerCase().includes(search.toLowerCase())) ||
        (a.emailAddress && a.emailAddress.toLowerCase().includes(search.toLowerCase())) ||
        (a.label && a.label.toLowerCase().includes(search.toLowerCase()))
    ) : options;

    const isSelected = (opt: AvatarDropdownOption) => {
        if (multiple) return Array.isArray(value) && value.some(v => matchOption(opt, v));
        return matchOption(opt, value as string);
    };

    const handleSelect = (opt: AvatarDropdownOption) => {
        const valToEmit = opt.value || opt.name;
        if (multiple) {
            const currentValues = Array.isArray(value) ? value : [];
            if (currentValues.some(v => matchOption(opt, v))) {
                onChange(currentValues.filter(v => !matchOption(opt, v)));
            } else {
                onChange([...currentValues, valToEmit]);
            }
        } else {
            onChange(valToEmit);
            setIsOpen(false);
            setSearch("");
        }
    };

    const displayValue = multiple
        ? ''
        : (selectedAssignee ? selectedAssignee.name : '');

    return (
        <div className="relative w-full" ref={containerRef}>
            <div
                className={`flex items-center gap-2 border rounded-lg px-3 py-2 cursor-text transition-all bg-card min-h-[42px]
                ${isOpen ? 'border-brand-primary ring-2 ring-brand-primary/20' : 'border-border hover:border-border'}
                ${multiple ? 'flex-wrap' : ''}`}
                onClick={() => setIsOpen(true)}
            >
                {!isOpen && !multiple && selectedAssignee && (
                    <Avatar size="xs" name={selectedAssignee.name} initials={selectedAssignee.initials || getInitials(selectedAssignee.name)} className="w-[22px] h-[22px] text-[9px] shrink-0" />
                )}
                {!isOpen && multiple && selectedOptions.length > 0 && (
                    <AvatarGroup>
                        {selectedOptions.slice(0, 3).map((opt, i) => (
                            <Avatar key={i} size="xs" name={opt.name} initials={opt.initials || getInitials(opt.name)} className="w-[22px] h-[22px] text-[9px] ring-2 ring-white dark:ring-neutral-300 shrink-0" />
                        ))}
                        {selectedOptions.length > 3 && (
                            <Avatar size="xs" initials={`+${selectedOptions.length - 3}`} variant="neutral" className="w-[22px] h-[22px] text-[9px] ring-2 ring-white dark:ring-neutral-300 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 shrink-0" title={selectedOptions.slice(3).map(o => o.name).join('\n')} />
                        )}
                    </AvatarGroup>
                )}
                <input
                    type="text"
                    className="bg-transparent border-none outline-none text-sm w-full font-normal text-foreground placeholder-neutral-400 dark:placeholder-neutral-500 flex-1 min-w-[50px]"
                    value={isOpen ? search : displayValue}
                    onChange={(e) => { setSearch(e.target.value); setIsOpen(true); }}
                    onFocus={() => { setIsOpen(true); setSearch(""); }}
                    placeholder={isOpen ? "Search..." : (multiple && selectedOptions.length > 0 ? "" : placeholder)}
                />
            </div>

            {isOpen && (
                <div className={`absolute left-0 w-full z-[80] bg-card rounded-xl shadow-xl border border-border  py-1 max-h-[300px] overflow-y-auto custom-scrollbar dropdown-animation ${dropUp ? 'bottom-full mb-1' : 'top-full mt-1'}`}>
                    {loading ? (
                        <div className="px-4 py-3 text-sm text-foreground text-center flex items-center justify-center gap-2">
                            <div className="w-4 h-4 border-2 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
                            Loading users...
                        </div>
                    ) : filteredOptions.length === 0 ? (
                        <div className="px-4 py-3 text-sm text-foreground text-center">No options found</div>
                    ) : (
                        filteredOptions.map((opt, i) => (
                            <button
                                key={i}
                                type="button"
                                className={`w-full text-left flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted dark:hover:bg-neutral-800/70 border-l-2 ${isSelected(opt) ? 'border-brand-primary bg-brand-primary/5 dark:bg-brand-primary/10' : 'border-transparent'}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleSelect(opt);
                                }}
                            >
                                <Avatar size="xs" name={opt.name} initials={opt.initials || getInitials(opt.name)} className="shrink-0" />
                                <div className="flex flex-col min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <span className={`text-sm truncate ${isSelected(opt) ? 'font-bold text-foreground' : 'font-normal text-foreground'}`} title={opt.name}>
                                            {opt.name}
                                        </span>
                                        {opt.assignToMe && (
                                            <span className="text-xs text-foreground whitespace-nowrap">(Assign to me)</span>
                                        )}
                                    </div>
                                    {opt.email && (
                                        <span className="text-xs text-foreground truncate" title={opt.email}>{opt.email}</span>
                                    )}
                                </div>
                            </button>
                        ))
                    )}
                </div>
            )}
        </div>
    );
};
