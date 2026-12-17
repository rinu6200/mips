"use client";

import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { FileQuestion } from 'lucide-react';
import { TicketHeader } from '@/components/tickets/TicketHeader';
import { TicketDetailsSidebar } from '@/components/tickets/TicketDetailsSidebar';
import { TicketDiscussion } from '@/components/tickets/TicketDiscussion';
import { TicketRightSidebar } from '@/components/tickets/TicketRightSidebar';
import { TicketActivity } from '@/components/tickets/TicketActivity';
import { TicketData } from '@/components/tickets/types';
import { TicketAttachments } from '@/components/tickets/TicketAttachments';
import { EvalRequestDetails } from '@/components/tickets/EvalRequestDetails';
import { EvalApprovalDashboard } from '@/components/tickets/EvalApprovalDashboard';
import { GFEvalRequestDetails } from '@/components/tickets/GFEvalRequestDetails';
import { TrainingNDARequestDetails } from '@/components/tickets/TrainingNDARequestDetails';
import { TicketRequestContext } from '@/components/tickets/TicketRequestContext';
import { PageContent } from '@/components/layout/PageContent';
import { Flex, Spin, Empty, Tabs, Grid, Button } from '@/components/ui';
import { useTicketService } from '@/hooks/useTicketService';
import { mapJiraTicketToTicketData, mapJiraActivitiesToActivityItems, getDaysInCurrentStatus, extractStatusTransitionsFromChangelog } from '@/utils/jiraAdapter';
import { ActivityItem } from '@/components/tickets/types';
import { JiraLocalActivityLogType } from '@/types/ticket';
import { JIRA_EVAL_REQUEST_TYPE_ID } from '@/config/constants';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { isInternalAccount } from '@/lib/accountRole';


const BASE_TABS = ['Overview', 'Activity & History', 'Attachments', 'Request Context'];
const TERMINAL_STATUSES = ['resolved', 'declined'];

