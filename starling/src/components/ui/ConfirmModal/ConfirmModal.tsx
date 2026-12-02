"use client";
import React from 'react';
import { X, AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui';

interface ConfirmModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    // Optional: without a title the message becomes the primary text
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    type?: 'danger' | 'warning' | 'info';
    isLoading?: boolean;
    // Which button has focus when the modal opens (Enter activates it).
    // Defaults to Cancel for danger, so a reflexive Enter can't delete anything,
    // and to the confirm button otherwise.
    initialFocus?: 'confirm' | 'cancel';
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmText = "Confirm",
    cancelText = "Cancel",
    type = "warning",
    isLoading = false,
    initialFocus
}) => {
    if (!isOpen) return null;

    const focusConfirm = (initialFocus ?? (type === 'danger' ? 'cancel' : 'confirm')) === 'confirm';

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            {/* Backdrop */}
            <div
                className="absolute inset-0 bg-neutral-900/60 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />

            {/* Modal */}
            <div className={`relative bg-card rounded-2xl shadow-2xl overflow-hidden w-full ${title ? 'max-w-sm' : 'max-w-lg'} border border-border animate-in zoom-in-95 fade-in duration-200`}>
                <div className="p-6">
                    <div className="flex items-start gap-4 mb-5">
                        <div className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${type === 'danger' ? 'bg-status-danger/10 text-status-danger' :
                            type === 'warning' ? 'bg-brand-primary/10 text-brand-primary' :
                                'bg-accent-blue/10 text-accent-blue'
                            }`}>
                            <AlertTriangle className="w-5 h-5" />
                        </div>
                        <div className="flex-grow pt-1">
                            {title ? (
                                <>
                                    <h3 className="text-lg font-bold text-neutral-900 leading-tight mb-1">{title}</h3>
                                    <p className="text-sm text-neutral-500 leading-relaxed font-medium">{message}</p>
                                </>
                            ) : (
                                <div className="space-y-2">
                                    {message.split('\n\n').map((paragraph, idx) => (
                                        <p key={idx} className="text-[15px] text-neutral-900 leading-relaxed font-medium">{paragraph}</p>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button
                            onClick={onClose}
                            className="text-neutral-400 hover:text-neutral-600 mt-1 transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex justify-end gap-3 mt-8">
                        <Button
                            onClick={onClose}
                            disabled={isLoading}
                            variant='ghost'
                            size='sm'
                            autoFocus={!focusConfirm}
                        >
                            {cancelText}
                        </Button>
                        <Button
                            onClick={() => onConfirm()}
                            disabled={isLoading}
                            size='sm'
                            autoFocus={focusConfirm}
                            className={`${type === 'danger' ? 'bg-red-600 hover:bg-red-700 shadow-red-100 dark:shadow-red-900' :
                                type === 'warning' ? 'bg-brand-primary hover:opacity-90 shadow-brand-primary/20' :
                                    'bg-accent-blue hover:opacity-90 shadow-accent-blue/20'
                                } disabled:opacity-50`}
                        >
                            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : confirmText}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
};
