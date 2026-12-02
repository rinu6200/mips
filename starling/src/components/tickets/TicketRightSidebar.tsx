"use client";
import React, { useState, useCallback } from 'react';
import { TicketData } from './types';
import { FileText, Download, Clock, Link, Link2, Paperclip, Plus, ChevronRight, X, SquareArrowOutUpRight, Lock } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent, Space, Flex, Text, Label, InlineLink, Button, ListItem, Lightbox, Modal, Priority, Badge, Table, THead, TBody, TR, TH, TD, Spin, Tooltip, ConfirmModal, Empty, useToast } from '@/components/ui';
import { CreateLinkedRequestModal } from './CreateLinkedRequestModal';
import { LinkExistingRequestModal } from './LinkExistingRequestModal';
import { IssueTypeIcon, getRelatedRequestStatusVariant } from './issueTypeUtils';
import { JIRA_BROWSE_URL, ATTACHMENT_EVENT } from '@/config/constants';
import { useUserSession } from '@/hooks/useUserSession';
import { isGtcUser } from '@/utils/gtcAuth';
import { isReadOnlyAgentAccount } from '@/lib/accountRole';
import NextLink from 'next/link';

import { useLinkedRequests, isPortalOrUnKey } from '@/hooks/useLinkedRequests';
import { useAttachmentLogger } from '@/hooks/useAttachmentLogger';
import { TicketLifecycleTracker } from './TicketLifecycleTracker';

export { getRelatedRequestStatusVariant };

interface TicketRightSidebarProps {
    ticket: TicketData;
    onViewAllAttachments?: () => void;
    onViewAllRelatedRequests?: () => void;
    onRefresh?: () => Promise<void> | void;
    isInternalUser?: boolean;
    daysInStatus?: number | null;
    statusHistory?: any[];
    changelog?: any;
    evalRequestTypeId?: string;
    gfEvalRequestTypeId?: string;
}

/**
 * Ticket Details Right Sidebar component.
 * Displays quick previews for attachments and linked requests.
 * Filters out GTC attachments from preview and counts for non-GTC users,
 * and displays confidential GTC indicator pills for authorized GTC users.
 */
