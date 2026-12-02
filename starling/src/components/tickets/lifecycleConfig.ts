import { TicketData, StatusTransition } from './types';
import {
    CLOSED_TYPE_STATUSES,
    REOPEN_STATUSES,
    isClosedOrResolvedStatus,
    isReopenedStatus,
    normalizeTicketStatus,
} from '@/utils/ticketStatus';
import { getCustomerStatusExplanationText as getCustomerStatusExplanation } from './CustomerStatusInfoIcon';

export type LifecycleType = 'support' | 'eval' | 'unsupported';

export type StageState = 'completed' | 'current' | 'upcoming';

export interface LifecycleStageConfig {
    id: string;
    label: string;
    description?: string;
    iconName:
        | 'send'
        | 'activity'
        | 'message'
        | 'check'
        | 'archive'
        | 'clipboard'
        | 'building'
        | 'shield'
        | 'cpu';
}

export interface ResolvedLifecycleStage {
    id: string;
    label: string;
    description?: string;
    iconName:
        | 'send'
        | 'activity'
        | 'message'
        | 'check'
        | 'archive'
        | 'clipboard'
        | 'building'
        | 'shield'
        | 'cpu';
    state: StageState;
    isReopened?: boolean;
    isUnsuccessful?: boolean;
    terminalReason?: string;
    timestamp?: string;
    supportingText?: string;
    contextualInfo?: string;
    durationText?: string;
    durationMs?: number;
    currentVisitDurationMs?: number;
}