export default function TicketDetailsPage() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();
    const ticketId = params.ticketId as string;
    const tabParam = searchParams.get('tab');

    const { fetchTicket, fetchActivities, fetchTicketChangelog } = useTicketService();
    const [ticket, setTicket] = useState<TicketData | null>(null);
    const [locallyRemovedAttachmentIds, setLocallyRemovedAttachmentIds] = useState<Set<string>>(new Set());
    //const [activities, setActivities] = useState<ActivityItem[]>([]);
    const [activities, setActivities] = useState<JiraLocalActivityLogType[]>([]);
    const [statusDaysCount, setStatusDaysCount] = useState<number | null>(null);
    const [ticketChangelog, setTicketChangelog] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [activitiesLoading, setActivitiesLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState('Overview');
    const activeTabRef = React.useRef(activeTab);
    activeTabRef.current = activeTab;

    const { user, loading: userLoading } = useUserSession();
    const { fetchAccountType, fetchJiraConfig } = useTicketOptions();
    const [accountInfo, setAccountInfo] = useState<{ accountType?: string; isMapped?: boolean; userCategory?: string; accountId?: string } | null>(null);
    const [isAccountLoading, setIsAccountLoading] = useState(true);
    const [evalRequestTypeId, setEvalRequestTypeId] = useState<string>("");
    const [gfEvalRequestTypeId, setGfEvalRequestTypeId] = useState<string>("");
    const [trainingRequestTypeId, setTrainingRequestTypeId] = useState<string>("");
    const [canApproveOnlineTraining, setCanApproveOnlineTraining] = useState<boolean>(false);

    const isEvalRequest = !!(ticket && (ticket.requestTypeId === evalRequestTypeId || ticket.requestTypeId === gfEvalRequestTypeId));
    const isTrainingRequest = !!(ticket && (
        trainingRequestTypeId
            ? ticket.requestTypeId === trainingRequestTypeId
            : ticket.requestType?.toLowerCase().includes("training")
    ));

    useEffect(() => {
        if (tabParam === 'activity') {
            setActiveTab('Activity & History');
        } else if (tabParam === 'overview') {
            setActiveTab('Overview');
        }
    }, [tabParam]);
    useEffect(() => {
        if (userLoading) return; // Wait until MSAL and backend user session resolves

        if (user?.username) {
            setIsAccountLoading(true);
            fetchAccountType(user.username).then(info => {
                setAccountInfo(info);
                setIsAccountLoading(false);
            }).catch(() => setIsAccountLoading(false));
        } else {
            setIsAccountLoading(false);
        }

        // Fetch dynamic Jira config
        fetchJiraConfig().then(config => {
            if (config?.eval_request_type_id) {
                setEvalRequestTypeId(config.eval_request_type_id);
            }
            if (config?.gf_eval_request_type_id) {
                setGfEvalRequestTypeId(config.gf_eval_request_type_id);
            }
            if (config?.training_request_type_id) {
                setTrainingRequestTypeId(config.training_request_type_id);
            }
            if (typeof config?.can_approve_online_training === 'boolean') {
                setCanApproveOnlineTraining(config.can_approve_online_training);
            }
        });
    }, [user?.username, userLoading, fetchAccountType, fetchJiraConfig]);

    const fetchTicketData = useCallback(async (isRefresh = false) => {
        if (!ticketId) return;
        try {
            if (!isRefresh) setLoading(true);
            const jiraTicket = await fetchTicket(ticketId);

            if (!jiraTicket) {
                throw new Error('Ticket not found');
            }

            const config = await fetchJiraConfig();
            const mappedData = mapJiraTicketToTicketData(jiraTicket, config);

            // Fetch changelog if status transitions are not already bundled on the ticket
            let changelogData: any = null;
            if (!mappedData.statusHistory || mappedData.statusHistory.length === 0) {
                changelogData = await fetchTicketChangelog(ticketId);
                if (changelogData) {
                    const extracted = extractStatusTransitionsFromChangelog(changelogData);
                    if (extracted.length > 0) {
                        mappedData.statusHistory = extracted;
                    }
                }
            }

            setTicket(mappedData);

            // Also refresh activities if we're on that tab or if it's an Eval or Training request
            const isTrainingTicket = config?.training_request_type_id
                ? mappedData.requestTypeId === config.training_request_type_id
                : Boolean(mappedData.requestType?.toLowerCase().includes('training'));
            if (activeTabRef.current === 'Activity & History' || activeTabRef.current === 'Attachments' || mappedData.requestTypeId === config?.eval_request_type_id || isTrainingTicket) {
                const rawActivities = await fetchActivities(ticketId);
                setActivities(rawActivities);
            }

            // Changelog for eval/GF-eval requests, including closed ones so completed approvals keep their duration.
            // Reuse the lifecycle fetch above when it already loaded the changelog.
            const isEvalTicket = !!config && (mappedData.requestTypeId === config.eval_request_type_id || mappedData.requestTypeId === config.gf_eval_request_type_id);
            /* istanbul ignore next */
            const isTerminal = TERMINAL_STATUSES.includes((mappedData.status || '').toLowerCase());
            if (isEvalTicket) {
                if (!changelogData) {
                    changelogData = await fetchTicketChangelog(ticketId);
                }
                setTicketChangelog(changelogData);
                setStatusDaysCount(isTerminal ? null : getDaysInCurrentStatus(changelogData, mappedData.timeline?.createdAt));
            } else {
                setTicketChangelog(null);
                setStatusDaysCount(null);
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'An error occurred');
        } finally {
            if (!isRefresh) setLoading(false);
        }
    }, [ticketId, fetchTicket, fetchActivities, fetchTicketChangelog, fetchJiraConfig]);

    useEffect(() => {
        fetchTicketData();
    }, [fetchTicketData]);

    useEffect(() => {
        if (ticket?.id) {
            document.title = `Atlas Portal ${ticket.id}`;
        }
    }, [ticket?.id]);

    useEffect(() => {
        if ((activeTab === 'Activity & History' || activeTab === 'Attachments' || isEvalRequest) && ticketId) {
            const loadActivities = async () => {
                try {
                    setActivitiesLoading(true);
                    const rawActivities = await fetchActivities(ticketId);
                    setActivities(rawActivities);
                } catch (err) {
                    console.error("Error loading activities:", err);
                } finally {
                    setActivitiesLoading(false);
                }
            };
            loadActivities();
        }
    }, [activeTab, ticketId, fetchActivities, isEvalRequest]);

    const isAgent = ['atlassian', 'readonlyagent'].includes(accountInfo?.accountType ?? '') || ['atlassian', 'readonlyagent'].includes(user?.accountType ?? '');

    useEffect(() => {
        if (!isAccountLoading && !isAgent && activeTab === 'Request Context') {
            setActiveTab('Overview');
        }
    }, [isAccountLoading, isAgent, activeTab]);

    const isPageLoading = loading || userLoading || isAccountLoading;

    if (isPageLoading) {
        return (
            <Flex align="center" justify="center" className="h-screen">
                <Spin size="lg" />
            </Flex>
        );
    }

    if (error || !ticket) {
        return (
            <PageContent>
                <Empty
                    icon={FileQuestion}
                    heading="Request Not Found"
                    message="This request doesn't exist or you don't have access to it."
                    action={
                        <Button variant="primary" onClick={() => router.push('/tickets')}>
                            View My Requests
                        </Button>
                    }
                />
            </PageContent>
        );
    }

    const isGfEvalRequest = !!(
        (gfEvalRequestTypeId && ticket?.requestTypeId === gfEvalRequestTypeId) ||
        ticket?.requestType === "GF Evaluation License Request" ||
        ticket?.requestType === "GF Eval Request" ||
        ticket?.requestType?.toLowerCase().includes("gf")
    );

    const evalTabLabel = isGfEvalRequest ? 'GF-initiated Eval Details' : 'Eval Details';

    // Rework dot logic check
    const isCustomer = accountInfo?.accountType === 'customer' && isAccountLoading === false;
    /* istanbul ignore next */
    const showEvalReworkDot = isCustomer
        && isEvalRequest
        && (ticket.status || "").trim().toLowerCase() === "sent back to requestor for rework";

    let TABS = isEvalRequest
        ? ['Overview', evalTabLabel, 'Activity & History', 'Attachments', 'Request Context']
        : isTrainingRequest
        ? ['Overview', 'Training Details', 'Activity & History', 'Attachments', 'Request Context']
        : BASE_TABS;

    if (accountInfo?.accountType === 'customer' && isAccountLoading === false) {
        TABS = TABS.filter(tab => tab !== 'Activity & History');
    }

    if (!isAgent && isAccountLoading === false) {
        TABS = TABS.filter(tab => tab !== 'Request Context');
    }

    // Map TABS to include showDot if rework is required
    const tabs = showEvalReworkDot
        ? TABS.map((tab) => ({ id: tab, label: tab, showDot: tab === evalTabLabel }))
        : TABS;

    return (
        <>
            <TicketHeader
                ticket={ticket}
                onUpdate={() => fetchTicketData(true)}
                daysInStatus={statusDaysCount}
                trainingRequestTypeId={trainingRequestTypeId}
                canApproveOnlineTraining={canApproveOnlineTraining}
            />

            <PageContent>
                <Tabs
                    tabs={tabs}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    variant="underline"
                    containerClassName='-mt-6 mb-3'
                />

                <Grid template={{ base: "1fr", lg: "300px 1fr" }} gap="1.5rem" align="start">
                    {/* Left Sidebar always present */}
                    <TicketDetailsSidebar
                        ticket={ticket}
                        activities={activities}
                        onUpdateTicket={(updatedTicket) => {
                            setTicket(updatedTicket);
                            fetchTicketData(true); // Refresh from server to ensure full sync
                        }}
                        accountInfo={accountInfo}
                        sessionUser={user}
                    />

                    {/* Main content — changes per tab */}
                    <div className="w-full min-w-0">
                        {activeTab === 'Overview' ? (
                            <Grid template={{ base: "1fr", xl: "minmax(0, 1fr) minmax(320px, 380px)" }} gap="1.5rem" align="start">
                                <TicketDiscussion
                                    ticket={ticket}
                                    onUpdate={(updatedTicket) => setTicket(updatedTicket)}
                                    onRefresh={() => fetchTicketData(true)}
                                    accountInfo={accountInfo}
                                    onAttachmentsRemoved={(ids) => {
                                        setLocallyRemovedAttachmentIds(prev => {
                                            const next = new Set(prev);
                                            ids.forEach(id => next.add(id));
                                            return next;
                                        });
                                    }}
                                />
                                <TicketRightSidebar
                                    ticket={ticket}
                                    onViewAllAttachments={() => setActiveTab('Attachments')}
                                    onRefresh={() => fetchTicketData(true)}
                                    isInternalUser={!isAccountLoading && accountInfo?.accountType !== 'customer'}
                                    daysInStatus={statusDaysCount}
                                    statusHistory={ticket.statusHistory}
                                    evalRequestTypeId={evalRequestTypeId}
                                    gfEvalRequestTypeId={gfEvalRequestTypeId}
                                />
                            </Grid>
                        ) : (activeTab === evalTabLabel || activeTab === 'Eval Details' || activeTab === 'GF-initiated Eval Details') ? (
                            isGfEvalRequest ? (
                                <GFEvalRequestDetails ticket={ticket} />
                            ) : (
                                <>
                                    <EvalApprovalDashboard ticket={ticket} changelog={ticketChangelog} />
                                    <EvalRequestDetails ticket={ticket} onUpdated={() => fetchTicketData(true)} />
                                </>
                            )
                        ) : activeTab === 'Training Details' ? (
                            <TrainingNDARequestDetails ticket={ticket} onUpdated={() => fetchTicketData(true)} />
                        ) : activeTab === 'Attachments' ? (
                            <TicketAttachments
                                ticket={ticket}
                                activities={activities}
                                onRefresh={() => fetchTicketData(true)}
                                accountInfo={accountInfo}
                                sessionUser={user}
                                externallyRemovedIds={locallyRemovedAttachmentIds}
                                onAttachmentDeleted={(id) => {
                                    setLocallyRemovedAttachmentIds(prev => new Set(prev).add(id));
                                }}
                            />
                        ) : (
                            activeTab === 'Activity & History' && (
                                <TicketActivity
                                    activities={activities}
                                    isLoading={activitiesLoading}
                                    ticket={ticket}
                                />
                            )
                        )}
                        {activeTab === 'Request Context' && isAgent && (
                            <TicketRequestContext key={ticket.id} ticket={ticket} />
                        )}
                    </div>
                </Grid>
            </PageContent>
        </>
    );
}