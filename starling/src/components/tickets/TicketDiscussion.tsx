"use client";
import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, MoreVertical, FileText, Download, Lock, Link as LinkIcon, ExternalLink, MessageSquare, ClipboardList, PenLine, Save, X, CloudUpload } from 'lucide-react';
import { getS3Key, isHeicFile, convertHeicToJpeg } from '@/utils/fileUtils';
import { TicketData, TicketMessage } from './types';
import { CommentInput } from './CommentInput';
import { RichTextEditor, Attachment } from '../ui/RichTextEditor/RichTextEditor';
import { useToast } from '../ui/Toast/Toast';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { useMentionNotifications } from '@/hooks/useMentionSuggestions';
import { getUniqueUserIds } from '@/lib/mentions';
import { groupSiblingsIntoBlocks, normalizeS3DownloadUrl, toEditableDescriptionHtml } from '@/utils/jiraAdapter';
import { htmlToPlainText, sanitizeRichHtml } from '@/utils/htmlSanitizer';
import { EvaluationAgreementModal } from './EvaluationAgreementModal';
import { TrainingNDAModal } from './TrainingNDAModal';
import { isRichContentEmpty } from '@/utils/validation';
import { isCustomerAccount, isFullAccessAgentAccount, isReadOnlyAgentAccount } from '@/lib/accountRole';
import { isClosedOrResolvedStatus } from '@/utils/ticketStatus';
import { EXTERNAL_ATTACHMENT_CONFIRM, RUM_ACTION_EVENTS } from '@/config/constants';
import { trackDatadogAction } from '@/lib/datadog';

import {
    Button,
    Flex,
    Spin,
    Avatar,
    Empty,
    Select,
    Badge,
    Space,
    Alert,
    CardFooter,
    Progress,
    Title,
    Text,
    ConfirmModal
} from '../ui';
import { Card, CardHeader, CardContent, CardTitle } from '@/components/ui';

// Display-only: in each "Question: answer" line (bullet, paragraph or <br>-separated line), the answer
// after the first ": " gets the answer color. The stored/edited description HTML is left untouched.
const DESCRIPTION_ANSWER_LINE = /(<p[^>]*>|<li[^>]*>|<br\s*\/?>)([^<]*?:)(\s+)([\s\S]*?)(?=<br\s*\/?>|<\/p>|<\/li>|$)/gi;

export const highlightDescriptionAnswers = (html: string): string => {
    const cleanHtml = sanitizeRichHtml(html);
    return cleanHtml.replace(DESCRIPTION_ANSWER_LINE, (match, start: string, label: string, space: string, answer: string) =>
        label.trim().length > 1 && answer.trim()
            ? `${start}${label}${space}<span class="text-neutral-900 dark:text-neutral-800">${answer}</span>`
            : match
    );
};

interface TicketDiscussionProps {
    ticket: TicketData;
    loading?: boolean;
    onUpdate?: (ticket: TicketData) => void;
    onRefresh?: () => void;
    accountInfo?: { accountType?: string; isMapped?: boolean } | null;
    onAttachmentsRemoved?: (ids: string[]) => void;
}

