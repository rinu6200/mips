"use client";
import React, { useMemo, useState } from 'react';
import { Download, FileText, Maximize2, Search, Plus, Paperclip, LayoutGrid, List, Trash2, Lock, ChevronDown, Image as ImageIcon } from 'lucide-react';
import { TicketData, TicketAttachment } from './types';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { isReadOnlyAgentAccount, isFullAccessAgentAccount } from '@/lib/accountRole';
import { isGtcUser } from '@/utils/gtcAuth';
import {
    Card,
    CardContent,
    Flex,
    Text,
    Grid,
    Button,
    Input,
    Empty,
    Lightbox,
    CardTitle,
    CardHeader,
    Spin,
    Tooltip,
    Skeleton,
    ConfirmModal,
    Dropdown
} from '../ui';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { JiraLocalActivityLogType } from '@/types/ticket';
import { toProperCase } from '@/lib/utils';
import { useToast } from '../ui/Toast/Toast';
import { BLOCKED_EXTENSIONS, ATTACHMENT_EVENT } from '@/config/constants';
import { normalizeFilesForUpload } from '@/utils/fileUtils';
import { findAttachmentActivity, isAttachmentEnclosedOrCreation, classifyAttachment } from '@/utils/attachmentValidation';
import { useAttachmentLogger } from '@/hooks/useAttachmentLogger';
import { isClosedOrResolvedStatus } from '@/utils/ticketStatus';
import { EXTERNAL_ATTACHMENT_CONFIRM, RUM_ACTION_EVENTS } from '@/config/constants';
import { trackDatadogAction } from '@/lib/datadog';

interface TicketAttachmentsProps {
    ticket: TicketData;
    activities?: JiraLocalActivityLogType[];
    onRefresh?: () => Promise<void> | void;
    accountInfo?: { accountType?: string; isMapped?: boolean; userCategory?: string; accountId?: string } | null;
    sessionUser?: any;
    externallyRemovedIds?: Set<string>;
    // Reports a successful delete up to the parent so it's remembered even if this
    // component unmounts (e.g. switching tabs away and back) - local state alone
    // doesn't survive that, and a refetch right after deleting can still show the
    // file for a moment if Jira hasn't caught up with the removal yet.
    onAttachmentDeleted?: (id: string) => void;
}

/**
 * Ticket Attachments tab component.
 * Displays standard attachments and Global Trade Compliance (GTC) restricted attachments.
 * Non-GTC users only see standard attachments, while authorized GTC users can view, filter,
 * download, and upload dedicated GTC View Only attachments directly to AWS S3.
 */
