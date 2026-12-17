import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { TicketLifecycleTracker } from '@/components/tickets/TicketLifecycleTracker';
import { TicketData, StatusTransition } from '@/components/tickets/types';
import {
    resolveLifecycle,
    formatStageDuration,
    SUPPORT_LIFECYCLE_STAGES,
    EVAL_LIFECYCLE_STAGES,
} from '@/components/tickets/lifecycleConfig';

const baseTicket: TicketData = {
    id: 'UN-100',
    title: 'Test Support Request',
    summary: 'Test Support Request',
    status: 'Open',
    priority: 'Medium',
    assignee: { initials: 'JD', name: 'John Doe', backgroundColor: '#333' },
    submitter: 'Jane Doe',
    requester: 'Jane Doe',
    organization: 'Acme Corp',
    watchers: [],
    tags: [],
    timeline: {
        createdAt: '2026-10-20T08:00:00.000Z',
        updatedAt: '2026-10-28T14:00:00.000Z',
        closedAt: undefined,
    },
    insights: {
        relatedTickets: 0,
        knowledgeBaseArticles: 0,
        attachmentsCount: 0,
    },
    description: '<p>Test issue description</p>',
    messages: [],
    requestType: 'Support Request',
};

describe('Duration Formatting Utility (formatStageDuration)', () => {
    test('formats less than one hour', () => {
        expect(formatStageDuration(0)).toBe('Less than 1 hour');
        expect(formatStageDuration(30 * 60 * 1000)).toBe('Less than 1 hour');
        expect(formatStageDuration(59 * 60 * 1000)).toBe('Less than 1 hour');
    });

    test('formats exactly one hour (singular)', () => {
        expect(formatStageDuration(60 * 60 * 1000)).toBe('1 hour');
    });

    test('formats multiple hours (plural)', () => {
        expect(formatStageDuration(2 * 60 * 60 * 1000)).toBe('2 hours');
        expect(formatStageDuration(6 * 60 * 60 * 1000)).toBe('6 hours');
        expect(formatStageDuration(23 * 60 * 60 * 1000)).toBe('23 hours');
    });

    test('formats exactly one day (singular)', () => {
        expect(formatStageDuration(24 * 60 * 60 * 1000)).toBe('1 day');
    });

    test('formats multiple days (plural)', () => {
        expect(formatStageDuration(2 * 24 * 60 * 60 * 1000)).toBe('2 days');
        expect(formatStageDuration(5 * 24 * 60 * 60 * 1000)).toBe('5 days');
        expect(formatStageDuration(6 * 24 * 60 * 60 * 1000)).toBe('6 days');
    });

    test('formats weeks and days (singular and plural combinations)', () => {
        expect(formatStageDuration(7 * 24 * 60 * 60 * 1000)).toBe('1 week');
        expect(formatStageDuration(8 * 24 * 60 * 60 * 1000)).toBe('1 week, 1 day');
        expect(formatStageDuration(9 * 24 * 60 * 60 * 1000)).toBe('1 week, 2 days');
        expect(formatStageDuration(14 * 24 * 60 * 60 * 1000)).toBe('2 weeks');
        expect(formatStageDuration(20 * 24 * 60 * 60 * 1000)).toBe('2 weeks, 6 days');
    });

    test('formats longer durations (months and days)', () => {
        expect(formatStageDuration(30 * 24 * 60 * 60 * 1000)).toBe('1 month');
        expect(formatStageDuration(34 * 24 * 60 * 60 * 1000)).toBe('1 month, 4 days');
        expect(formatStageDuration(64 * 24 * 60 * 60 * 1000)).toBe('2 months, 4 days');
    });

    test('handles negative and NaN values safely', () => {
        expect(formatStageDuration(-5000)).toBe('Less than 1 hour');
        expect(formatStageDuration(NaN)).toBe('Less than 1 hour');
    });
});

