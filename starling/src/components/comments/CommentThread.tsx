'use client';

import React, { useState, useCallback, useEffect } from 'react';
import { RichTextEditor } from '@/components/ui/RichTextEditor/RichTextEditor';
import { sendMentionsFromHTML } from '@/lib/mentionNotifications';
import { formatDistanceToNow } from '@/lib/utils';
import { Loader2, Send, AlertCircle } from 'lucide-react';
import { useTicketOptions } from '@/hooks/useTicketOptions';

interface Comment {
    id: string;
    author: {
        id: string;
        name: string;
        email: string;
        avatar?: string;
    };
    content: string;
    htmlContent: string;
    mentionedUserIds: string[];
    createdAt: Date;
    updatedAt?: Date;
}

interface CommentThreadProps {
    ticketId: string;
    ticketTitle: string;
    comments: Comment[];
    currentUserId: string;
    currentUserName: string;
    onCommentAdded?: (comment: Comment) => void;
    contextUrl?: string;
}

/**
 * CommentThread Component
 * Allows agents to post comments with @mentions and send email notifications
 * 
 * Usage:
 * ```tsx
 * <CommentThread
 *   ticketId="ticket-123"
 *   ticketTitle="Ticket #123 - New Evaluation"
 *   comments={ticketComments}
 *   currentUserId="user-456"
 *   currentUserName="John Smith"
 *   onCommentAdded={handleCommentAdded}
 *   contextUrl="/tickets/123"
 * />
 * ```
 */
