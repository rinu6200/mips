"use client";

import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { X, FileDown, Download, CheckCircle, AlertCircle, Maximize2, Minus, Loader2 } from "lucide-react";
import { Progress, Flex, Text, Button } from "@/components/ui";
import { http } from "@/lib/http";
import {
    triggerDownloadUrl,
    createCsvBlobUrl,
    getActiveCSVColumns,
    getTicketCellValue,
} from "@/utils/csvExportHelpers";

export interface ExportParams {
    activeTab: string;
    debouncedSearchQuery?: string;
    statusFilter?: string[];
    priorityFilter?: string[];
    assigneeFilter?: string[];
    organizationFilter?: string[];
    typeFilter?: string[];
    productL1Filter?: string[];
    siteIdFilter?: string[];
    sortConfig?: { key: string; direction: "asc" | "desc" };
    userEmail?: string;
    isCustomer?: boolean;
    visibleColumns?: string[] | null;
}

export interface ExportJob {
    id: string;
    title: string;
    filename: string;
    status: "generating" | "completed" | "error";
    progress: number;
    message: string;
    downloadUrl?: string;
    ttl?: number;
    isExpired?: boolean;
}

interface ExportContextType {
    isExporting: (tabName?: string) => boolean;
    startFullDatasetExport: (params: ExportParams) => Promise<void>;
}

const ExportContext = createContext<ExportContextType | undefined>(undefined);

// Column key → JQL field name (for sort ordering)
const COLUMN_TO_JQL: Record<string, string> = {
    id: "key",
    subject: "summary",
    priority: "priority",
    status: "status",
    assignee: "assignee",
    reporter: "reporter",
    updatedDate: "updated",
    requestType: "issuetype",
    caseNumber: "caseNumber",
};

// ─── Fetch with Exponential Backoff Retry Helper ─────────────────────────────
async function fetchWithRetry(url: string, options: RequestInit, maxRetries = 3): Promise<Response> {
    let lastError: any = null;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const resp = await fetch(url, options);
            if (resp.ok) return resp;
            // Retry on 5xx server errors
            if (resp.status >= 500 && attempt < maxRetries - 1) {
                const backoffMs = Math.pow(2, attempt) * 1000;
                await new Promise(resolve => setTimeout(resolve, backoffMs));
                continue;
            }
            return resp;
        } catch (err) {
            lastError = err;
            if (attempt < maxRetries - 1) {
                const backoffMs = Math.pow(2, attempt) * 1000;
                await new Promise(resolve => setTimeout(resolve, backoffMs));
            }
        }
    }
    throw lastError || new Error(`Failed to fetch from ${url} after ${maxRetries} attempts`);
}

// ─── Export Job Item Component (Matching UI widget) ───────────────────────────

