"use client";

import React, { useState, KeyboardEvent } from 'react';
import { X, Check } from 'lucide-react';
import { validateEmailList } from '@/utils/emailValidator';
import { Text } from '../Typography/Typography';

export interface EmailChipInputProps {
    value?: string[];
    onChange?: (emails: string[]) => void;
    placeholder?: string;
    className?: string;
    onError?: (errors: string[]) => void;
    maxEmails?: number;
}

export const EmailChipInput: React.FC<EmailChipInputProps> = ({
    value = [],
    onChange,
    placeholder = 'Type email and press Enter...',
    className = '',
    onError,
    maxEmails = 10,
}) => {
    const [inputValue, setInputValue] = useState('');
    const [errors, setErrors] = useState<string[]>([]);

    const addEmail = (email: string) => {
        const trimmedEmail = email.trim().toLowerCase();

        if (!trimmedEmail) return;

        // Validate single email
        const validation = validateEmailList(trimmedEmail);

        if (!validation.valid) {
            setErrors(validation.errors);
            onError?.(validation.errors);
            return;
        }

        // Check if already exists
        if (value.includes(trimmedEmail)) {
            const err = ['This email is already added'];
            setErrors(err);
            onError?.(err);
            return;
        }

        // Check max emails
        if (value.length >= maxEmails) {
            const err = [`Maximum ${maxEmails} emails allowed`];
            setErrors(err);
            onError?.(err);
            return;
        }

        const newEmails = [...value, trimmedEmail];
        onChange?.(newEmails);
        setInputValue('');
        setErrors([]);
        onError?.([]);
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addEmail(inputValue);
        } else if (e.key === ',' && inputValue.trim()) {
            e.preventDefault();
            addEmail(inputValue.replace(/,\s*$/, ''));
        } else if (e.key === ' ' && inputValue.trim()) {
            e.preventDefault();
            addEmail(inputValue.replace(/,\s*$/, ''));
        }
    };

    const handleRemove = (emailToRemove: string) => {
        const newEmails = value.filter((email) => email !== emailToRemove);
        onChange?.(newEmails);
        setErrors([]);
        onError?.([]);
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setInputValue(e.target.value);
        // Clear errors when user starts typing
        if (errors.length > 0) {
            setErrors([]);
            onError?.([]);
        }
    };

    const handleBlur = () => {
        if (inputValue.trim()) {
            addEmail(inputValue);
        }
    };

    return (
        <div className="w-full">
            <div
                className={`flex flex-wrap items-center gap-2 w-full border rounded-xl py-2 px-3 focus-within:ring-2 focus-within:ring-brand-primary/20 focus-within:border-brand-primary transition-all bg-card ${
                    errors.length > 0 ? 'border-status-danger' : 'border-border'
                } ${className}`}
            >
                {value.map((email) => (
                    <div
                        key={email}
                        className="bg-brand-primary/10 text-brand-primary px-3 py-1.5 rounded flex items-center gap-2 text-sm font-medium break-all min-w-0"
                    >
                        <X
                            className="w-3.5 h-3.5 cursor-pointer hover:text-status-danger flex-shrink-0"
                            onClick={() => handleRemove(email)}
                        />
                        <span className="break-all">{email}</span>
                    </div>
                ))}
                <div className="flex-1 flex items-center gap-1.5 min-w-[140px]">
                    <input
                        type="email"
                        value={inputValue}
                        onChange={handleInputChange}
                        onKeyDown={handleKeyDown}
                        onBlur={handleBlur}
                        placeholder={value.length === 0 ? placeholder : 'Add another email...'}
                        className="border-none outline-none flex-grow bg-transparent text-sm text-foreground min-w-[80px] w-full placeholder:text-neutral-400"
                    />
                    {inputValue.trim().length > 0 && (
                        <div className="flex items-center gap-1 shrink-0">
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => addEmail(inputValue)}
                                title="Add email (or press Enter)"
                                aria-label="Add email"
                                className="w-7 h-7 flex items-center justify-center rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:text-brand-primary hover:border-brand-primary hover:bg-brand-primary/5 dark:hover:bg-brand-primary/10 shadow-xs transition-colors cursor-pointer"
                            >
                                <Check className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                    setInputValue('');
                                    setErrors([]);
                                    onError?.([]);
                                }}
                                title="Clear"
                                aria-label="Clear input"
                                className="w-7 h-7 flex items-center justify-center rounded-md border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-status-danger hover:border-status-danger/30 hover:bg-status-danger/10 dark:hover:bg-status-danger/20 shadow-xs transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                </div>
            </div>
            {errors.length > 0 && (
                <Text size="xs" color="danger" className="mt-1.5 break-words">
                    {errors[0]}
                </Text>
            )}
            {value.length > 0 && errors.length === 0 && (
                <Text size="xs" color="neutral-400" variant="primary" className="mt-1.5">
                    {value.length}/{maxEmails} email{value.length !== 1 ? 's' : ''} added
                </Text>
            )}
        </div>
    );
};
