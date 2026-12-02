import { useState } from 'react';
import API_BASE_URL from '@/config/api';
import { uploadFileToS3Core } from '@/utils/s3UploadCore';

export interface S3UploadProgress {
    fileName: string;
    percent: number;
    status: 'pending' | 'uploading' | 'completing' | 'success' | 'error';
}

/**
 * Custom React hook for handling multipart chunked uploads directly to AWS S3.
 * Supports progress tracking, cancellation, and GTC compliance uploads.
 * Delegates chunking, worker loops, and network resilience to s3UploadCore.
 */
export function useS3Upload() {
    const [progress, setProgress] = useState<Record<string, S3UploadProgress>>({});

    const updateProgress = (fileName: string, update: Partial<S3UploadProgress>) => {
        setProgress(prev => ({
            ...prev,
            [fileName]: { ...(prev[fileName] || { fileName, percent: 0, status: 'pending' }), ...update }
        }));
    };

    const clearProgress = () => setProgress({});

    /**
     * Uploads a file directly to AWS S3 using multipart chunked uploads.
     *
     * @param file - File object to upload.
     * @param ticketKey - Associated ticket identifier (e.g., 'UN-1121').
     * @param skipComment - Whether to omit generating an automatic Jira comment.
     * @param isCreation - Whether upload occurs during initial ticket creation.
     * @param onProgress - Optional callback for granular percentage tracking.
     * @param signal - AbortSignal for user cancellation.
     * @param isAttachmentsTab - Whether upload originated from the Attachments tab.
     * @param isGtc - Whether this upload is restricted to the GTC team (saves to UN-XXXX/gtc/...).
     */
    const uploadFileToS3 = async (
        file: File,
        ticketKey: string,
        skipComment: boolean = false,
        isCreation: boolean = false,
        onProgress?: (fileName: string, percent: number, status: S3UploadProgress['status']) => void,
        signal?: AbortSignal,
        isAttachmentsTab: boolean = false,
        isGtc: boolean = false
    ): Promise<{ success: boolean; downloadUrl?: string; error?: string }> => {
        const triggerProgress = (percent: number, status: S3UploadProgress['status']) => {
            updateProgress(file.name, { percent, status });
            onProgress?.(file.name, percent, status);
        };

        triggerProgress(0, 'uploading');

        const result = await uploadFileToS3Core({
            file,
            ticketKey,
            skipComment,
            isCreation,
            isAttachmentsTab,
            isGtc,
            signal,
            apiBaseUrl: API_BASE_URL,
            onProgress: (percent) => {
                triggerProgress(percent, 'uploading');
            }
        });

        if (result.success) {
            triggerProgress(100, 'success');
            return { success: true, downloadUrl: result.downloadUrl };
        } else {
            triggerProgress(0, 'error');
            return { success: false, error: result.error };
        }
    };

    return {
        uploadFileToS3,
        progress,
        updateProgress,
        clearProgress,
        isUploading: Object.values(progress).some(p => p.status === 'uploading' || p.status === 'completing')
    };
}