describe('TicketLifecycleTracker - Stage Duration Calculations', () => {
    const T0 = new Date('2026-10-20T08:00:00.000Z').getTime();
    const day = 24 * 60 * 60 * 1000;

    test('1. calculates correct duration between consecutive status transitions', () => {
        const transitions: StatusTransition[] = [
            {
                fromStatus: 'Open',
                toStatus: 'In Progress',
                timestamp: new Date(T0 + 2 * day).toISOString(), // 2 days in Submitted
            },
            {
                fromStatus: 'In Progress',
                toStatus: 'Waiting on Customer',
                timestamp: new Date(T0 + 7 * day).toISOString(), // 5 days in In Progress
            },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Waiting on Customer',
            statusHistory: transitions,
        };

        const now = T0 + 10 * day; // currently 3 days in Waiting on Customer
        const result = resolveLifecycle({ ticket, now });

        expect(result).not.toBeNull();
        const stages = result!.stages;

        // Stage 0: Submitted (completed)
        expect(stages[0].label).toBe('Submitted');
        expect(stages[0].state).toBe('completed');
        expect(stages[0].durationText).toBe('Time spent: 2 days');

        // Stage 1: In Progress (completed)
        expect(stages[1].label).toBe('In Progress');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Time spent: 5 days');

        // Stage 2: Awaiting Your Response (current)
        expect(stages[2].label).toBe('Awaiting Your Response');
        expect(stages[2].state).toBe('current');
        expect(stages[2].durationText).toBe('Time spent: 3 days');

        // Stage 3 & 4: Upcoming
        expect(stages[3].label).toBe('Resolved');
        expect(stages[3].state).toBe('upcoming');
        expect(stages[3].durationText).toBe('Not started');

        expect(stages[4].label).toBe('Closed');
        expect(stages[4].state).toBe('upcoming');
        expect(stages[4].durationText).toBe('Not started');
    });

    test('2. merges multiple Jira statuses mapping to the same lifecycle stage without double-counting', () => {
        const transitions: StatusTransition[] = [
            {
                fromStatus: 'Open',
                toStatus: 'In Progress',
                timestamp: new Date(T0 + 1 * day).toISOString(), // 1 day in Submitted
            },
            {
                fromStatus: 'In Progress',
                toStatus: 'Waiting on Engineering',
                timestamp: new Date(T0 + 4 * day).toISOString(), // 3 days in In Progress (sub-status 1)
            },
            {
                fromStatus: 'Waiting on Engineering',
                toStatus: 'Waiting on Customer',
                timestamp: new Date(T0 + 7 * day).toISOString(), // 3 days in Waiting on Engineering (sub-status 2)
            },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Waiting on Customer',
            statusHistory: transitions,
        };

        const result = resolveLifecycle({ ticket, now: T0 + 8 * day });
        const stages = result!.stages;

        // Stage 0: Submitted = 1 day
        expect(stages[0].durationText).toBe('Time spent: 1 day');

        // Stage 1: In Progress = 3d + 3d = 6 days merged contiguous interval
        expect(stages[1].durationText).toBe('Time spent: 6 days');
        expect(stages[1].durationMs).toBe(6 * day);
    });

    test('3. correctly handles completed Support Request lifecycle durations ending in Closed', () => {
        const transitions: StatusTransition[] = [
            { fromStatus: 'New', toStatus: 'In Progress', timestamp: new Date(T0 + 2 * day).toISOString() },
            { fromStatus: 'In Progress', toStatus: 'Waiting on Customer', timestamp: new Date(T0 + 7 * day).toISOString() },
            { fromStatus: 'Waiting on Customer', toStatus: 'Resolved', timestamp: new Date(T0 + 10 * day).toISOString() },
            { fromStatus: 'Resolved', toStatus: 'Closed', timestamp: new Date(T0 + 11 * day).toISOString() },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Closed',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                closedAt: new Date(T0 + 11 * day).toISOString(),
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 15 * day });
        const stages = result!.stages;

        expect(stages[0].durationText).toBe('Time spent: 2 days');
        expect(stages[1].durationText).toBe('Time spent: 5 days');
        expect(stages[2].durationText).toBe('Time spent: 3 days');
        expect(stages[3].durationText).toBe('Time spent: 1 day');
        expect(stages[4].durationText).toBe('Completed');
    });

    test('4. calculates individual Eval Request approval-stage durations including Initial Review, BU Approval, and Trade Compliance', () => {
        // Complete Eval workflow transitions:
        // Submitted (New) -> Initial Review (2 days) -> BU Approval (3 days) -> Trade Compliance Approval (33 days = 1 month, 3 days) -> Evaluation / In Progress (ongoing 5 days)
        const transitions: StatusTransition[] = [
            { fromStatus: 'New', toStatus: 'Initial Review', timestamp: new Date(T0 + 1 * day).toISOString() }, // 1d in Submitted
            { fromStatus: 'Initial Review', toStatus: 'BU Approval', timestamp: new Date(T0 + 3 * day).toISOString() }, // 2d in Initial Review
            { fromStatus: 'BU Approval', toStatus: 'Pending Trade Compliance Approval', timestamp: new Date(T0 + 6 * day).toISOString() }, // 3d in BU Approval
            { fromStatus: 'Pending Trade Compliance Approval', toStatus: 'Trade Compliance Approved', timestamp: new Date(T0 + 39 * day).toISOString() }, // 33d (1 month, 3 days) in Trade Compliance
            { fromStatus: 'Trade Compliance Approved', toStatus: 'In Progress', timestamp: new Date(T0 + 40 * day).toISOString() }, // 1d in Trade Compliance Approved (sub-status of eval)
        ];

        const evalTicket: TicketData = {
            ...baseTicket,
            requestType: 'Eval License Request',
            status: 'In Progress',
            statusHistory: transitions,
        };

        const now = T0 + 44 * day; // 4 days in In Progress (total 5 days in In Progress / Evaluation)
        const result = resolveLifecycle({ ticket: evalTicket, now });
        const stages = result!.stages;

        // Stage 0: Submitted: 1 day
        expect(stages[0].id).toBe('submitted');
        expect(stages[0].durationText).toBe('Time spent: 1 day');

        // Stage 1: Initial Review (distinct stage): 2 days
        expect(stages[1].id).toBe('initial_review');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Time spent: 2 days');

        // Stage 2: BU Approval (distinct approval stage): 3 days
        expect(stages[2].id).toBe('bu_approval');
        expect(stages[2].state).toBe('completed');
        expect(stages[2].durationText).toBe('Time spent: 3 days');

        // Stage 3: Trade Compliance Approval (distinct approval stage): 1 month, 3 days (33 days)
        expect(stages[3].id).toBe('trade_compliance_approval');
        expect(stages[3].state).toBe('completed');
        expect(stages[3].durationText).toBe('Time spent: 1 month, 3 days');

        // Stage 4: In Progress / Evaluation (current active): Trade Compliance Approved (1d) + In Progress (4d) = 5 days
        expect(stages[4].id).toBe('in_progress_evaluation');
        expect(stages[4].state).toBe('current');
        expect(stages[4].durationText).toBe('Time spent: 5 days');
    });

    test('5. calculates cumulative duration when a ticket revisits a stage', () => {
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'In Progress', timestamp: new Date(T0 + 1 * day).toISOString() },
            { fromStatus: 'In Progress', toStatus: 'Waiting for Customer', timestamp: new Date(T0 + 4 * day).toISOString() }, // 3d
            { fromStatus: 'Waiting for Customer', toStatus: 'In Progress', timestamp: new Date(T0 + 6 * day).toISOString() }, // 2d in Awaiting Response
            { fromStatus: 'In Progress', toStatus: 'Resolved', timestamp: new Date(T0 + 10 * day).toISOString() }, // 4d second visit to In Progress
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Resolved',
            statusHistory: transitions,
        };

        const result = resolveLifecycle({ ticket, now: T0 + 12 * day });
        const stages = result!.stages;

        // Cumulative duration for In Progress: 3 days + 4 days = 7 days (1 week)
        expect(stages[1].label).toBe('In Progress');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Time spent: 1 week');
        expect(stages[1].durationMs).toBe(7 * day);

        // Awaiting Response: 2 days
        expect(stages[2].durationText).toBe('Time spent: 2 days');
        expect(stages[2].durationMs).toBe(2 * day);
    });

    test('6. handles reopened tickets: restarts lifecycle and tracks cumulative duration', () => {
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'In Progress', timestamp: new Date(T0 + 1 * day).toISOString() },
            { fromStatus: 'In Progress', toStatus: 'Resolved', timestamp: new Date(T0 + 4 * day).toISOString() },
            { fromStatus: 'Resolved', toStatus: 'Reopened', timestamp: new Date(T0 + 6 * day).toISOString() },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Reopened',
            statusHistory: transitions,
        };

        const now = T0 + 7 * day; // Reopened 1 day ago
        const result = resolveLifecycle({ ticket, now });

        expect(result!.isReopened).toBe(true);
        const stages = result!.stages;

        // In Progress stage is active, reflecting current visit (1 day) and total cumulative (3d + 1d = 4 days)
        expect(stages[1].id).toBe('in_progress');
        expect(stages[1].state).toBe('current');
        expect(stages[1].isReopened).toBe(true);
        expect(stages[1].durationText).toBe('Time spent: 1 day (Total: 4 days)');

        // Resolved is reset to upcoming because lifecycle restarted
        expect(stages[3].state).toBe('upcoming');
        expect(stages[3].durationText).toBe('Not started');
    });

    test('7. correctly calculates elapsed duration for currently active stage', () => {
        const ticket: TicketData = {
            ...baseTicket,
            status: 'Open',
            statusHistory: [],
            timeline: {
                ...baseTicket.timeline,
                createdAt: new Date(T0).toISOString(),
            },
        };

        // Current time is 3 days after creation, ticket has never transitioned
        const result = resolveLifecycle({ ticket, now: T0 + 3 * day });
        const stages = result!.stages;

        expect(stages[0].state).toBe('current');
        expect(stages[0].durationText).toBe('Time spent: 3 days');
    });

    test('8. displays "Not started" for upcoming stages', () => {
        const ticket: TicketData = {
            ...baseTicket,
            status: 'Open',
            statusHistory: [],
        };

        const result = resolveLifecycle({ ticket, now: T0 + 1 * day });
        expect(result!.stages[1].durationText).toBe('Not started');
        expect(result!.stages[2].durationText).toBe('Not started');
        expect(result!.stages[3].durationText).toBe('Not started');
        expect(result!.stages[4].durationText).toBe('Not started');
    });

    test('9. displays "Duration unavailable" only when transition history is genuinely missing for completed stages', () => {
        const ticket: TicketData = {
            ...baseTicket,
            status: 'Resolved',
            statusHistory: [], // No changelog history available
            timeline: {
                createdAt: undefined as any,
                updatedAt: '2026-10-25T10:00:00Z',
                closedAt: undefined,
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 5 * day });
        const stages = result!.stages;

        // Completed stages with no transition history show "Duration unavailable" without fabricating
        expect(stages[0].state).toBe('completed');
        expect(stages[0].durationText).toBe('Duration unavailable');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Duration unavailable');
    });

    test('10. handles daysInStatus fallback when full changelog is not provided', () => {
        const ticket: TicketData = {
            ...baseTicket,
            status: 'In Progress',
            statusHistory: [],
            daysInStatus: 4,
            timeline: {
                createdAt: undefined as any,
                updatedAt: '2026-10-25T10:00:00Z',
                closedAt: undefined,
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 5 * day });
        const stages = result!.stages;

        expect(stages[1].state).toBe('current');
        expect(stages[1].durationText).toBe('Time spent: 4 days');
    });

    test('11. preserves terminal-state meaning and reason badge for rejected, declined, or cancelled requests', () => {
        const ticket: TicketData = {
            ...baseTicket,
            status: 'Declined',
            statusHistory: [
                { fromStatus: 'New', toStatus: 'Declined', timestamp: new Date(T0 + 1 * day).toISOString() }
            ],
        };

        const result = resolveLifecycle({ ticket, now: T0 + 2 * day });
        expect(result!.isUnsuccessful).toBe(true);
        expect(result!.terminalReason).toBe('Declined');
        const closedStage = result!.stages.find(s => s.id === 'closed')!;
        expect(closedStage.isUnsuccessful).toBe(true);
        expect(closedStage.durationText).toBe('Case closed (Declined)');
    });

    test('12. handles support ticket closed directly from Waiting for customer without intermediate Resolved status', () => {
        // Replicating actual customer workflow:
        // New -> In Progress -> Waiting for customer -> In Progress -> Waiting for customer Ack -> In Progress -> Waiting for customer -> Closed
        const transitions: StatusTransition[] = [
            { fromStatus: 'New', toStatus: 'In Progress', timestamp: '2026-10-30T13:18:12.671018+00:00' },
            { fromStatus: 'In Progress', toStatus: 'Waiting for customer', timestamp: '2026-10-30T13:18:49.338860+00:00' },
            { fromStatus: 'Waiting for customer', toStatus: 'In Progress', timestamp: '2026-10-30T13:19:16.152910+00:00' },
            { fromStatus: 'In Progress', toStatus: 'Waiting for customer Ack', timestamp: '2026-10-30T13:19:28.367168+00:00' },
            { fromStatus: 'Waiting for customer Ack', toStatus: 'In Progress', timestamp: '2026-10-30T13:19:45.045474+00:00' },
            { fromStatus: 'In Progress', toStatus: 'Waiting for customer', timestamp: '2026-10-30T13:20:06.650144+00:00' },
            { fromStatus: 'Waiting for customer', toStatus: 'Closed', timestamp: '2026-10-30T13:20:22.223332+00:00' },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Closed',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                createdAt: '2026-10-30T13:17:19.291859+00:00',
                closedAt: '2026-10-30T13:20:22.223332+00:00',
            },
        };

        const result = resolveLifecycle({ ticket, now: new Date('2026-10-30T13:30:00.000Z').getTime() });
        expect(result).not.toBeNull();
        const stages = result!.stages;

        // All 5 stages should be completed
        expect(stages[0].label).toBe('Submitted');
        expect(stages[0].state).toBe('completed');
        expect(stages[0].durationText).toBe('Time spent: Less than 1 hour');

        expect(stages[1].label).toBe('In Progress');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Time spent: Less than 1 hour');

        expect(stages[2].label).toBe('Awaiting Your Response');
        expect(stages[2].state).toBe('completed');
        expect(stages[2].durationText).toBe('Time spent: Less than 1 hour');

        // Resolved was completed upon direct closure (< 1 hour) instead of "Duration unavailable"
        expect(stages[3].label).toBe('Resolved');
        expect(stages[3].state).toBe('completed');
        expect(stages[3].durationText).toBe('Time spent: Less than 1 hour');

        // Closed is in a completed state (not active with amber border)
        expect(stages[4].label).toBe('Closed');
        expect(stages[4].state).toBe('completed');
        expect(stages[4].durationText).toBe('Completed');
    });

    test('13. displays "Step Skipped" for bypassed stages when transition history exists (e.g. UN-4438)', () => {
        // UN-4438 Eval ticket workflow:
        // Open -> Pending BU Approval (skipping Initial Review)
        // Pending BU Approval -> Pending Trade Compliance Approval
        // Pending Trade Compliance Approval -> TRADE COMPLIANCE APPROVED
        // TRADE COMPLIANCE APPROVED -> In Progress
        // In Progress -> Resolved (skipping Awaiting Your Response)
        const minute = 60 * 1000;
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'Pending BU Approval', timestamp: new Date(T0 + 3 * day).toISOString() },
            { fromStatus: 'Pending BU Approval', toStatus: 'Pending Trade Compliance Approval', timestamp: new Date(T0 + 3 * day + 1 * minute).toISOString() },
            { fromStatus: 'Pending Trade Compliance Approval', toStatus: 'TRADE COMPLIANCE APPROVED', timestamp: new Date(T0 + 3 * day + 2 * minute).toISOString() },
            { fromStatus: 'TRADE COMPLIANCE APPROVED', toStatus: 'In Progress', timestamp: new Date(T0 + 3 * day + 3 * minute).toISOString() },
            { fromStatus: 'In Progress', toStatus: 'Resolved', timestamp: new Date(T0 + 3 * day + 4 * minute).toISOString() },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            id: 'UN-4438',
            requestType: 'Eval License Request',
            status: 'Resolved',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                createdAt: new Date(T0).toISOString(),
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 3 * day + 5 * minute });
        expect(result).not.toBeNull();
        const stages = result!.stages;

        // Stage 0: Submitted
        expect(stages[0].id).toBe('submitted');
        expect(stages[0].state).toBe('completed');
        expect(stages[0].durationText).toBe('Time spent: 3 days');

        // Stage 1: Initial Review was skipped!
        expect(stages[1].id).toBe('initial_review');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Step Skipped');

        // Stage 2: BU Approval
        expect(stages[2].id).toBe('bu_approval');
        expect(stages[2].state).toBe('completed');
        expect(stages[2].durationText).toBe('Time spent: Less than 1 hour');

        // Stage 3: Trade Compliance Approval
        expect(stages[3].id).toBe('trade_compliance_approval');
        expect(stages[3].state).toBe('completed');
        expect(stages[3].durationText).toBe('Time spent: Less than 1 hour');

        // Stage 4: In Progress / Evaluation
        expect(stages[4].id).toBe('in_progress_evaluation');
        expect(stages[4].state).toBe('completed');
        expect(stages[4].durationText).toBe('Time spent: Less than 1 hour');

        // Stage 5: Awaiting Your Response was skipped!
        expect(stages[5].id).toBe('awaiting_response');
        expect(stages[5].state).toBe('completed');
        expect(stages[5].durationText).toBe('Step Skipped');

        // Stage 6: Resolved is active
        expect(stages[6].id).toBe('resolved');
        expect(stages[6].state).toBe('current');
        expect(stages[6].durationText).toBe('Time spent: Less than 1 hour');

        // Stage 7: Closed is upcoming
        expect(stages[7].id).toBe('closed');
        expect(stages[7].state).toBe('upcoming');
        expect(stages[7].durationText).toBe('Not started');
    });

    test('14. displays "Step Skipped" in Support Request when Awaiting Your Response is bypassed', () => {
        // Direct flow: Open -> In Progress -> Resolved -> Closed (no customer response needed)
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'In Progress', timestamp: new Date(T0 + 1 * day).toISOString() },
            { fromStatus: 'In Progress', toStatus: 'Resolved', timestamp: new Date(T0 + 3 * day).toISOString() },
            { fromStatus: 'Resolved', toStatus: 'Closed', timestamp: new Date(T0 + 4 * day).toISOString() },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            status: 'Closed',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                createdAt: new Date(T0).toISOString(),
                closedAt: new Date(T0 + 4 * day).toISOString(),
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 5 * day });
        const stages = result!.stages;

        expect(stages[0].durationText).toBe('Time spent: 1 day');
        expect(stages[1].durationText).toBe('Time spent: 2 days');
        // Awaiting Your Response was bypassed
        expect(stages[2].label).toBe('Awaiting Your Response');
        expect(stages[2].durationText).toBe('Step Skipped');
        expect(stages[3].durationText).toBe('Time spent: 1 day');
        expect(stages[4].durationText).toBe('Completed');
    });

    test('15. Eval Request: Pending 3P Approval correctly resolves to Initial Review stage (not Trade Compliance Approval)', () => {
        // Workflow: Open -> Pending 3P Approval (3rd party / initial review)
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'Pending 3P Approval', timestamp: new Date(T0 + 1 * day).toISOString() },
        ];

        const ticket: TicketData = {
            ...baseTicket,
            requestType: 'Eval License Request',
            status: 'Pending 3P Approval',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                createdAt: new Date(T0).toISOString(),
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 3 * day });
        expect(result).not.toBeNull();
        expect(result!.currentStageLabel).toBe('Initial Review');

        const stages = result!.stages;

        // Stage 0: Submitted (completed)
        expect(stages[0].id).toBe('submitted');
        expect(stages[0].state).toBe('completed');
        expect(stages[0].durationText).toBe('Time spent: 1 day');

        // Stage 1: Initial Review (CURRENT stage for Pending 3P Approval)
        expect(stages[1].id).toBe('initial_review');
        expect(stages[1].label).toBe('Initial Review');
        expect(stages[1].state).toBe('current');
        expect(stages[1].durationText).toBe('Time spent: 2 days');
        expect(stages[1].supportingText).toBe('Awaiting 3P approval');

        // Stage 2: BU Approval (upcoming, NOT completed or skipped)
        expect(stages[2].id).toBe('bu_approval');
        expect(stages[2].label).toBe('BU Approval');
        expect(stages[2].state).toBe('upcoming');
        expect(stages[2].durationText).toBe('Not started');

        // Stage 3: Trade Compliance Approval (upcoming, NOT active)
        expect(stages[3].id).toBe('trade_compliance_approval');
        expect(stages[3].label).toBe('Trade Compliance Approval');
        expect(stages[3].state).toBe('upcoming');
        expect(stages[3].durationText).toBe('Not started');
    });

    test('16. Eval Request full workflow with Pending 3P Approval advances through Initial Review -> BU Approval -> Trade Compliance', () => {
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'Pending 3P Approval', timestamp: new Date(T0 + 1 * day).toISOString() }, // 1d in Submitted
            { fromStatus: 'Pending 3P Approval', toStatus: 'Pending BU Approval', timestamp: new Date(T0 + 4 * day).toISOString() }, // 3d in Initial Review (3P)
            { fromStatus: 'Pending BU Approval', toStatus: 'Pending Trade Compliance Approval', timestamp: new Date(T0 + 6 * day).toISOString() }, // 2d in BU Approval
        ];

        const ticket: TicketData = {
            ...baseTicket,
            requestType: 'Eval License Request',
            status: 'Pending Trade Compliance Approval',
            statusHistory: transitions,
            timeline: {
                ...baseTicket.timeline,
                createdAt: new Date(T0).toISOString(),
            },
        };

        const result = resolveLifecycle({ ticket, now: T0 + 8 * day });
        expect(result).not.toBeNull();
        expect(result!.currentStageLabel).toBe('Trade Compliance Approval');

        const stages = result!.stages;

        // Stage 0: Submitted - 1 day
        expect(stages[0].id).toBe('submitted');
        expect(stages[0].durationText).toBe('Time spent: 1 day');

        // Stage 1: Initial Review - 3 days (Pending 3P Approval)
        expect(stages[1].id).toBe('initial_review');
        expect(stages[1].state).toBe('completed');
        expect(stages[1].durationText).toBe('Time spent: 3 days');

        // Stage 2: BU Approval - 2 days
        expect(stages[2].id).toBe('bu_approval');
        expect(stages[2].state).toBe('completed');
        expect(stages[2].durationText).toBe('Time spent: 2 days');

        // Stage 3: Trade Compliance Approval - current (2 days)
        expect(stages[3].id).toBe('trade_compliance_approval');
        expect(stages[3].state).toBe('current');
        expect(stages[3].durationText).toBe('Time spent: 2 days');
    });
});

