import API_BASE_URL from '@/config/api';

export const CHUNK_SIZE = 10 * 1024 * 1024; // 10MB per chunk
export const LARGE_FILE_THRESHOLD = 100 * 1024 * 1024; // 100MB
export const LARGE_CHUNK_SIZE = 25 * 1024 * 1024; // 25MB per chunk
export const MAX_CONCURRENT_UPLOADS = 3;
export const MAX_RETRIES = 5; // 1s, 2s, 4s, 8s backoff = 15s total reconnection window
export const XHR_TIMEOUT_MS = 120000; // Deprecated fallback
export const XHR_IDLE_TIMEOUT_MS = 60000; // 60s idle timeout (resets on each active progress event)

export function isNonRetryableStatus(status: number): boolean {
    // Backend /presigned-url: 4xx client errors will not succeed on retry,
    // except for 408 (Request Timeout) and 429 (Too Many Requests / Rate Limit)
    return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

export function isNonRetryableS3PutStatus(status: number): boolean {
    // S3 PUT: allow retries on 403 (expired presigned URL -> re-fetch fresh URL)
    // and 400 (S3 RequestTimeout on stalled socket), as well as 408 and 429.
    return status >= 400 && status < 500 && status !== 400 && status !== 403 && status !== 408 && status !== 429;
}

export function parseRetryAfterMs(headerVal: string | null | undefined): number | undefined {
    if (!headerVal) return undefined;
    const trimmed = headerVal.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) {
        const seconds = parseInt(trimmed, 10);
        return seconds > 0 ? Math.min(seconds * 1000, 60000) : undefined;
    }
    const targetMs = Date.parse(trimmed);
    if (!isNaN(targetMs)) {
        const delta = targetMs - Date.now();
        return delta > 0 ? Math.min(delta, 60000) : undefined;
    }
    return undefined;
}

export type S3UploadPhase = 'initiate' | 'presigned_url' | 'chunk_upload' | 'complete';

export interface S3UploadOptions {
    file: File;
    ticketKey: string;
    isGtc?: boolean;
    skipComment?: boolean;
    isCreation?: boolean;
    isAttachmentsTab?: boolean;
    signal?: AbortSignal;
    apiBaseUrl?: string;
    postJson?: (url: string, body: any, init?: RequestInit) => Promise<Response>;
    onProgress?: (percent: number) => void;
    onXhrCreated?: (xhr: XMLHttpRequest) => void;
    onXhrCleaned?: (xhr: XMLHttpRequest) => void;
    onPhaseChange?: (phase: S3UploadPhase, partNumber?: number) => void;
}

export interface S3UploadResult {
    success: boolean;
    downloadUrl?: string;
    objectKey?: string;
    uploadId?: string;
    error?: string;
}

/**
 * Pauses execution until browser internet connectivity is restored, abortable.
 */
export const waitForOnline = (abortSignal?: AbortSignal): Promise<void> => {
    if (typeof navigator === 'undefined' || navigator.onLine) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        const handleOnline = () => {
            cleanup();
            resolve();
        };
        const handleAbort = () => {
            cleanup();
            reject(new DOMException('Upload aborted by user', 'AbortError'));
        };
        const cleanup = () => {
            if (typeof window !== 'undefined') {
                window.removeEventListener('online', handleOnline);
            }
            abortSignal?.removeEventListener('abort', handleAbort);
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnline);
        }
        abortSignal?.addEventListener('abort', handleAbort);
    });
};

/**
 * Abort-aware retry delay helper so cancellation is instantaneous without timer leaks.
 */
export const waitForRetryDelay = (delayMs: number, abortSignal?: AbortSignal): Promise<void> => {
    if (abortSignal?.aborted) {
        return Promise.reject(new DOMException('Upload aborted by user', 'AbortError'));
    }
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            abortSignal?.removeEventListener('abort', onAbort);
            resolve();
        }, delayMs);
        const onAbort = () => {
            clearTimeout(timer);
            abortSignal?.removeEventListener('abort', onAbort);
            reject(new DOMException('Upload aborted by user', 'AbortError'));
        };
        abortSignal?.addEventListener('abort', onAbort, { once: true });
    });
};

