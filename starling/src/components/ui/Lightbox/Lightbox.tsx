"use client";
import React, { useState, useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, Download, FileText, Minimize2, Lock } from 'lucide-react';
import { Flex, Text, Button } from '@/components/ui';

interface LightboxProps {
    isOpen: boolean;
    onClose: () => void;
    attachments: {
        id: string;
        name: string;
        url: string;
        size?: string;
        mimeType?: string;
        uploadedBy?: string;
        uploadedAt?: string;
        isGtc?: boolean;
    }[];
    startIndex: number;
    onIndexChange?: (newIndex: number) => void;
    onDownload?: () => void;
}

/**
 * Lightbox modal viewer for previewing ticket attachments (images, PDFs, documents)
 * with navigation controls, download action, and GTC compliance indicators.
 */
export const Lightbox: React.FC<LightboxProps> = ({
    isOpen,
    onClose,
    attachments,
    startIndex,
    onIndexChange,
    onDownload
}) => {
    const [currentIndex, setCurrentIndex] = useState(startIndex);
    const [isZoomed, setIsZoomed] = useState(false);

    useEffect(() => {
        setCurrentIndex(startIndex);
    }, [startIndex]);

    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden';
            const handleKeyDown = (e: KeyboardEvent) => {
                if (e.key === 'Escape') onClose();
                if (e.key === 'ArrowLeft') handlePrev();
                if (e.key === 'ArrowRight') handleNext();
            };
            window.addEventListener('keydown', handleKeyDown);
            return () => {
                document.body.style.overflow = '';
                window.removeEventListener('keydown', handleKeyDown);
            };
        }
    }, [isOpen]);

    if (!isOpen || attachments.length === 0) return null;

    const currentAttachment = attachments[currentIndex];
    const isImage = currentAttachment.mimeType?.startsWith('image/') ||
        /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(currentAttachment.name);

    const handlePrev = () => {
        const newIndex = currentIndex > 0 ? currentIndex - 1 : attachments.length - 1;
        setCurrentIndex(newIndex);
        setIsZoomed(false);
        onIndexChange?.(newIndex);
    };

    const handleNext = () => {
        const newIndex = currentIndex < attachments.length - 1 ? currentIndex + 1 : 0;
        setCurrentIndex(newIndex);
        setIsZoomed(false);
        onIndexChange?.(newIndex);
    };

    const handleDownload = () => {
        const link = document.createElement('a');
        link.href = currentAttachment.url;
        link.download = currentAttachment.name;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        onDownload?.();
    };

    return (
        <div className="fixed inset-0 z-[200] bg-card flex flex-col animate-in fade-in duration-200  backdrop-blur-xl">
            {/* Header */}
            <div className="flex items-center justify-between p-4 gap-4 border-b border-neutral-100 dark:border-white/10">
                <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-2">
                        <Text color="neutral-900" weight="bold" size="sm" className="truncate dark:text-white" truncate>
                            {currentAttachment.name}
                        </Text>
                        {currentAttachment.isGtc && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
                                <Lock className="w-3 h-3" />
                                GTC View Only
                            </span>
                        )}
                    </div>
                    {(currentAttachment.uploadedBy || currentAttachment.uploadedAt) && (
                        <Text size="xs" color="neutral-400" className="mt-1">
                            {currentAttachment.uploadedBy ? `Uploaded by ${currentAttachment.uploadedBy}` : ""}
                            {currentAttachment.uploadedBy && currentAttachment.uploadedAt ? " • " : ""}
                            {currentAttachment.uploadedAt || ""}
                        </Text>
                    )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <Button
                        variant="default"
                        size="sm"
                        onClick={handleDownload}
                        icon={Download}
                    >
                        Download
                    </Button>
                    <Button
                        variant="secondary"
                        size="xs"
                        onClick={onClose}
                        icon={X}
                    />
                </div>
            </div>

            {/* Main Content */}
            <div className="relative flex-grow flex items-center justify-center p-4">
                {attachments.length > 1 && (
                    <button
                        onClick={handlePrev}
                        className="absolute left-6 z-10 p-3 rounded-full bg-neutral-100 text-neutral-600 hover:bg-neutral-200 transition-all border border-neutral-100 backdrop-blur-sm dark:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-200"
                    >
                        <ChevronLeft className="w-6 h-6" />
                    </button>
                )}

                <div className={`relative transition-all duration-300 ${isZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'}`}>
                    {isImage ? (
                        <img
                            src={currentAttachment.url}
                            alt={currentAttachment.name}
                            className="max-w-full max-h-[80vh] object-contain rounded-lg shadow-2xl"
                            onClick={() => setIsZoomed(!isZoomed)}
                        />
                    ) : (
                        <div className="flex flex-col items-center justify-center bg-white/5 p-12 rounded-2xl border border-white/10 w-full max-w-lg aspect-video">
                            <div className="w-20 h-20 bg-neutral-10 rounded-2xl flex items-center justify-center mb-6 dark:bg-neutral-100">
                                <FileText className="w-10 h-10 text-neutral-400" />
                            </div>
                            <Text color="neutral-900" weight="bold" size="lg" className="mb-2 text-center dark:text-white">
                                {currentAttachment.name}
                            </Text>
                            <Text color="neutral-400" size="sm" className="mb-8 text-center">
                                This file type cannot be previewed.
                            </Text>
                            <Button variant="primary" onClick={handleDownload} icon={Download}>
                                Download to View
                            </Button>
                        </div>
                    )}
                </div>

                {attachments.length > 1 && (
                    <button
                        onClick={handleNext}
                        className="absolute right-6 z-10 p-3 rounded-full bg-neutral-100 text-neutral-600 hover:bg-neutral-200 transition-all border border-neutral-100 backdrop-blur-sm dark:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-200"
                    >
                        <ChevronRight className="w-6 h-6" />
                    </button>
                )}
            </div>

            {/* Footer / Info */}
            <div className="p-6 flex justify-center">
                <div className="px-4 py-2 rounded-full bg-white/10 backdrop-blur-md border border-white/10 shadow-lg dark:bg-white/10 dark:backdrop-blur-md dark:border-white/10">
                    <Text size="xs" weight="bold" className="text-neutral-900 dark:text-white">
                        {currentIndex + 1} / {attachments.length}
                    </Text>
                </div>
            </div>
        </div>
    );
};