const ExportJobItem = ({ job, onRemove }: { job: ExportJob; onRemove: (id: string) => void }) => {
    const isDone = job.status === "completed";
    const isError = job.status === "error";
    const isGenerating = job.status === "generating";

    const targetPercent = isDone ? 100 : (isError ? job.progress : (job.progress || 88));
    const [displayPercent, setDisplayPercent] = useState(0);

    useEffect(() => {
        if (isDone) {
            setDisplayPercent(100);
            return;
        }
        if (isError) {
            return;
        }

        const interval = setInterval(() => {
            setDisplayPercent(prev => {
                if (prev >= targetPercent) {
                    /* istanbul ignore next */
                    if (targetPercent >= 99 && prev < 99) {
                        return Math.min(99, prev + 0.1);
                    }
                    return prev;
                }
                const diff = targetPercent - prev;
                const increment = Math.max(0.5, diff * 0.1);
                return Math.min(targetPercent, prev + increment);
            });
        }, 50);

        return () => clearInterval(interval);
    }, [targetPercent, isDone, isError]);

    const displayPercentRounded = Math.round(displayPercent);

    return (
        <div className="space-y-2 pb-1 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
            <Flex justify="between" align="start" className="mb-1">
                <div className="flex-1 min-w-0 pr-2">
                    <Text size="sm" weight="semibold" className="truncate block text-neutral-900 dark:text-neutral-100">
                        {job.title}
                    </Text>
                    <Flex gap="xs" align="center" className="mt-0.5">
                        {isGenerating && <Loader2 className="w-3 h-3 animate-spin text-orange-500 shrink-0" />}
                        <Text size="xs" className="truncate block text-neutral-500 dark:text-neutral-400">
                            {job.message}
                        </Text>
                    </Flex>
                </div>
                <Flex align="center" gap="xs" className="shrink-0">
                    {isDone ? (
                        <CheckCircle className="w-5 h-5 text-green-500" />
                    ) : isError ? (
                        <AlertCircle className="w-5 h-5 text-red-500" />
                    ) : (
                        <Text size="sm" weight="bold" className="text-orange-600 dark:text-orange-400">
                            {displayPercentRounded}%
                        </Text>
                    )}
                    <Button
                        variant="ghost"
                        size="xs"
                        className="h-5 w-5 p-0 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded"
                        onClick={() => onRemove(job.id)}
                        title="Dismiss"
                    >
                        <X className="w-3 h-3" />
                    </Button>
                </Flex>
            </Flex>

            {!isDone && !isError && (
                <Progress value={displayPercent} size="sm" />
            )}

            {/* File info line */}
            <div className="mt-1 space-y-1 pl-2 border-l-2 border-neutral-200 dark:border-neutral-700">
                <Flex justify="between" className="text-xs">
                    <Text size="xs" className="truncate max-w-[200px] text-neutral-700 dark:text-neutral-300 font-mono">
                        {job.filename}
                    </Text>
                    <Text size="xs" className="text-neutral-500 dark:text-neutral-400 font-medium">
                        {isDone ? "100%" : `${displayPercentRounded}%`}
                    </Text>
                </Flex>
            </div>

            {/* Action / Download Link when completed */}
            {isDone && job.downloadUrl && (
                <div className="pt-1 space-y-1">
                    <Button
                        size="sm"
                        variant="primary"
                        className="w-full text-xs flex items-center justify-center gap-1.5 py-1.5"
                        onClick={() => triggerDownloadUrl(job.downloadUrl!, job.filename)}
                        disabled={job.isExpired}
                    >
                        <Download className="w-3.5 h-3.5" />
                        {job.isExpired ? "Link Expired" : "Download CSV"}
                    </Button>

                </div>
            )}
        </div>
    );
};

// ─── Provider ─────────────────────────────────────────────────────────────────

