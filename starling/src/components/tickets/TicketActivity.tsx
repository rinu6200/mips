import React, { useState } from 'react';
import { ChevronDown, Download, Activity as ActivityIcon } from 'lucide-react';
import { ActivityItem, TicketData, TicketAttachment } from './types';
import DOMPurify from "dompurify";
import {
    Card,
    CardHeader,
    CardContent,
    CardTitle,
    Flex,
    Text,
    Button,
    Avatar,
    Divider,
    ListItem,
    Spin,
    Dropdown
} from '@/components/ui';
import { JiraLocalActivityLogType } from '@/types/ticket';
import { formatUpdatedTime, toProperCase } from '@/lib/utils';
import { SessionUser, useUserSession } from '@/hooks/useUserSession';
import { isGtcUser } from '@/utils/gtcAuth';
import { Lock } from 'lucide-react';

interface TicketActivityProps {
    activities?: JiraLocalActivityLogType[];
    isLoading?: boolean;
    ticket?: TicketData;
}

/**
 * Ticket Activity audit trail tab.
 * Renders chronological activity timeline and supports filtering and CSV export.
 * Restricts visibility of GTC actions (upload, view, delete) exclusively to authorized GTC team members.
 */
export function TicketActivity({ activities = [], isLoading = false, ticket }: TicketActivityProps) {
    const { user } = useUserSession();
    const isGtc = isGtcUser(user?.email);

    // Build a lookup of known GTC attachment filenames from ticket data
    const gtcAttachmentNames = React.useMemo(() => {
        const names = new Set<string>();
        if (ticket?.attachments) {
            ticket.attachments.forEach((att: TicketAttachment) => {
                if (att.isGtc && att.name) {
                    names.add(att.name.toLowerCase().trim());
                }
            });
        }
        return names;
    }, [ticket?.attachments]);

    const isGtcEvent = React.useCallback((activity: JiraLocalActivityLogType, meta?: any) => {
        // 1. Explicit GTC action name
        if (activity.action?.startsWith("GTC_")) return true;

        // 2. Explicit is_gtc flag in metadata
        if (meta && typeof meta === 'object' && (meta as any).is_gtc) return true;
        if (Array.isArray(activity.metadata) && activity.metadata.some((m: any) => m?.is_gtc)) return true;
        if (typeof activity.metadata === 'object' && activity.metadata && (activity.metadata as any).is_gtc) return true;

        // 3. Summary text mentions "gtc"
        const summaryText = typeof meta?.summary === 'string'
            ? meta.summary
            : (Array.isArray(meta?.summary) ? meta.summary[0] : '');
        if (summaryText && /\bgtc\b/i.test(summaryText)) return true;

        // 4. Filename matches a known GTC attachment on this ticket
        const metaFilename = meta?.filename || (meta as any)?.attachment_name;
        if (metaFilename && gtcAttachmentNames.has(String(metaFilename).toLowerCase().trim())) {
            return true;
        }
        if (summaryText && gtcAttachmentNames.size > 0) {
            const lowerSummary = summaryText.toLowerCase();
            for (const name of gtcAttachmentNames) {
                if (lowerSummary.includes(name)) {
                    return true;
                }
            }
        }

        return false;
    }, [gtcAttachmentNames]);

    // Filter out GTC-specific activities if the current user is not on the GTC team
    const displayActivities = React.useMemo(() => {
        return activities.filter(activity => {
            const isGtcItem = isGtcEvent(activity);
            return isGtc ? true : !isGtcItem;
        });
    }, [activities, isGtc, isGtcEvent]);

    const [activityFilter, setActivityFilter] = React.useState("All Activity");
    const [userFilter, setUserFilter] = React.useState("All Users");
    const [sortOrder, setSortOrder] = React.useState("Oldest First");

    const uniqueUsers = Array.from(new Set(displayActivities.map(a => a.username)));

    const filteredActivities = React.useMemo(() => {
        let result = [...displayActivities];

        if (userFilter !== "All Users") {
            result = result.filter(a => a.username === userFilter);
        }

        if (activityFilter !== "All Activity") {
            if (activityFilter === "Notes & Responses") {
                result = result.filter(a => {
                    const action = (a.action || "").toLowerCase();
                    return action.includes("note") || action.includes("response");
                });
            } else if (activityFilter === "System Actions") {
                result = result.filter(a => {
                    const action = (a.action || "").toLowerCase();
                    return action.includes("create") || action.includes("assign") || action.includes("status");
                });
            } else if (activityFilter === "GTC Activity") {
                result = result.filter(a => isGtcEvent(a));
            }
        }

        result.sort((a, b) => {
            const timeA = new Date(a.timestamp.replace(' - ', ' ')).getTime();
            const timeB = new Date(b.timestamp.replace(' - ', ' ')).getTime();
            return sortOrder === "Oldest First" ? timeA - timeB : timeB - timeA;
        });

        return result;
    }, [displayActivities, userFilter, activityFilter, sortOrder]);

    const exportActivityLog = () => {
        if (!filteredActivities.length) return;

        const headers = ["Timestamp", "User", "Action", "Description", "Metadata"];
        const escapeCSV = (str: any) => {
            if (str === null || str === undefined) return '""';
            const stringified = String(str);
            if (stringified.includes(',') || stringified.includes('"') || stringified.includes('\n')) {
                return `"${stringified.replace(/"/g, '""')}"`;
            }
            return stringified;
        };

        const csvRows = [
            headers.join(","),
            ...filteredActivities.map(a => [
                escapeCSV(a.timestamp),
                escapeCSV(a.username),
                escapeCSV(a.action || ""),
                escapeCSV(
                    (Array.isArray(a.metadata) ? a.metadata : (a.metadata ? [a.metadata] : []))
                        .map((m: any) => m?.summary || "")
                        .filter(Boolean)
                        .join(" | ")
                ),
                escapeCSV(JSON.stringify(a.metadata || []))
            ].join(","))
        ];

        const csvString = csvRows.join("\n");
        const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `activity_log_${new Date().toISOString().split("T")[0]}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <Card>
            <CardHeader withBorder>
                <CardTitle className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                        <ActivityIcon className="w-3.5 h-3.5 text-status-danger" />
                    </div>
                    <span>Activity</span>
                </CardTitle>
                <Flex align="center" gap="xs" wrap="wrap">
                    <Dropdown
                        trigger={
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={ChevronDown}
                                iconPosition="right"
                            >
                                {activityFilter}
                            </Button>
                        }
                        items={[
                            { label: 'All Activity', onClick: () => setActivityFilter("All Activity") },
                            { label: 'Notes & Responses', onClick: () => setActivityFilter("Notes & Responses") },
                            { label: 'System Actions', onClick: () => setActivityFilter("System Actions") },
                            ...(isGtc ? [{ label: 'GTC Activity', onClick: () => setActivityFilter("GTC Activity") }] : [])
                        ]}
                    />
                    <Dropdown
                        trigger={
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={ChevronDown}
                                iconPosition="right"
                            >
                                {userFilter.length > 15 ? userFilter.substring(0, 15) + '...' : userFilter}
                            </Button>
                        }
                        items={[
                            { label: 'All Users', onClick: () => setUserFilter("All Users") },
                            ...uniqueUsers.map(user => ({ label: user, onClick: () => setUserFilter(user) }))
                        ]}
                    />
                    <Dropdown
                        trigger={
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={ChevronDown}
                                iconPosition="right"
                            >
                                {sortOrder}
                            </Button>
                        }
                        items={[
                            { label: 'Oldest First', onClick: () => setSortOrder("Oldest First") },
                            { label: 'Newest First', onClick: () => setSortOrder("Newest First") }
                        ]}
                    />
                    <Divider orientation="vertical" className="h-6 mx-1" />
                    <Button
                        variant="action"
                        size="sm"
                        icon={Download}
                        onClick={exportActivityLog}
                    >
                        Export Activity Log
                    </Button>
                </Flex>
            </CardHeader>

            <CardContent noPadding className="min-h-[200px]">
                {isLoading ? (
                    <Flex align="center" justify="center" className="py-12">
                        <Spin size="md" />
                    </Flex>
                ) : displayActivities.length === 0 ? (
                    <Flex align="center" justify="center" className="py-12">
                        <Text color="neutral-500">No activity recorded for this ticket.</Text>
                    </Flex>
                ) : (
                    <Flex direction="column">
                        {filteredActivities.flatMap((activity: JiraLocalActivityLogType) => {
                            const metadataList = Array.isArray(activity.metadata)
                                ? activity.metadata
                                : [activity.metadata];

                            return metadataList.map((meta, metaIndex) => (
                                <ListItem
                                    key={`${activity.activity_id}-${metaIndex}`}
                                    variant="divider"
                                    align="start"
                                    interactive={false}
                                    truncateTitle={false}
                                    icon={
                                        <Avatar
                                            name={activity.username}
                                            size="sm"
                                        />
                                    }
                                    iconBgColor="bg-transparent"
                                    title={
                                        <Flex
                                            align="center"
                                            gap="xs"
                                            wrap="wrap"
                                            className="w-full"
                                        >
                                            {isGtcEvent(activity, meta) && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                                                    <Lock className="w-2.5 h-2.5" />
                                                    GTC Confidential
                                                </span>
                                            )}
                                            <ActivitySummary
                                                username={activity.username}
                                                user={user}
                                                summary={meta?.summary}
                                            />
                                        </Flex>
                                    }
                                    rightElement={
                                        <Text size="xs" color="neutral-400">
                                            {formatUpdatedTime(activity.last_seen_at || activity.timestamp)}
                                        </Text>
                                    }
                                />
                            ));
                        })}
                    </Flex>
                )}
            </CardContent>
        </Card>
    );
}


type ActivitySummaryProps = {
    summary?: string | string[];
    maxLength?: number;
};



export function ActivitySummary({
    username,
    user,
    summary = "",
    maxLength = 320,
}: {
    username: string;
    user: SessionUser | null;
    summary: string | string[];
    maxLength?: number;
}) {
    const [isExpanded, setIsExpanded] = useState(false);

    const text = Array.isArray(summary) ? summary[0] : summary;

    const isLong = text.length > maxLength;

    const displayText = isExpanded
        ? text
        : text.slice(0, maxLength) + (isLong ? "..." : "");

    const safeHtml = DOMPurify.sanitize(displayText);

    const meText = (user && String(user.name) === String(username)) ? "(Me)" : "";

    const dispUserName = toProperCase(username)

    return (
        <div className="flex flex-col items-start w-full">
            {/* Username */}
            <div className="font-bold text-sm text-neutral-900 shrink-0">
                {dispUserName} {meText}:
            </div>

            {/* Summary */}
            <div className="flex flex-col font-normal">
                <div
                    className={
                        isExpanded
                            ? "text-sm text-neutral-600 break-words"
                            : "text-sm text-neutral-600"
                    }
                    dangerouslySetInnerHTML={{ __html: safeHtml }}
                />

                {/* Toggle */}
                {isLong && (
                    <div
                        className="text-xs text-blue-500 cursor-pointer mt-1"
                        onClick={() => setIsExpanded((p) => !p)}
                    >
                        {isExpanded ? "Show less" : "Show more"}
                    </div>
                )}
            </div>
        </div>
    );
}