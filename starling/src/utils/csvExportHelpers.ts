/**
 * Shared CSV formatting, escaping, and download utilities.
 * Used by TicketsView and ExportContext to guarantee consistent CSV structure.
 */

import { parseCustomLabels } from "@/utils/jiraAdapter";

export interface ColumnDefinition {
    key: string;
    label: string;
    customerHidden?: boolean;
    unassignedHidden?: boolean;
}

export const ALL_TICKET_COLUMNS: ColumnDefinition[] = [
    { key: "requestType", label: "Type" },
    { key: "id", label: "ID" },
    { key: "subject", label: "Subject" },
    { key: "caseNumber", label: "Case Number" },
    { key: "priority", label: "Priority" },
    { key: "status", label: "Status" },
    { key: "organization", label: "Organization", customerHidden: true },
    { key: "customLabels", label: "Labels" },
    { key: "productL1", label: "Product L1" },
    { key: "productL2", label: "Product L2" },
    { key: "assignee", label: "Assignee", customerHidden: true, unassignedHidden: true },
    { key: "updatedDate", label: "Updated" },
    { key: "reporter", label: "Reporter" },
];

/**
 * Escape single value for CSV output following RFC 4180 rules.
 */
export const escapeCSV = (str: any): string => {
    if (str === null || str === undefined) return '""';
    const s = String(str);
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
        return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
};

/**
 * Safely extract and format organizations field (handles JSON strings, arrays, or objects).
 */
export const formatOrganizationForCSV = (t: any): string => {
    let orgVal = t.organization;
    if (orgVal && typeof orgVal === 'string') {
        const trimmed = orgVal.trim();
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    const names = parsed
                        .map((item: any) => (typeof item === 'object' && item !== null ? item.name || item.label || '' : String(item)))
                        .filter(Boolean);
                    if (names.length > 0) return names.join(', ');
                } else if (typeof parsed === 'object' && parsed !== null) {
                    const name = parsed.name || parsed.label;
                    if (name) return String(name);
                }
            } catch {
                // Ignore parse error
            }
        }
        if (trimmed && trimmed !== '—') return trimmed;
    }

    let orgs = t.organizations;
    if (typeof orgs === 'string') {
        const trimmed = orgs.trim();
        if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try {
                orgs = JSON.parse(trimmed);
            } catch {
                if (trimmed) return trimmed;
            }
        } else if (trimmed) {
            return trimmed;
        }
    }

    if (Array.isArray(orgs) && orgs.length > 0) {
        const names = orgs
            .map((item: any) => {
                if (typeof item === 'object' && item !== null) {
                    return item.name || item.label || '';
                }
                return typeof item === 'string' ? item : '';
            })
            .filter(Boolean);
        if (names.length > 0) return names.join(', ');
    }

    return '—';
};

/**
 * Extract formatted string value for a specific ticket column key.
 */
export const getTicketCellValue = (t: any, colKey: string): string => {
    switch (colKey) {
        case "requestType":
        case "Type": {
            let typeStr = '—';
            if (typeof t.requestType === 'object' && t.requestType !== null) {
                typeStr = t.requestType.name || t.requestType.label || '—';
            } else if (typeof t.requestType === 'string' && t.requestType.trim()) {
                typeStr = t.requestType.trim();
            } else if (typeof t.type === 'string' && t.type.trim()) {
                typeStr = t.type.trim();
            }
            return escapeCSV(typeStr);
        }
        case "id":
        case "ID": {
            const id = t.id ?? t.issueKey ?? '';
            return escapeCSV(id);
        }
        case "subject":
        case "Subject": {
            const subject = t.subject ?? t.summary ?? '—';
            return escapeCSV(subject);
        }
        case "caseNumber":
        case "Case Number": {
            return escapeCSV(t.caseNumber || '—');
        }
        case "priority":
        case "Priority": {
            let priorityStr = 'Medium';
            if (typeof t.priority === 'object' && t.priority !== null) {
                priorityStr = t.priority?.name || t.priority?.label || 'Medium';
            } else if (typeof t.priority === 'string' && t.priority.trim()) {
                priorityStr = t.priority;
            }
            priorityStr = priorityStr.trim().replace(/^\d+-/, '') || 'Medium';
            return escapeCSV(priorityStr);
        }
        case "status":
        case "Status": {
            let statusStr = 'Unknown';
            if (typeof t.status === 'object' && t.status !== null) {
                statusStr = t.status?.name || t.status?.label || 'Unknown';
            } else if (typeof t.status === 'string' && t.status.trim()) {
                statusStr = t.status;
            }
            return escapeCSV(statusStr);
        }
        case "organization":
        case "Organization": {
            return escapeCSV(formatOrganizationForCSV(t));
        }
        case "productL1":
        case "Product L1": {
            return escapeCSV(t.productL1 || '—');
        }
        case "productL2":
        case "Product L2": {
            return escapeCSV(t.productL2 || (t as any).product_l2 || '—');
        }
        case "assignee":
        case "Assignee": {
            let assigneeStr = 'Unassigned';
            if (typeof t.assignee === 'object' && t.assignee !== null) {
                assigneeStr = t.assignee.displayName || t.assignee.name || 'Unassigned';
            } else if (typeof t.assignee === 'string' && t.assignee.trim()) {
                assigneeStr = t.assignee.trim();
            }
            return escapeCSV(assigneeStr);
        }
        case "updatedDate":
        case "Updated": {
            const updatedDateStr = t.updatedDate
                ? new Date(t.updatedDate).toLocaleString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                })
                : '—';
            return escapeCSV(updatedDateStr);
        }
        case "reporter":
        case "Reporter": {
            let reporterStr = '—';
            if (typeof t.reporter === 'object' && t.reporter !== null) {
                reporterStr = t.reporter.displayName || t.reporter.name || t.reporter.emailAddress || '—';
            } else if (typeof t.reporter === 'string' && t.reporter.trim()) {
                reporterStr = t.reporter.trim();
            }
            return escapeCSV(reporterStr);
        }
        case "customLabels":
        case "labels":
        case "Labels": {
            const rawLabels = t.customLabels ?? t.labels;
            const labels = parseCustomLabels(rawLabels);
            return escapeCSV(labels.join(", ") || "—");
        }
        default:
            return escapeCSV(t[colKey] ?? '—');
    }
};