/**
 * Reports client-side upload errors to backend telemetry for CloudWatch visibility.
 */
export const reportS3UploadError = async (params: {
    ticketKey: string;
    filename: string;
    error: string;
    phase?: S3UploadPhase;
    partNumber?: number;
    apiBaseUrl?: string;
    postJson?: (url: string, body: any, init?: RequestInit) => Promise<Response>;
}): Promise<void> => {
    try {
        const url = `${params.apiBaseUrl ?? API_BASE_URL}/api/jira/attachments/multipart/log-error`;
        const payload = {
            ticketKey: params.ticketKey,
            filename: params.filename,
            error: params.error,
            phase: params.phase,
            partNumber: params.partNumber
        };

        if (params.postJson) {
            await params.postJson('/api/jira/attachments/multipart/log-error', payload);
        } else {
            await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                credentials: 'include'
            });
        }
    } catch {
        // Non-blocking telemetry
    }
};

/**
 * Shared core S3 multipart chunked upload service.
 * Used by both useS3Upload hook and UploadContext manager to eliminate logic drift.
 */
export async function uploadFileToS3Core(options: S3UploadOptions): Promise<S3UploadResult> {
    const {
        file,
        ticketKey,
        isGtc = false,
        skipComment = false,
        isCreation = false,
        isAttachmentsTab = false,
        signal,
        apiBaseUrl = API_BASE_URL,
        postJson,
        onProgress,
        onXhrCreated,
        onXhrCleaned,
        onPhaseChange
    } = options;

    const executePost = async (endpoint: string, body: any, init?: RequestInit): Promise<Response> => {
        if (postJson) {
            return postJson(endpoint, body, init);
        }
        return fetch(`${apiBaseUrl}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            credentials: 'include',
            ...init
        });
    };

    const internalAbortCtrl = new AbortController();
    const activeSignal = internalAbortCtrl.signal;

    const forwardAbort = () => {
        internalAbortCtrl.abort();
    };

    if (signal) {
        if (signal.aborted) {
            internalAbortCtrl.abort();
        } else {
            signal.addEventListener('abort', forwardAbort);
        }
    }

    let currentPhase: S3UploadPhase = 'initiate';
    let failedPartNumber: number | undefined = undefined;
    let uploadFailed = false;
    let firstWorkerError: any = null;

    const setPhase = (phase: S3UploadPhase, partNum?: number) => {
        currentPhase = phase;
        failedPartNumber = partNum;
        onPhaseChange?.(phase, partNum);
    };

    try {
        // 1. Initiate multipart upload
        setPhase('initiate');
        const initResponse = await executePost(
            '/api/jira/attachments/multipart/initiate',
            {
                filename: file.name,
                contentType: file.type || 'application/octet-stream',
                ticketKey,
                is_gtc: isGtc
            },
            { signal: activeSignal }
        );

        if (!initResponse.ok) {
            let errMsg = 'Init failed';
            try {
                const errorData = await initResponse.json();
                errMsg = errorData?.detail || 'Init failed';
            } catch {
                errMsg = `Init failed with status: ${initResponse.status}`;
            }
            throw new Error(errMsg);
        }

        const { uploadId, objectKey } = await initResponse.json();
        console.log(`[S3 Upload] Upload initiated. Filename: ${file.name}, S3 Path: ${objectKey}`);

        // 2. Chunk the file and upload parts with dynamic sizing & real-time byte tracking
        setPhase('chunk_upload');
        const chunkSize = file.size > LARGE_FILE_THRESHOLD ? LARGE_CHUNK_SIZE : CHUNK_SIZE;
        const totalParts = Math.ceil(file.size / chunkSize);
        const parts: { PartNumber: number; ETag: string }[] = [];
        const uploadedBytesMap: Record<number, number> = {};
        let lastReportedPercent = 0;

        const updateOverallProgress = () => {
            if (uploadFailed || activeSignal.aborted) return;
            const totalLoaded = Object.values(uploadedBytesMap).reduce((acc, bytes) => acc + bytes, 0);
            const rawPercent = Math.min(Math.round((totalLoaded / file.size) * 100), 99);
            const percent = Math.max(lastReportedPercent, rawPercent);
            if (percent === lastReportedPercent && percent > 0) return; // CPU Throttling
            lastReportedPercent = percent;
            onProgress?.(percent);
        };

        const uploadPart = async (partNumber: number): Promise<void> => {
            const start = (partNumber - 1) * chunkSize;
            const end = Math.min(start + chunkSize, file.size);
            const chunk = file.slice(start, end);
            let lastError: any = null;

            for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
                if (activeSignal.aborted) {
                    throw new DOMException('Upload aborted by user', 'AbortError');
                }

                uploadedBytesMap[partNumber] = 0; // Reset part bytes on retry so progress never jumps backwards

                try {
                    // If offline, wait for network reconnection
                    if (typeof navigator !== 'undefined' && !navigator.onLine) {
                        await waitForOnline(activeSignal);
                    }

                    // Get presigned URL for this part (re-fetch each attempt in case previous expired)
                    setPhase('presigned_url', partNumber);
                    const urlResponse = await executePost(
                        '/api/jira/attachments/multipart/presigned-url',
                        { uploadId, objectKey, partNumber },
                        { signal: activeSignal }
                    );

                    if (!urlResponse.ok) {
                        const presignedErr: any = new Error(`Failed to get presigned URL for part ${partNumber} (status: ${urlResponse.status})`);
                        presignedErr.status = urlResponse.status;
                        // Auth/permission errors and non-retryable 4xx client errors should fail fast without retrying
                        if (urlResponse.status === 401 || urlResponse.status === 403) {
                            presignedErr.isAuthError = true;
                        }
                        if (isNonRetryableStatus(urlResponse.status)) {
                            presignedErr.nonRetryable = true;
                        }
                        if (urlResponse.status === 429) {
                            const retryAfterMs = parseRetryAfterMs(urlResponse.headers?.get?.('Retry-After'));
                            if (retryAfterMs) {
                                presignedErr.retryAfterMs = retryAfterMs;
                            }
                        }
                        throw presignedErr;
                    }
                    const { url } = await urlResponse.json();

                    // Upload the chunk to S3 with real-time byte tracking (fallback to fetch in test environment)
                    setPhase('chunk_upload', partNumber);
                    let etag: string | null = null;

                    if (typeof XMLHttpRequest !== 'undefined' && typeof window !== 'undefined' && (!process.env.JEST_WORKER_ID || (window as any).__USE_XHR_IN_TESTS__)) {
                        etag = await new Promise<string>((resolve, reject) => {
                            const xhr = new XMLHttpRequest();
                            xhr.open('PUT', url);

                            onXhrCreated?.(xhr);

                            let settled = false;
                            let idleTimer: ReturnType<typeof setTimeout> | null = null;

                            const resetIdleTimer = () => {
                                if (idleTimer) clearTimeout(idleTimer);
                                idleTimer = setTimeout(() => {
                                    if (settled) return;
                                    cleanUp();
                                    xhr.abort();
                                    reject(new Error(`Part ${partNumber} stalled (no upload progress for ${XHR_IDLE_TIMEOUT_MS / 1000}s)`));
                                }, XHR_IDLE_TIMEOUT_MS);
                            };

                            const cleanUp = () => {
                                if (settled) return;
                                settled = true;
                                if (idleTimer) {
                                    clearTimeout(idleTimer);
                                    idleTimer = null;
                                }
                                activeSignal.removeEventListener('abort', handleAbort);
                                xhr.onload = null;
                                xhr.onerror = null;
                                xhr.ontimeout = null;
                                xhr.onabort = null;
                                if (xhr.upload) {
                                    xhr.upload.onprogress = null;
                                }
                                onXhrCleaned?.(xhr);
                            };

                            const handleAbort = () => {
                                cleanUp();
                                xhr.abort();
                                reject(new DOMException('Upload aborted by user', 'AbortError'));
                            };

                            if (activeSignal.aborted) {
                                cleanUp();
                                return reject(new DOMException('Upload aborted by user', 'AbortError'));
                            }
                            activeSignal.addEventListener('abort', handleAbort);

                            // Start idle activity timer
                            resetIdleTimer();

                            xhr.upload.onprogress = (event) => {
                                // Every active byte transfer resets the idle timer (F2: slow connections never fail while data flows)
                                resetIdleTimer();
                                if (event.lengthComputable && !uploadFailed && !activeSignal.aborted) {
                                    uploadedBytesMap[partNumber] = event.loaded;
                                    updateOverallProgress();
                                }
                            };

                            xhr.onload = () => {
                                if (settled) return;
                                // Capture status and headers BEFORE cleanup nullifies event handlers
                                const status = xhr.status;
                                const headerEtag = xhr.getResponseHeader('ETag');
                                const retryAfterHeader = xhr.getResponseHeader('Retry-After');
                                cleanUp();

                                if (status >= 200 && status < 300) {
                                    if (!headerEtag) {
                                        reject(new Error(`No ETag returned for part ${partNumber}`));
                                    } else {
                                        uploadedBytesMap[partNumber] = chunk.size;
                                        updateOverallProgress();
                                        resolve(headerEtag.replace(/"/g, ''));
                                    }
                                } else {
                                    const err: any = new Error(`Failed to upload part ${partNumber} to S3 (status: ${status})`);
                                    err.status = status;
                                    if (isNonRetryableS3PutStatus(status)) {
                                        err.nonRetryable = true;
                                    }
                                    if (status === 429 || status === 503) {
                                        const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
                                        if (retryAfterMs) {
                                            err.retryAfterMs = retryAfterMs;
                                        }
                                    }
                                    reject(err);
                                }
                            };

                            xhr.onerror = () => {
                                if (settled) return;
                                cleanUp();
                                reject(new Error(`Network error uploading part ${partNumber}`));
                            };

                            xhr.onabort = () => {
                                if (settled) return;
                                cleanUp();
                                reject(new DOMException('Upload aborted by user', 'AbortError'));
                            };

                            xhr.send(chunk);
                        });
                    } else {
                        const s3Response = await fetch(url, {
                            method: 'PUT',
                            body: chunk,
                            signal: activeSignal
                        });

                        if (!s3Response.ok) {
                            const err: any = new Error(`Failed to upload part ${partNumber} to S3 (status: ${s3Response.status})`);
                            err.status = s3Response.status;
                            if (isNonRetryableS3PutStatus(s3Response.status)) {
                                err.nonRetryable = true;
                            }
                            if (s3Response.status === 429 || s3Response.status === 503) {
                                const retryAfterMs = parseRetryAfterMs(s3Response.headers?.get?.('Retry-After'));
                                if (retryAfterMs) {
                                    err.retryAfterMs = retryAfterMs;
                                }
                            }
                            throw err;
                        }

                        const headerEtag = s3Response.headers.get('ETag');
                        if (!headerEtag) {
                            throw new Error(`No ETag returned for part ${partNumber}`);
                        }
                        etag = headerEtag.replace(/"/g, '');
                        uploadedBytesMap[partNumber] = chunk.size;
                        updateOverallProgress();
                    }

                    parts.push({ PartNumber: partNumber, ETag: etag });
                    return; // Part succeeded!
                } catch (err: any) {
                    lastError = err;
                    setPhase(currentPhase, partNumber);

                    // F3: Fail fast on user abort, auth errors, and non-retryable 4xx client errors
                    if (activeSignal.aborted || err.name === 'AbortError' || err.message === 'Aborted' || err.isAuthError || err.nonRetryable) {
                        throw err;
                    }

                    if (attempt < MAX_RETRIES) {
                        if (typeof navigator !== 'undefined' && !navigator.onLine) {
                            await waitForOnline(activeSignal);
                        } else {
                            // F3: Honour Retry-After header on 429 rate limits
                            const delayMs = err.retryAfterMs || (1000 * Math.pow(2, attempt - 1)); // 1s, 2s, 4s, 8s
                            console.warn(`[S3 Upload] Part ${partNumber} (attempt ${attempt}/${MAX_RETRIES}) failed: ${err.message}. Retrying in ${delayMs}ms...`);
                            await waitForRetryDelay(delayMs, activeSignal);
                        }
                    }
                }
            }

            throw lastError || new Error(`Part ${partNumber} failed after ${MAX_RETRIES} attempts`);
        };

        // Sliding Worker Queue: Continuous parallel streaming with immediate abort on failure
        let nextPartNumber = 1;
        const worker = async (): Promise<void> => {
            while (nextPartNumber <= totalParts) {
                if (activeSignal.aborted || uploadFailed) {
                    throw new DOMException('Upload aborted by user', 'AbortError');
                }
                const currentPart = nextPartNumber++;
                if (currentPart > totalParts) {
                    break;
                }
                try {
                    await uploadPart(currentPart);
                } catch (err) {
                    uploadFailed = true;
                    if (!firstWorkerError && (err as any)?.name !== 'AbortError') {
                        firstWorkerError = err;
                    }
                    internalAbortCtrl.abort(); // Immediately cancel in-flight XHRs of all other workers
                    throw err;
                }
            }
        };

        const workerCount = Math.min(MAX_CONCURRENT_UPLOADS, totalParts);
        const workers = Array.from({ length: workerCount }, () => worker());
        await Promise.all(workers);

        if (activeSignal.aborted) {
            throw new DOMException('Upload aborted by user', 'AbortError');
        }

        // 3. Complete multipart upload
        setPhase('complete');
        const completeResponse = await executePost(
            '/api/jira/attachments/multipart/complete',
            {
                ticketKey,
                objectKey,
                uploadId,
                parts: parts.sort((a, b) => a.PartNumber - b.PartNumber),
                filename: file.name,
                skip_comment: skipComment,
                is_creation: isCreation,
                is_attachments_tab: isAttachmentsTab,
                is_gtc: isGtc
            },
            { signal: activeSignal }
        );

        if (!completeResponse.ok) {
            let errMsg = 'Complete failed';
            try {
                const errorData = await completeResponse.json();
                errMsg = errorData?.detail || 'Complete failed';
            } catch {
                errMsg = `Complete failed with status: ${completeResponse.status}`;
            }
            throw new Error(errMsg);
        }

        const completeData = await completeResponse.json();
        onProgress?.(100);

        return {
            success: true,
            downloadUrl: completeData.downloadUrl,
            objectKey,
            uploadId
        };
    } catch (error: any) {
        uploadFailed = true;
        internalAbortCtrl.abort();

        const actualError = firstWorkerError || error;
        const isUserAborted = Boolean(signal?.aborted) || (!signal && (actualError.name === 'AbortError' || actualError.message === 'Aborted'));
        if (isUserAborted) {
            console.log(`[S3 Upload] Upload of ${file.name} was aborted by user.`);
            return { success: false, error: 'Aborted' };
        }

        console.error(`S3 Upload Error [${file.name}]:`, actualError);

        // Report client-side error to backend telemetry for CloudWatch visibility
        await reportS3UploadError({
            ticketKey,
            filename: file.name,
            error: actualError.message || String(actualError),
            phase: currentPhase,
            partNumber: failedPartNumber,
            apiBaseUrl,
            postJson
        });

        return { success: false, error: actualError.message || 'Upload failed' };
    } finally {
        if (signal) {
            signal.removeEventListener('abort', forwardAbort);
        }
    }
}
