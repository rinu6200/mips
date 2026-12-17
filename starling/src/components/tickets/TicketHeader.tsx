"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { MoreVertical, ChevronDown, Copy, BookOpen, Eye, Pin, FileDown, GitMerge, Dot } from 'lucide-react';
import { PageHeader, TitleMain, ActionRight } from '../layout/PageHeader';
import { TicketData } from './types';
import { TicketTransition } from '@/types/ticket';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { Breadcrumb, BreadcrumbItem, BreadcrumbSeparator, Title, Badge, Dropdown, Button, Flex, useToast } from '../ui';
import { CustomerStatusInfoIcon } from './CustomerStatusInfoIcon';
import { isCustomerAccount, isFullAccessAgentAccount } from '@/lib/accountRole';
import { trackDatadogAction, trackDatadogError } from '@/lib/datadog';
import { calcTicketUpdateDuration } from '@/lib/utils';
import { RUM_ACTION_EVENTS } from '@/config/constants';
import {
    getTicketStatusVariant,
    isGtcControlledCurrentStatus,
    isGtcRestrictedStatus,
    isTradeComplianceUser,
} from '@/utils/ticketStatus';

interface TicketHeaderProps {
    ticket: TicketData;
    onUpdate?: () => void;
    daysInStatus?: number | null;
    trainingRequestTypeId?: string;
    canApproveOnlineTraining?: boolean;
}

const TOP_DROPDOWN_ITEMS = [
    { label: 'Copy Link', icon: Copy },
    { label: 'Add to Knowledge Base', icon: BookOpen },
    { label: 'Pin to Dashboard', icon: Pin },
    { label: 'Export Details', icon: FileDown, variant: 'default' as const },
];