export function ExportProvider({ children }: { children: React.ReactNode }) {
    const [jobs, setJobs] = useState<Record<string, ExportJob>>({});
    const [isMinimized, setIsMinimized] = useState(false);

    const isExporting = useCallback((tabName?: string) => {
        const activeList = Object.values(jobs);
        if (!tabName) return activeList.some(j => j.status === "generating");
        return activeList.some(j => j.status === "generating" && j.title.includes(tabName));
    }, [jobs]);

    const removeJob = useCallback((id: string) => {
        setJobs(prev => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    }, []);

    const clearAllJobs = useCallback(() => {
        setJobs({});
    }, []);

    // ── Poll GET /api/csv-export/status/{job_id} (Stable functional setter) ───
    const pollJobStatus = useCallback(async (jobId: string, exportTab: string, uiJobId: string, filename: string): Promise<boolean> => {
        const MAX_ATTEMPTS = 120;
        const INTERVAL_MS = 3000;

        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            await new Promise(resolve => setTimeout(resolve, INTERVAL_MS));

            try {
                const statusResp = await http.get(
                    `/api/csv-export/status/${encodeURIComponent(jobId)}`
                );

                if (statusResp.status === 404) {
                    setJobs(prev => prev[uiJobId] ? ({
                        ...prev,
                        [uiJobId]: {
                            ...prev[uiJobId],
                            status: "error",
                            message: "Export record expired or not found. Please try again.",
                        }
                    }) : prev);
                    return false;
                }

                if (!statusResp.ok) {
                    console.warn(`[csv-export] poll attempt ${attempt + 1}: status ${statusResp.status}, retrying…`);
                    continue;
                }

                const jobData = await statusResp.json();
                const downloadStatus: number = Number(jobData?.download_csv_job ?? 0);
                const s3Url: string | null = jobData?.s3_url ?? null;
                const jobError: string | null = jobData?.error ?? null;

                if (jobError) {
                    setJobs(prev => prev[uiJobId] ? ({
                        ...prev,
                        [uiJobId]: {
                            ...prev[uiJobId],
                            status: "error",
                            message: `Export failed: ${jobError}`,
                        }
                    }) : prev);
                    return true;
                }

                if (downloadStatus === 1) {
                    if (!s3Url) {
                        setJobs(prev => prev[uiJobId] ? ({
                            ...prev,
                            [uiJobId]: {
                                ...prev[uiJobId],
                                status: "error",
                                message: "Server completed export but no download URL was returned.",
                            }
                        }) : prev);
                        return false;
                    }

                    // Update job to completed with download link
                    setJobs(prev => prev[uiJobId] ? ({
                        ...prev,
                        [uiJobId]: {
                            ...prev[uiJobId],
                            status: "completed",
                            progress: 100,
                            message: "Export completed! Ready for download.",
                            downloadUrl: s3Url,
                            ttl: jobData?.ttl,
                        }
                    }) : prev);

                    // Automatically trigger download
                    triggerDownloadUrl(s3Url, filename);
                    return true;
                }

                // Still processing: update progress indicator message
                setJobs(prev => prev[uiJobId] ? ({
                    ...prev,
                    [uiJobId]: {
                        ...prev[uiJobId],
                        message: `Processing dataset... (attempt ${attempt + 1})`,
                        progress: Math.min(95, 80 + Math.floor(attempt * 1.5)),
                    }
                }) : prev);
            } catch (err) {
                console.warn("[csv-export] Error polling job status:", err);
            }
        }

        /* istanbul ignore next */
        setJobs(prev => prev[uiJobId] ? ({
            ...prev,
            [uiJobId]: {
                ...prev[uiJobId],
                status: "error",
                message: "Export timed out on server. Please try again.",
            }
        }) : prev);
        /* istanbul ignore next */
        return false;
    }, []);

    // ── Client-side fallback with Retry & Safeguards ──────────────────────────
    const runClientSideFallbackExport = useCallback(async (params: ExportParams, uiJobId: string, filename: string) => {
        const exportTab = params.activeTab;
        const activeSort = params.sortConfig;
        const jqlField = activeSort ? COLUMN_TO_JQL[activeSort.key] : undefined;

        const baseBody: Record<string, unknown> = {
            maxResults: 100,
            ...(params.debouncedSearchQuery && { search: params.debouncedSearchQuery }),
            ...(params.statusFilter && params.statusFilter.length > 0 && { status: params.statusFilter }),
            ...(params.priorityFilter && params.priorityFilter.length > 0 && { priority: params.priorityFilter }),
            ...(params.assigneeFilter && params.assigneeFilter.length > 0 && { assignee: params.assigneeFilter }),
            ...(params.organizationFilter && params.organizationFilter.length > 0 && { organization: params.organizationFilter }),
            ...(params.typeFilter && params.typeFilter.length > 0 && { requestType: params.typeFilter }),
            ...(params.productL1Filter && params.productL1Filter.length > 0 && { product: params.productL1Filter }),
            ...(params.siteIdFilter && params.siteIdFilter.length > 0 && { siteId: params.siteIdFilter }),
            filter: exportTab,
            orderBy: jqlField || "key",
            orderDirection: activeSort?.direction ?? "desc",
        };

        const allRows: string[] = [];
        let nextPageToken: string | null = null;
        let isLast = false;
        const seenKeys = new Set<string>();
        let pageCount = 0;
        const MAX_PAGES = 500; // Safeguard against runaway pagination (up to 50,000 records)

        const isCustomer = Boolean(params.isCustomer);
        const isUnassignedTab = exportTab === "All Unassigned Requests";
        const activeColumns = getActiveCSVColumns(isCustomer, isUnassignedTab, params.visibleColumns);
        const headers = activeColumns.map(c => c.label);

        while (!isLast && pageCount < MAX_PAGES) {
            pageCount++;
            setJobs(prev => prev[uiJobId] ? ({
                ...prev,
                [uiJobId]: {
                    ...prev[uiJobId],
                    message: `Fetching records (page ${pageCount})...`,
                    progress: Math.min(95, pageCount * 15),
                }
            }) : prev);

            const body: Record<string, unknown> = { ...baseBody };
            if (nextPageToken) body.nextPageToken = nextPageToken;

            const resp = await fetchWithRetry("/api/jira/tickets/search", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });

            if (!resp.ok) {
                throw new Error(`Server error (${resp.status}): Failed to retrieve ticket page ${pageCount}`);
            }

            const data = await resp.json();
            if (!data || data.success === false) {
                throw new Error(data?.message || "Failed to fetch tickets dataset from server");
            }

            const incoming: any[] = Array.isArray(data.tickets) ? data.tickets : [];
            if (incoming.length === 0 && pageCount > 1) {
                break;
            }

            for (const t of incoming) {
                const key = t.issueKey || t.id;
                if (key && seenKeys.has(key)) continue;
                if (key) seenKeys.add(key);
                allRows.push(activeColumns.map(c => getTicketCellValue(t, c.key)).join(","));
            }

            nextPageToken = data.nextPageToken ?? null;
            isLast = data.isLast ?? (nextPageToken === null);
            if (!nextPageToken) isLast = true;
        }

        const blobUrl = createCsvBlobUrl(headers, allRows);
        triggerDownloadUrl(blobUrl, filename);

        setJobs(prev => prev[uiJobId] ? ({
            ...prev,
            [uiJobId]: {
                ...prev[uiJobId],
                status: "completed",
                progress: 100,
                message: `Export completed (${allRows.length} records)`,
                downloadUrl: blobUrl,
            }
        }) : prev);
    }, []);

    // ── Start Export ──────────────────────────────────────────────────────────
    const startFullDatasetExport = useCallback(async (params: ExportParams) => {
        const exportTab = params.activeTab;
        const cleanTabName = exportTab.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        const filename = `requests_${cleanTabName}_export_${new Date().toISOString().split("T")[0]}.csv`;
        const uiJobId = `export-${Date.now()}`;

        // 1. Show the export job progress card
        setJobs(prev => ({
            ...prev,
            [uiJobId]: {
                id: uiJobId,
                title: `Exporting ${exportTab} CSV`,
                filename: filename,
                status: "generating",
                progress: 10,
                message: `Initiating export job on server...`,
            }
        }));
        setIsMinimized(false);

        try {
            // 2. Call the backend POST endpoint to initiate the job & create DynamoDB record
            const activeSort = params.sortConfig;
            const jqlField = activeSort ? COLUMN_TO_JQL[activeSort.key] : undefined;

            const response = await http.post("/api/csv-export/jobs", {
                userEmail: params.userEmail,
                export_type: "tickets",
                activeTab: exportTab,
                filename: filename,
                isCustomer: params.isCustomer,
                visibleColumns: params.visibleColumns,
                visible_columns: params.visibleColumns,
                params: {
                    filter: exportTab,
                    search: params.debouncedSearchQuery,
                    orderBy: jqlField || "key",
                    orderDirection: activeSort?.direction ?? "desc",
                },
                filters: {
                    status: params.statusFilter,
                    priority: params.priorityFilter,
                    assignee: params.assigneeFilter,
                    organization: params.organizationFilter,
                    requestType: params.typeFilter,
                    product: params.productL1Filter,
                    siteId: params.siteIdFilter,
                },
            });

            if (response.ok) {
                const data = await response.json();
                const backendJobId = data.job_id;
                if (backendJobId) {
                    // 3. Poll the status endpoint until completed (download_csv_job = 1)
                    await pollJobStatus(backendJobId, exportTab, uiJobId, filename);
                    return;
                }
            }

            // Fallback to client-side generation if the backend API fails
            console.warn("Backend CSV export failed to start. Falling back to browser export...");
            await runClientSideFallbackExport(params, uiJobId, filename);
        } catch (err: any) {
            console.warn("Backend CSV export failed with error, trying browser fallback...", err);
            try {
                await runClientSideFallbackExport(params, uiJobId, filename);
            } catch (fallbackErr: any) {
                setJobs(prev => prev[uiJobId] ? ({
                    ...prev,
                    [uiJobId]: {
                        ...prev[uiJobId],
                        status: "error",
                        message: `Export failed: ${fallbackErr.message}`,
                    }
                }) : prev);
            }
        }
    }, [pollJobStatus, runClientSideFallbackExport]);

    const activeJobsList = Object.values(jobs);
    const totalJobsCount = activeJobsList.length;

    return (
        <ExportContext.Provider value={{ isExporting, startFullDatasetExport }}>
            {children}

            {/* Floating Downloads / Exports Progress Card Widget */}
            {totalJobsCount > 0 && (
                <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 w-80 shadow-2xl rounded-lg bg-card text-card-foreground border border-neutral-200 dark:border-neutral-800 overflow-hidden transition-all duration-300">
                    {/* Header */}
                    <div className="flex items-center justify-between p-3 border-b border-neutral-100 dark:border-neutral-800">
                        <Flex align="center" gap="sm">
                            <FileDown className="w-4 h-4 text-orange-500" />
                            <Text size="sm" weight="bold" className="text-neutral-900 dark:text-neutral-100">
                                Downloads ({totalJobsCount})
                            </Text>
                        </Flex>
                        <Flex gap="xs">
                            <Button
                                variant="ghost"
                                size="xs"
                                className="h-8 w-8 p-0 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded"
                                onClick={() => setIsMinimized(!isMinimized)}
                                title={isMinimized ? "Maximize" : "Minimize"}
                            >
                                {isMinimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
                            </Button>
                            <Button
                                variant="ghost"
                                size="xs"
                                className="h-8 w-8 p-0 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded"
                                onClick={() => {
                                    const hasRunningJobs = activeJobsList.some(j => j.status === "generating");
                                    if (hasRunningJobs) {
                                        const proceed = window.confirm("Closing will hide active export progress. Do you want to proceed?");
                                        if (!proceed) return;
                                    }
                                    clearAllJobs();
                                }}
                                title="Close"
                            >
                                <X className="w-3.5 h-3.5" />
                            </Button>
                        </Flex>
                    </div>

                    {/* Content List */}
                    {!isMinimized && (
                        <div className="max-h-[300px] overflow-y-auto p-3 space-y-3 custom-scrollbar">
                            {activeJobsList.reverse().map(job => (
                                <ExportJobItem key={job.id} job={job} onRemove={removeJob} />
                            ))}
                        </div>
                    )}
                </div>
            )}
        </ExportContext.Provider>
    );
}

export function useBackgroundExport() {
    const context = useContext(ExportContext);
    if (!context) {
        throw new Error("useBackgroundExport must be used within an ExportProvider");
    }
    return context;
}