export const TicketAttachments: React.FC<TicketAttachmentsProps> = ({ ticket, activities = [], onRefresh, accountInfo, sessionUser, externallyRemovedIds, onAttachmentDeleted }) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [startIndex, setStartIndex] = useState(0);
    const [lightboxCurrentIndex, setLightboxCurrentIndex] = useState(0);
    const [isDownloading, setIsDownloading] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [isGtcUploading, setIsGtcUploading] = useState(false);
    const [uploadingFiles, setUploadingFiles] = useState<File[]>([]);
    const [isDragOver, setIsDragOver] = useState(false);
    // Files picked/dropped but held until the user confirms they may be shared externally
    const [pendingUploadFiles, setPendingUploadFiles] = useState<File[] | null>(null);
    const [gtcFilter, setGtcFilter] = useState<'all' | 'standard' | 'gtc'>('all');
    const [attachmentFilter, setAttachmentFilter] = useState<'all' | 'files' | 'inline'>('all');
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const gtcFileInputRef = React.useRef<HTMLInputElement>(null);
    const cardContentRef = React.useRef<HTMLDivElement>(null);

    const { logAttachmentEvent } = useAttachmentLogger(ticket.id);
    const { uploadAttachments, deleteAttachment } = useTicketService();
    const { user } = useUserSession();
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType) || Boolean(user?.isImpersonating);
    // Only agents are asked to confirm before uploads become visible to external parties
    const requiresExternalUploadConfirm = isFullAccessAgentAccount(user?.accountType);
    const isGtc = isGtcUser(user?.email);
    const { showToast } = useToast();
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [confirmDeleteAttachment, setConfirmDeleteAttachment] = useState<TicketAttachment | null>(null);
    const [locallyDeletedIds, setLocallyDeletedIds] = useState<Set<string>>(new Set());

    // Only allow GTC team members to view GTC-restricted attachments
    const attachments = (ticket.attachments || []).filter(
        att => !locallyDeletedIds.has(att.id) && !externallyRemovedIds?.has(att.id) && (isGtc || !att.isGtc)
    );
    const isAgent = accountInfo?.accountType === 'atlassian';
    // Hide destructive actions when the ticket is in a closed/resolved/rejected/declined state.
    // Resets automatically when the ticket is reopened.
    const isTicketClosed = isClosedOrResolvedStatus(ticket.status, ticket.statusCategory);

    const standardAttachmentsCount = attachments.filter(a => !a.isGtc).length;
    const gtcAttachmentsCount = attachments.filter(a => !!a.isGtc).length;

    // Pre-resolve inline classification once per ticket content change (never on search keystrokes/UI toggles).
    // Uses adapter-computed isInline/inlineLocation directly when present, falling back to classifyAttachment only if absent.
    const attachmentClassificationMap = useMemo(() => {
        const map = new Map<string, { isInline: boolean; location?: 'description' | 'comment' | 'both' }>();
        const ticketContext = { description: ticket.description, messages: ticket.messages };
        for (const att of ticket.attachments || []) {
            if (typeof att.isInline === 'boolean') {
                map.set(att.id, { isInline: att.isInline, location: att.inlineLocation });
            } else {
                map.set(att.id, classifyAttachment(att, ticketContext));
            }
        }
        return map;
    }, [ticket.attachments, ticket.description, ticket.messages]);

    // Helper to evaluate whether an attachment is an inline image
    const getIsInline = (att: TicketAttachment): boolean => {
        if (typeof att.isInline === 'boolean') return att.isInline;
        return attachmentClassificationMap.get(att.id)?.isInline ?? false;
    };

    // Calculate category counts based on current GTC visibility and active search query
    const baseGtcAttachments = attachments.filter(att => {
        if (isGtc) {
            if (gtcFilter === 'standard') return !att.isGtc;
            if (gtcFilter === 'gtc') return !!att.isGtc;
        }
        return true;
    });
    const searchFilteredGtcAttachments = searchQuery
        ? baseGtcAttachments.filter(att => att.name.toLowerCase().includes(searchQuery.toLowerCase()))
        : baseGtcAttachments;
    const allCount = searchFilteredGtcAttachments.length;
    const filesCount = searchFilteredGtcAttachments.filter(a => !getIsInline(a)).length;
    const inlineCount = searchFilteredGtcAttachments.filter(a => getIsInline(a)).length;

    const filteredAttachments = [...attachments]
        .filter(att => {
            const matchesQuery = att.name.toLowerCase().includes(searchQuery.toLowerCase());
            if (!matchesQuery) return false;
            if (isGtc) {
                if (gtcFilter === 'standard' && att.isGtc) return false;
                if (gtcFilter === 'gtc' && !att.isGtc) return false;
            }
            const isInline = getIsInline(att);
            if (attachmentFilter === 'files') return !isInline;
            if (attachmentFilter === 'inline') return isInline;
            return true;
        })
        .sort((a, b) => {
            const timeA = typeof a.timestamp === 'number' && !isNaN(a.timestamp) && a.timestamp > 0
                ? a.timestamp
                : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
            const timeB = typeof b.timestamp === 'number' && !isNaN(b.timestamp) && b.timestamp > 0
                ? b.timestamp
                : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
            if (timeB !== timeA) return timeB - timeA;
            return (parseInt(b.id) || 0) - (parseInt(a.id) || 0);
        });

    const enrichedAttachments = filteredAttachments.map(att => {
        const match = findAttachmentActivity(att.name, activities);
        // Inline images and comment-linked S3/native attachments are deletable now - the
        // backend strips the reference from the comment (editing it, never deleting it)
        // before removing the file. Only ticket-creation uploads and anything still
        // embedded in the description are blocked, via isAttachmentEnclosedOrCreation.
        const isEnclosed = isAttachmentEnclosedOrCreation(att, ticket, activities);
        const isOwner = !!(match?.uploadedByEmail && sessionUser?.email && match.uploadedByEmail.toLowerCase().trim() === sessionUser.email.toLowerCase().trim());
        const cachedClassification = attachmentClassificationMap.get(att.id);
        const isInline = typeof att.isInline === 'boolean' ? att.isInline : (cachedClassification?.isInline ?? false);
        return {
            ...att,
            isInline,
            inlineLocation: att.inlineLocation || cachedClassification?.location,
            uploadedBy: match ? toProperCase(match.uploadedBy) : undefined,
            uploadedByEmail: match?.uploadedByEmail,
            uploadedAt: match
                ? new Date(match.timestamp.replace(' - ', ' ')).toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                })
                : att.createdAt,
            isEnclosed,
            canDelete: att.isGtc
                ? isGtc && isAgent && !isTicketClosed
                : isAgent && !isEnclosed && isOwner && !isTicketClosed
        };
    });

    const handleAttachmentClick = (index: number) => {
        setStartIndex(index);
        setLightboxCurrentIndex(index);
        setLightboxOpen(true);
        logAttachmentEvent(enrichedAttachments[index], ATTACHMENT_EVENT.VIEWED);
    };

    const handleDeleteAttachment = async (attachment: TicketAttachment) => {
        setDeletingId(attachment.id);
        try {
            const res = await deleteAttachment(ticket.id, attachment.id, attachment.name, attachment.url);
            if (res.success) {
                showToast("Attachment deleted successfully", "success");
                setLocallyDeletedIds(prev => new Set(prev).add(attachment.id));
                onAttachmentDeleted?.(attachment.id);
                if (onRefresh) await onRefresh();
                setConfirmDeleteAttachment(null);
            } else {
                showToast(res.message || "Failed to delete attachment", "error");
            }
        } catch (error: any) {
            showToast(error.message || "Failed to delete attachment", "error");
        } finally {
            setDeletingId(null);
        }
    };

    const handleDownloadAll = async () => {
        const targetAttachments = filteredAttachments;
        if (targetAttachments.length === 0) return;
        logAttachmentEvent(
            { id: "all", name: `${targetAttachments.length} file${targetAttachments.length !== 1 ? 's' : ''}` },
            ATTACHMENT_EVENT.DOWNLOADED_ALL,
            targetAttachments
        );
        setIsDownloading(true);

        try {
            const zip = new JSZip();
            const folder = zip.folder("attachments");
            const usedNames = new Set<string>();
            let hasZipFiles = false;

            const downloadPromises = targetAttachments.map(async (att) => {
                if (!att.url) return;

                const isS3Url = att.url.includes('s3/download') ||
                    att.url.includes('s3.amazonaws.com') ||
                    att.url.includes('s3.us-west-2.amazonaws.com');

                if (isS3Url) {
                    try {
                        const separator = att.url.includes('?') ? '&' : '?';
                        const s3Url = att.url.includes('s3/download')
                            ? `${att.url}${separator}redirect=false`
                            : att.url;

                        const jsonRes = await fetch(s3Url, { credentials: 'include' });
                        if (!jsonRes.ok) throw new Error('Failed to get presigned URL from backend');

                        const { url } = await jsonRes.json();

                        // 2. Fetch S3 URL directly WITHOUT credentials (bypasses S3 CORS credential restrictions)
                        const response = await fetch(url);
                        if (!response.ok) throw new Error(`Failed to fetch file from S3`);

                        const contentLengthStr = response.headers.get('Content-Length');
                        const contentLength = contentLengthStr ? parseInt(contentLengthStr, 10) : 0;
                        if (contentLength > 100 * 1024 * 1024) {
                            throw new Error(`File is too large to zip (${Math.round(contentLength / 1024 / 1024)}MB)`);
                        }

                        const blob = await response.blob();

                        let fileName = att.name;
                        let counter = 1;
                        while (usedNames.has(fileName)) {
                            const extIndex = att.name.lastIndexOf('.');
                            const name = extIndex !== -1 ? att.name.slice(0, extIndex) : att.name;
                            const ext = extIndex !== -1 ? att.name.slice(extIndex) : '';
                            fileName = `${name} (${counter})${ext}`;
                            counter++;
                        }
                        usedNames.add(fileName);
                        folder?.file(fileName, blob);
                        hasZipFiles = true;
                    } catch (err) {
                        console.warn(`Error zipping S3 attachment ${att.name} (falling back to direct browser download):`, err);
                        const link = document.createElement('a');
                        link.href = att.url;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                    }
                    return;
                }

                try {
                    const response = await fetch(att.url, { credentials: 'include' });
                    if (!response.ok) throw new Error(`Failed to fetch ${att.name}`);

                    const contentLengthStr = response.headers.get('Content-Length');
                    const contentLength = contentLengthStr ? parseInt(contentLengthStr, 10) : 0;
                    if (contentLength > 100 * 1024 * 1024) {
                        throw new Error(`File is too large to zip (${Math.round(contentLength / 1024 / 1024)}MB)`);
                    }

                    const blob = await response.blob();

                    let fileName = att.name;
                    let counter = 1;
                    while (usedNames.has(fileName)) {
                        const extIndex = att.name.lastIndexOf('.');
                        const name = extIndex !== -1 ? att.name.slice(0, extIndex) : att.name;
                        const ext = extIndex !== -1 ? att.name.slice(extIndex) : '';
                        fileName = `${name} (${counter})${ext}`;
                        counter++;
                    }
                    usedNames.add(fileName);
                    folder?.file(fileName, blob);
                    hasZipFiles = true;
                } catch (err) {
                    console.error(`Error downloading JSM attachment ${att.name}:`, err);
                }
            });

            await Promise.all(downloadPromises);

            if (hasZipFiles) {
                const content = await zip.generateAsync({ type: "blob" });
                const zipSuffix = attachmentFilter === 'files' ? 'files' : attachmentFilter === 'inline' ? 'inline-images' : 'attachments';
                saveAs(content, `ticket-${ticket.id}-${zipSuffix}.zip`);
            }
        } catch (error) {
            console.error("Error creating zip:", error);
        } finally {
            setIsDownloading(false);
        }
    };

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

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (isReadOnly) return;
        const files = e.target.files;
        if (!files || files.length === 0) return;

        const fileArray = filterBlockedFiles(Array.from(files));
        if (fileArray.length === 0) {
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
            return;
        }

        requestUpload(fileArray);
    };

    const uploadFiles = async (files: File[]) => {
        // Convert any HEIC/HEIF files to JPEG
        const processedFiles = await normalizeFilesForUpload(files);

        setUploadingFiles(processedFiles);
        setIsUploading(true);
        try {
            const existingFileNames = attachments.map(a => a.name);
            const result = await uploadAttachments(ticket.id, processedFiles, existingFileNames, undefined, true);
            if (result.success) {
                if (onRefresh) await onRefresh();
            } else {
                if (result.message !== 'Upload aborted') {
                    console.error("Upload failed:", result.message);
                }
            }
        } catch (error: any) {
            if (error.message !== 'Upload aborted') {
                console.error("Error uploading files:", error);
            }
        } finally {
            setIsUploading(false);
            setUploadingFiles([]);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const requestUpload = (files: File[]) => {
        if (requiresExternalUploadConfirm) {
            setPendingUploadFiles(files);
        } else {
            uploadFiles(files);
        }
    };

    const handleConfirmUpload = () => {
        const files = pendingUploadFiles;
        setPendingUploadFiles(null);
        if (!files) return;
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CONFIRMED, {
            source: 'attachments_tab',
            ticket_key: ticket.id,
            file_count: files.length,
        });
        uploadFiles(files);
    };

    const handleCancelUpload = () => {
        if (pendingUploadFiles) {
            trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CANCELLED, {
                source: 'attachments_tab',
                ticket_key: ticket.id,
                file_count: pendingUploadFiles.length,
            });
        }
        setPendingUploadFiles(null);
        // Reset so picking the same file again still fires onChange
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    /**
     * Handles file selection for GTC-restricted attachments.
     * All files selected here are directly routed to AWS S3 into the ticket's
     * dedicated UN-XXXX/gtc/ folder, bypassing JSM comments and ticket size thresholds.
     */
    const handleGtcFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (isReadOnly || !isGtc) return;
        const files = e.target.files;
        if (!files || files.length === 0) return;

        const fileArray = filterBlockedFiles(Array.from(files));
        if (fileArray.length === 0) {
            if (gtcFileInputRef.current) {
                gtcFileInputRef.current.value = '';
            }
            return;
        }

        const processedFiles = await normalizeFilesForUpload(fileArray);

        setUploadingFiles(processedFiles);
        setIsGtcUploading(true);
        try {
            const existingFileNames = attachments.map(a => a.name);
            const result = await uploadAttachments(
                ticket.id,
                processedFiles,
                existingFileNames,
                "Uploading GTC attachments",
                true, // isAttachmentsTab
                true, // skipEmail
                true  // isGtc
            );
            if (result.success) {
                showToast("GTC attachment uploaded successfully", "success");
                if (onRefresh) await onRefresh();
            } else {
                if (result.message !== 'Upload aborted') {
                    showToast(result.message || "Failed to upload GTC attachment", "error");
                }
            }
        } catch (error: any) {
            if (error.message !== 'Upload aborted') {
                showToast(error.message || "Failed to upload GTC attachment", "error");
            }
        } finally {
            setIsGtcUploading(false);
            setUploadingFiles([]);
            if (gtcFileInputRef.current) {
                gtcFileInputRef.current.value = '';
            }
        }
    };

    // Drag and drop handlers
    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (isReadOnly) return;
        setIsDragOver(true);
    };

    const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        // Only set to false if we're leaving the card content entirely
        if (e.currentTarget === cardContentRef.current) {
            setIsDragOver(false);
        }
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        if (isReadOnly) return;

        if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

        const fileArray = filterBlockedFiles(Array.from(e.dataTransfer.files));
        if (fileArray.length === 0) return;

        requestUpload(fileArray);
    };

    return (
        <Card className="w-full min-w-0">
            <CardHeader withBorder className="flex-col sm:flex-row items-stretch sm:items-center gap-4 sm:gap-0">
                <Flex align="center" gap="sm" wrap="wrap">
                    <CardTitle className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                            <Paperclip className="w-3.5 h-3.5 text-status-success" />
                        </div>
                        <span>Attachments</span>
                    </CardTitle>

                    {/* GTC Filter Dropdown (like All Users in Activity tab) */}
                    {isGtc && attachments.length > 0 && (
                        <Dropdown
                            trigger={
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    icon={ChevronDown}
                                    iconPosition="right"
                                >
                                    {gtcFilter === 'all' && `All (${attachments.length})`}
                                    {gtcFilter === 'standard' && `Standard (${standardAttachmentsCount})`}
                                    {gtcFilter === 'gtc' && (
                                        <span className="flex items-center gap-1.5 text-brand-primary">
                                            <Lock className="w-3 h-3 shrink-0" />
                                            <span>GTC View Only ({gtcAttachmentsCount})</span>
                                        </span>
                                    )}
                                </Button>
                            }
                            items={[
                                {
                                    label: `All (${attachments.length})`,
                                    onClick: () => setGtcFilter('all')
                                },
                                {
                                    label: `Standard (${standardAttachmentsCount})`,
                                    onClick: () => setGtcFilter('standard')
                                },
                                {
                                    label: (
                                        <span className="flex items-center gap-1.5 text-brand-primary">
                                            <Lock className="w-3 h-3 shrink-0" />
                                            <span>GTC View Only ({gtcAttachmentsCount})</span>
                                        </span>
                                    ),
                                    onClick: () => setGtcFilter('gtc')
                                }
                            ]}
                        />
                    )}
                </Flex>

                <Flex direction="column" gap="md" className="w-full sm:w-auto">
                    {/* Search and Filters */}
                    <Flex justify="between" align="center" gap="md" wrap="wrap" className="flex-col sm:flex-row items-stretch sm:items-center">
                        <div className="relative flex-grow max-w-full sm:max-w-md">
                            {attachments.length > 0 && (
                                <Input
                                    placeholder="Search attachments..."
                                    size="sm"
                                    icon={Search}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            )}
                        </div>
                        <Flex gap="sm" wrap="wrap" align="center" className="sm:justify-end">
                            {!isReadOnly && (
                                <>
                                    <input
                                        type="file"
                                        multiple
                                        className="hidden"
                                        ref={fileInputRef}
                                        onChange={handleFileSelect}
                                    />
                                    <Button
                                        variant="default"
                                        size="sm"
                                        icon={Plus}
                                        onClick={() => fileInputRef.current?.click()}
                                        isLoading={isUploading}
                                    >
                                        Add Attachment
                                    </Button>

                                    {/* Dedicated GTC Team Upload Action */}
                                    {isGtc && (
                                        <>
                                            <input
                                                type="file"
                                                multiple
                                                className="hidden"
                                                ref={gtcFileInputRef}
                                                onChange={handleGtcFileSelect}
                                            />
                                            <Button
                                                variant="default"
                                                size="sm"
                                                icon={Lock}
                                                onClick={() => gtcFileInputRef.current?.click()}
                                                isLoading={isGtcUploading}
                                                className="[&>svg]:text-brand-primary"
                                            >
                                                Add GTC View Only Attachment
                                            </Button>
                                        </>
                                    )}
                                </>
                            )}

                            {attachments.length > 0 && (
                                <>
                                    <Tooltip content={attachmentFilter === 'files' ? "Download All Files" : attachmentFilter === 'inline' ? "Download All Inline Images" : "Download All"}>
                                        <Button
                                            variant="default"
                                            size="sm"
                                            icon={Download}
                                            onClick={handleDownloadAll}
                                            isLoading={isDownloading}
                                            disabled={filteredAttachments.length === 0}
                                        />
                                    </Tooltip>
                                    <Tooltip content={viewMode === 'grid' ? "List View" : "Grid View"}>
                                        <Button
                                            variant="default"
                                            size="sm"
                                            icon={viewMode === 'grid' ? List : LayoutGrid}
                                            onClick={() => setViewMode(prev => prev === 'grid' ? 'list' : 'grid')}
                                        />
                                    </Tooltip>
                                </>
                            )}
                        </Flex>
                    </Flex>
                </Flex>
            </CardHeader>
            <CardContent>
                {/* Filter Tabs Bar (All, Files / Direct Attachments, Inline Images) */}
                {attachments.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-border/60">
                        <div className="flex items-center gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800/60 rounded-xl overflow-x-auto no-scrollbar">
                            <button
                                type="button"
                                onClick={() => setAttachmentFilter('all')}
                                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                                    attachmentFilter === 'all'
                                        ? 'bg-brand-primary text-white shadow-sm'
                                        : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-700/50'
                                }`}
                            >
                                <Paperclip className="w-3.5 h-3.5" />
                                <span>All</span>
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                    attachmentFilter === 'all' ? 'bg-white/20 text-white' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
                                }`}>
                                    {allCount}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setAttachmentFilter('files')}
                                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                                    attachmentFilter === 'files'
                                        ? 'bg-brand-primary text-white shadow-sm'
                                        : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-700/50'
                                }`}
                            >
                                <FileText className="w-3.5 h-3.5" />
                                <span>Files / Direct Attachments</span>
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                    attachmentFilter === 'files' ? 'bg-white/20 text-white' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
                                }`}>
                                    {filesCount}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setAttachmentFilter('inline')}
                                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                                    attachmentFilter === 'inline'
                                        ? 'bg-brand-primary text-white shadow-sm'
                                        : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-700/50'
                                }`}
                            >
                                <ImageIcon className="w-3.5 h-3.5" />
                                <span>Inline Images</span>
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                                    attachmentFilter === 'inline' ? 'bg-white/20 text-white' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300'
                                }`}>
                                    {inlineCount}
                                </span>
                            </button>
                        </div>

                        <div className="text-xs text-muted-foreground flex items-center gap-2 shrink-0">
                            <span>
                                Showing {filteredAttachments.length} of {baseGtcAttachments.length} {baseGtcAttachments.length === 1 ? 'item' : 'items'}
                            </span>
                        </div>
                    </div>
                )}

                {/* Attachments Grid / List */}
                {(attachments.length === 0 && uploadingFiles.length === 0) ? (
                    <div
                        ref={cardContentRef}
                        className={`relative rounded-lg border-2 border-dashed transition-colors ${isDragOver ? 'border-brand-primary bg-brand-primary/5' : 'border-neutral-200 bg-neutral-50'}`}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                    >
                        <Empty
                            icon={FileText}
                            heading="No Attachments"
                            message={isReadOnly ? "No attachments have been added to this request." : "Drag and drop files here or click 'Add Attachment' to upload."}
                        />
                    </div>
                ) : filteredAttachments.length > 0 || uploadingFiles.length > 0 ? (
                    <div
                        ref={cardContentRef}
                        className={`relative rounded-lg transition-colors ${isDragOver ? 'bg-brand-primary/5' : ''}`}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                    >
                        {viewMode === 'grid' ? (
                            <Grid template="repeat(auto-fill, minmax(280px, 1fr))" gap="md">
                                {uploadingFiles.map((file, idx) => (
                                    <AttachmentCard
                                        key={`uploading-${idx}`}
                                        attachment={{
                                            id: `uploading-${idx}`,
                                            name: file.name,
                                            url: '',
                                            createdAt: 'Uploading...',
                                            timestamp: Date.now() + 1000
                                        }}
                                        onClick={() => { }}
                                        isLoading={true}
                                    />
                                ))}
                                {enrichedAttachments.map((att, index) => (
                                    <AttachmentCard
                                        key={att.id}
                                        attachment={att}
                                        onClick={() => handleAttachmentClick(index)}
                                        canDelete={att.canDelete}
                                        onDelete={() => setConfirmDeleteAttachment(att)}
                                        isDeleting={deletingId === att.id}
                                        onDownload={() => logAttachmentEvent(att, ATTACHMENT_EVENT.DOWNLOADED)}
                                    />
                                ))}
                            </Grid>
                        ) : (
                            <Flex direction="column" gap="sm" fullWidth>
                                {uploadingFiles.map((file, idx) => (
                                    <AttachmentListRow
                                        key={`uploading-${idx}`}
                                        attachment={{
                                            id: `uploading-${idx}`,
                                            name: file.name,
                                            url: '',
                                            createdAt: 'Uploading...',
                                            timestamp: Date.now() + 1000
                                        }}
                                        onClick={() => { }}
                                        isLoading={true}
                                    />
                                ))}
                                {enrichedAttachments.map((att, index) => (
                                    <AttachmentListRow
                                        key={att.id}
                                        attachment={att}
                                        onClick={() => handleAttachmentClick(index)}
                                        canDelete={att.canDelete}
                                        onDelete={() => setConfirmDeleteAttachment(att)}
                                        isDeleting={deletingId === att.id}
                                        onDownload={() => logAttachmentEvent(att, ATTACHMENT_EVENT.DOWNLOADED)}
                                    />
                                ))}
                            </Flex>
                        )}
                        {isDragOver && (
                            <div className="absolute inset-0 pointer-events-none flex items-center justify-center bg-brand-primary/10 border-2 border-dashed border-brand-primary rounded-lg">
                                <div className="flex flex-col items-center gap-2 text-center">
                                    <Paperclip className="w-8 h-8 text-brand-primary" />
                                    <div className="text-sm font-semibold text-brand-primary">Drop files to upload</div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : searchQuery ? (
                    <Empty message="No attachments found matching your search." />
                ) : attachmentFilter === 'files' ? (
                    <Empty
                        icon={FileText}
                        heading="No Direct File Attachments"
                        message="No deliberate file uploads or documents have been added to this ticket."
                    />
                ) : attachmentFilter === 'inline' ? (
                    <Empty
                        icon={ImageIcon}
                        heading="No Inline Images"
                        message="No images have been pasted or embedded inline in descriptions, replies, or comments."
                    />
                ) : (
                    <Empty message="No attachments found." />
                )}

                <Lightbox
                    isOpen={lightboxOpen}
                    onClose={() => setLightboxOpen(false)}
                    attachments={enrichedAttachments}
                    startIndex={startIndex}
                    onIndexChange={(newIndex) => {
                        setLightboxCurrentIndex(newIndex);
                        logAttachmentEvent(enrichedAttachments[newIndex], ATTACHMENT_EVENT.VIEWED);
                    }}
                    onDownload={() => {
                        logAttachmentEvent(enrichedAttachments[lightboxCurrentIndex], ATTACHMENT_EVENT.DOWNLOADED);
                    }}
                />

                <ConfirmModal
                    isOpen={confirmDeleteAttachment !== null}
                    onClose={() => setConfirmDeleteAttachment(null)}
                    onConfirm={() => {
                        if (confirmDeleteAttachment) {
                            handleDeleteAttachment(confirmDeleteAttachment);
                        }
                    }}
                    title="Delete Attachment?"
                    message={`Are you sure you want to permanently delete "${confirmDeleteAttachment?.name}"? This action cannot be undone.`}
                    confirmText="Delete"
                    cancelText="Cancel"
                    type="danger"
                    isLoading={deletingId !== null}
                />

                <ConfirmModal
                    isOpen={pendingUploadFiles !== null}
                    onClose={handleCancelUpload}
                    onConfirm={handleConfirmUpload}
                    message={EXTERNAL_ATTACHMENT_CONFIRM.message}
                    confirmText={EXTERNAL_ATTACHMENT_CONFIRM.confirmText}
                    cancelText={EXTERNAL_ATTACHMENT_CONFIRM.cancelText}
                    initialFocus="confirm"
                    type="warning"
                />
            </CardContent>
        </Card>
    );
};

const AttachmentCard: React.FC<{
    attachment: TicketAttachment & { uploadedBy?: string; uploadedAt?: string; uploadedByEmail?: string };
    onClick: () => void;
    isLoading?: boolean;
    canDelete?: boolean;
    onDelete?: () => void;
    isDeleting?: boolean;
    onDownload?: () => void;
}> = ({ attachment, onClick, isLoading, canDelete, onDelete, isDeleting, onDownload }) => {
    const [isDownloadingFile, setIsDownloadingFile] = useState(false);

    const isImage = attachment.mimeType?.startsWith('image/') ||
        /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(attachment.name);

    const handleDownload = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!attachment.url || isDownloadingFile) return;

        // Bypass fetch for S3 URLs to avoid CORS block errors
        const isS3Url = attachment.url.includes('s3/download') ||
            attachment.url.includes('s3.amazonaws.com') ||
            attachment.url.includes('s3.us-west-2.amazonaws.com');

        /* istanbul ignore next -- JSDOM does not implement window.location.href navigation */
        if (isS3Url) {
            window.location.href = attachment.url;
            onDownload?.();
            return;
        }

        setIsDownloadingFile(true);
        try {
            const response = await fetch(attachment.url, { credentials: 'include' });
            if (!response.ok) throw new Error(`Failed to fetch ${attachment.name}`);
            const blob = await response.blob();
            saveAs(blob, attachment.name);
            onDownload?.();
        } catch (err) {
            console.error(`Error downloading ${attachment.name}:`, err);
            window.open(attachment.url, '_blank');
        } finally {
            setIsDownloadingFile(false);
        }
    };

    const handleDelete = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (onDelete) onDelete();
    };

    return (
        <div
            className={`group relative bg-card border ${attachment.isGtc ? 'border-amber-500/50 shadow-sm shadow-amber-500/5' : 'border-neutral-100 dark:border-gray-100'} rounded-xl overflow-hidden transition-all ${isLoading ? 'cursor-wait opacity-80' : 'hover:border-brand-primary/50 hover:shadow-xl hover:shadow-brand-primary/5 cursor-pointer'}`}
            onClick={isLoading ? undefined : onClick}
        >
            {isLoading && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/70 backdrop-blur-[1px] gap-2">
                    <Spin size="sm" />
                    <Text size="xs" weight="bold" color="primary">Uploading...</Text>
                </div>
            )}
            {/* Preview Area */}
            <div className="relative aspect-video bg-neutral-50 flex items-center justify-center overflow-hidden border-b border-neutral-100">
                {/* Floating Badges */}
                <div className="absolute top-2 left-2 z-10 flex flex-wrap items-center gap-1 max-w-[80%]">
                    {attachment.isGtc && (
                        <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/90 text-white shadow-sm backdrop-blur-xs text-[10px] font-bold tracking-wider uppercase">
                            <Lock className="w-2.5 h-2.5 shrink-0" />
                            <span>GTC</span>
                        </div>
                    )}
                    {attachment.isInline && (
                        <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-600/90 text-white shadow-sm backdrop-blur-xs text-[10px] font-bold tracking-wider uppercase">
                            <ImageIcon className="w-2.5 h-2.5 shrink-0" />
                            <span>Inline</span>
                        </div>
                    )}
                </div>

                {isImage && attachment.url ? (
                    <img
                        src={attachment.url}
                        alt={attachment.name}
                        className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-500"
                    />
                ) : (
                    <div className="flex flex-col items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-neutral-200/50 flex items-center justify-center">
                            <FileText className="w-6 h-6 text-neutral-400" />
                        </div>
                        <Text size="xs" weight="bold" color="neutral-400" className="uppercase tracking-wider">
                            {attachment.name.split('.').pop()} FILE
                        </Text>
                    </div>
                )}

                {/* Hover Overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Tooltip content="View Attachment">
                        <div className="bg-white/90 backdrop-blur-sm rounded-full p-2 translate-y-4 group-hover:translate-y-0 transition-transform">
                            <Maximize2 className="w-5 h-5 text-brand-primary" />
                        </div>
                    </Tooltip>
                </div>
            </div>

            {/* Content Area */}
            <div className="p-3 bg-neutral-900/80 backdrop-blur-md dark:bg-black/80 min-w-0">
                <Text size="xs" weight="bold" display="block" truncate className="mb-1" title={attachment.name}>
                    {attachment.name}
                </Text>
                <div className="flex flex-col gap-0.5 mt-1">
                    {attachment.uploadedBy && (
                        <Text size="xs" weight="medium" color="neutral-400" display="block" truncate>
                            By: {attachment.uploadedBy}
                        </Text>
                    )}
                    {(() => {
                        const rawDate = attachment.uploadedAt || attachment.createdAt;
                        const isValid = rawDate && !isNaN(Date.parse(rawDate));
                        return isValid ? (
                            <Text size="xs" weight="medium" color="neutral-500">
                                {rawDate}
                            </Text>
                        ) : (
                            <div className="flex flex-col gap-2.5">
                                <Skeleton className="h-1.5 w-24 rounded mt-1 mb-2" />
                                <Skeleton className="h-2 w-36 rounded" />
                            </div>
                        );
                    })()}
                </div>
            </div>

            {/* Quick Actions (visible on hover) */}
            <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {canDelete && (
                    <Button
                        aria-label={`Delete ${attachment.name}`}
                        variant="ghost"
                        size="xs"
                        icon={Trash2}
                        title='Delete'
                        className="bg-white/90 dark:bg-background backdrop-blur-sm shadow-sm hover:bg-red-50 text-red-500 hover:text-red-600"
                        isLoading={isDeleting}
                        onClick={handleDelete}
                    />
                )}
                <Button
                    variant="ghost"
                    size="xs"
                    icon={Download}
                    title='Download'
                    className="bg-white/90 dark:bg-background backdrop-blur-sm shadow-sm hover:bg-white"
                    isLoading={isDownloadingFile}
                    onClick={handleDownload}
                />
            </div>
        </div>
    );
};