describe('TicketLifecycleTracker - UI Component Rendering of Durations & Layout', () => {
    const T0 = new Date('2026-10-20T08:00:00.000Z').getTime();
    const day = 24 * 60 * 60 * 1000;

    beforeEach(() => {
        jest.spyOn(Date, 'now').mockReturnValue(T0 + 44 * day);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('renders compact two-line layout and removes redundant descriptions', () => {
        // Eval Request with transitions through Initial Review, BU Approval, Trade Compliance Approval
        const transitions: StatusTransition[] = [
            { fromStatus: 'New', toStatus: 'Initial Review', timestamp: new Date(T0 + 1 * day).toISOString() },
            { fromStatus: 'Initial Review', toStatus: 'BU Approval', timestamp: new Date(T0 + 3 * day).toISOString() }, // 2d in Initial Review
            { fromStatus: 'BU Approval', toStatus: 'Pending Trade Compliance Approval', timestamp: new Date(T0 + 6 * day).toISOString() }, // 3d in BU Approval
            { fromStatus: 'Pending Trade Compliance Approval', toStatus: 'Trade Compliance Approved', timestamp: new Date(T0 + 39 * day).toISOString() }, // 33d (1 month, 3 days)
        ];

        render(
            <TicketLifecycleTracker
                ticket={{
                    ...baseTicket,
                    requestType: 'Eval License Request',
                    status: 'Trade Compliance Approved',
                    statusHistory: transitions,
                }}
            />
        );

        // Header button to expand
        const headerButton = screen.getByRole('button', { name: /Ticket Lifecycle/i });
        fireEvent.click(headerButton);

        // 1. Line 1: Stage names are present
        expect(screen.getByText('Initial Review')).toBeInTheDocument();
        expect(screen.getByText('BU Approval')).toBeInTheDocument();
        expect(screen.getByText('Trade Compliance Approval')).toBeInTheDocument();

        // 2. Line 2: Durations replace redundant descriptions
        expect(screen.getByText('Time spent: 2 days')).toBeInTheDocument();
        expect(screen.getByText('Time spent: 3 days')).toBeInTheDocument();
        expect(screen.getByText('Time spent: 1 month, 3 days')).toBeInTheDocument();

        // 3. Redundant descriptions are REMOVED from the DOM
        expect(screen.queryByText('Initial review completed')).not.toBeInTheDocument();
        expect(screen.queryByText('BU approval completed')).not.toBeInTheDocument();
        expect(screen.queryByText('Trade compliance approved')).not.toBeInTheDocument();
        expect(screen.queryByText('Evaluation completed')).not.toBeInTheDocument();
        expect(screen.queryByText('Responses provided')).not.toBeInTheDocument();

        // 4. Upcoming stages show "Not started"
        const notStartedLabels = screen.getAllByText('Not started');
        expect(notStartedLabels.length).toBeGreaterThanOrEqual(2);
    });

    test('preserves existing accordion toggle behavior and collapsed summary badge', () => {
        render(
            <TicketLifecycleTracker
                ticket={{
                    ...baseTicket,
                    status: 'In Progress',
                }}
            />
        );

        // Collapsed by default
        expect(screen.getByText('Ticket Lifecycle')).toBeInTheDocument();
        expect(screen.getByText('In Progress')).toBeInTheDocument();
        expect(screen.queryByText('Resolved')).not.toBeInTheDocument();

        // Expand
        const headerButton = screen.getByRole('button', { name: /Ticket Lifecycle/i });
        fireEvent.click(headerButton);
        expect(screen.getByText('Resolved')).toBeInTheDocument();

        // Collapse
        fireEvent.click(headerButton);
        expect(screen.queryByText('Resolved')).not.toBeInTheDocument();
    });

    test('renders "Step Skipped" in UI for skipped stages and "Duration unavailable" for imported tickets', () => {
        const transitions: StatusTransition[] = [
            { fromStatus: 'Open', toStatus: 'Pending BU Approval', timestamp: new Date(T0 + 1 * day).toISOString() },
        ];

        const { rerender } = render(
            <TicketLifecycleTracker
                ticket={{
                    ...baseTicket,
                    requestType: 'Eval License Request',
                    status: 'Pending BU Approval',
                    statusHistory: transitions,
                }}
            />
        );

        const headerButton = screen.getByRole('button', { name: /Ticket Lifecycle/i });
        fireEvent.click(headerButton);

        // Initial Review was skipped -> should display 'Step Skipped'
        expect(screen.getByText('Step Skipped')).toBeInTheDocument();

        // Now rerender with an imported ticket (no changelog / statusHistory)
        rerender(
            <TicketLifecycleTracker
                ticket={{
                    ...baseTicket,
                    status: 'Resolved',
                    statusHistory: [],
                    timeline: {
                        createdAt: undefined as any,
                        updatedAt: '2026-10-25T10:00:00Z',
                        closedAt: undefined,
                    },
                }}
            />
        );

        // Shows 'Duration unavailable' for genuinely missing data
        const unavailableLabels = screen.getAllByText('Duration unavailable');
        expect(unavailableLabels.length).toBeGreaterThan(0);
    });
});
