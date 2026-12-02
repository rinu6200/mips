"use client";

import React, { ReactNode } from "react";
import { X } from "lucide-react";

export interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: ReactNode;
    children: ReactNode;
    className?: string;
    maxWidth?: "max-w-xs" | "max-w-sm" | "max-w-md" | "max-w-lg" | "max-w-xl" | "max-w-2xl" | "max-w-3xl" | "max-w-4xl" | "max-w-5xl" | "max-w-6xl" | "max-w-7xl" | "max-w-full";
}

export const Modal: React.FC<ModalProps> = ({
    isOpen,
    onClose,
    title,
    children,
    className = "",
    maxWidth = "max-w-lg",
}) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />

            {/* Modal */}
            <div
                className={`relative bg-card rounded-2xl shadow-2xl overflow-hidden custom-scrollbar w-full ${maxWidth} border border-border animate-in zoom-in-95 fade-in duration-200 flex flex-col max-h-[90vh] ${className}`}
            >
                {title ? (
                    <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
                        <h2 className="text-lg font-bold text-neutral-800">{title}</h2>
                        <button
                            onClick={onClose}
                            className="text-neutral-400 hover:text-neutral-600 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-50 p-2 rounded-lg outline-none"
                            aria-label="Close modal"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                ) : (
                    <button
                        onClick={onClose}
                        className="absolute top-4 right-4 p-2 hover:bg-neutral-100 rounded-full transition-colors text-neutral-500 hover:text-neutral-700 z-10 outline-none"
                        aria-label="Close modal"
                    >
                        <X className="w-5 h-5" />
                    </button>
                )}

                <div className="overflow-y-auto custom-scrollbar">
                    {children}
                </div>
            </div>
        </div>
    );
};