const AttachmentListRow: React.FC<{
    attachment: TicketAttachment & { uploadedBy?: string; uploadedAt?: string; uploadedByEmail?: string };
    onClick: () => void;
    isLoading?: boolean;
    canDelete?: boolean;
    onDelete?: () => void;
    isDeleting?: boolean;
    onDownload?: () => void;
}> = ({ attachment, onClick, isLoading, canDelete, onDelete, isDeleting, onDownload }) => {
    const [isDownloadingFile, setIsDownloadingFile] = useState(false);

    const isImage = attachment.mimeType?.startsWith('image/') ||
        /\.(jpg|jpeg|png|gif|webp|svg)$/i.test(attachment.name);

    const handleDownload = async (e: React.MouseEvent) => {
        e.stopPropagation();
        if (!attachment.url || isDownloadingFile) return;

        const isS3Url = attachment.url.includes('s3/download') ||
            attachment.url.includes('s3.amazonaws.com') ||
            attachment.url.includes('s3.us-west-2.amazonaws.com');

        /* istanbul ignore next -- JSDOM does not implement window.location.href navigation */
        if (isS3Url) {
            window.location.href = attachment.url;
            onDownload?.();
            return;
        }

        setIsDownloadingFile(true);
        try {
            const response = await fetch(attachment.url, { credentials: 'include' });
            if (!response.ok) throw new Error(`Failed to fetch ${attachment.name}`);
            const blob = await response.blob();
            saveAs(blob, attachment.name);
            onDownload?.();
        } catch (err) {
            console.error(`Error downloading ${attachment.name}:`, err);
            window.open(attachment.url, '_blank');
        } finally {
            setIsDownloadingFile(false);
        }
    };

    const handleDelete = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (onDelete) onDelete();
    };

    return (
        <div
            className={`group relative bg-card border ${attachment.isGtc ? 'border-amber-500/50 shadow-sm shadow-amber-500/5' : 'border-neutral-100 dark:border-gray-100'} rounded-xl p-3 flex items-center justify-between w-full min-w-0 overflow-hidden transition-all ${isLoading ? 'cursor-wait opacity-80' : 'hover:border-brand-primary/50 hover:shadow-xl hover:shadow-brand-primary/5 cursor-pointer'}`}
            onClick={isLoading ? undefined : onClick}
        >
            {isLoading && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 backdrop-blur-[1px] gap-2 rounded-xl">
                    <Spin size="sm" />
                    <Text size="xs" weight="bold" color="primary">Uploading...</Text>
                </div>
            )}

            <Flex align="center" gap="md" className="min-w-0 flex-grow overflow-hidden">
                {/* Preview / Icon */}
                <div className="w-12 h-12 rounded-lg bg-neutral-50 flex items-center justify-center shrink-0 overflow-hidden border border-neutral-100">
                    {isImage && attachment.url ? (
                        <img
                            src={attachment.url}
                            alt={attachment.name}
                            className="w-full h-full object-cover"
                        />
                    ) : (
                        <FileText className="w-5 h-5 text-neutral-400" />
                    )}
                </div>

                {/* Info */}
                <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-2 flex-wrap">
                        <Text as="span" size="sm" weight="bold" color="neutral-900" truncate title={attachment.name}>
                            {attachment.name}
                        </Text>
                        {attachment.isGtc && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                <Lock className="w-2.5 h-2.5" />
                                GTC
                            </span>
                        )}
                        {attachment.isInline && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                                <ImageIcon className="w-2.5 h-2.5" />
                                Inline
                            </span>
                        )}
                    </div>
                    {(attachment.uploadedBy || attachment.uploadedAt) && (
                        <Text as="p" size="xs" color="neutral-400" truncate className="mt-1">
                            {attachment.uploadedBy ? `Uploaded by ${attachment.uploadedBy}` : ""}
                            {attachment.uploadedBy && attachment.uploadedAt ? " • " : ""}
                            {attachment.uploadedAt || attachment.createdAt || ""}
                        </Text>
                    )}
                </div>
            </Flex>

            {/* Quick Actions (visible on hover) */}
            <div className="flex items-center gap-2 shrink-0 md:opacity-0 group-hover:opacity-100 transition-opacity">
                {canDelete && (
                    <Button
                        aria-label={`Delete ${attachment.name}`}
                        variant="ghost"
                        size="sm"
                        icon={Trash2}
                        className="text-red-500 hover:text-red-600 hover:bg-red-50"
                        isLoading={isDeleting}
                        onClick={handleDelete}
                    />
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    icon={Download}
                    isLoading={isDownloadingFile}
                    onClick={handleDownload}
                />
            </div>
        </div>
    );
};
