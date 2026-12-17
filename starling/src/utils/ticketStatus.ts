/**
 * Ticket Status Utility
 *
 * In Jira (and as implemented in utils/jira_client.py):
 * - Statuses are categorized under standard Jira status categories: 'To Do', 'In Progress', and 'Done'.
 * - Terminal / completion statuses belong to the "Done" category (statusCategory != Done in JQL).
 * - Specific terminal status names in Jira workflows include:
 *   "Closed", "Done", "Resolved", "Fixed", "Rejected", "Declined", "Canceled", "Cancelled", "Completed".
 *
 * When a ticket is in any of these closed/resolved statuses, modifications such as deleting attachments
 * or editing comments are restricted.
 * When transitioned back to an active status (e.g. "Reopen", "Reopened", "In Progress", "Open"),
 * these actions are re-enabled.
 */

export const CLOSED_TYPE_STATUSES = [
    'resolved',
    'fixed',
    'rejected',
    'declined',
    'closed',
    'done',
    'canceled',
    'cancelled',
    'completed',
] as const;

export const REOPEN_STATUSES = [
    'reopen',
    'reopened',
] as const;

/** GTC-only enter/leave statuses on the eval license workflow. */
export const GTC_RESTRICTED_STATUSES = [
    'gtc awaiting information',
    'sent back to requestor for rework',
] as const;

/** Statuses where only trade-compliance (GTC) users may use the header status control. */
export const GTC_CONTROLLED_CURRENT_STATUSES = [
    'pending trade compliance approval',
    "more info req'd",
    ...GTC_RESTRICTED_STATUSES,
] as const;

export function normalizeTicketStatus(status?: string | null): string {
    return (status || '').trim().toLowerCase();
}

export function isGtcRestrictedStatus(status?: string | null): boolean {
    const normalized = normalizeTicketStatus(status);
    return (GTC_RESTRICTED_STATUSES as readonly string[]).includes(normalized);
}

export function isGtcControlledCurrentStatus(status?: string | null): boolean {
    const normalized = normalizeTicketStatus(status);
    return (GTC_CONTROLLED_CURRENT_STATUSES as readonly string[]).includes(normalized);
}

export function isTradeComplianceUser(email?: string | null): boolean {
    const userEmail = (email || '').trim().toLowerCase();
    if (!userEmail) return false;
    const allowedUsers = (process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS || '')
        .split(',')
        .map((u) => u.trim().toLowerCase())
        .filter(Boolean);
    return allowedUsers.length > 0 && allowedUsers.includes(userEmail);
}

/**
 * Checks whether the given status string represents a closed, resolved, or terminal status.
 *
 * @param status The current status string (e.g., ticket.status, selectedStatus)
 * @param statusCategory Optional status category name from Jira API (e.g. "Done")
 */
export function isClosedOrResolvedStatus(status?: string | null, statusCategory?: string | null): boolean {
    if (statusCategory && statusCategory.trim().toLowerCase() === 'done') {
        return true;
    }

    if (!status) return false;
    const normalized = status.trim().toLowerCase();
    return CLOSED_TYPE_STATUSES.some(closedStatus => closedStatus === normalized);
}

/**
 * Checks whether the given status string represents a reopen status.
 */
export function isReopenedStatus(status?: string | null): boolean {
    if (!status) return false;
    const normalized = status.trim().toLowerCase();
    return REOPEN_STATUSES.some(reopenStatus => reopenStatus === normalized);
}

/** Badge variant used by the ticket header and ticket list. */
export function getTicketStatusVariant(status?: string | null): string {
    switch ((status || "").toLowerCase()) {
        case "new": return "neutral";
        case "open": return "primary-light";
        case "in progress":
        case "online-training approved": return "success-light";
        case "waiting on customer":
        case "waiting for customer":
        case "waiting for info":
        case "gtc awaiting information": return "info-light";
        case "waiting on customer ack":
        case "waiting for customer ack": return "blue-light";
        case "waiting on engineering": return "violet-light";
        case "pending 3p approval":
        case "pending bu approval":
        case "pending online-training approval":
        case "pending trade compliance approval":
        case "resubmitted for review": return "amber-light";
        case "sent back to requestor for rework": return "warning-light";
        case "reopen":
        case "reopened": return "warning-light";
        case "resolved":
        case "fixed": return "teal-light";
        case "rejected":
        case "declined": return "danger-light";
        case "closed": return "neutral";
        default: return "neutral";
    }
}
