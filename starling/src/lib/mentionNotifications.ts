/**
 * API Service for sending mention notifications to agents
 * 
 * This module handles:
 * 1. Extracting mentioned user IDs from HTML content
 * 2. Fetching agent information
 * 3. Sending email notifications to mentioned agents
 * 4. Tracking mention notifications
 */

import { parseMentionsFromHTML, getUniqueUserIds } from '@/lib/mentions';

export interface MentionNotificationPayload {
    /** IDs of users who were mentioned */
    mentionedUserIds: string[];
    /** ID of the user who made the mention */
    mentionedBy: string;
    /** Type of entity being mentioned (e.g., 'ticket', 'comment', 'evaluation') */
    contextType: 'ticket' | 'comment' | 'evaluation';
    /** ID of the entity (ticket ID, comment ID, etc.) */
    contextId: string;
    /** Title or subject of the context */
    contextTitle: string;
    /** Preview of the text containing mentions (max 500 chars) */
    preview: string;
    /** Full HTML content with mentions */
    htmlContent: string;
    /** URL to view the full context */
    contextUrl: string;
}

export interface MentionNotificationResponse {
    success: boolean;
    sentTo: string[];
    failed: string[];
    message: string;
}

/**
 * Send email notifications to mentioned agents
 * 
 * @example
 * ```typescript
 * const payload: MentionNotificationPayload = {
 *   mentionedUserIds: ['user-123', 'user-456'],
 *   mentionedBy: 'current-user-id',
 *   contextType: 'comment',
 *   contextId: 'comment-789',
 *   contextTitle: 'Ticket #123 - New Comment',
 *   preview: '@john Please review this evaluation...',
 *   htmlContent: '<p>@john Please review this evaluation...</p>',
 *   contextUrl: 'https://app.example.com/tickets/123#comment-789'
 * };
 * 
 * const response = await sendMentionNotifications(payload);
 * ```
 */
export async function sendMentionNotifications(
    payload: MentionNotificationPayload
): Promise<MentionNotificationResponse> {
    try {
        const response = await fetch('/api/notifications/mentions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });

        if (!response.ok) {
            throw new Error(`Failed to send mentions: ${response.statusText}`);
        }

        return await response.json();
    } catch (error) {
        console.error('Error sending mention notifications:', error);
        throw error;
    }
}

/**
 * Extract mentions from HTML and send notifications
 * 
 * @example
 * ```typescript
 * await sendMentionsFromHTML({
 *   htmlContent: editor.getHTML(),
 *   mentionedBy: currentUser.id,
 *   contextType: 'evaluation',
 *   contextId: evaluationId,
 *   contextTitle: 'Evaluation: ASIP Programmer',
 *   contextUrl: `/evaluations/${evaluationId}`
 * });
 * ```
 */
export async function sendMentionsFromHTML(options: {
    htmlContent: string;
    mentionedBy: string;
    contextType: 'ticket' | 'comment' | 'evaluation';
    contextId: string;
    contextTitle: string;
    contextUrl: string;
}): Promise<MentionNotificationResponse> {
    const userIds = getUniqueUserIds(options.htmlContent);

    if (userIds.length === 0) {
        return {
            success: true,
            sentTo: [],
            failed: [],
            message: 'No mentions found',
        };
    }

    // Console log for testing purposes to verify who is being notified
    console.log(`[MentionNotification] Notifying users: ${userIds.join(', ')}`);

    const preview = options.htmlContent
        .replace(/<[^>]*>/g, '')
        .substring(0, 500);

    return sendMentionNotifications({
        mentionedUserIds: userIds,
        mentionedBy: options.mentionedBy,
        contextType: options.contextType,
        contextId: options.contextId,
        contextTitle: options.contextTitle,
        preview,
        htmlContent: options.htmlContent,
        contextUrl: options.contextUrl,
    });
}
