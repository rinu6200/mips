import { TicketData, TicketAttachment } from "@/components/tickets/types";
import { JiraLocalActivityLogType } from "@/types/ticket";

export const findAttachmentActivity = (
    attachmentName: string,
    activities: JiraLocalActivityLogType[]
) => {
    if (!activities || activities.length === 0) return null;

    const normName = attachmentName.toLowerCase().trim();

    for (const activity of activities) {
        const metadataList = Array.isArray(activity.metadata)
            ? activity.metadata
            : [activity.metadata];

        for (const meta of metadataList) {
            if (!meta) continue;

            // 1. Check FILE_UPLOAD activities logged by our portal
            if (activity.action === 'FILE_UPLOAD') {
                if ((meta as any).field === 'file') {
                    const metaFilename = String((meta as any).filename || '').toLowerCase().trim();
                    const summary = String((meta as any).summary || '').toLowerCase();
                    if (metaFilename === normName || summary.includes(normName)) {
                        return {
                            uploadedBy: activity.username,
                            uploadedByEmail: activity.email,
                            timestamp: activity.timestamp
                        };
                    }
                }
            }

            // 2. Check changes
            if (Array.isArray(meta.changes)) {
                for (const change of meta.changes) {
                    if (change.field === 'attachment') {
                        const fromVal = String(change.from || '').toLowerCase();
                        const toVal = String(change.to || '').toLowerCase();
                        if (fromVal.includes(normName) || toVal.includes(normName)) {
                            return {
                                uploadedBy: activity.username,
                                uploadedByEmail: activity.email,
                                timestamp: activity.timestamp
                            };
                        }
                    }
                }
            }

            // 3. Check summary strings
            if (meta.summary) {
                const summaries = Array.isArray(meta.summary) ? meta.summary : [meta.summary];
                for (const sum of summaries) {
                    if (typeof sum === 'string') {
                        const sumLower = sum.toLowerCase();
                        if (sumLower.includes(normName)) {
                            return {
                                uploadedBy: activity.username,
                                uploadedByEmail: activity.email,
                                timestamp: activity.timestamp
                            };
                        }
                    }
                }
            }
        }
    }

    return null;
};

/**
 * Whether an attachment should be blocked from deletion in the UI.
 *
 * Attachments-tab uploads are always deletable. Files added via a comment
 * (native Jira attachment or S3) are also deletable - the backend removes
 * the reference from the comment (editing it, never deleting it) before
 * removing the file itself. Only two things stay blocked: files uploaded
 * during ticket creation, and anything still embedded in the description.
 */
export const isAttachmentEnclosedOrCreation = (
    att: TicketAttachment,
    ticket: TicketData,
    activities: JiraLocalActivityLogType[]
) => {
    const attId = att.id;
    const attName = att.name.toLowerCase().trim();

    // Check if there is a FILE_UPLOAD activity for this attachment (meaning it was uploaded via Attachments tab)
    const uploadedViaAttachmentsTab = (activities || []).some(act => {
        if (act.action !== 'FILE_UPLOAD') return false;
        const metadataList = Array.isArray(act.metadata) ? act.metadata : [act.metadata];
        return metadataList.some(meta => {
            if (!meta) return false;
            const metaFilename = String((meta as any).filename || '').toLowerCase().trim();
            const summary = String((meta as any).summary || '').toLowerCase();
            const hasMatchingFile = (meta as any).field === 'file' && (metaFilename === attName || summary.includes(attName));
            if (hasMatchingFile) {
                const source = (meta as any).source;
                // Bypassed ONLY if source is attachments_tab OR not specified (standard files < 100MB)
                return !source || source === 'attachments_tab';
            }
            return false;
        });
    });

    if (uploadedViaAttachmentsTab) {
        return false; // Standalone uploads from Attachments tab are always deletable
    }

    // Check if uploaded during ticket creation specifically. Comment-sourced files
    // (source: "creation_or_comment" on a FILE_UPLOAD activity, or a COMMENT_TICKET /
    // ADD_COMMENT / UPDATE_TICKET action) are deliberately NOT checked here - the
    // backend's comment-reference-stripping flow handles those.
    const uploadedDuringCreation = (activities || []).some(act => {
        if (!['CREATED_TICKET', 'EVAL_REQUEST_CREATED', 'CREATE_TICKET'].includes(act.action)) return false;
        const metadataList = Array.isArray(act.metadata) ? act.metadata : [act.metadata];
        return metadataList.some(meta => {
            if (!meta) return false;

            if (Array.isArray(meta.changes)) {
                for (const change of meta.changes) {
                    if (change.field === 'attachment') {
                        const fromVal = String(change.from || '').toLowerCase();
                        const toVal = String(change.to || '').toLowerCase();
                        if (fromVal.includes(attName) || toVal.includes(attName)) {
                            return true;
                        }
                    }
                }
            }

            if (meta.summary) {
                const summaries = Array.isArray(meta.summary) ? meta.summary : [meta.summary];
                for (const sum of summaries) {
                    if (typeof sum === 'string' && sum.toLowerCase().includes(attName)) {
                        return true;
                    }
                }
            }
            return false;
        });
    });

    if (uploadedDuringCreation) {
        return true;
    }

    // Only the description is off-limits here - comment-embedded attachments are
    // deletable via the backend's reference-stripping flow.
    const descLower = (ticket.description || '').toLowerCase();
    if (descLower.includes(`/attachments/${attId}`) || descLower.includes(`alt="${attName}"`) || descLower.includes(`[[s3_attachment|${attName}`)) {
        return true;
    }

    return false;
};