export const TicketHeader: React.FC<TicketHeaderProps> = ({ ticket, onUpdate, daysInStatus, trainingRequestTypeId, canApproveOnlineTraining = false }) => {
    const router = useRouter();
    const { showToast } = useToast();
    const searchParams = useSearchParams();
    const fromTab = searchParams.get('fromTab');
    const { fetchTransitions, doTransition, loading: serviceLoading } = useTicketService();
    const [transitions, setTransitions] = useState<TicketTransition[]>([]);
    const [selectedStatus, setSelectedStatus] = useState(ticket.status || "In Progress");
    const [isTransitioning, setIsTransitioning] = useState(false);

    const { user } = useUserSession();
    const isCustomer = isCustomerAccount(user?.accountType);

    // Sync status if ticket prop updates
    useEffect(() => {
        setSelectedStatus(ticket.status);
    }, [ticket.status]);

    const loadTransitions = useCallback(async () => {
        const availableTransitions = await fetchTransitions(ticket.id);
        setTransitions(availableTransitions);
    }, [ticket.id, fetchTransitions]);

    useEffect(() => {
        loadTransitions();
    }, [loadTransitions, ticket.status]);

    const handleStatusChange = async (transitionId: string, transitionName: string) => {
        const prevStatus = selectedStatus;
        setSelectedStatus(transitionName); // Optimistic update
        setIsTransitioning(true);

        try {
            const success = await doTransition(ticket.id, transitionId);
            if (success) {
                const isGfEvalRequest = ticket.requestType?.toLowerCase().includes('gf eval');
                const isEvalRequest = !isGfEvalRequest && ticket.requestType?.toLowerCase().includes('eval');
                const isAccessRequest = ticket.requestType?.toLowerCase().includes('access');
                const stateEvent = isGfEvalRequest
                    ? RUM_ACTION_EVENTS.GF_EVAL_TICKET_STATE
                    : isEvalRequest
                    ? RUM_ACTION_EVENTS.EVAL_TICKET_STATE
                    : isAccessRequest
                    ? RUM_ACTION_EVENTS.ACCESS_TICKET_STATE
                    : RUM_ACTION_EVENTS.SUPPORT_TICKET_STATE;
                
                trackDatadogAction(stateEvent, {
                    page: window.location.pathname,
                    feature: "tickets",
                    ticket_key: ticket.id,
                    ticket_status: transitionName,
                    ticket_priority: ticket.priority,
                    ticket_updated_duration: calcTicketUpdateDuration(ticket.timeline.createdAt),
                });
                showToast(`Status updated to ${transitionName}`, "success");
                await loadTransitions(); // Refresh available transitions

                if (onUpdate) {
                    onUpdate();
                } else {
                    router.refresh();
                }
            } else {
                trackDatadogError("Failed to update status", {
                    page: window.location.pathname,
                    feature: "tickets",
                    ticket_key: ticket.id,
                    attempted_status: transitionName
                });
                showToast("Failed to update status", "error");
                setSelectedStatus(prevStatus); // Revert
            }
        } catch (error) {
            console.error("Transition error:", error);
            trackDatadogError(error, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: ticket.id,
                attempted_status: transitionName,
            });
            showToast("An error occurred while updating status", "error");
            setSelectedStatus(prevStatus); // Revert
        } finally {
            setIsTransitioning(false);
        }
    };



    const isTrainingRequest = trainingRequestTypeId
        ? ticket.requestTypeId === trainingRequestTypeId
        : Boolean(ticket.requestType?.toLowerCase().includes('training'));

    const isOnlineTrainingApprover = Boolean(canApproveOnlineTraining);

    const isGtcUser = isTradeComplianceUser(user?.email);
    const availableTransitions = React.useMemo(() => {
        let filtered = transitions;
        if (!isGtcUser) {
            // Non-GTC agents must not move a ticket into the GTC-only statuses.
            filtered = filtered.filter((t) => !isGtcRestrictedStatus(t.to?.name));
        }
        if (isTrainingRequest && !isOnlineTrainingApprover) {
            filtered = filtered.filter(
                (t) => (t.to?.name || '').trim().toLowerCase() !== 'online-training approved'
            );
        }
        return filtered;
    }, [transitions, isGtcUser, isTrainingRequest, isOnlineTrainingApprover]);

    const isStatusDisabled = React.useMemo(() => {
        if (isTransitioning) return true;
        if (user?.isImpersonating) return true;
        if (availableTransitions.length === 0) return true;

        const currentStatus = selectedStatus?.toLowerCase();
        const isEvalRequest = ticket.requestType?.toLowerCase().includes('eval') || ticket.requestTypeId === process.env.NEXT_PUBLIC_JIRA_EVAL_REQUEST_TYPE_ID;

        if (isCustomer) {
            // For eval and training requests, we should not show the transition dropdown to the customer at all
            if (isEvalRequest || isTrainingRequest) {
                return true;
            }
            // For support requests, hide transitions unless it is done/resolved/closed
            return currentStatus !== 'done' && currentStatus !== 'resolved' && currentStatus !== 'closed';
        } else {
            // Agent view logic for Eval Requests
            if (isEvalRequest) {
                const userEmail = user?.username?.toLowerCase() || '';
                if (currentStatus === 'pending bu approval') {
                    const allowedUsers = (process.env.NEXT_PUBLIC_BU_APPROVAL_USERS || "").split(',').map(u => u.trim().toLowerCase()).filter(Boolean);
                    if (allowedUsers.length === 0 || !allowedUsers.includes(userEmail)) {
                        return true;
                    }
                } else if (isGtcControlledCurrentStatus(currentStatus)) {
                    if (!isTradeComplianceUser(user?.email)) {
                        return true;
                    }
                }
            }
            // Agent view logic for Online Training Requests
            if (isTrainingRequest && currentStatus === 'pending online-training approval') {
                if (!isOnlineTrainingApprover) {
                    return true;
                }
            }
        }

        if (currentStatus === 'pending product approval') {
            return true;
        }

        return false;
    }, [isTransitioning, user?.isImpersonating, availableTransitions, isCustomer, selectedStatus, ticket.requestType, ticket.requestTypeId, isTrainingRequest, isOnlineTrainingApprover, user?.username, user?.email]);

    const getTicketVariant = (status: string): any => getTicketStatusVariant(status);

    return (
        <PageHeader>
            <TitleMain>
                <Breadcrumb>
                    <BreadcrumbItem onClick={() => router.push(fromTab ? `/tickets?tab=${encodeURIComponent(fromTab)}` : '/tickets')}>Requests</BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>Request Details</BreadcrumbItem>
                </Breadcrumb>

                <Flex align="center" gap="sm" wrap="wrap" className="w-full">
                    <Title level={1} className="flex flex-wrap items-center gap-x-1.5 min-w-0">
                        <span className="whitespace-nowrap">
                            {ticket.id.replace(/^[A-Z]+-/, "")} -
                        </span>

                        <span className="min-w-0 break-words break-all">
                            {ticket.title}
                        </span>
                    </Title>
                    {!isFullAccessAgentAccount(user?.accountType) && (
                        isCustomer ? (
                            <span className="inline-flex items-center gap-1">
                                <Badge variant={getTicketVariant(selectedStatus)}>
                                    {selectedStatus}
                                </Badge>
                                <CustomerStatusInfoIcon status={selectedStatus} />
                            </span>
                        ) : (
                            <Badge variant={getTicketVariant(selectedStatus)}>
                                {selectedStatus}
                            </Badge>
                        )
                    )}
                </Flex>
            </TitleMain>

            <ActionRight>
                {/* <Dropdown
                    trigger={<Button variant="default" icon={MoreVertical} />}
                    items={[
                        ...TOP_DROPDOWN_ITEMS.map(item => ({
                            ...item,
                            onClick: () => {
                                if (item.label === 'Add to Knowledge Base') {
                                    router.push('/knowledge-base/create');
                                } else if (item.label === 'Copy Link') {
                                    const url = typeof window !== 'undefined' ? `${window.location.origin}/tickets/${ticket.id}` : '';
                                    if (url) {
                                        navigator.clipboard.writeText(url);
                                        showToast("Link copied to clipboard", "success");
                                    }
                                }
                            }
                        }))
                    ]}
                /> */}

                {isFullAccessAgentAccount(user?.accountType) && (
                    <Dropdown
                        align="left"
                        disabled={isStatusDisabled}
                        header={
                            <div className="px-4 py-2 text-[10px] font-semibold uppercase tracking-widest text-neutral-400 dark:text-neutral-500 select-none">
                                Change Status to:
                            </div>
                        }
                        trigger={
                            <Flex align="center" gap="xs">
                                <Badge
                                    variant={getTicketVariant(selectedStatus)}
                                    size='lg'
                                    className={isStatusDisabled ? "opacity-60 cursor-not-allowed select-none" : "cursor-pointer"}
                                >
                                    {isTransitioning ? "Updating..." : `${selectedStatus}`}
                                    <ChevronDown className="w-5 h-5" />
                                </Badge>
                                {typeof daysInStatus === 'number' && (
                                    <span
                                        className="text-xs text-neutral-400 dark:text-neutral-500 whitespace-nowrap cursor-default"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        {daysInStatus} day{daysInStatus === 1 ? '' : 's'}
                                    </span>
                                )}
                            </Flex>
                        }
                        items={availableTransitions.map(t => ({
                            label: `${t.to.name}`,
                            onClick: () => handleStatusChange(t.id, t.to.name)
                        }))}
                    />
                )}
            </ActionRight>

        </PageHeader>
    );
};
