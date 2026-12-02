"use client";
import React, { useState, useEffect, createContext, useContext, useCallback } from 'react';
import { X, Check, AlertCircle, Info, AlertTriangle } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info' | 'warning';

import type { ReactNode } from 'react';

interface Toast {
    id: string;
    message: ReactNode;
    type: ToastType;
}

interface ToastContextType {
    showToast: (message: ReactNode, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
    const context = useContext(ToastContext);
    if (!context) {
        throw new Error('useToast must be used within a ToastProvider');
    }
    return context;
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [toasts, setToasts] = useState<Toast[]>([]);

    const showToast = useCallback((message: ReactNode, type: ToastType = 'success') => {
        const id = Math.random().toString(36).substring(2, 9);
        setToasts((prev) => [...prev, { id, message, type }]);
        setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 10000);
    }, []);

    const removeToast = (id: string) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    };

    return (
        <ToastContext.Provider value={{ showToast }}>
            {children}
            <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-[99999] flex flex-col gap-2 pointer-events-none items-center">
                {toasts.map((toast) => (
                    <div
                        key={toast.id}
                        className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border-l-[5px] border-t-[1px] border-r-0 border-b-0 animate-in slide-in-from-right-full transition-all duration-300 min-w-[300px] bg-card dark:bg-neutral-950 text-neutral-800 ${toast.type === 'success' ? 'border-l-status-success' :
                            toast.type === 'error' ? 'border-l-status-danger' :
                                toast.type === 'warning' ? 'border-l-status-warning' :
                                    'border-l-status-info'
                            }`}
                    >
                        <div className={`p-1.5 rounded-full flex items-center justify-center shrink-0 ${toast.type === 'success' ? 'bg-status-success' :
                            toast.type === 'error' ? 'bg-status-danger' :
                                toast.type === 'warning' ? 'bg-status-warning' :
                                    'bg-status-info'
                            }`}>
                            {toast.type === 'success' && <Check className="w-4 h-4 text-white" />}
                            {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-white" />}
                            {toast.type === 'warning' && <AlertTriangle className="w-4 h-4 text-white" />}
                            {toast.type === 'info' && <Info className="w-4 h-4 text-white" />}
                        </div>

                        <p className="text-sm font-medium flex-grow text-neutral-800">{toast.message}</p>

                        <button
                            onClick={() => removeToast(toast.id)}
                            className="text-neutral-400 hover:text-neutral-600 transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-50 p-2 rounded-lg"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
};