/**
 * Checks whether an attachment is an image based on its mimeType or file extension.
 */
export const isImageAttachment = (att: { name?: string; mimeType?: string }): boolean => {
    const mime = (att.mimeType || '').toLowerCase();
    const name = (att.name || '').toLowerCase();
    if (mime.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp|svg|bmp|ico|heic|heif)$/i.test(name);
};

const escapeRegExp = (value: string): string =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isEmbeddedInContent = (
    contentLower: string,
    attId: string,
    attMediaId: string,
    attName: string
): boolean => {
    // 1. Authoritative ID / Media ID matches (exact quoted attribute or delimiter-bounded URL)
    if (attId) {
        if (contentLower.includes(`data-attachment-id="${attId}"`)) {
            return true;
        }
        const escapedId = escapeRegExp(attId);
        const boundedUrlRegex = new RegExp(`/(?:attachments|attachment/content)/${escapedId}(?=[?"'/&#\\s]|$)`);
        if (boundedUrlRegex.test(contentLower)) {
            return true;
        }
    }

    if (attMediaId && contentLower.includes(`data-media-id="${attMediaId}"`)) {
        return true;
    }

    // 2. Name-based fallback ONLY for legacy/unresolved references without attachment IDs:
    //    - Raw Jira wiki markup (!filename.png! or !filename.png|thumbnail!)
    //    - <img> tags that do NOT carry a data-attachment-id, non-empty data-media-id, or attachment URL
    //      (prevents false positives when multiple attachments share a common name like image001.png)
    if (attName && attName !== 'image') {
        if (
            contentLower.includes(`!${attName}!`) ||
            contentLower.includes(`!${attName}|`)
        ) {
            return true;
        }

        const imgTags = contentLower.match(/<img\b[^>]*>/g);
        if (imgTags) {
            for (const tag of imgTags) {
                const hasAttachmentId = /\bdata-attachment-id="[^"]+"/i.test(tag);
                const hasMediaId = /\bdata-media-id="[^"]+"/i.test(tag);
                const hasAttachmentUrl = /\/(?:attachments|attachment\/content)\/[^?"'/&#\s]+/i.test(tag);
                if (hasAttachmentId || hasMediaId || hasAttachmentUrl) {
                    continue;
                }
                if (
                    tag.includes(`alt="${attName}"`) ||
                    tag.includes(`alt="${attName}|`) ||
                    tag.includes(`data-attachment-name="${attName}"`)
                ) {
                    return true;
                }
            }
        }
    }

    return false;
};

/**
 * Classifies an attachment as an inline image (embedded in description, replies, comments)
 * or as a direct file upload / deliberate document.
 */
export const classifyAttachment = (
    att: TicketAttachment,
    ticket?: Partial<TicketData>,
    activities?: JiraLocalActivityLogType[]
): { isInline: boolean; location?: 'description' | 'comment' | 'both' } => {
    // Non-images are always deliberate file/document attachments
    if (!isImageAttachment(att)) {
        return { isInline: false };
    }

    const attName = (att.name || '').toLowerCase().trim();
    const attId = String(att.id || '').toLowerCase().trim();
    const attMediaId = att.mediaId ? String(att.mediaId).toLowerCase().trim() : '';

    // Check if embedded in description HTML
    let inDesc = false;
    if (ticket?.description) {
        inDesc = isEmbeddedInContent(ticket.description.toLowerCase(), attId, attMediaId, attName);
    }

    // Check if embedded in any message / comment / reply / internal comment
    let inComments = false;
    if (ticket?.messages && ticket.messages.length > 0) {
        inComments = ticket.messages.some(msg => {
            if (!msg.content) return false;
            return isEmbeddedInContent(msg.content.toLowerCase(), attId, attMediaId, attName);
        });
    }

    // Starling rich text editor generates timestamped inline filenames like "inline-1710000000000-0.png"
    const hasInlinePrefix = /^inline-\d+-\d+/.test(attName);

    if (inDesc && inComments) {
        return { isInline: true, location: 'both' };
    }
    if (inDesc) {
        return { isInline: true, location: 'description' };
    }
    if (inComments) {
        return { isInline: true, location: 'comment' };
    }
    if (hasInlinePrefix) {
        return { isInline: true, location: 'comment' };
    }

    return { isInline: false };
};

/**
 * Convenience helper to determine whether an attachment is an inline image.
 */
export const isInlineAttachment = (
    att: TicketAttachment,
    ticket?: Partial<TicketData>,
    activities?: JiraLocalActivityLogType[]
): boolean => {
    return classifyAttachment(att, ticket, activities).isInline;
};