export const TicketRightSidebar: React.FC<TicketRightSidebarProps> = ({
    ticket,
    onViewAllAttachments,
    onViewAllRelatedRequests,
    onRefresh,
    isInternalUser = false,
    daysInStatus,
    statusHistory,
    changelog,
    evalRequestTypeId,
    gfEvalRequestTypeId,
}) => {
    const { showToast } = useToast();
    const { user } = useUserSession();
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType);
    const canManageLinkedRequests = isInternalUser && !isReadOnly;
    const isGtc = isGtcUser(user?.email);

    // Filter GTC attachments for non-GTC users
    const visibleAttachments = (ticket.attachments || []).filter(att => isGtc || !att.isGtc);
    const sortedAttachments = [...visibleAttachments]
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
    const previewAttachments = sortedAttachments.slice(0, 3);
    const attachmentsTotal = sortedAttachments.length;
    const { logAttachmentEvent } = useAttachmentLogger(ticket.id);
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [startIndex, setStartIndex] = useState(0);
    const [lightboxCurrentIndex, setLightboxCurrentIndex] = useState(0);
    const [isCreateLinkedModalOpen, setIsCreateLinkedModalOpen] = useState(false);
    const [isLinkExistingModalOpen, setIsLinkExistingModalOpen] = useState(false);
    const [isAllRelatedRequestsModalOpen, setIsAllRelatedRequestsModalOpen] = useState(false);

    const {
        linkedRequests,
        linkedLoading,
        linkedTotal,
        fetchLinkedRequests,
        requestToUnlink,
        setRequestToUnlink,
        isUnlinking,
        handleUnlinkConfirm,
    } = useLinkedRequests({
        ticketId: ticket.id,
        initialTotal: ticket.insights.relatedTickets ?? 0,
        onRefresh,
    });

    const handleSuccess = useCallback(async (showSpinner = true) => {
        fetchLinkedRequests(showSpinner);
        if (onRefresh) await onRefresh();
    }, [fetchLinkedRequests, onRefresh]);

    const handleAttachmentClick = (index: number) => {
        setStartIndex(index);
        setLightboxCurrentIndex(index);
        setLightboxOpen(true);
        logAttachmentEvent(sortedAttachments[index], ATTACHMENT_EVENT.VIEWED);
    };

    const getStatusVariant = getRelatedRequestStatusVariant;

    const ticketOrg = ticket.organization && ticket.organization !== "—"
        ? ticket.organization
        : (Array.isArray((ticket as any).organizations) && (ticket as any).organizations.length > 0
            ? ((ticket as any).organizations[0]?.name || (ticket as any).organizations[0])
            : undefined);

    const isSupportRequest =
        (ticket?.requestType === 'Support Request' ||
            ticket?.requestType === 'Submit a request or incident' ||
            ticket?.requestType?.trim().toLowerCase() === 'support request' ||
            ticket?.requestType?.trim().toLowerCase() === 'submit a request or incident') &&
        !(evalRequestTypeId && ticket?.requestTypeId === evalRequestTypeId) &&
        !(gfEvalRequestTypeId && ticket?.requestTypeId === gfEvalRequestTypeId) &&
        !ticket?.requestType?.toLowerCase().includes('eval') &&
        !ticket?.requestType?.toLowerCase().includes('access');

    return (
        <div className="flex flex-col gap-4">
            {/* Timeline Card */}
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                            <Clock className="w-3.5 h-3.5 text-status-warning" />
                        </div>
                        <span>Timeline</span>
                    </CardTitle>
                </CardHeader>

                <CardContent className="pt-2 pl-6">
                    <div className="relative pl-6 space-y-6 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-neutral-100">
                        <div className="relative">
                            <div className="absolute -left-[20.5px] top-0.5 w-2 h-2 rounded-full bg-status-warning" />
                            <Flex direction='column' gap="xs">
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Created</Text>
                                <Text size="sm" weight="normal" color="neutral-900">{ticket.timeline.createdAt}</Text>
                            </Flex>
                        </div>

                        <div className="relative">
                            <div className="absolute -left-[20.5px] top-0.5 w-2 h-2 rounded-full bg-accent-teal" />
                            <Flex direction='column' gap="xs">
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Updated</Text>
                                <Text size="sm" weight="normal" color="neutral-900">{ticket.timeline.updatedAt}</Text>
                            </Flex>
                        </div>

                        {ticket.timeline.closedAt && (
                            <div className="relative">
                                <div className="absolute -left-[20.5px] top-0.5 w-2 h-2 rounded-full bg-status-success" />
                                <Flex direction='column' gap="xs">
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Case Closed</Text>
                                    <Text size="sm" weight="normal" color="neutral-900">{ticket.timeline.closedAt}</Text>
                                </Flex>
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Solution Insights Card */}
            {isSupportRequest && (
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                                <Link className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                            </div>
                            <span>Related Requests</span>
                        </CardTitle>

                        <Tooltip content="View all related requests">
                            <button
                                type="button"
                                onClick={() => setIsAllRelatedRequestsModalOpen(true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-violet-50 dark:bg-violet-900/30 hover:bg-violet-100 dark:hover:bg-violet-900/50 text-violet-700 dark:text-violet-300 text-xs font-semibold border border-violet-100/80 dark:border-violet-800 transition-all cursor-pointer shadow-sm flex-shrink-0"
                            >
                                <span>{linkedTotal} linked</span>
                                <SquareArrowOutUpRight className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                            </button>
                        </Tooltip>
                    </CardHeader>

                    {isInternalUser && (

                        <CardContent>

                            <div className="flex flex-col gap-3">
                                {/* Link Existing Request Card */}
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => setIsLinkExistingModalOpen(true)}
                                    className="flex items-center justify-between p-2 sm:p-2.5 rounded-xl border border-sky-200/70 dark:border-sky-800/50 bg-sky-50/30 dark:bg-sky-900/20 hover:bg-sky-50/70 dark:hover:bg-sky-900/40 hover:border-sky-300 dark:hover:border-sky-700 transition-all cursor-pointer group shadow-sm"
                                >
                                    <div className="flex items-center gap-3.5 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-sky-100/60 dark:bg-sky-800/40 border border-sky-200/60 dark:border-sky-700/50 flex items-center justify-center flex-shrink-0 text-sky-600 dark:text-sky-400 group-hover:scale-105 transition-transform">
                                            <Link2 className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="text-xs font-semibold text-foreground group-hover:text-sky-700 dark:group-hover:text-sky-400 transition-colors truncate">
                                                Link Existing Request
                                            </div>
                                            <div className="text-xs text-muted-foreground mt-0.5 truncate">
                                                Link an existing request to this item
                                            </div>
                                        </div>
                                    </div>
                                    <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all flex-shrink-0 ml-2" />
                                </div>

                                {/* Create Linked Request Card */}
                                <div
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => setIsCreateLinkedModalOpen(true)}
                                    className="flex items-center justify-between p-2 sm:p-2.5 rounded-xl border border-emerald-200/70 dark:border-emerald-800/50 bg-emerald-50/30 dark:bg-emerald-900/20 hover:bg-emerald-50/70 dark:hover:bg-emerald-900/40 hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer group shadow-sm"
                                >
                                    <div className="flex items-center gap-3.5 min-w-0">
                                        <div className="w-8 h-8 rounded-lg bg-emerald-100/60 dark:bg-emerald-800/40 border border-emerald-200/60 dark:border-emerald-700/50 flex items-center justify-center flex-shrink-0 text-emerald-600 dark:text-emerald-400 group-hover:scale-105 transition-transform">
                                            <Plus className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                        </div>
                                        <div className="min-w-0">
                                            <div className="text-xs font-semibold text-foreground group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors truncate">
                                                Create Linked Request
                                            </div>
                                            <div className="text-xs text-muted-foreground mt-0.5 truncate">
                                                Create a new request and link it to this item
                                            </div>
                                        </div>
                                    </div>
                                    <ChevronRight className="w-5 h-5 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all flex-shrink-0 ml-2" />
                                </div>
                            </div>
                        </CardContent>
                    )}
                </Card>
            )}

            {/* Ticket Lifecycle Card */}
            <TicketLifecycleTracker
                ticket={ticket}
                daysInStatus={daysInStatus}
                statusHistory={statusHistory || ticket.statusHistory}
                changelog={changelog}
                evalRequestTypeId={evalRequestTypeId}
                gfEvalRequestTypeId={gfEvalRequestTypeId}
            />

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                            <Paperclip className="w-3.5 h-3.5 text-status-success" />
                        </div>
                        <span>Attachments</span>
                    </CardTitle>
                    {onViewAllAttachments && attachmentsTotal > 0 && (
                        <Button size="sm" pill variant="default" onClick={onViewAllAttachments}>
                            View all
                        </Button>
                    )}
                </CardHeader>
                <CardContent className="pt-0">
                    {attachmentsTotal > 0 ? (
                        <Space direction="vertical" size="sm" fullWidth>
                            {previewAttachments.map((att, index) => (
                                <div key={att.id} className="relative w-full min-w-0">
                                    {att.isGtc && (
                                        <div className="absolute top-0 left-0 z-10 flex items-center gap-0.5 px-1.5 py-0.5 rounded-tl-xl rounded-br-md bg-amber-500/90 text-white shadow-xs text-[8px] font-bold tracking-wider uppercase">
                                            <Lock className="w-2 h-2 shrink-0" />
                                            <span>GTC</span>
                                        </div>
                                    )}
                                    <ListItem
                                        icon={FileText}
                                        iconBgColor="bg-card"
                                        iconColor="text-neutral-400"
                                        iconClassName="hidden sm:flex"
                                        title={
                                            <span
                                                className="font-normal text-xs text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5 truncate"
                                                title={att.name || 'Unknown file'}
                                            >
                                                <span className="truncate">{att.name || 'Unknown file'}</span>
                                            </span>
                                        }
                                        description={''}
                                        action={<button onClick={(e) => {
                                            e.stopPropagation();
                                            const a = document.createElement('a');
                                            a.href = att.url;
                                            a.download = att.name || 'download';
                                            document.body.appendChild(a);
                                            a.click();
                                            document.body.removeChild(a);
                                            logAttachmentEvent(att, ATTACHMENT_EVENT.DOWNLOADED);
                                        }} className="p-1 outline-none"><Tooltip content="Download Attachment" position='left'><Download className="w-3.5 h-3.5 text-neutral-300 hover:text-neutral-500 transition-colors" /></Tooltip></button>}
                                        actionClassName="hidden sm:block"
                                        onClick={() => handleAttachmentClick(index)}
                                        spacing="compact"
                                        variant="plain"
                                        className="!px-2.5 !bg-neutral-10 border rounded-xl cursor-pointer w-full min-w-0 overflow-hidden"
                                    />
                                </div>
                            ))}
                            {attachmentsTotal > 3 && (
                                <Button
                                    variant="ghost"
                                    size="xs"
                                    fullWidth
                                    onClick={onViewAllAttachments}
                                >
                                    + {attachmentsTotal - 3} more files
                                </Button>
                            )}
                        </Space>
                    ) : (
                        <Text size="xs" color="neutral-400" className="py-2 italic">
                            No attachments uploaded.
                        </Text>
                    )}
                </CardContent>
            </Card>

            <Lightbox
                isOpen={lightboxOpen}
                onClose={() => setLightboxOpen(false)}
                attachments={sortedAttachments}
                startIndex={startIndex}
                onIndexChange={(newIndex) => {
                    setLightboxCurrentIndex(newIndex);
                    logAttachmentEvent(sortedAttachments[newIndex], ATTACHMENT_EVENT.VIEWED);
                }}
                onDownload={() => {
                    logAttachmentEvent(sortedAttachments[lightboxCurrentIndex], ATTACHMENT_EVENT.DOWNLOADED);
                }}
            />

            {isInternalUser && (
                <>
                    <LinkExistingRequestModal
                        isOpen={isLinkExistingModalOpen}
                        onClose={() => setIsLinkExistingModalOpen(false)}
                        ticketKey={ticket.id}
                        organization={ticketOrg}
                        existingLinkedKeys={linkedRequests.map((r) => r.jiraId || r.id)}
                        onSuccess={handleSuccess}
                        onSwitchToCreate={() => setIsCreateLinkedModalOpen(true)}
                    />
                    <CreateLinkedRequestModal
                        isOpen={isCreateLinkedModalOpen}
                        onClose={() => setIsCreateLinkedModalOpen(false)}
                        ticketKey={ticket.id}
                        onSuccess={handleSuccess}
                    />
                </>
            )}

            <Modal
                isOpen={isAllRelatedRequestsModalOpen}
                onClose={() => setIsAllRelatedRequestsModalOpen(false)}
                title="All Related Requests"
                maxWidth={isInternalUser ? "max-w-5xl" : "max-w-3xl"}
            >
                <div className="p-0">
                    <div className="overflow-x-auto">
                        {linkedLoading ? (
                            <div className="flex justify-center items-center py-10">
                                <Spin size="md" />
                            </div>
                        ) : linkedRequests.length === 0 ? (
                            <Empty
                                heading="No Linked Requests"
                                message="No requests are linked to this item yet."
                                containerClassName="py-12 px-6 flex flex-col items-center justify-center text-center border-none shadow-none bg-transparent min-h-[300px]"
                            />
                        ) : (
                            <Table>
                                <THead>
                                    <TR>
                                        <TH>Issue Type</TH>
                                        <TH>ID</TH>
                                        {isInternalUser && <TH>Summary</TH>}
                                        <TH>Status</TH>
                                        {isInternalUser && <TH>Priority</TH>}
                                        <TH>Date Created</TH>
                                        {canManageLinkedRequests && <TH className="text-right">&nbsp;</TH>}
                                    </TR>
                                </THead>
                                <TBody>
                                    {linkedRequests.map((req, idx) => {
                                        const isLast = idx === linkedRequests.length - 1;
                                        const lastCellClass = isLast ? "!pb-8" : "";

                                        return (
                                            <TR key={req.id} className="cursor-default group/row">
                                                <TD variant="rowBorder" className={lastCellClass}>
                                                    <div className="flex items-center gap-2 text-neutral-700">
                                                        <IssueTypeIcon issueType={req.issueType} />
                                                        {req.issueType || 'Task'}
                                                    </div>
                                                </TD>
                                                <TD variant="rowBorder" className={`font-medium text-brand-primary ${lastCellClass}`}>
                                                    {isPortalOrUnKey(req.id) ? (
                                                        <NextLink
                                                            href={`/tickets/${req.id}`}
                                                            className="hyperlink font-medium text-brand-primary hover:underline"
                                                        >
                                                            {req.id}
                                                        </NextLink>
                                                    ) : isInternalUser && (req.url || JIRA_BROWSE_URL) ? (
                                                        <a
                                                            href={req.url || `${JIRA_BROWSE_URL}/${req.id}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="hyperlink font-medium text-brand-primary hover:underline"
                                                        >
                                                            {req.id}
                                                        </a>
                                                    ) : (
                                                        req.id
                                                    )}
                                                </TD>
                                                {isInternalUser && (
                                                    <TD variant="rowBorder" className={`max-w-xs text-neutral-900 ${lastCellClass}`}>
                                                        <span title={req.title} className="truncate max-w-md block">{req.title}</span>
                                                    </TD>
                                                )}
                                                <TD variant="rowBorder" className={lastCellClass}>
                                                    <Badge variant={getStatusVariant(req.status)}>
                                                        {req.status || 'Open'}
                                                    </Badge>
                                                </TD>
                                                {isInternalUser && (
                                                    <TD variant="rowBorder" className={lastCellClass}>
                                                        <Priority level={req.priority || 'Medium'} showLabel />
                                                    </TD>
                                                )}
                                                <TD variant="rowBorder" className={`text-neutral-600 ${lastCellClass}`}>
                                                    {req.dateCreated || '—'}
                                                </TD>
                                                {canManageLinkedRequests && (
                                                    <TD variant="rowBorder" className={`text-center ${lastCellClass}`}>
                                                        <Button
                                                            size="xs"
                                                            variant="ghost"
                                                            onClick={() => setRequestToUnlink(req)}
                                                            title="Unlink Request"
                                                            className="!p-1.5 text-neutral-400 hover:text-red-600 group hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors opacity-0 group-hover/row:opacity-100"
                                                        >
                                                            <X className="w-5 h-5 text-neutral-800 group-hover:text-red-600" />
                                                        </Button>
                                                    </TD>
                                                )}
                                            </TR>
                                        );
                                    })}
                                </TBody>
                            </Table>
                        )}
                    </div>
                </div>
            </Modal>

            <ConfirmModal
                isOpen={!!requestToUnlink}
                onClose={() => setRequestToUnlink(null)}
                onConfirm={() => handleUnlinkConfirm()}
                title="Unlink Request"
                message={`Are you sure you want to unlink ${requestToUnlink?.id} from ${ticket.id}?`}
                confirmText="Unlink"
                cancelText="Cancel"
                type="danger"
                isLoading={isUnlinking}
            />
        </div>
    );
};