export function CommentThread({
    ticketId,
    ticketTitle,
    comments,
    currentUserId,
    currentUserName,
    onCommentAdded,
    contextUrl = `/tickets/${ticketId}`,
}: CommentThreadProps) {
    const { fetchAccountType } = useTicketOptions();
    const [commentContent, setCommentContent] = useState('');
    const [mentionedUserIds, setMentionedUserIds] = useState<string[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [accountType, setAccountType] = useState<string | null>(null);
    const [isAccountLoading, setIsAccountLoading] = useState(true);

    // Fetch account type on mount
    useEffect(() => {
        const fetchUserAccountType = async () => {
            try {
                const email = `${currentUserName.toLowerCase().replace(/\s+/g, '.')}@mips.com`;
                const accountInfo = await fetchAccountType(email);
                setAccountType(accountInfo.userCategory || accountInfo.accountType || 'external');
            } catch (err) {
                console.error('Error fetching account type:', err);
                setAccountType('external');
            } finally {
                setIsAccountLoading(false);
            }
        };

        if (currentUserName) {
            fetchUserAccountType();
        }
    }, [currentUserName, fetchAccountType]);

    const isCustomer = accountType === 'customer';

    const handleSubmitComment = useCallback(async () => {
        if (!commentContent.trim()) {
            setError('Comment cannot be empty');
            return;
        }

        setIsSubmitting(true);
        setError(null);
        setSuccessMessage(null);

        try {
            // Create comment (in real app, send to backend)
            const newComment: Comment = {
                id: `comment-${Date.now()}`,
                author: {
                    id: currentUserId,
                    name: currentUserName,
                    email: `${currentUserName.toLowerCase().replace(/\s+/g, '.')}@mips.com`,
                },
                content: commentContent.replace(/<[^>]*>/g, ''), // Strip HTML for plain text
                htmlContent: commentContent,
                mentionedUserIds,
                createdAt: new Date(),
            };

            // Send email notifications to mentioned agents (only for non-customers)
            if (mentionedUserIds.length > 0 && !isCustomer) {
                const notificationResult = await sendMentionsFromHTML({
                    htmlContent: commentContent,
                    mentionedBy: currentUserId,
                    contextType: 'comment',
                    contextId: newComment.id,
                    contextTitle: `${ticketTitle} - New Comment by ${currentUserName}`,
                    contextUrl: `${contextUrl}#comment-${newComment.id}`,
                });

                if (!notificationResult.success) {
                    console.warn(
                        'Some notifications failed to send:',
                        notificationResult.failed
                    );
                }

                setSuccessMessage(
                    `Comment posted! Email sent to ${notificationResult.sentTo.length} agent${notificationResult.sentTo.length !== 1 ? 's' : ''}.`
                );
            } else {
                setSuccessMessage('Comment posted successfully.');
            }

            // Reset form
            setCommentContent('');
            setMentionedUserIds([]);

            // Notify parent component
            onCommentAdded?.(newComment);

            // Clear success message after 5 seconds
            setTimeout(() => setSuccessMessage(null), 5000);
        } catch (err) {
            const errorMessage =
                err instanceof Error ? err.message : 'Failed to post comment';
            setError(errorMessage);
            console.error('Error posting comment:', err);
        } finally {
            setIsSubmitting(false);
        }
    }, [
        commentContent,
        mentionedUserIds,
        currentUserId,
        currentUserName,
        ticketId,
        ticketTitle,
        contextUrl,
        onCommentAdded,
        isCustomer,
    ]);

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent) => {
            // Ctrl/Cmd + Enter to submit
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSubmitComment();
            }
        },
        [handleSubmitComment]
    );

    return (
        <div className="space-y-6">
            {/* Comments List */}
            <div className="space-y-4">
                <h3 className="text-lg font-semibold text-gray-900">
                    Comments ({comments.length})
                </h3>

                {comments.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-8 text-center">
                        <p className="text-gray-500">
                            No comments yet. Be the first to comment!
                        </p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {comments.map((comment) => (
                            <div
                                key={comment.id}
                                className="rounded-lg border border-gray-200 bg-white p-4"
                            >
                                {/* Comment Header */}
                                <div className="mb-3 flex items-center justify-between">
                                    <div>
                                        <p className="font-medium text-gray-900">
                                            {comment.author.name}
                                        </p>
                                        <p className="text-sm text-gray-500">
                                            {formatDistanceToNow(
                                                new Date(comment.createdAt),
                                                { addSuffix: true }
                                            )}
                                        </p>
                                    </div>

                                    {/* Mentioned Users Badge */}
                                    {comment.mentionedUserIds.length > 0 && (
                                        <div className="flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1">
                                            <span className="text-xs font-medium text-blue-700">
                                                {comment.mentionedUserIds.length} mention
                                                {comment.mentionedUserIds.length !== 1
                                                    ? 's'
                                                    : ''}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* Comment Content */}
                                <div
                                    className="prose prose-sm max-w-none text-gray-700"
                                    dangerouslySetInnerHTML={{
                                        __html: comment.htmlContent,
                                    }}
                                />

                                {/* Edit/Delete Actions (if current user is author) */}
                                {comment.author.id === currentUserId && (
                                    <div className="mt-3 flex gap-2 border-t border-gray-100 pt-3">
                                        <button className="text-xs text-gray-500 hover:text-gray-700">
                                            Edit
                                        </button>
                                        <button className="text-xs text-red-500 hover:text-red-700">
                                            Delete
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Comment Composer */}
            <div className="rounded-lg border border-gray-200 bg-white p-4">
                <h4 className="mb-3 font-medium text-gray-900">Add a Comment</h4>

                {/* Messages */}
                {error && (
                    <div className="mb-4 flex items-start gap-3 rounded-lg bg-red-50 p-3">
                        <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
                        <p className="text-sm text-red-700">{error}</p>
                    </div>
                )}

                {successMessage && (
                    <div className="mb-4 rounded-lg bg-green-50 p-3">
                        <p className="text-sm text-green-700">{successMessage}</p>
                    </div>
                )}

                {/* Editor */}
                <div
                    className="mb-4"
                    onKeyDown={handleKeyDown}
                >
                    <RichTextEditor
                        value={commentContent}
                        onChange={setCommentContent}
                        onMentions={isCustomer ? undefined : setMentionedUserIds}
                        placeholder={isCustomer ? "Type your comment..." : "Type @ to mention agents, @ + Enter or Ctrl+Enter to submit..."}
                        hideAttachments={false}
                        disableMentions={isCustomer}
                    />
                </div>

                {/* Info Text */}
                <div className="mb-4 flex items-center justify-between">
                    {!isCustomer && (
                        <p className="text-xs text-gray-500">
                            💡 Tip: Type <code className="inline bg-gray-100 px-1 py-0.5 rounded">@</code> to
                            mention colleagues. Mentioned agents will receive email notifications.
                        </p>
                    )}

                    {!isCustomer && mentionedUserIds.length > 0 && (
                        <span className="inline-block bg-blue-50 px-2 py-1 rounded text-xs font-medium text-blue-700">
                            Will notify {mentionedUserIds.length} agent
                            {mentionedUserIds.length !== 1 ? 's' : ''}
                        </span>
                    )}
                </div>

                {/* Submit Button */}
                <div className="flex justify-end">
                    <button
                        onClick={handleSubmitComment}
                        disabled={isSubmitting || !commentContent.trim()}
                        className="inline-flex items-center gap-2 rounded-lg bg-brand-primary text-white px-4 py-2 font-medium transition-colors hover:bg-brand-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Posting...
                            </>
                        ) : (
                            <>
                                <Send className="h-4 w-4" />
                                Post Comment
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}

export default CommentThread;