export const TicketDiscussion: React.FC<TicketDiscussionProps> = ({
    ticket: initialTicket,
    loading = false,
    onUpdate,
    onRefresh,
    onAttachmentsRemoved,
}) => {
    const { showToast } = useToast();
    const {
        addComment,
        updateComment,
        updateTicket,
        uploadAttachments,
        uploadProgress: serviceProgress,
        isUploading: isServiceUploading
    } = useTicketService();
    const { user } = useUserSession();
    const [messages, setMessages] = useState<TicketMessage[]>(initialTicket.messages);
    const isCustomer = isCustomerAccount(user?.accountType);
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType) || Boolean(user?.isImpersonating);
    // Hide destructive / edit actions when the ticket is closed/resolved.
    // Resets automatically when the ticket is reopened.
    const isTicketClosed = isClosedOrResolvedStatus(initialTicket.status, initialTicket.statusCategory);
    const [isLoading, setIsLoading] = useState(false);
    const [isPaginating, setIsPaginating] = useState(false);
    const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
    const [filter, setFilter] = useState<'all' | 'public' | 'internal'>('all');
    const [hasMore, setHasMore] = useState(true);

    const [isEditingDescription, setIsEditingDescription] = useState(false);
    const [descriptionValue, setDescriptionValue] = useState(() => toEditableDescriptionHtml(initialTicket.description || ''));
    const [isDescriptionUploadConfirmOpen, setIsDescriptionUploadConfirmOpen] = useState(false);
    const { sendMentionNotifications } = useMentionNotifications();

    const [isDescExpanded, setIsDescExpanded] = useState(false);
    const [canExpand, setCanExpand] = useState(false);
    const descriptionRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (descriptionRef.current) {
            setCanExpand(descriptionRef.current.scrollHeight > 300);
        } else {
            setCanExpand(false);
        }
    }, [initialTicket.description, isEditingDescription]);

    useEffect(() => {
        setIsDescExpanded(false);
    }, [isEditingDescription, initialTicket.description]);



    const isDataLoading = loading || isLoading;

    // Sync messages if ticket prop updates
    useEffect(() => {
        const processed = processMessages(initialTicket.messages);
        setMessages(processed);
        setDescriptionValue(toEditableDescriptionHtml(initialTicket.description || ""));
    }, [initialTicket.messages, initialTicket.description]);

    useEffect(() => {
        if (initialTicket?.description) {
            setDescriptionValue(toEditableDescriptionHtml(initialTicket.description));
        }
    }, [initialTicket?.description]);

    // Counts the inline images Save would upload, using the same rule as saveDescription:
    // data:/blob: images, plus proxy images that don't already belong to this ticket.
    const countNewDescriptionImages = () => {
        const doc = new DOMParser().parseFromString(descriptionValue, 'text/html');
        return Array.from(doc.querySelectorAll('img')).filter(img => {
            const src = img.getAttribute('src') || '';
            if (src.startsWith('data:image/') || src.startsWith('blob:')) return true;
            if (src.startsWith('/api/jira/attachments/')) {
                const attId = src.match(/\/attachments\/([^/?#]+)/)?.[1];
                return !(attId && initialTicket.attachments?.some((a: any) => String(a.id) === String(attId)));
            }
            return false;
        }).length;
    };

    const handleUpdateDescription = async () => {
        if (isRichContentEmpty(descriptionValue)) {
            showToast("Description should not be empty", "error");
            return;
        }

        // Only agents can edit the description (see the Edit button), and it is visible to
        // external parties, so new inline images need confirming before they're uploaded.
        if (countNewDescriptionImages() > 0) {
            setIsDescriptionUploadConfirmOpen(true);
            return;
        }

        await saveDescription();
    };

    const getDescriptionUploadContext = () => ({
        source: 'description_edit',
        ticket_key: initialTicket.id,
        file_count: countNewDescriptionImages(),
        has_inline_images: true,
    });

    const handleConfirmDescriptionUpload = async () => {
        setIsDescriptionUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CONFIRMED, getDescriptionUploadContext());
        await saveDescription();
    };

    const handleCancelDescriptionUpload = () => {
        setIsDescriptionUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CANCELLED, getDescriptionUploadContext());
    };

    const saveDescription = async () => {
        setIsLoading(true);
        try {
            // 1. Extract inline images from HTML
            const parser = new DOMParser();
            const doc = parser.parseFromString(descriptionValue, 'text/html');
            const inlineImages = Array.from(doc.querySelectorAll('img'));

            const newInlineFiles: File[] = [];
            const existingAttachmentNames = [
                ...(initialTicket.attachments || []),
                ...messages.flatMap(m => m.attachments || [])
            ].map((a: any) => (a.name || a.filename || '').toLowerCase()).filter(Boolean);
            const usedInlineNames = new Set<string>(existingAttachmentNames);

            for (let i = 0; i < inlineImages.length; i++) {
                const img = inlineImages[i];
                const src = img.getAttribute('src');
                if (src && (src.startsWith('data:image/') || src.startsWith('blob:') || src.startsWith('/api/jira/attachments/'))) {
                    // Check if this is an existing attachment on the current ticket
                    if (src.startsWith('/api/jira/attachments/')) {
                        const idMatch = src.match(/\/attachments\/([^/?#]+)/);
                        const attId = idMatch ? idMatch[1] : null;
                        const isAlreadyAttached = attId && initialTicket.attachments?.some((a: any) => String(a.id) === String(attId));
                        if (isAlreadyAttached) {
                            // Already exists on this ticket — skip re-uploading
                            continue;
                        }
                    }

                    try {
                        let mime = 'image/png';
                        let file: File;
                        let filename = `inline-${Date.now()}-${i}`;

                        const altName = img.getAttribute('alt') || '';
                        const genericNames = ['image.png', 'image.jpg', 'image.jpeg', 'image.gif', 'image.webp', 'image.svg'];
                        const isGeneric = !altName || genericNames.includes(altName.toLowerCase());

                        const getUniqueName = (desiredName: string, defaultName: string) => {
                            if (desiredName && desiredName.includes('.') && !desiredName.startsWith('/') && !isGeneric) {
                                let candidate = desiredName;
                                let count = 1;
                                while (usedInlineNames.has(candidate.toLowerCase())) {
                                    const lastDot = desiredName.lastIndexOf('.');
                                    const name = lastDot !== -1 ? desiredName.slice(0, lastDot) : desiredName;
                                    const ext = lastDot !== -1 ? desiredName.slice(lastDot) : '';
                                    candidate = `${name}-${count}${ext}`;
                                    count++;
                                }
                                usedInlineNames.add(candidate.toLowerCase());
                                return candidate;
                            }
                            usedInlineNames.add(defaultName.toLowerCase());
                            return defaultName;
                        };

                        if (src.startsWith('data:image/')) {
                            const [header] = src.split(',');
                            mime = header.match(/:(.*?);/)?.[1] || 'image/png';
                            const extension = mime.split('/')[1] || 'png';

                            filename = getUniqueName(altName, `${filename}.${extension}`);
                            const res = await fetch(src);
                            const ab = await res.arrayBuffer();
                            file = new File([ab], filename, { type: mime });
                        } else {
                            // blob: URL or /api/jira/attachments/... proxy URL
                            // For proxy URLs we must re-fetch with credentials so the image is
                            // re-uploaded as a fresh attachment to avoid cross-ticket media errors
                            const fetchOpts: RequestInit = src.startsWith('/api/jira/attachments/')
                                ? { credentials: 'include' }
                                : {};
                            const res = await fetch(src, fetchOpts);
                            const blob = await res.blob();
                            mime = blob.type || 'image/png';
                            const extension = mime.split('/')[1] || 'png';

                            filename = getUniqueName(altName, altName?.startsWith('inline-') ? altName : `inline-${Date.now()}-${i}.${extension}`);
                            file = new File([blob], filename, { type: mime });
                        }

                        try {
                            if (isHeicFile(file)) {
                                file = await convertHeicToJpeg(file);
                            }
                        } catch (err) {
                            /* istanbul ignore next -- fallback if HEIC throws */
                            console.error('[TicketDiscussion] Inline HEIC conversion failed, using original file fallback:', err);
                        }

                        newInlineFiles.push(file);

                        // Reference by filename for Jira - we'll use this in our ADF conversion below
                        img.setAttribute('src', file.name);
                        img.setAttribute('alt', file.name);
                    } catch (e) {
                        console.error("Failed to process inline image", e);
                    }
                }
            }

            // 2. Upload any new files and get their IDs
            let attachmentMap: Record<string, string> = {};
            let uploadedAttachments: any[] = [];

            if (newInlineFiles.length > 0) {
                // Validate file sizes (limit: 1GB)
                const MAX_FILE_SIZE = 1 * 100 * 1024 * 1024; // 1GB
                const oversizedFiles = newInlineFiles.filter(file => file.size > MAX_FILE_SIZE);
                if (oversizedFiles.length > 0) {
                    showToast(`File size should be less than 100MB. Oversized inline images: ${oversizedFiles.map(f => f.name).join(", ")}`, "error");
                    return;
                }

                console.log("[TicketDiscussion] Uploading inline images:", newInlineFiles.map(f => f.name));
                const existingNames = initialTicket.attachments?.map((a: any) => a.filename || a.name || a.fileName).filter(Boolean) as string[];
                const uploadResult = await uploadAttachments(initialTicket.id, newInlineFiles, existingNames, "Uploading description attachments", true);
                console.log("[TicketDiscussion] Upload result:", uploadResult);


                // Extract attachments from the parallel upload results format
                if (uploadResult && uploadResult.results) {
                    uploadedAttachments = uploadResult.results
                        .filter((r: any) => r.success && r.data)
                        .flatMap((r: any) => {
                            const d = r.data;
                            // Jira typically returns an array, or an object with an attachments array
                            if (Array.isArray(d)) return d;
                            if (d?.attachments) return d.attachments;
                            if (d?.data) return Array.isArray(d.data) ? d.data : [d.data];
                            return [d]; // Fallback to the object itself
                        });
                } else {
                    // Fallback for other response formats
                    uploadedAttachments = Array.isArray(uploadResult)
                        ? uploadResult
                        : (uploadResult?.attachments || uploadResult?.data || uploadResult?.files || uploadResult?.items || []);
                }

                // If it's STILL empty but the call was successful, try one last broad search
                if (uploadedAttachments.length === 0 && uploadResult) {
                    const anyArray = Object.values(uploadResult).find(v => Array.isArray(v));
                    if (anyArray) uploadedAttachments = anyArray as any[];
                }

                console.log("[TicketDiscussion] Extracted uploadedAttachments:", uploadedAttachments);

                // Liberal matching to handle Jira renaming files on upload
                newInlineFiles.forEach(file => {
                    const match = uploadedAttachments.find((att: any) => {
                        const aFull = String(att.filename || att.name || att.fileName || '').toLowerCase();
                        const fFull = file.name.toLowerCase();

                        // Strip extensions for base comparison
                        const aBase = aFull.split('.')[0];
                        const fBase = fFull.split('.')[0];

                        return aFull === fFull || aBase.includes(fBase) || fBase.includes(aBase) ||
                            (att.id && fFull.includes(String(att.id)));
                    });

                    const bestId = match ? (match.mediaId || match.media_id || match.id) : null;
                    if (bestId) {
                        attachmentMap[file.name] = bestId;
                    }
                });
                console.log("[TicketDiscussion] Resolved attachment map:", attachmentMap);
            }

            // 3. Convert HTML → ADF using the shared utility
            const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, attachmentMap, initialTicket.attachments || []);

            /* istanbul ignore next -- defensive fallback */
            if (blocks.length === 0) {
                blocks.push({ type: "paragraph", content: [{ type: "text", text: doc.body.textContent || '' }] });
            }

            const response = await updateTicket(initialTicket.id, {
                fields: {
                    description: {
                        type: "doc",
                        version: 1,
                        content: blocks
                    }
                },
                watchers: { add: [], remove: [] },
                participants: { add: [], remove: [] }
            });

            if (response) {
                setIsEditingDescription(false);
                showToast('Description updated successfully', 'success');
                // Refresh to get the real URLs for the new images from Jira
                if (onRefresh) onRefresh();
            }
        } catch (err: any) {
            showToast(err.message || "We're experiencing technical difficulties. Please try again in a few minutes.", 'error');
        } finally {
            setIsLoading(false);
        }
    };
    const [lightboxImage, setLightboxImage] = useState<string | null>(null);

    // Escape listener for Lightbox
    useEffect(() => {
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setLightboxImage(null);
        };
        if (lightboxImage) window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [lightboxImage]);

    // Functional sorting and filtering
    const displayMessages = [...messages]
        .filter(msg => {
            if (filter === 'public') return !msg.isInternal;
            if (filter === 'internal') return msg.isInternal;
            return true;
        });
    // Reverse for UI if needed, sorting technically keeps order here for simulation
    const finalMessages = sortOrder === 'newest' ? [...displayMessages].reverse() : displayMessages;

    // Show only 5 comments initially if hasMore is true
    const visibleMessages = (hasMore && finalMessages.length > 5)
        ? finalMessages.slice(0, 5)
        : finalMessages;

    const handleLoadMore = async () => {
        setIsPaginating(true);
        await new Promise(resolve => setTimeout(resolve, 1000));
        setHasMore(false);
        setIsPaginating(false);
    };

    const handleNewComment = async (content: string, isInternal: boolean, attachments: any[]) => {
        setIsLoading(true);
        try {
            // Extract inline images from HTML with dimensions
            const parser = new DOMParser();
            const doc = parser.parseFromString(content, 'text/html');
            const inlineImages = Array.from(doc.querySelectorAll('img'));

            const existingAttachmentNames = [
                ...(initialTicket.attachments || []),
                ...messages.flatMap(m => m.attachments || [])
            ].map((a: any) => (a.name || a.filename || '').toLowerCase()).filter(Boolean);
            const usedInlineNames = new Set<string>(existingAttachmentNames);
            const additionalFiles: File[] = await Promise.all(inlineImages.map(async (img, index) => {
                const src = img.getAttribute('src') || '';
                const alt = img.getAttribute('alt') || '';

                if (src && (src.startsWith('data:image/') || src.startsWith('blob:') || src.startsWith('/api/jira/attachments/'))) {
                    // Check if this is an existing attachment on the current ticket
                    if (src.startsWith('/api/jira/attachments/')) {
                        const idMatch = src.match(/\/attachments\/([^/?#]+)/);
                        const attId = idMatch ? idMatch[1] : null;
                        const isAlreadyAttached = attId && initialTicket.attachments?.some((a: any) => String(a.id) === String(attId));
                        if (isAlreadyAttached) {
                            // Already exists on this ticket — skip re-uploading
                            return null;
                        }
                    }

                    try {
                        let mime = 'image/png';
                        let filename = `inline-${Date.now()}-${index}`;
                        let file: File;

                        const altName = img.getAttribute('alt') || '';
                        const genericNames = ['image.png', 'image.jpg', 'image.jpeg', 'image.gif', 'image.webp', 'image.svg'];
                        const isGeneric = !altName || genericNames.includes(altName.toLowerCase());

                        const getUniqueName = (desiredName: string, defaultName: string) => {
                            if (desiredName && desiredName.includes('.') && !desiredName.startsWith('/') && !isGeneric) {
                                let candidate = desiredName;
                                let count = 1;
                                while (usedInlineNames.has(candidate.toLowerCase())) {
                                    const lastDot = desiredName.lastIndexOf('.');
                                    const name = lastDot !== -1 ? desiredName.slice(0, lastDot) : desiredName;
                                    const ext = lastDot !== -1 ? desiredName.slice(lastDot) : '';
                                    candidate = `${name}-${count}${ext}`;
                                    count++;
                                }
                                usedInlineNames.add(candidate.toLowerCase());
                                return candidate;
                            }
                            usedInlineNames.add(defaultName.toLowerCase());
                            return defaultName;
                        };

                        if (src.startsWith('data:image/')) {
                            const [header] = src.split(',');
                            mime = header.match(/:(.*?);/)?.[1] || 'image/png';
                            const extension = mime.split('/')[1] || 'png';

                            // Get dimensions for filename metadata
                            const dimensions = await new Promise<{ w: number, h: number }>((resolve) => {
                                const i = new Image();
                                i.onload = () => resolve({ w: i.width, h: i.height });
                                i.onerror = () => resolve({ w: 0, h: 0 });
                                i.src = src;
                            });

                            filename = getUniqueName(altName, `inline-w${dimensions.w}-h${dimensions.h}-${Date.now()}-${index}.${extension}`);
                            const res = await fetch(src);
                            const ab = await res.arrayBuffer();
                            file = new File([ab], filename, { type: mime });
                        } else {
                            // blob: URL or /api/jira/attachments/... proxy URL
                            // For proxy URLs we must re-fetch with credentials so the image is
                            // re-uploaded as a fresh attachment — referencing existing attachment
                            // UUIDs across comments causes Jira ATTACHMENT_VALIDATION_ERROR.
                            const fetchOpts: RequestInit = src.startsWith('/api/jira/attachments/')
                                ? { credentials: 'include' }
                                : {};
                            const res = await fetch(src, fetchOpts);
                            const blob = await res.blob();
                            mime = blob.type || 'image/png';
                            const extension = mime.split('/')[1] || 'png';

                            filename = getUniqueName(altName, altName?.startsWith('inline-') ? altName : `inline-${Date.now()}-${index}.${extension}`);

                            file = new File([blob], filename, { type: mime });
                        }

                        try {
                            if (isHeicFile(file)) {
                                file = await convertHeicToJpeg(file);
                            }
                        } catch (err) {
                            /* istanbul ignore next -- fallback if HEIC throws */
                            console.warn('[TicketDiscussion] Inline HEIC conversion failed, using original file fallback:', err);
                            /* istanbul ignore next */
                            showToast(`Uploading original file for ${file.name}.`, 'warning');
                        }

                        // Update the img attributes in the parsed doc so they are sent as filename placeholders
                        img.setAttribute('src', file.name);
                        img.setAttribute('alt', file.name);

                        return file;
                    } catch (e) {
                        console.error("Failed to convert inline image to file", e);
                    }
                }
                return null;
            })).then(files => files.filter((f): f is File => f !== null));

            const standardFiles = (attachments || []).filter(a => a.file && !a.isInline).map(a => a.file as File);
            const filesToUpload = [...standardFiles, ...additionalFiles];

            const updatedContent = doc.body.innerHTML;

            const existingNames = initialTicket.attachments?.map((a: any) => a.filename || a.name || a.fileName).filter(Boolean) as string[];
            const standardNames = standardFiles.map(f => f.name);
            const response = await addComment(initialTicket.id, updatedContent, filesToUpload, !isInternal, existingNames, standardNames);

            if (response && response.success !== false) {
                // Optimistically style raw HTML from tiptap to match adfToHtml styling
                const styledContent = updatedContent
                    .replace(/<ul>/g, '<ul class="list-disc pl-5 mb-2">')
                    .replace(/<ol>/g, '<ol class="list-decimal pl-5 mb-2">')
                    .replace(/<p>/g, '<p class="mb-2">');

                const newMessage: TicketMessage = {
                    id: Math.random().toString(36).substring(7),
                    author: {
                        name: user?.name || 'You',
                        email: user?.email,
                        initials: user?.name?.substring(0, 2).toUpperCase() || 'Y',
                        backgroundColor: '#134E48', // Dark teal
                        organization: ''
                    },
                    timestamp: 'Just now',
                    content: styledContent,
                    isInternal: isInternal, // Frontend visual support
                    attachments: attachments.filter(a => a.file && !a.isInline).map(a => ({
                        id: Math.random().toString(36).substring(7),
                        name: a.file?.name || a.name || 'attachment',
                        url: '',
                        createdAt: new Date().toISOString()
                    }))
                };
                setMessages(prev => {
                    const processedMessages = processMessages([...prev, newMessage]);
                    return processedMessages;
                });

                // Send notifications for mentions
                try {
                    const mentionedIds = getUniqueUserIds(content);
                    if (mentionedIds.length > 0) {
                        await sendMentionNotifications(mentionedIds, {
                            ticketId: initialTicket.id,
                            mentionedBy: user?.accountId || user?.username || 'unknown',
                            preview: content.replace(/<[^>]*>/g, '').substring(0, 500),
                        });
                    }
                } catch (err) {
                    console.warn('Failed to send mention notifications:', err);
                }

                showToast(`Message sent successfully!`, 'success');
                if (onRefresh) onRefresh();
            } else {
                if (response?.message === 'Upload aborted') {
                    return;
                }
                throw new Error(response?.message || 'Unknown error');
            }
        } catch (err: any) {
            if (err.message === 'Upload aborted') {
                return;
            }
            showToast(err.message || "We're experiencing technical difficulties. Please try again in a few minutes.", 'error');
            throw err;
        } finally {
            setIsLoading(false);
        }
    };

    const handleEditMessage = async (messageId: string, newContent: string, editedAttachments?: Attachment[]): Promise<void> => {
        const originalMessage = messages.find(msg => msg.id === messageId);
        const originalMessageAttachmentIds = new Set((originalMessage?.attachments || []).map(a => a.id));
        const keptAttachmentIdsInEditor = new Set((editedAttachments || []).map(a => a.id).filter(Boolean));
        const removedAttachmentIds = Array.from(originalMessageAttachmentIds).filter(id => !keptAttachmentIdsInEditor.has(id));

        const parser = new DOMParser();
        const doc = parser.parseFromString(newContent, 'text/html');
        const inlineImages = Array.from(doc.querySelectorAll('img'));

        const newFilesToUpload: File[] = [];
        // Collect IDs of existing JIRA attachments (both standard files and inline images) to preserve them
        const keptAttachmentIds: string[] = [];

        const targetMessage = messages.find(m => m.id === messageId);
        const keptS3Attachments: { name: string; url: string; id?: string; createdAt?: string }[] = [];

        // 1. Process standard & S3 attachments from editedAttachments (if provided by the edit UI)
        if (editedAttachments) {
            for (const att of editedAttachments) {
                if (att.isInline) {
                    continue; // Inline images are processed directly from the HTML doc below
                }
                if (att.file) {
                    // New standard file attached during edit
                    newFilesToUpload.push(att.file);
                } else {
                    const targetAtt = (targetMessage?.attachments || []).find(ta => String(ta.id) === String(att.id) || ta.name === att.name);
                    const isS3 = (att.id && String(att.id).startsWith('s3-')) ||
                        (targetAtt?.id && String(targetAtt.id).startsWith('s3-')) ||
                        (att as any).url?.includes('/s3/') ||
                        (att as any).url?.includes('s3.') ||
                        targetAtt?.url?.includes('/s3/') ||
                        targetAtt?.url?.includes('s3.');

                    if (isS3) {
                        const s3Url = (att as any).s3Url || (att as any).url || (targetAtt as any)?.s3Url || targetAtt?.url;
                        if (s3Url) {
                            keptS3Attachments.push({
                                id: att.id || targetAtt?.id,
                                name: att.name || targetAtt?.name || 'attachment',
                                url: s3Url,
                                createdAt: (att as any).createdAt || targetAtt?.createdAt
                            });
                        }
                    } else if (att.id) {
                        // Existing Jira standard attachment kept by user (not deleted)
                        if (!keptAttachmentIds.includes(String(att.id))) {
                            keptAttachmentIds.push(String(att.id));
                        }
                    }
                }
            }
            /* istanbul ignore else -- defensive fallback when editedAttachments is not provided */
        } else {
            /* istanbul ignore next -- defensive fallback when editedAttachments is not provided */
            if (targetMessage?.attachments) {
                for (const att of targetMessage.attachments) {
                    const isS3 = String(att.id || '').startsWith('s3-') || att.url?.includes('/s3/') || att.url?.includes('s3.');
                    if (isS3) {
                        const s3Url = (att as any).s3Url || att.url;
                        if (s3Url) {
                            keptS3Attachments.push({
                                id: att.id,
                                name: att.name,
                                url: s3Url,
                                createdAt: (att as any).createdAt
                            });
                        }
                    } else {
                        const attId = String(att.id || '');
                        if (attId && !keptAttachmentIds.includes(attId)) {
                            keptAttachmentIds.push(attId);
                        }
                    }
                }
            }
        }

        // 2. Process inline image attachments found in the edited HTML
        const existingAttachmentNames = [
            ...(initialTicket.attachments || []),
            ...messages.flatMap(m => m.attachments || [])
        ].map((a: any) => (a.name || a.filename || '').toLowerCase()).filter(Boolean);
        const usedInlineNames = new Set<string>(existingAttachmentNames);
        for (let i = 0; i < inlineImages.length; i++) {
            const img = inlineImages[i];
            const src = img.getAttribute('src');
            if (src && src.startsWith('/api/jira/attachments/')) {
                // Existing JIRA inline image — already present in HTML, do not re-upload or add to standard attachments
                continue;
            }
            if (src && (src.startsWith('data:image/') || src.startsWith('blob:'))) {
                try {
                    let mime = 'image/png';
                    let file: File;
                    let filename = `inline-${Date.now()}-${i}`;

                    const altName = img.getAttribute('alt') || '';
                    const genericNames = ['image.png', 'image.jpg', 'image.jpeg', 'image.gif', 'image.webp', 'image.svg'];
                    const isGeneric = !altName || genericNames.includes(altName.toLowerCase());

                    const getUniqueName = (desiredName: string, defaultName: string) => {
                        if (desiredName && desiredName.includes('.') && !desiredName.startsWith('/') && !isGeneric) {
                            let candidate = desiredName;
                            let count = 1;
                            while (usedInlineNames.has(candidate.toLowerCase())) {
                                const lastDot = desiredName.lastIndexOf('.');
                                const name = lastDot !== -1 ? desiredName.slice(0, lastDot) : desiredName;
                                const ext = lastDot !== -1 ? desiredName.slice(lastDot) : '';
                                candidate = `${name}-${count}${ext}`;
                                count++;
                            }
                            usedInlineNames.add(candidate.toLowerCase());
                            return candidate;
                        }
                        usedInlineNames.add(defaultName.toLowerCase());
                        return defaultName;
                    };

                    if (src.startsWith('data:image/')) {
                        const [header] = src.split(',');
                        mime = header.match(/:(.*?);/)?.[1] || 'image/png';
                        const extension = mime.split('/')[1] || 'png';

                        filename = getUniqueName(altName, `${filename}.${extension}`);
                        const res = await fetch(src);
                        const ab = await res.arrayBuffer();
                        file = new File([ab], filename, { type: mime });
                    } else {
                        const res = await fetch(src);
                        const blob = await res.blob();
                        mime = blob.type || 'image/png';
                        const extension = mime.split('/')[1] || 'png';

                        filename = getUniqueName(altName, altName?.startsWith('inline-') ? altName : `inline-${Date.now()}-${i}.${extension}`);
                        file = new File([blob], filename, { type: mime });
                    }

                    // Convert HEIC/HEIF to JPEG so the filename sent to Jira matches the
                    // file actually uploaded (prevents INVALID_INPUT: Unresolved media id)
                    try {
                        if (isHeicFile(file)) {
                            file = await convertHeicToJpeg(file);
                        }
                    } catch (err) {
                        /* istanbul ignore next -- fallback if HEIC throws */
                        console.error('[TicketDiscussion] Inline HEIC conversion failed on edit, using original file fallback:', err);
                    }

                    newFilesToUpload.push(file);
                    // Reference by filename so the backend can match uploaded files to placeholders
                    img.setAttribute('src', file.name);
                    img.setAttribute('alt', file.name);
                } catch (e) {
                    console.error("Failed to process inline image on comment edit", e);
                }
            }
        }

        const uniqueFilesToUpload = [...newFilesToUpload];

        // 3. Collect all original Jira attachment IDs (standard + inline) from this comment before edit
        const originalAttachmentIds = new Set<string>();
        (targetMessage?.attachments || []).forEach((att: any) => {
            const attId = String(att.id || '');
            if (attId && !attId.startsWith('s3-')) {
                originalAttachmentIds.add(attId);
            }
        });
        if (targetMessage?.content) {
            const origDoc = parser.parseFromString(targetMessage.content, 'text/html');
            origDoc.querySelectorAll('img').forEach(img => {
                const src = img.getAttribute('src') || '';
                const match = src.match(/\/attachments\/([^/?#]+)/);
                if (match && match[1] && !match[1].startsWith('s3-')) {
                    originalAttachmentIds.add(match[1]);
                }
            });
        }

        // 4. Collect all kept Jira attachment IDs (standard + inline) still present after edit
        const allKeptIds = new Set<string>(keptAttachmentIds);
        inlineImages.forEach(img => {
            const src = img.getAttribute('src') || '';
            const match = src.match(/\/attachments\/([^/?#]+)/);
            if (match && match[1] && !match[1].startsWith('s3-')) {
                allKeptIds.add(match[1]);
            }
        });

        // 5. Determine which attachment IDs were explicitly deleted from this comment
        const deletedAttachmentIds = Array.from(originalAttachmentIds).filter(id => !allKeptIds.has(id));

        let updatedContent = doc.body.innerHTML;
        for (const s3Att of keptS3Attachments) {
            updatedContent += `\n[[S3_ATTACHMENT|${s3Att.name}|${s3Att.url}]]`;
        }
        const existingNames = initialTicket.attachments?.map((a: any) => a.filename || a.name || a.fileName).filter(Boolean) as string[];
        const standardNames = (editedAttachments || []).filter(a => a.file && !a.isInline).map(a => a.file!.name);

        const response = await updateComment(initialTicket.id, messageId, updatedContent, uniqueFilesToUpload, existingNames, keptAttachmentIds, standardNames, deletedAttachmentIds);
        if (response.success) {
            setMessages(prev =>
                prev.map(msg =>
                    msg.id === messageId
                        ? {
                            ...msg,
                            content: newContent,
                            attachments: (editedAttachments || []).filter(a => !a.isInline).map(a => {
                                const existingAtt = (targetMessage?.attachments || []).find(ea => String(ea.id) === String(a.id) || ea.name === a.name);
                                return {
                                    id: String(a.id || existingAtt?.id || `att-${Date.now()}`),
                                    name: a.file?.name || a.name || existingAtt?.name || 'attachment',
                                    url: a.file ? '' : ((a as any).url || existingAtt?.url || (a.id ? `/api/jira/attachments/${a.id}${initialTicket.id ? `?ticketKey=${encodeURIComponent(initialTicket.id)}` : ''}` : '')),
                                    s3Url: (a as any).s3Url || (existingAtt as any)?.s3Url,
                                    createdAt: (a as any).createdAt || existingAtt?.createdAt || msg.timestamp
                                };
                            }),
                            edited: true
                        }
                        : msg
                )
            );
            showToast('Comment updated successfully', 'success');
            if (removedAttachmentIds.length > 0 && onAttachmentsRemoved) {
                onAttachmentsRemoved(removedAttachmentIds);
            }

            // Send notifications for mentions on comment edit
            try {
                const mentionedIds = getUniqueUserIds(newContent);
                if (mentionedIds.length > 0) {
                    await sendMentionNotifications(mentionedIds, {
                        ticketId: initialTicket.id,
                        commentId: messageId,
                        mentionedBy: user?.accountId || user?.username || 'unknown',
                        preview: newContent.replace(/<[^>]*>/g, '').substring(0, 500),
                    });
                }
            } catch (err) {
                console.warn('Failed to send mention notifications on comment edit:', err);
            }

            // Refresh parent ticket data so the edit survives an unmount/remount
            // (e.g. switching to the Attachments tab and back), which otherwise
            // resets messages from the parent's stale ticket prop.
            if (onRefresh) onRefresh();
        } else {
            showToast(response.message || "We're experiencing technical difficulties. Please try again in a few minutes.", 'error');
            throw new Error(response.message || 'Failed to update comment');
        }
    };

    return (
        <Flex direction={"column"} gap='md'>
            {initialTicket.description && (
                <Card className="relative overflow-hidden">
                    <CardHeader withBorder>
                        <CardTitle className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                                <ClipboardList className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            </div>
                            <span>Description</span>
                        </CardTitle>
                        {!isEditingDescription ? (
                            isFullAccessAgentAccount(user?.accountType) && (
                                <Button
                                    onClick={() => setIsEditingDescription(true)}
                                    variant="default"
                                    size="sm"
                                    icon={PenLine}
                                    title="Edit Request"
                                >
                                    Edit
                                </Button>
                            )
                        ) : (
                            <Flex gap="xs">
                                <Button
                                    onClick={() => {
                                        setIsEditingDescription(false);
                                        setDescriptionValue(toEditableDescriptionHtml(initialTicket.description || ""));
                                    }}
                                    variant="ghost"
                                    icon={X}
                                    size="xs"
                                >
                                    Cancel
                                </Button>
                                <Button
                                    onClick={handleUpdateDescription}
                                    variant="primary"
                                    icon={Save}
                                    size="sm"
                                    isLoading={isLoading}
                                >
                                    Save
                                </Button>
                            </Flex>
                        )}
                    </CardHeader>
                    <CardContent>
                        {/* DescriptionSection */}
                        <>
                            <div key={initialTicket.description.length}>
                                {!isEditingDescription ? (
                                    <div className="w-full">
                                        <div className="relative">
                                            <div
                                                ref={descriptionRef}
                                                className={`text-sm font-medium leading-relaxed prose prose-sm max-w-none prose-blue w-full text-neutral-600 dark:text-neutral-500 whitespace-pre-wrap transition-[max-height] duration-300 ease-in-out break-words ${canExpand && !isDescExpanded ? 'max-h-[300px] overflow-y-auto pb-12 custom-scrollbar' : 'overflow-hidden'}`}
                                                style={{
                                                    maxHeight: isDescExpanded
                                                        ? `${descriptionRef.current?.scrollHeight || 300}px`
                                                        : '300px'
                                                }}
                                                dangerouslySetInnerHTML={{ __html: highlightDescriptionAnswers(initialTicket.description) }}
                                            />
                                            {canExpand && !isDescExpanded && (
                                                <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-card to-transparent pointer-events-none" />
                                            )}
                                        </div>
                                        {canExpand && (
                                            <div className="flex justify-end mt-1">
                                                <Button
                                                    variant='default'
                                                    size='sm'
                                                    onClick={() => setIsDescExpanded(prev => !prev)}
                                                >
                                                    {isDescExpanded ? 'Read Less' : 'Read Full'}
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <Space direction="vertical" size="sm" fullWidth>
                                        <RichTextEditor
                                            value={descriptionValue}
                                            onChange={setDescriptionValue}
                                            hideAttachments
                                            disableMentions={true}
                                        />
                                        <ConfirmModal
                                            isOpen={isDescriptionUploadConfirmOpen}
                                            onClose={handleCancelDescriptionUpload}
                                            onConfirm={handleConfirmDescriptionUpload}
                                            message={EXTERNAL_ATTACHMENT_CONFIRM.message}
                                            confirmText={EXTERNAL_ATTACHMENT_CONFIRM.confirmText}
                                            cancelText={EXTERNAL_ATTACHMENT_CONFIRM.cancelText}
                                            initialFocus="confirm"
                                            type="warning"
                                        />
                                    </Space>
                                )}
                            </div>
                        </>
                    </CardContent>
                </Card>
            )}
            {/* Reply Box */}
            <Card className="relative overflow-hidden">
                <CardHeader withBorder>
                    <CardTitle className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                            <MessageSquare className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                        </div>
                        <span>Comments</span>
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    {user?.isImpersonating ? (
                        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-medium flex items-center gap-2">
                            <span>Viewing as customer: adding comments is disabled in Customer View mode.</span>
                        </div>
                    ) : !isReadOnly ? (
                        <CommentInput
                            ticketId={initialTicket.id}
                            accountType={user?.accountType}
                            onSubmit={handleNewComment}
                            disableMentions={isCustomer}
                        />
                    ) : null}
                </CardContent>
                <CardFooter>

                    <Space direction="vertical" size="lg" fullWidth>
                        {finalMessages.length > 0 && (
                            <Flex gap="sm" align="center" justify="end">
                                {!isCustomer && (
                                    <Select
                                        variant="compact"
                                        additionalClassName='w-[220px]'
                                        value={filter}
                                        searchable={false}
                                        clearable={false}
                                        onValueChange={(val) => setFilter(val as any)}
                                        options={[
                                            { value: "all", label: "External & Internal" },
                                            { value: "public", label: "External Only" },
                                            { value: "internal", label: "Internal Only" },
                                        ]}
                                    />
                                )}
                                <Select
                                    variant="compact"
                                    additionalClassName='w-[170px]'
                                    value={sortOrder}
                                    searchable={false}
                                    clearable={false}
                                    onValueChange={(val) => setSortOrder(val as any)}
                                    options={[
                                        { value: "newest", label: "Newest first" },
                                        { value: "oldest", label: "Oldest first" },
                                    ]}
                                />
                            </Flex>
                        )}
                        {/* Messages */}
                        <Flex direction="column" gap="md" scrollable fullWidth>
                            {finalMessages.length === 0 ? (
                                <Empty message="No comments exist yet." />

                            ) : (
                                visibleMessages.map((msg) => (
                                    <MessageCard key={msg.id} message={msg} ticketId={initialTicket.id} onImageClick={setLightboxImage} onEdit={handleEditMessage} readOnly={isReadOnly} ticketClosed={isTicketClosed} />
                                ))
                            )}

                            {isPaginating && (
                                <Flex align="center" justify="center">
                                    <Spin size="md" />
                                </Flex>
                            )}

                            {hasMore && finalMessages.length > 5 && !isPaginating && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleLoadMore}
                                >
                                    Load more comments
                                </Button>
                            )}
                        </Flex>

                    </Space>
                </CardFooter>

                {/* Lightbox Modal */}
                {lightboxImage && (
                    <div
                        className="fixed inset-0 z-[9999] bg-black/80 flex items-center justify-center p-4 backdrop-blur-sm"
                        onClick={(e) => {
                            // Close when clicking the background
                            if (e.target === e.currentTarget) setLightboxImage(null);
                        }}
                    >
                        <button
                            onClick={() => setLightboxImage(null)}
                            className="absolute top-4 right-4 text-white hover:text-neutral-300 bg-neutral-800/50 hover:bg-neutral-700 w-10 h-10 rounded-full flex items-center justify-center transition-colors"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                        </button>
                        <img
                            src={lightboxImage}
                            alt="Zoomed inline image"
                            className="max-w-[95vw] max-h-[95vh] object-contain rounded-md shadow-2xl"
                        />
                    </div>
                )}
            </Card>
        </Flex>
    );
};

const processMessages = (msgs: TicketMessage[]): TicketMessage[] => {
    return msgs.map(msg => {
        // Look for the S3 attachment marker in the content
        // Pattern: [[S3_ATTACHMENT|filename|url]]
        const s3Regex = /\[\[S3_ATTACHMENT\|(.*?)\|(.*?)\]\]/g;
        let newContent = msg.content;
        const newAttachments = [...(msg.attachments || [])];

        let match;
        let found = false;

        // We use a copy of the content for searching to avoid regex index issues
        const searchContent = msg.content;

        while ((match = s3Regex.exec(searchContent)) !== null) {
            found = true;
            const [fullMatch, fileName, url] = match;

            // Remove the marker from the visible content
            newContent = newContent.replace(fullMatch, '');

            const downloadUrl = normalizeS3DownloadUrl(url);

            // Check if already added to prevent duplicates on refresh
            const s3Key = getS3Key(url);
            if (!newAttachments.some(a => getS3Key(a.url || '') === s3Key)) {
                newAttachments.push({
                    id: `s3-${Date.now()}-${Math.random()}`,
                    name: fileName,
                    url: downloadUrl,
                    createdAt: msg.timestamp
                });
            }
        }

        if (!found) return msg;

        return {
            ...msg,
            content: newContent.trim() === '' ? '' : newContent.trim(),
            attachments: newAttachments
        };
    });
};

const MessageCard: React.FC<{ message: TicketMessage, ticketId?: string, onImageClick?: (src: string) => void, onEdit?: (messageId: string, newContent: string, attachments?: Attachment[]) => Promise<void>, readOnly?: boolean, ticketClosed?: boolean }> = ({ message, ticketId, onImageClick, onEdit, readOnly = false, ticketClosed = false }) => {
    const { showToast } = useToast();
    const { user } = useUserSession();
    const isInternal = message.isInternal;
    const [isAgreementModalOpen, setIsAgreementModalOpen] = useState(false);
    const [isNdaModalOpen, setIsNdaModalOpen] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editContent, setEditContent] = useState(message.content);
    const [editAttachments, setEditAttachments] = useState<Attachment[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [agreementModalVersion, setAgreementModalVersion] = useState<string | undefined>(undefined);
    const [ndaModalVersion, setNdaModalVersion] = useState<string | undefined>(undefined);

    const myIdentifiers = new Set([
        user?.name, user?.email, user?.username, user?.username?.split('@')[0],
        'me', 'me (mips)', 'you',
    ].filter(Boolean).map(s => s!.toLowerCase()));

    // Comments with a real per-comment email (new comments, plus native Jira ones) are matched on email alone,
    // since two commenters can share a display name. Legacy comments (no email) fall back to name matching.
    const isMe = message.author.email
        ? myIdentifiers.has(message.author.email.toLowerCase())
        : myIdentifiers.has(message.author.name?.toLowerCase());

    // Design tokens based on screenshot
    const borderColor = isInternal
        ? 'border-dashed border-neutral-300 bg-neutral-10'
        : isMe
            ? 'border-status-info/20 bg-status-info/5'
            : 'border-status-success/20 bg-status-success/5';

    const renderAgreementComment = (content: string) => {
        const cleanText = htmlToPlainText(content);
        const matchWithVersion = cleanText.match(/^([^\s]+)\s+accepted the Software Evaluation Agreement on\s+(.+?)\s*\(Agreement Version:\s*(.+?)\)$/);
        const matchWithoutVersion = cleanText.match(/^([^\s]+)\s+accepted the Software Evaluation Agreement on\s+(.+)$/);

        if (matchWithVersion) {
            const email = matchWithVersion[1];
            const dateTime = matchWithVersion[2];
            const ver = matchWithVersion[3];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setAgreementModalVersion(ver);
                            setIsAgreementModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Software Evaluation Agreement
                    </button>{" "}
                    on {dateTime} (Agreement Version: {ver})
                </span>
            );
        } else if (matchWithoutVersion) {
            const email = matchWithoutVersion[1];
            const dateTime = matchWithoutVersion[2];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setAgreementModalVersion("May 29, 2026");
                            setIsAgreementModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Software Evaluation Agreement
                    </button>{" "}
                    on {dateTime}
                </span>
            );
        }

        const ndaMatchWithVersion = cleanText.match(/^([^\s]+)\s+accepted the (?:Training\s+)?Non-Disclosure Agreement on\s+(.+?)\s*\(Agreement Version:\s*(.+?)\)$/i);
        const ndaMatchWithoutVersion = cleanText.match(/^([^\s]+)\s+accepted the (?:Training\s+)?Non-Disclosure Agreement on\s+(.+)$/i);

        if (ndaMatchWithVersion) {
            const email = ndaMatchWithVersion[1];
            const dateTime = ndaMatchWithVersion[2];
            const ver = ndaMatchWithVersion[3];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setNdaModalVersion(ver);
                            setIsNdaModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Non-Disclosure Agreement
                    </button>{" "}
                    on {dateTime} (Agreement Version: {ver})
                </span>
            );
        } else if (ndaMatchWithoutVersion) {
            const email = ndaMatchWithoutVersion[1];
            const dateTime = ndaMatchWithoutVersion[2];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setNdaModalVersion(undefined);
                            setIsNdaModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Non-Disclosure Agreement
                    </button>{" "}
                    on {dateTime}
                </span>
            );
        }

        return <div dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(content) }} />;
    };

    const authorDisplayName = message.author.email
        ? `${message.author.name} (${message.author.email})`
        : message.author.name;

    return (
        <div className={`p-5 rounded-2xl ${isMe ? 'rounded-bl-none' : 'rounded-br-none'} border ${borderColor} ${isMe ? 'min-w-[45%]' : 'min-w-[45%]'}`}>
            {/* Below sm the header stacks one item per line: there is not enough width for
                the name, email and the meta group side by side. From sm up it is the usual
                single row with the meta group pushed right. (Flex applies `gap` as an inline
                style, so it cannot be varied per breakpoint — one value serves both.) */}
            <Flex
                direction="column"
                align="start"
                justify="start"
                gap="sm"
                className="mb-4 sm:flex-row sm:items-center sm:justify-between"
            >
                <Flex gap="sm" align="center" className="max-w-full">
                    <Avatar
                        name={message.author.name}
                        initials={message.author.initials}
                        size="sm"
                        backgroundColor={message.author.backgroundColor}
                        title={authorDisplayName}
                        className="shrink-0"
                    />
                    <Space direction="vertical" size="none">
                        <Flex gap="sm" align="center" wrap="wrap">
                            <Text size="sm" weight="bold" color="neutral-900">
                                {message.author.name}
                                {/* Wide screens keep the old single-line "Name (email)"; below 1400px
                                    the email drops to its own line so the timestamp and Edit button
                                    keep their room. */}
                                {message.author.email && (
                                    <span className="hidden min-[1400px]:inline">
                                        {" "}({message.author.email})
                                    </span>
                                )}
                            </Text>
                            {message.author.organization && (
                                <Text size="sm" weight="medium" color="neutral-400">
                                    ({message.author.organization})
                                </Text>
                            )}
                            {isInternal && (
                                <Badge variant="info-light" size="sm" icon={Lock}>
                                    Internal Reply
                                </Badge>
                            )}
                        </Flex>
                        {message.author.email && (
                            <Text
                                size="sm"
                                weight="bold"
                                color="neutral-900"
                                className="min-[1400px]:hidden break-all"
                            >
                                ({message.author.email})
                            </Text>
                        )}
                    </Space>
                </Flex>

                {/* shrink-0: Flex sets min-w-0 on every instance, which let this group be
                    squeezed by a long name+email and clipped the Edit button. */}
                <Flex gap="sm" align="center" wrap="wrap" className="shrink-0">
                    {message.edited && (
                        <Text size="xs" color="neutral-400" italic>(edited)</Text>
                    )}
                    <Text size="xs" weight="medium" color="neutral-300" className="whitespace-nowrap">
                        {message.timestamp}
                    </Text>
                    {isMe && isInternal && !isEditing && !readOnly && !ticketClosed && (
                        <Button
                            size="xs"
                            variant="default"
                            icon={PenLine}
                            onClick={() => {
                                setEditContent(message.content);
                                setEditAttachments(
                                    (message.attachments || []).map(att => ({
                                        id: att.id,
                                        name: att.name,
                                        url: (att as any).url,
                                        s3Url: (att as any).s3Url,
                                        isInline: false
                                    }))
                                );
                                setIsEditing(true);
                            }}
                        >
                            Edit
                        </Button>
                    )}
                </Flex>
            </Flex>

            {isEditing ? (
                <Space direction="vertical" size="sm" fullWidth className="mb-4">
                    <RichTextEditor
                        value={editContent}
                        onChange={setEditContent}
                        attachments={editAttachments}
                        onAttachmentsChange={setEditAttachments}
                        disableMentions={isCustomerAccount(user?.accountType)}
                    />
                    <Flex gap="xs" justify="end">
                        <Button
                            variant="ghost"
                            size="sm"
                            icon={X}
                            disabled={isSaving}
                            onClick={() => {
                                setIsEditing(false);
                                setEditContent(message.content);
                                setEditAttachments([]);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            icon={!isSaving ? Save : undefined}
                            isLoading={isSaving}
                            disabled={isSaving}
                            onClick={async () => {
                                const hasAttachments = editAttachments.length > 0;
                                if (isRichContentEmpty(editContent, hasAttachments)) {
                                    showToast("Comment should not be empty", "error");
                                    return;
                                }

                                setIsSaving(true);
                                try {
                                    await onEdit?.(message.id, editContent, editAttachments);
                                    setIsEditing(false);
                                } catch {
                                    // keep editor open on failure
                                } finally {
                                    setIsSaving(false);
                                }
                            }}
                        >
                            Save
                        </Button>
                    </Flex>
                </Space>
            ) : (
                <div
                    className="text-sm text-neutral-700 leading-relaxed mb-4 prose max-w-none break-words"
                    onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.tagName === 'IMG' && target.hasAttribute('src') && onImageClick) {
                            onImageClick(target.getAttribute('src') as string);
                        }
                    }}
                >
                    {renderAgreementComment(message.content)}
                </div>
            )}

            {/* Attachments (only shown in read-only view, since the editor manages them in edit mode) */}
            {!isEditing && message.attachments && message.attachments.length > 0 && (
                <div className="pt-3 mt-3 border-t border-neutral-200/80">
                    <Flex gap="xs" wrap="wrap" className="max-h-[160px] overflow-y-auto custom-scrollbar pr-1">
                        {message.attachments.map((att: any, i) => (
                            <a
                                key={i}
                                href={att.url || (ticketId ? `/api/jira/attachments/${att.id}?ticketKey=${encodeURIComponent(ticketId)}` : `/api/jira/attachments/${att.id}`)}
                                target={att.url?.includes('s3/download') || att.url?.includes('s3.amazonaws.com') ? undefined : "_blank"}
                                rel="noopener noreferrer"
                                download={att.name || ''}
                                className="bg-card border border-neutral-200 rounded-xl px-4 py-2 w-fit shadow-sm flex items-center gap-3 hover:bg-neutral-50 transition-colors group block cursor-pointer no-underline"
                            >
                                <FileText className="w-4 h-4 text-neutral-400 group-hover:text-blue-600 transition-colors" />
                                <Text size="xs" weight="bold" color="neutral-600" className="text-xs font-bold dark:text-neutral-600 max-w-[200px] truncate group-hover:text-blue-700 transition-colors pointer-events-none">
                                    {att.name}
                                </Text>
                                <div className="p-1 text-neutral-400 group-hover:text-blue-600 transition-colors pointer-events-none">
                                    <Download className="w-4 h-4" />
                                </div>
                            </a>
                        ))}
                    </Flex>
                </div>
            )}

            {/* Links */}
            {message.links && message.links.length > 0 && (
                <Flex gap="xs" wrap="wrap" className="mt-2">
                    {message.links.map((link) => (
                        <Flex key={link.id} gap="xs" align="center" className="bg-card border border-border rounded-xl px-3 py-1.5 w-fit shadow-sm">
                            <LinkIcon className="w-3.5 h-3.5 text-neutral-400" />
                            <Text size="xs" weight="bold" color="neutral-400">
                                {link.label}
                            </Text>
                            <a href={link.url} target="_blank" rel="noopener noreferrer" className="bg-muted border border-border rounded p-1 hover:bg-neutral-100 transition-colors ml-1">
                                <ExternalLink className="w-3 h-3 text-neutral-400" />
                            </a>
                        </Flex>
                    ))}
                </Flex>
            )}

            <EvaluationAgreementModal
                isOpen={isAgreementModalOpen}
                onClose={() => setIsAgreementModalOpen(false)}
                version={agreementModalVersion}
            />
            <TrainingNDAModal
                isOpen={isNdaModalOpen}
                onClose={() => setIsNdaModalOpen(false)}
                version={ndaModalVersion}
            />
        </div>
    );
};