export interface LifecycleResolution {
    lifecycleType: LifecycleType;
    stages: ResolvedLifecycleStage[];
    currentStageLabel: string;
    isReopened: boolean;
    isUnsuccessful: boolean;
    terminalReason?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Canonical Stage Definitions
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_LIFECYCLE_STAGES: LifecycleStageConfig[] = [
    { id: 'submitted', label: 'Submitted', iconName: 'send' },
    { id: 'in_progress', label: 'In Progress', iconName: 'activity' },
    { id: 'awaiting_response', label: 'Awaiting Your Response', iconName: 'message' },
    { id: 'resolved', label: 'Resolved', iconName: 'check' },
    { id: 'closed', label: 'Closed', iconName: 'archive' },
];

export const EVAL_LIFECYCLE_STAGES: LifecycleStageConfig[] = [
    { id: 'submitted', label: 'Submitted', iconName: 'send' },
    { id: 'initial_review', label: 'Initial Review', iconName: 'clipboard' },
    { id: 'bu_approval', label: 'BU Approval', iconName: 'building' },
    { id: 'trade_compliance_approval', label: 'Trade Compliance Approval', iconName: 'shield' },
    { id: 'in_progress_evaluation', label: 'In Progress / Evaluation', iconName: 'cpu' },
    { id: 'awaiting_response', label: 'Awaiting Your Response', iconName: 'message' },
    { id: 'resolved', label: 'Resolved', iconName: 'check' },
    { id: 'closed', label: 'Closed', iconName: 'archive' },
];

// ─────────────────────────────────────────────────────────────────────────────
// Duration Formatting Utility
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Formats elapsed duration in milliseconds into clean, human-readable text.
 * Examples:
 * - < 1 hour: 'Less than 1 hour'
 * - 1 hour: '1 hour'
 * - Multiple hours: '6 hours'
 * - 1 day: '1 day'
 * - Multiple days: '5 days'
 * - Weeks: '1 week, 2 days'
 * - Months: '2 months, 4 days'
 */
export function formatStageDuration(ms: number): string {
    if (isNaN(ms) || ms < 0) {
        ms = 0;
    }

    const totalHours = Math.floor(ms / (1000 * 60 * 60));
    const totalDays = Math.floor(ms / (1000 * 60 * 60 * 24));

    if (totalHours < 1) {
        return 'Less than 1 hour';
    }

    if (totalDays === 0) {
        return totalHours === 1 ? '1 hour' : `${totalHours} hours`;
    }

    if (totalDays < 7) {
        return totalDays === 1 ? '1 day' : `${totalDays} days`;
    }

    if (totalDays < 30) {
        const weeks = Math.floor(totalDays / 7);
        const remDays = totalDays % 7;
        const weekStr = `${weeks} week${weeks === 1 ? '' : 's'}`;
        if (remDays === 0) {
            return weekStr;
        }
        return `${weekStr}, ${remDays} day${remDays === 1 ? '' : 's'}`;
    }

    const months = Math.floor(totalDays / 30);
    const remDays = totalDays % 30;
    const monthStr = `${months} month${months === 1 ? '' : 's'}`;
    if (remDays === 0) {
        return monthStr;
    }
    return `${monthStr}, ${remDays} day${remDays === 1 ? '' : 's'}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Request Type Detection
// ─────────────────────────────────────────────────────────────────────────────

export function getLifecycleType(
    ticket: TicketData,
    evalRequestTypeId?: string,
    gfEvalRequestTypeId?: string
): LifecycleType {
    const rawReqType = (ticket.requestType || '').toLowerCase();
    const reqTypeId = ticket.requestTypeId;

    // Access Request is unsupported for this lifecycle tracker (prompt requirement)
    if (rawReqType.includes('access')) {
        return 'unsupported';
    }

    // Check Eval & GF Eval
    const isEval =
        rawReqType.includes('eval') ||
        (!!evalRequestTypeId && reqTypeId === evalRequestTypeId) ||
        (!!gfEvalRequestTypeId && reqTypeId === gfEvalRequestTypeId);

    if (isEval) {
        return 'eval';
    }

    // Default to Support Request
    return 'support';
}

// ─────────────────────────────────────────────────────────────────────────────
// Status Normalization & Categorization
// ─────────────────────────────────────────────────────────────────────────────

const UNSUCCESSFUL_TERMINAL_STATUSES = ['rejected', 'declined', 'cancelled', 'canceled'] as const;

export function isUnsuccessfulTerminalStatus(status?: string | null): boolean {
    const normalized = normalizeTicketStatus(status).replace(/\s+/g, ' ');
    return UNSUCCESSFUL_TERMINAL_STATUSES.some((t) => normalized === t);
}

export function getUnsuccessfulTerminalReason(status?: string | null): string {
    const normalized = normalizeTicketStatus(status).replace(/\s+/g, ' ');
    if (normalized.includes('decline')) return 'Declined';
    if (normalized.includes('reject')) return 'Rejected';
    if (normalized.includes('cancel')) return 'Cancelled';
    return 'Closed';
}

// ─────────────────────────────────────────────────────────────────────────────
// Support Request Stage Index Resolver
// ─────────────────────────────────────────────────────────────────────────────

export function resolveSupportStageIndex(
    status: string,
    statusCategoryKey?: string,
    statusCategory?: string
): { index: number; isUnsuccessful: boolean; terminalReason?: string } {
    const norm = (status || '').trim().toLowerCase().replace(/\s+/g, ' ');

    // 1. Check unsuccessful terminal states
    if (isUnsuccessfulTerminalStatus(norm)) {
        return { index: 4, isUnsuccessful: true, terminalReason: getUnsuccessfulTerminalReason(norm) };
    }

    // 2. Closed / Done
    if (norm === 'closed' || norm === 'done' || norm === 'complete' || norm === 'completed') {
        return { index: 4, isUnsuccessful: false };
    }

    // 3. Resolved / Fixed
    if (norm === 'resolved' || norm === 'fixed' || norm.includes('resolve') || norm.includes('fix')) {
        return { index: 3, isUnsuccessful: false };
    }

    // 4. Awaiting customer / customer ack
    if (
        norm === 'waiting on customer' ||
        norm === 'waiting for customer' ||
        norm === 'waiting on customer ack' ||
        norm === 'waiting for customer ack' ||
        norm.includes('waiting on customer') ||
        norm.includes('waiting for customer') ||
        norm.includes('customer ack')
    ) {
        return { index: 2, isUnsuccessful: false };
    }

    // 5. In Progress & approvals
    if (
        norm === 'in progress' ||
        norm === 'waiting on engineering' ||
        norm === 'pending 3p approval' ||
        norm === 'pending bu approval' ||
        norm === 'pending trade compliance approval' ||
        norm.includes('progress') ||
        norm.includes('investigation') ||
        norm.includes('engineering') ||
        norm.includes('approval')
    ) {
        return { index: 1, isUnsuccessful: false };
    }

    // 6. Submitted
    if (norm === 'new' || norm === 'open' || norm === 'submitted' || norm === 'created') {
        return { index: 0, isUnsuccessful: false };
    }

    // Fallbacks using Jira statusCategory
    const cat = (statusCategoryKey || statusCategory || '').toLowerCase();
    if (cat === 'done' || isClosedOrResolvedStatus(norm, cat)) {
        if (norm.includes('resolve') || norm.includes('fix')) {
            return { index: 3, isUnsuccessful: false };
        }
        return { index: 4, isUnsuccessful: false };
    }

    if (cat === 'new') {
        return { index: 0, isUnsuccessful: false };
    }

    // Default to In Progress for active or unknown statuses
    return { index: 1, isUnsuccessful: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// Eval Request Stage Index Resolver
// ─────────────────────────────────────────────────────────────────────────────

export function resolveEvalStageIndex(
    status: string,
    statusCategoryKey?: string,
    statusCategory?: string
): { index: number; isUnsuccessful: boolean; terminalReason?: string } {
    const norm = (status || '').trim().toLowerCase().replace(/\s+/g, ' ');

    // 1. Unsuccessful terminal states
    if (isUnsuccessfulTerminalStatus(norm)) {
        return { index: 7, isUnsuccessful: true, terminalReason: getUnsuccessfulTerminalReason(norm) };
    }

    // 2. Closed / Done
    if (norm === 'closed' || norm === 'done' || norm === 'complete' || norm === 'completed') {
        return { index: 7, isUnsuccessful: false };
    }

    // 3. Resolved / Fixed
    if (norm === 'resolved' || norm === 'fixed' || norm.includes('resolve') || norm.includes('fix')) {
        return { index: 6, isUnsuccessful: false };
    }

    // 4. Awaiting Your Response (rework, more info, customer ack, waiting for customer)
    if (
        norm === "more info req'd" ||
        norm === 'more info reqd' ||
        norm.includes('more info') ||
        norm === 'sent back to requestor for rework' ||
        norm.includes('rework') ||
        norm === 'gtc awaiting information' ||
        norm.includes('gtc awaiting') ||
        norm === 'waiting for customer' ||
        norm === 'waiting on customer' ||
        norm === 'waiting on customer ack' ||
        norm === 'waiting for customer ack' ||
        norm.includes('customer ack') ||
        norm.includes('waiting on customer') ||
        norm.includes('waiting for customer')
    ) {
        return { index: 5, isUnsuccessful: false };
    }

    // 5. In Progress / Evaluation
    // Note: 'trade compliance approved' signals transition out of approval into evaluation
    if (
        norm === 'trade compliance approved' ||
        norm.includes('trade compliance approved') ||
        norm.includes('gtc approved') ||
        norm === 'in progress' ||
        norm.includes('evaluation') ||
        norm.includes('eval in progress') ||
        norm.includes('license setup') ||
        norm === 'waiting on engineering'
    ) {
        return { index: 4, isUnsuccessful: false };
    }

    // 6. Trade Compliance Approval
    if (
        norm === 'pending trade compliance approval' ||
        norm === 'trade compliance approval' ||
        norm.includes('trade compliance') ||
        norm.includes('gtc') ||
        norm === 'pending product approval' ||
        norm.includes('product approval')
    ) {
        return { index: 3, isUnsuccessful: false };
    }

    // 7. BU Approval
    if (
        norm === 'pending bu approval' ||
        norm === 'bu approval' ||
        norm.includes('bu approval') ||
        norm.includes('business unit') ||
        norm === 'pending bu'
    ) {
        return { index: 2, isUnsuccessful: false };
    }

    // 8. Initial Review
    if (
        norm === 'initial review' ||
        norm === 'under review' ||
        norm === 'in review' ||
        norm === 'review' ||
        norm.includes('initial review') ||
        norm.includes('under initial review') ||
        norm.includes('pending initial review') ||
        norm.includes('pending review') ||
        norm === 'pending 3p approval' ||
        norm === '3p approval' ||
        norm.includes('3p approval') ||
        norm === 'pending 3rd party approval' ||
        norm === '3rd party approval' ||
        norm.includes('3rd party approval') ||
        norm === 'resubmitted for review' ||
        norm.includes('resubmitted')
    ) {
        return { index: 1, isUnsuccessful: false };
    }

    // 9. Submitted
    if (norm === 'new' || norm === 'open' || norm === 'submitted' || norm === 'created') {
        return { index: 0, isUnsuccessful: false };
    }

    // Fallbacks using Jira statusCategory
    const cat = (statusCategoryKey || statusCategory || '').toLowerCase();
    if (cat === 'done' || isClosedOrResolvedStatus(norm, cat)) {
        if (norm.includes('resolve') || norm.includes('fix')) {
            return { index: 6, isUnsuccessful: false };
        }
        return { index: 7, isUnsuccessful: false };
    }

    if (cat === 'new') {
        return { index: 0, isUnsuccessful: false };
    }

    return { index: 4, isUnsuccessful: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// Stage Duration Calculation
// ─────────────────────────────────────────────────────────────────────────────

export interface StageDurationInfo {
    stageId: string;
    stageIndex: number;
    durationMs: number;
    currentVisitDurationMs: number;
    hasVisits: boolean;
    hasMultipleVisits: boolean;
}

export function calculateLifecycleStageDurations(params: {
    ticket: TicketData;
    stageConfigs: LifecycleStageConfig[];
    lifecycleType: 'support' | 'eval';
    transitions?: StatusTransition[];
    daysInStatus?: number | null;
    now?: number;
}): Record<string, StageDurationInfo> {
    const { ticket, stageConfigs, lifecycleType, transitions, daysInStatus, now = Date.now() } = params;

    const result: Record<string, StageDurationInfo> = {};
    stageConfigs.forEach((cfg, idx) => {
        result[cfg.id] = {
            stageId: cfg.id,
            stageIndex: idx,
            durationMs: 0,
            currentVisitDurationMs: 0,
            hasVisits: false,
            hasMultipleVisits: false,
        };
    });

    const getStageIndex = (status: string): number => {
        if (lifecycleType === 'support') {
            return resolveSupportStageIndex(status, ticket.statusCategoryKey, ticket.statusCategory).index;
        }
        return resolveEvalStageIndex(status, ticket.statusCategoryKey, ticket.statusCategory).index;
    };

    const validTransitions = (transitions || [])
        .filter((t) => t && t.timestamp && !isNaN(new Date(t.timestamp).getTime()))
        .map((t) => ({
            fromStatus: (t.fromStatus || '').trim(),
            toStatus: (t.toStatus || '').trim(),
            time: new Date(t.timestamp).getTime(),
        }))
        .sort((a, b) => a.time - b.time);

    const createdAtMs = ticket.timeline?.createdAt
        ? new Date(ticket.timeline.createdAt).getTime()
        : NaN;

    interface StatusInterval {
        status: string;
        start: number;
        end: number;
    }
    const intervals: StatusInterval[] = [];

    if (validTransitions.length === 0) {
        if (!isNaN(createdAtMs)) {
            intervals.push({
                status: ticket.status || 'Open',
                start: createdAtMs,
                end: now,
            });
        } else if (typeof daysInStatus === 'number') {
            const simulatedStart = Math.max(0, now - daysInStatus * 24 * 60 * 60 * 1000);
            intervals.push({
                status: ticket.status || 'Open',
                start: simulatedStart,
                end: now,
            });
        }
    } else {
        const initialStatus = validTransitions[0].fromStatus || 'New';
        const firstTransTime = validTransitions[0].time;
        const initialStart = !isNaN(createdAtMs) ? Math.min(createdAtMs, firstTransTime) : firstTransTime;

        if (firstTransTime >= initialStart) {
            intervals.push({
                status: initialStatus,
                start: initialStart,
                end: firstTransTime,
            });
        }

        for (let i = 0; i < validTransitions.length; i++) {
            const currentTrans = validTransitions[i];
            const nextTrans = validTransitions[i + 1];
            const start = currentTrans.time;
            const end = nextTrans ? nextTrans.time : now;

            if (end >= start) {
                intervals.push({
                    status: currentTrans.toStatus,
                    start,
                    end,
                });
            }
        }
    }

    if (intervals.length === 0) {
        return result;
    }

    interface StageVisit {
        stageIndex: number;
        stageId: string;
        start: number;
        end: number;
        isOngoing: boolean;
    }
    const visits: StageVisit[] = [];

    for (let i = 0; i < intervals.length; i++) {
        const interval = intervals[i];
        const sIndex = getStageIndex(interval.status);
        if (sIndex < 0 || sIndex >= stageConfigs.length) continue;
        const sId = stageConfigs[sIndex].id;
        const isLastInterval = i === intervals.length - 1;

        const prevVisit = visits[visits.length - 1];
        if (prevVisit && prevVisit.stageIndex === sIndex) {
            prevVisit.end = interval.end;
            if (isLastInterval) {
                prevVisit.isOngoing = true;
            }
        } else {
            visits.push({
                stageIndex: sIndex,
                stageId: sId,
                start: interval.start,
                end: interval.end,
                isOngoing: isLastInterval,
            });
        }
    }

    const visitsByStage: Record<string, StageVisit[]> = {};
    visits.forEach((v) => {
        if (!visitsByStage[v.stageId]) {
            visitsByStage[v.stageId] = [];
        }
        visitsByStage[v.stageId].push(v);
    });

    Object.keys(visitsByStage).forEach((sId) => {
        const stageVisits = visitsByStage[sId];
        let totalMs = 0;
        stageVisits.forEach((v) => {
            totalMs += Math.max(0, v.end - v.start);
        });

        const latestVisit = stageVisits[stageVisits.length - 1];
        const currentVisitMs = latestVisit ? Math.max(0, latestVisit.end - latestVisit.start) : 0;

        if (result[sId]) {
            result[sId].durationMs = totalMs;
            result[sId].currentVisitDurationMs = currentVisitMs;
            result[sId].hasVisits = stageVisits.length > 0;
            result[sId].hasMultipleVisits = stageVisits.length > 1;
        }
    });

    return result;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Lifecycle Resolver
// ─────────────────────────────────────────────────────────────────────────────

export interface ResolveLifecycleParams {
    ticket: TicketData;
    daysInStatus?: number | null;
    statusHistory?: StatusTransition[];
    changelog?: any;
    evalRequestTypeId?: string;
    gfEvalRequestTypeId?: string;
    now?: number;
}

export function resolveLifecycle(params: ResolveLifecycleParams): LifecycleResolution | null {
    const { ticket, evalRequestTypeId, gfEvalRequestTypeId, now = Date.now() } = params;
    const lifecycleType = getLifecycleType(ticket, evalRequestTypeId, gfEvalRequestTypeId);

    if (lifecycleType === 'unsupported') {
        return null;
    }

    const rawStatus = ticket.status || 'Open';
    const isReopened = isReopenedStatus(rawStatus);
    const daysInStatus =
        typeof ticket.daysInStatus === 'number'
            ? ticket.daysInStatus
            : typeof params.daysInStatus === 'number'
            ? params.daysInStatus
            : null;

    const transitions: StatusTransition[] =
        params.statusHistory ||
        ticket.statusHistory ||
        (Array.isArray(params.changelog) || params.changelog?.histories
            ? extractTransitions(params.changelog)
            : []);

    function extractTransitions(raw: any): StatusTransition[] {
        const histories = Array.isArray(raw) ? raw : raw?.histories || raw?.values || [];
        const res: StatusTransition[] = [];
        if (!Array.isArray(histories)) return res;
        for (const h of histories) {
            const created = h?.created || h?.timestamp;
            const items = Array.isArray(h?.items) ? h.items : [];
            for (const item of items) {
                if (item?.field === 'status') {
                    res.push({
                        fromStatus: item.fromString || item.from || '',
                        toStatus: item.toString || item.to || '',
                        timestamp: created,
                    });
                }
            }
        }
        res.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        return res;
    }

    const hasTransitionHistory = transitions.some(
        (t) => t && t.timestamp && !isNaN(new Date(t.timestamp).getTime())
    );

    if (lifecycleType === 'support') {
        const stageConfigs = SUPPORT_LIFECYCLE_STAGES;
        let activeIndex = 0;
        let isUnsuccessful = false;
        let terminalReason: string | undefined;

        if (isReopened) {
            activeIndex = 1;
        } else {
            const resolved = resolveSupportStageIndex(
                rawStatus,
                ticket.statusCategoryKey,
                ticket.statusCategory
            );
            activeIndex = resolved.index;
            isUnsuccessful = resolved.isUnsuccessful;
            terminalReason = resolved.terminalReason;
        }

        const durations = calculateLifecycleStageDurations({
            ticket,
            stageConfigs,
            lifecycleType: 'support',
            transitions,
            daysInStatus,
            now,
        });

        const stages: ResolvedLifecycleStage[] = stageConfigs.map((cfg, idx) => {
            let state: StageState = 'upcoming';
            let isCurrentReopened = false;
            let isCurrentUnsuccessful = false;
            let supportingText = 'Not started';
            let timestamp: string | undefined;
            let contextualInfo: string | undefined;

            if (idx < activeIndex) {
                state = 'completed';
            } else if (idx === activeIndex) {
                if (cfg.id === 'closed' && !isUnsuccessful) {
                    // Closed successfully: use a completed state for the final stage (Prompt 3 specification)
                    state = 'completed';
                } else {
                    state = 'current';
                    if (isReopened) isCurrentReopened = true;
                    if (isUnsuccessful) isCurrentUnsuccessful = true;
                }
            } else {
                state = 'upcoming';
            }

            const stageDuration = durations[cfg.id];
            let durationText: string;

            if (state === 'upcoming') {
                durationText = 'Not started';
            } else if (state === 'current') {
                if (cfg.id === 'closed') {
                    durationText = isUnsuccessful
                        ? `Case closed (${terminalReason || 'Declined'})`
                        : 'Completed';
                } else if (stageDuration?.hasVisits) {
                    const elapsed = formatStageDuration(stageDuration.currentVisitDurationMs);
                    if (stageDuration.hasMultipleVisits || isReopened) {
                        const total = formatStageDuration(stageDuration.durationMs);
                        durationText = `Time spent: ${elapsed} (Total: ${total})`;
                    } else {
                        durationText = `Time spent: ${elapsed}`;
                    }
                } else if (typeof daysInStatus === 'number') {
                    durationText = `Time spent: ${daysInStatus} day${daysInStatus === 1 ? '' : 's'}`;
                } else {
                    durationText = 'Duration unavailable';
                }
            } else {
                // Completed stage
                if (cfg.id === 'closed') {
                    durationText = isUnsuccessful
                        ? `Case closed (${terminalReason || 'Declined'})`
                        : 'Completed';
                } else if (stageDuration?.hasVisits && stageDuration.durationMs >= 0) {
                    durationText = `Time spent: ${formatStageDuration(stageDuration.durationMs)}`;
                } else if (hasTransitionHistory && cfg.id === 'resolved' && activeIndex === stageConfigs.length - 1 && !isUnsuccessful) {
                    // When ticket is successfully closed directly without an intermediate "Resolved" status,
                    // resolution occurred upon closure (< 1 hour).
                    durationText = 'Time spent: Less than 1 hour';
                } else if (hasTransitionHistory) {
                    durationText = 'Step Skipped';
                } else {
                    durationText = 'Duration unavailable';
                }
            }

            // Determine supporting texts and timestamps per stage
            if (cfg.id === 'submitted') {
                timestamp = ticket.timeline?.createdAt;
                supportingText = timestamp || 'Submitted';
            } else if (cfg.id === 'in_progress') {
                if (state === 'current') {
                    supportingText = isReopened ? 'Reopened — Under investigation' : 'Under investigation';
                } else if (state === 'completed') {
                    supportingText = 'Investigation completed';
                }
            } else if (cfg.id === 'awaiting_response') {
                if (state === 'current') {
                    const norm = rawStatus.toLowerCase().replace(/\s+/g, ' ');
                    supportingText = norm.includes('ack')
                        ? 'Waiting for your confirmation'
                        : 'Waiting for your reply';
                    contextualInfo = getCustomerStatusExplanation(rawStatus);
                } else if (state === 'completed') {
                    supportingText = 'Response provided';
                }
            } else if (cfg.id === 'resolved') {
                if (state === 'current' || state === 'completed') {
                    timestamp = ticket.timeline?.closedAt;
                    supportingText = timestamp ? `Resolved on ${timestamp}` : 'Resolved';
                }
            } else if (cfg.id === 'closed') {
                if (state === 'current' || state === 'completed') {
                    timestamp = ticket.timeline?.closedAt;
                    if (isUnsuccessful) {
                        supportingText = `Case closed (${terminalReason || 'Declined'})`;
                    } else if (timestamp) {
                        supportingText = `Closed on ${timestamp}`;
                    } else {
                        supportingText = 'Case closed';
                    }
                }
            }

            return {
                id: cfg.id,
                label: cfg.label,
                description: cfg.description,
                iconName: cfg.iconName,
                state,
                isReopened: isCurrentReopened,
                isUnsuccessful: isCurrentUnsuccessful,
                terminalReason: isCurrentUnsuccessful ? terminalReason : undefined,
                timestamp,
                supportingText,
                contextualInfo,
                durationText,
                durationMs: stageDuration?.durationMs,
                currentVisitDurationMs: stageDuration?.currentVisitDurationMs,
            };
        });

        const activeStage = stages[activeIndex] || stages[0];
        let currentStageLabel = activeStage.label;
        if (isReopened) {
            currentStageLabel = `${activeStage.label} (Reopened)`;
        } else if (isUnsuccessful && terminalReason) {
            currentStageLabel = `Closed (${terminalReason})`;
        }

        return {
            lifecycleType,
            stages,
            currentStageLabel,
            isReopened,
            isUnsuccessful,
            terminalReason,
        };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Eval Request Lifecycle Resolution
    // ─────────────────────────────────────────────────────────────────────────
    const stageConfigs = EVAL_LIFECYCLE_STAGES;
    let activeIndex = 0;
    let isUnsuccessful = false;
    let terminalReason: string | undefined;

    if (isReopened) {
        activeIndex = 4;
    } else {
        const resolved = resolveEvalStageIndex(
            rawStatus,
            ticket.statusCategoryKey,
            ticket.statusCategory
        );
        activeIndex = resolved.index;
        isUnsuccessful = resolved.isUnsuccessful;
        terminalReason = resolved.terminalReason;
    }

    const durations = calculateLifecycleStageDurations({
        ticket,
        stageConfigs,
        lifecycleType: 'eval',
        transitions,
        daysInStatus,
        now,
    });

    const stages: ResolvedLifecycleStage[] = stageConfigs.map((cfg, idx) => {
        let state: StageState = 'upcoming';
        let isCurrentReopened = false;
        let isCurrentUnsuccessful = false;
        let supportingText = 'Not started';
        let timestamp: string | undefined;
        let contextualInfo: string | undefined;

        if (idx < activeIndex) {
            state = 'completed';
        } else if (idx === activeIndex) {
            if (cfg.id === 'closed' && !isUnsuccessful) {
                // Closed successfully: use a completed state for the final stage
                state = 'completed';
            } else {
                state = 'current';
                if (isReopened) isCurrentReopened = true;
                if (isUnsuccessful) isCurrentUnsuccessful = true;
            }
        } else {
            state = 'upcoming';
        }

        const stageDuration = durations[cfg.id];
        let durationText: string;

        if (state === 'upcoming') {
            durationText = 'Not started';
        } else if (state === 'current') {
            if (cfg.id === 'closed') {
                durationText = isUnsuccessful
                    ? `Case closed (${terminalReason || 'Declined'})`
                    : 'Completed';
            } else if (stageDuration?.hasVisits) {
                const elapsed = formatStageDuration(stageDuration.currentVisitDurationMs);
                if (stageDuration.hasMultipleVisits || isReopened) {
                    const total = formatStageDuration(stageDuration.durationMs);
                    durationText = `Time spent: ${elapsed} (Total: ${total})`;
                } else {
                    durationText = `Time spent: ${elapsed}`;
                }
            } else if (typeof daysInStatus === 'number') {
                durationText = `Time spent: ${daysInStatus} day${daysInStatus === 1 ? '' : 's'}`;
            } else {
                durationText = 'Duration unavailable';
            }
        } else {
            // Completed stage
            if (cfg.id === 'closed') {
                durationText = isUnsuccessful
                    ? `Case closed (${terminalReason || 'Declined'})`
                    : 'Completed';
            } else if (stageDuration?.hasVisits && stageDuration.durationMs >= 0) {
                durationText = `Time spent: ${formatStageDuration(stageDuration.durationMs)}`;
            } else if (hasTransitionHistory && cfg.id === 'resolved' && activeIndex === stageConfigs.length - 1 && !isUnsuccessful) {
                // When ticket is successfully closed directly without an intermediate "Resolved" status,
                // resolution occurred upon closure (< 1 hour).
                durationText = 'Time spent: Less than 1 hour';
            } else if (hasTransitionHistory) {
                durationText = 'Step Skipped';
            } else {
                durationText = 'Duration unavailable';
            }
        }

        if (cfg.id === 'submitted') {
            timestamp = ticket.timeline?.createdAt;
            supportingText = timestamp || 'Submitted';
        } else if (cfg.id === 'initial_review') {
            if (state === 'current') {
                const norm = rawStatus.toLowerCase().replace(/\s+/g, ' ');
                if (norm.includes('3p') || norm.includes('3rd party')) {
                    supportingText =
                        typeof daysInStatus === 'number'
                            ? `Pending for ${daysInStatus} day${daysInStatus === 1 ? '' : 's'}`
                            : 'Awaiting 3P approval';
                } else {
                    supportingText = 'Under initial review';
                }
            } else if (state === 'completed') {
                supportingText = 'Initial review completed';
            }
        } else if (cfg.id === 'bu_approval') {
            if (state === 'current') {
                supportingText =
                    typeof daysInStatus === 'number'
                        ? `Pending for ${daysInStatus} day${daysInStatus === 1 ? '' : 's'}`
                        : 'Awaiting approval';
            } else if (state === 'completed') {
                supportingText = 'BU approval completed';
            }
        } else if (cfg.id === 'trade_compliance_approval') {
            if (state === 'current') {
                supportingText =
                    typeof daysInStatus === 'number'
                        ? `Pending for ${daysInStatus} day${daysInStatus === 1 ? '' : 's'}`
                        : 'Awaiting approval';
            } else if (state === 'completed') {
                supportingText = 'Trade compliance approved';
            }
        } else if (cfg.id === 'in_progress_evaluation') {
            if (state === 'current') {
                supportingText = isReopened
                    ? 'Reopened — License setup in progress'
                    : 'License setup & evaluation in progress';
            } else if (state === 'completed') {
                supportingText = 'Evaluation completed';
            }
        } else if (cfg.id === 'awaiting_response') {
            if (state === 'current') {
                const norm = rawStatus.toLowerCase().replace(/\s+/g, ' ');
                if (norm.includes('rework')) {
                    supportingText = 'Action required: request sent back for rework';
                    contextualInfo =
                        'Please review requested changes and update your evaluation request details.';
                } else if (norm.includes('more info') || norm.includes('gtc awaiting')) {
                    supportingText = 'Action required: additional info needed';
                    contextualInfo =
                        'Trade compliance team requires more information before they can proceed.';
                } else {
                    supportingText = 'Waiting for your reply';
                    contextualInfo = getCustomerStatusExplanation(rawStatus);
                }
            } else if (state === 'completed') {
                supportingText = 'Response provided';
            }
        } else if (cfg.id === 'resolved') {
            if (state === 'current' || state === 'completed') {
                timestamp = ticket.timeline?.closedAt;
                supportingText = timestamp ? `Resolved on ${timestamp}` : 'Resolved';
            }
        } else if (cfg.id === 'closed') {
            if (state === 'current' || state === 'completed') {
                timestamp = ticket.timeline?.closedAt;
                if (isUnsuccessful) {
                    supportingText = `Case closed (${terminalReason || 'Declined'})`;
                } else if (timestamp) {
                    supportingText = `Closed on ${timestamp}`;
                } else {
                    supportingText = 'Case closed';
                }
            }
        }

        return {
            id: cfg.id,
            label: cfg.label,
            description: cfg.description,
            iconName: cfg.iconName,
            state,
            isReopened: isCurrentReopened,
            isUnsuccessful: isCurrentUnsuccessful,
            terminalReason: isCurrentUnsuccessful ? terminalReason : undefined,
            timestamp,
            supportingText,
            contextualInfo,
            durationText,
            durationMs: stageDuration?.durationMs,
            currentVisitDurationMs: stageDuration?.currentVisitDurationMs,
        };
    });

    const activeStage = stages[activeIndex] || stages[0];
    let currentStageLabel = activeStage.label;
    if (isReopened) {
        currentStageLabel = `${activeStage.label} (Reopened)`;
    } else if (isUnsuccessful && terminalReason) {
        currentStageLabel = `Closed (${terminalReason})`;
    }

    return {
        lifecycleType,
        stages,
        currentStageLabel,
        isReopened,
        isUnsuccessful,
        terminalReason,
    };
}