/**
 * Filter columns based on user preferences, account role, and active tab.
 */
export const getActiveCSVColumns = (
    isCustomer = false,
    isUnassignedTab = false,
    visibleColumns?: string[] | null
): ColumnDefinition[] => {
    return ALL_TICKET_COLUMNS.filter((col) => {
        if (isCustomer && col.customerHidden) return false;
        if (isUnassignedTab && col.unassignedHidden) return false;
        if (visibleColumns && Array.isArray(visibleColumns) && visibleColumns.length > 0) {
            return col.key === 'id' || col.key === 'subject' || visibleColumns.includes(col.key);
        }
        return true;
    });
};

/**
 * Get header titles array for CSV output.
 */
export const getCSVHeaders = (
    isCustomer = false,
    isUnassignedTab = false,
    visibleColumns?: string[] | null
): string[] => {
    return getActiveCSVColumns(isCustomer, isUnassignedTab, visibleColumns).map((col) => col.label);
};

/**
 * Convert a single ticket record into an escaped CSV row string.
 */
export const ticketToCSVRow = (
    t: any,
    isCustomer = false,
    isUnassignedTab = false,
    visibleColumns?: string[] | null
): string => {
    const activeCols = getActiveCSVColumns(isCustomer, isUnassignedTab, visibleColumns);
    return activeCols.map((col) => getTicketCellValue(t, col.key)).join(',');
};

/**
 * Create a downloadable Blob URL from headers and rows.
 */
export const createCsvBlobUrl = (headers: string[], rows: string[]): string => {
    const csvString = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
    return URL.createObjectURL(blob);
};

/**
 * Programmatically trigger a browser file download.
 */
export const triggerDownloadUrl = (url: string, filename?: string): void => {
    if (!url) return;

    // 1. If Blob or Data URL, anchor download works directly
    if (url.startsWith('blob:') || url.startsWith('data:')) {
        const link = document.createElement('a');
        link.href = url;
        if (filename) link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
    }

    // 2. For remote S3 / HTTPS URLs, use a hidden iframe to trigger download directly
    // This avoids popup blockers and does not navigate away from the current page
    try {
        const iframe = document.createElement('iframe');
        iframe.style.display = 'none';
        iframe.style.position = 'absolute';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = 'none';
        iframe.src = url;
        document.body.appendChild(iframe);

        // Remove the iframe after a short delay
        setTimeout(() => {
            if (document.body.contains(iframe)) {
                document.body.removeChild(iframe);
            }
        }, 30000);
    } catch {
        // Fallback: standard link click
        const link = document.createElement('a');
        link.href = url;
        if (filename) link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }
};

/**
 * Direct helper to convert headers and rows into a downloadable CSV file.
 */
export const downloadCSV = (headers: string[], rows: string[], filename: string): void => {
    const blobUrl = createCsvBlobUrl(headers, rows);
    triggerDownloadUrl(blobUrl, filename);
    URL.revokeObjectURL(blobUrl);
};
