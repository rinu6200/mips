"use client";

import React, { useState, KeyboardEvent } from 'react';
import { X } from 'lucide-react';

export interface TagInputProps {
    value?: string[];
    onChange?: (tags: string[]) => void;
    placeholder?: string;
    className?: string;
}

export const TagInput: React.FC<TagInputProps> = ({
    value = [],
    onChange,
    placeholder = 'Type and press enter...',
    className = '',
}) => {
    const [inputValue, setInputValue] = useState('');

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const trimmedValue = inputValue.trim();
            if (trimmedValue && !value.includes(trimmedValue)) {
                onChange?.([...value, trimmedValue]);
            }
            setInputValue('');
        }
    };

    const handleRemove = (tagToRemove: string) => {
        onChange?.(value.filter((tag) => tag !== tagToRemove));
    };

    return (
        <div className={`flex flex-wrap gap-2 w-full border border-border rounded-xl py-2.5 px-4 focus-within:ring-2 focus-within:ring-brand-primary bg-card ${className}`}>
            {value.map((tag) => (
                <div
                    key={tag}
                    className="bg-brand-primary/10 text-brand-primary px-3 py-1 rounded-full flex items-center gap-2 text-sm"
                >
                    {tag}
                    <X
                        className="w-3 h-3 cursor-pointer hover:text-brand-primary"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleRemove(tag);
                        }}
                    />
                </div>
            ))}
            <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={value.length === 0 ? placeholder : ''}
                className="border-none outline-none flex-grow bg-transparent text-sm text-neutral-700 min-w-[120px]"
            />
        </div>
    );
};
