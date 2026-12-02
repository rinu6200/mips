"use client";
import React, { useState, useEffect, useRef } from 'react';
import { Lock, Globe, Eye, EyeOff, Send, X, AlertTriangle, Loader2, ChevronDown } from 'lucide-react';
import { RichTextEditor, Attachment } from '../ui/RichTextEditor/RichTextEditor';
import { useToast } from '../ui/Toast/Toast';
import { Button, Flex, Spin, Text, Badge, Space, Card, CardContent } from '../ui';
import { ConfirmModal } from '../ui/ConfirmModal/ConfirmModal';
import Dexie, { type Table } from 'dexie';
import { isRichContentEmpty, hasNewInlineImages } from '@/utils/validation';
import { isCustomerAccount, isFullAccessAgentAccount } from '@/lib/accountRole';
import { EXTERNAL_ATTACHMENT_CONFIRM, RUM_ACTION_EVENTS } from '@/config/constants';
import { trackDatadogAction } from '@/lib/datadog';

interface DraftAttachmentRecord {
    id: string;
    ticketId: string;
    file: File;
}

class DraftAttachmentsDatabase extends Dexie {
    draftAttachments!: Table<DraftAttachmentRecord>;

    constructor() {
        super("ticket-draft-attachments");
        this.version(1).stores({
            draftAttachments: "id, ticketId"
        });
    }
}

const draftAttachmentsDb = (() => {
    if (typeof window === 'undefined') return null;
    try {
        if (!window.indexedDB) {
            console.warn("IndexedDB is not supported in this browser. Offline drafts will be disabled.");
            return null;
        }
        return new DraftAttachmentsDatabase();
    } catch (e) {
        /* istanbul ignore next */
        console.warn("Failed to initialize IndexedDB database. Offline drafts will be disabled:", e);
        /* istanbul ignore next */
        return null;
    }
})();

interface CommentInputProps {
    onSubmit: (content: string, isInternal: boolean, attachments: Attachment[]) => Promise<void>;
    accountType?: string | null;
    ticketId: string;
    disableMentions?: boolean;
    /** Separate saved draft from the overview comment box. */
    draftId?: string;
    /** Hide the internal-note toggle and always submit as a customer-visible comment. */
    publicOnly?: boolean;
    onDiscard?: () => void;
}

const MAX_CHARACTERS = 5000;

