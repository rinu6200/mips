"use client";
import React, { useRef, DragEvent } from "react";
import { Text } from "../Typography/Typography";
import { X, Upload as UploadIcon, File as FileIcon } from "lucide-react";
import { useToast } from "../Toast/Toast";
import { BLOCKED_EXTENSIONS } from "@/config/constants";
import { normalizeFilesForUpload } from "@/utils/fileUtils";

export interface UploadProps {
    selectedFiles: File[];
    onFilesSelect: (files: File[]) => void;
    accept?: string;
    className?: string;
}

export function Upload({ selectedFiles, onFilesSelect, accept, className = "" }: UploadProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { showToast } = useToast();

    const filterBlockedFiles = (filesList: File[]): File[] => {
        const allowed: File[] = [];
        const blockedNames: string[] = [];
        
        filesList.forEach(file => {
            const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
            if (BLOCKED_EXTENSIONS.includes(ext)) {
                blockedNames.push(file.name);
            } else {
                allowed.push(file);
            }
        });
        
        if (blockedNames.length > 0) {
            showToast(`This file format is not supported. Please upload a different file type: ${blockedNames.join(', ')}`, 'error');
        }
        return allowed;
    };

    const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            const files = filterBlockedFiles(Array.from(e.dataTransfer.files));
            if (files.length > 0) {
                const processedFiles = await normalizeFilesForUpload(files);
                onFilesSelect([...selectedFiles, ...processedFiles]);
            }
        }
    };

    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const files = filterBlockedFiles(Array.from(e.target.files));
            if (files.length > 0) {
                const processedFiles = await normalizeFilesForUpload(files);
                onFilesSelect([...selectedFiles, ...processedFiles]);
            }
        }
    };

    const removeFile = (index: number) => {
        const newFiles = [...selectedFiles];
        newFiles.splice(index, 1);
        onFilesSelect(newFiles);
    };

    return (
        <div className="space-y-4 w-full">
            <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed border-border rounded-xl p-10 flex flex-col items-center justify-center text-center group hover:border-brand-primary hover:bg-brand-primary/5 transition-all cursor-pointer bg-muted/30 ${className}`}
            >
                <input
                    type="file"
                    accept={accept}
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    className="hidden"
                    multiple
                />
                <div className="w-12 h-12 rounded-full bg-neutral-100 flex items-center justify-center mb-4 group-hover:bg-brand-primary/10 transition-colors">
                    <UploadIcon className="w-6 h-6 text-neutral-400 group-hover:text-brand-primary" />
                </div>
                <Text size="lg" weight="bold" className="mb-1 text-neutral-800">
                    Click to upload or drag and drop
                </Text>
                <Text size="sm" color="neutral-500">
                    PDF, PNG, JPG or GIF (max. 1GB per file)
                </Text>
            </div>

            {selectedFiles.length > 0 && (
                <div className="grid grid-cols-1 gap-3">
                    {selectedFiles.map((file, index) => (
                        <div 
                            key={`${file.name}-${index}`}
                            className="flex items-center justify-between p-3 bg-card border border-border rounded-xl shadow-sm group hover:border-brand-primary/30 transition-all"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-neutral-50 flex items-center justify-center">
                                    <FileIcon className="w-5 h-5 text-neutral-400" />
                                </div>
                                <div className="text-left">
                                    <Text size="sm" weight="bold" className="block truncate max-w-[200px] sm:max-w-md">
                                        {file.name}
                                    </Text>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    removeFile(index);
                                }}
                                className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