export const CommentInput: React.FC<CommentInputProps> = ({ onSubmit, accountType = 'customer', ticketId, disableMentions = false, draftId, publicOnly = false, onDiscard }) => {
    const storageId = draftId || ticketId;
    const [content, setContent] = useState('');
    const [isInternal, setIsInternal] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isPreview, setIsPreview] = useState(false);
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [showInternalWarning, setShowInternalWarning] = useState(false);
    const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
    const [isExternalUploadConfirmOpen, setIsExternalUploadConfirmOpen] = useState(false);
    const { showToast } = useToast();

    // Draft key for local storage
    const draftKey = `ticket_draft_${storageId}`;

    // Refs to track latest state values for the beforeunload/unmount listener
    const contentRef = useRef(content);
    const isInternalRef = useRef(isInternal);
    const skipDraftSaveRef = useRef(false);
    const failedIndexedDbIds = useRef<Set<string>>(new Set());

    // Track attachment loading state to prevent premature sync/deletion
    const isAttachmentsLoaded = useRef(false);
    const lastTicketIdRef = useRef(ticketId);

    if (lastTicketIdRef.current !== ticketId) {
        lastTicketIdRef.current = ticketId;
        isAttachmentsLoaded.current = false;
        failedIndexedDbIds.current.clear();
    }

    useEffect(() => {
        contentRef.current = content;
    }, [content]);

    useEffect(() => {
        isInternalRef.current = isInternal;
    }, [isInternal]);

    // Load draft attachments from IndexedDB
    useEffect(() => {
        if (!draftAttachmentsDb) return;

        draftAttachmentsDb.draftAttachments
            .where('ticketId')
            .equals(storageId)
            .toArray()
            .then(records => {
                const restored = records.map(r => ({
                    id: r.id,
                    file: r.file
                }));
                setAttachments(restored);
                isAttachmentsLoaded.current = true;
            })
            .catch(err => {
                console.error("Failed to load draft attachments:", err);
                isAttachmentsLoaded.current = true;
            });
    }, [storageId]);

    // Sync attachments array to IndexedDB
    useEffect(() => {
        if (!draftAttachmentsDb || !isAttachmentsLoaded.current) return;

        const syncAttachments = async () => {
            try {
                const existingRecords = await draftAttachmentsDb.draftAttachments
                    .where('ticketId')
                    .equals(storageId)
                    .toArray();

                const existingIds = new Set(existingRecords.map(r => r.id));
                const currentIds = new Set(attachments.map(a => a.id));

                // Add new attachments
                const newAttachments = attachments.filter(a => a.file && !existingIds.has(a.id) && !failedIndexedDbIds.current.has(a.id));
                for (const att of newAttachments) {
                    if (!att.file) continue;
                    try {
                        await draftAttachmentsDb.draftAttachments.put({
                            id: att.id,
                            ticketId: storageId,
                            file: att.file
                        });
                    } catch (putErr: any) {
                        console.warn(`Failed to save draft attachment "${att.file?.name || att.name || 'file'}" to IndexedDB:`, putErr);
                        failedIndexedDbIds.current.add(att.id);
                        // Do not throw, so the comment box attachments list continues to function normally
                    }
                }

                // Delete removed attachments
                const removedIds = [...existingIds].filter(id => !currentIds.has(id));
                if (removedIds.length > 0) {
                    await draftAttachmentsDb.draftAttachments.bulkDelete(removedIds);
                }
            } catch (err) {
                console.error("Failed to sync attachments to IndexedDB:", err);
            }
        };

        syncAttachments();
    }, [attachments, storageId]);

    // Load draft
    useEffect(() => {
        const savedDraft = localStorage.getItem(draftKey);
        if (savedDraft) {
            try {
                const parsed = JSON.parse(savedDraft);
                const draftContent = parsed.content || '';
                const draftIsInternal = parsed.isInternal !== undefined ? parsed.isInternal : false;

                setContent(draftContent);
                setIsInternal(draftIsInternal);

                // Synchronously update refs to prevent Strict Mode unmount cleanup from clearing the draft
                contentRef.current = draftContent;
                isInternalRef.current = draftIsInternal;
            } catch (e) {
                console.error("Failed to parse draft", e);
            }
        } else {
            // Reset state if there is no saved draft for this ticketId
            setContent('');
            setIsInternal(false);
            contentRef.current = '';
            isInternalRef.current = false;
        }
    }, [ticketId, accountType, draftKey]);

    // Save draft immediately on tab close, refresh, or component unmount/switch
    useEffect(() => {
        const handleSaveDraft = () => {
            if (skipDraftSaveRef.current) {
                localStorage.removeItem(draftKey);
                return;
            }
            const currentContent = contentRef.current;
            const currentIsInternal = isInternalRef.current;
            const hasContent = currentContent && currentContent.trim() && currentContent !== '<p></p>';

            if (hasContent) {
                localStorage.setItem(draftKey, JSON.stringify({
                    content: currentContent,
                    isInternal: currentIsInternal
                }));
            } else {
                localStorage.removeItem(draftKey);
            }
        };

        window.addEventListener('beforeunload', handleSaveDraft);
        return () => {
            window.removeEventListener('beforeunload', handleSaveDraft);
            handleSaveDraft();
        };
    }, [draftKey]);

    // Save draft (debounced fallback for periodic saving during typing)
    useEffect(() => {
        const timer = setTimeout(() => {
            if (skipDraftSaveRef.current) {
                localStorage.removeItem(draftKey);
                return;
            }
            const hasContent = content && content.trim() && content !== '<p></p>';
            if (hasContent || attachments.length > 0) {
                localStorage.setItem(draftKey, JSON.stringify({ content, isInternal }));
            } else {
                localStorage.removeItem(draftKey);
            }
        }, 1000);
        return () => clearTimeout(timer);
    }, [content, isInternal, attachments, draftKey]);

    /* istanbul ignore next */
    const handleToggleInternal = () => {
        const nextValue = !isInternal;
        if (nextValue) {
            setShowInternalWarning(true);
            setTimeout(() => setShowInternalWarning(false), 5000);
        }
        setIsInternal(nextValue);
    };

    const handleCancelClick = () => {
        /* istanbul ignore next */
        if (!content && attachments.length === 0) {
            onDiscard?.();
            return;
        }
        setIsConfirmModalOpen(true);
    };

    const handleConfirmCancel = () => {
        setContent('');
        setAttachments([]);
        localStorage.removeItem(draftKey);
        setIsConfirmModalOpen(false);
        showToast("Draft cleared", "info");
        onDiscard?.();
    };

    const handleSubmit = async () => {
        if (isRichContentEmpty(content, attachments.length > 0)) {
            showToast("Comment should not be empty", "error");
            return;
        }

        if (isOverLimit) return;

        // Agents confirm before a public comment's attachments (files or pasted images)
        // become visible to external parties. Customers and internal notes skip this.
        const willUploadAttachments = attachments.some(a => a.file && !a.isInline) || hasNewInlineImages(content);
        if (isFullAccessAgentAccount(accountType) && !(publicOnly ? false : isInternal) && willUploadAttachments) {
            setIsExternalUploadConfirmOpen(true);
            return;
        }

        await doSubmit();
    };

    const getExternalUploadContext = () => ({
        source: 'public_comment',
        ticket_key: ticketId,
        file_count: attachments.filter(a => a.file && !a.isInline).length,
        has_inline_images: hasNewInlineImages(content),
    });

    const handleConfirmExternalUpload = async () => {
        setIsExternalUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CONFIRMED, getExternalUploadContext());
        await doSubmit();
    };

    const handleCancelExternalUpload = () => {
        setIsExternalUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CANCELLED, getExternalUploadContext());
    };

    const doSubmit = async () => {
        setIsSaving(true);
        try {
            await onSubmit(content, publicOnly ? false : isInternal, attachments);
            // Clear before unmount so the draft-save cleanup cannot restore the sent comment.
            skipDraftSaveRef.current = true;
            contentRef.current = '';
            isInternalRef.current = false;
            setContent('');
            setAttachments([]);
            localStorage.removeItem(draftKey);
        } catch (error) {
            console.error("Failed to submit comment", error);
        } finally {
            setIsSaving(false);
        }
    };

    const charCount = content.replace(/<[^>]*>/g, '').length;
    const isOverLimit = charCount > MAX_CHARACTERS;

    return (
        <Space direction="vertical" size="lg" fullWidth>
            {/* Visibility Toggle & Header */}
            <Flex justify="between" align="start" gap="md" wrap="wrap">
                {!publicOnly && !isCustomerAccount(accountType) && (
                    <Flex align="center" gap="md" wrap="wrap">
                        <Flex gap='sm' className='p-2 rounded-xl bg-neutral-10 shadow-inner'>
                            <Button
                                size="sm"
                                variant={!isInternal ? "primary" : "default"}
                                onClick={() => setIsInternal(false)}
                                icon={Globe}
                            >
                                Public
                            </Button>
                            <Button
                                size="sm"
                                variant={isInternal ? "secondary" : "default"}
                                onClick={() => setIsInternal(true)}
                                icon={Lock}
                            >
                                Internal Only
                            </Button>
                        </Flex>
                        {isInternal && (
                            <Flex align="center" gap="sm">
                                <Badge variant="info-light" size="sm" icon={AlertTriangle}>
                                    Internal notes are hidden from customers
                                </Badge>
                            </Flex>
                        )}
                    </Flex>
                )}

                <Button
                    size="sm"
                    variant={isPreview ? "outline" : "default"}
                    onClick={() => setIsPreview(!isPreview)}
                    icon={isPreview ? EyeOff : Eye}
                    className="ml-auto"
                >
                    {isPreview ? 'Edit' : 'Preview'}
                </Button>
            </Flex>

            {/* Editor or Preview */}
            <div>
                {isPreview ? (
                    <div className="p-4 min-h-[200px] prose prose-sm max-w-none bg-card border border-neutral-200 dark:bg-card/50 dark:border-border">
                        {content ? (
                            <div className='dark:text-neutral-500' dangerouslySetInnerHTML={{ __html: content }} />
                        ) : (
                            <Text italic color="neutral-300">Nothing to preview...</Text>
                        )}
                    </div>
                ) : (
                    <RichTextEditor
                        value={content}
                        onChange={setContent}
                        attachments={attachments}
                        onAttachmentsChange={setAttachments}
                        placeholder={isInternal ? "Write an internal note..." : "Reply to customer..."}
                        disableMentions={disableMentions || !isInternal}
                    />
                )}
            </div>

            {/* Footer Actions */}
            <Flex justify="between" align="center" wrap='wrap' gap='lg'>
                <Text size="xs" color={isOverLimit ? "red" : "neutral-300"} weight="medium">
                    {charCount.toLocaleString()} / {MAX_CHARACTERS.toLocaleString()} characters
                </Text>

                <Flex align="center" gap="lg" wrap="wrap">
                    <Button
                        variant="ghost"
                        onClick={handleCancelClick}
                        disabled={isSaving || (!content && attachments.length === 0)}
                    >
                        Cancel
                    </Button>

                    <ConfirmModal
                        isOpen={isConfirmModalOpen}
                        onClose={() => setIsConfirmModalOpen(false)}
                        onConfirm={handleConfirmCancel}
                        title="Discard Draft?"
                        message="Are you sure you want to clear your message? This cannot be undone."
                        confirmText="Yes, Discard"
                        cancelText="No, Keep Editing"
                        type="danger"
                    />

                    <ConfirmModal
                        isOpen={isExternalUploadConfirmOpen}
                        onClose={handleCancelExternalUpload}
                        onConfirm={handleConfirmExternalUpload}
                        message={EXTERNAL_ATTACHMENT_CONFIRM.message}
                        confirmText={EXTERNAL_ATTACHMENT_CONFIRM.confirmText}
                        cancelText={EXTERNAL_ATTACHMENT_CONFIRM.cancelText}
                        initialFocus="confirm"
                        type="warning"
                    />

                    <Button
                        onClick={handleSubmit}
                        disabled={isSaving || (!content.trim() && attachments.length === 0) || content === '<p></p>' && attachments.length === 0 || isOverLimit}
                        variant={isInternal ? "secondary" : "primary"}
                        isLoading={isSaving}
                        icon={!isSaving ? Send : undefined}
                    >
                        {(isInternal && !publicOnly) ? 'Post Internal Note' : (isCustomerAccount(accountType) ? 'Send' : 'Send to Customer')}
                    </Button>
                </Flex>
            </Flex>
        </Space>
    );
};
