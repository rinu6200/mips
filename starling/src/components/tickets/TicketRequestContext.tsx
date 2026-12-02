"use client";

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { ShieldCheck, AlertTriangle, PackageSearch } from 'lucide-react';
import { TicketData } from './types';
import {
    Card,
    CardContent,
    CardHeader,
    CardTitle,
    Flex,
    Text,
    Empty,
    Badge,
    MultiSelectFilter,
    DataTable,
    Column,
} from '@/components/ui';
import { API_ENDPOINTS } from '@/config/api';
import { http } from '@/lib/http';

const cx = (...classes: (string | undefined | null | false)[]) => {
    return classes.filter(Boolean).join(" ");
};

interface Entitlement {
    id: string;
    entitlementId: string;
    productName: string;
    partNumber: string;
    expirationDate: string | null;
    maintenanceSupportEndDate: string | null;
    state: string;
}

interface SiteOption {
    id: string;
    name: string;
}

interface TicketRequestContextProps {
    ticket: TicketData;
}

function formatDate(dateStr: string | null | undefined): string {
    if (!dateStr) return '—';
    if (dateStr.includes('9999')) return 'Permanent';
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        return d.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
        });
    } catch {
        return dateStr;
    }
}

function isExpiringSoon(dateStr: string | null | undefined): boolean {
    if (!dateStr || dateStr.includes('9999')) return false;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return false;
        const now = new Date();
        const diffDays = (d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 90;
    } catch {
        return false;
    }
}

function isExpired(dateStr: string | null | undefined): boolean {
    if (!dateStr || dateStr.includes('9999')) return false;
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return false;
        return d < new Date();
    } catch {
        return false;
    }
}

function getEntitlementScore(item: Entitlement): number {
    let score = 0;
    const stateLower = (item.state || '').toLowerCase().trim();
    const isActiveOrDeployed = stateLower === 'active' || stateLower === 'deployed';
    const isExpiredState = stateLower === 'expired';

    // Priority 1: State (Active/Deployed > others > Expired)
    if (isActiveOrDeployed) {
        score += 10_000_000_000_000;
    } else if (!isExpiredState) {
        score += 5_000_000_000_000;
    }

    // Priority 2: Expiration Date
    const exp = item.expirationDate;
    if (exp) {
        if (exp.includes('9999')) {
            // Permanent
            score += 4_000_000_000_000;
        } else {
            const time = new Date(exp).getTime();
            if (!isNaN(time)) {
                if (new Date(exp) < new Date()) {
                    score += time;
                } else {
                    score += 2_000_000_000_000 + time;
                }
            }
        }
    } else {
        // null/empty expiration:
        // If state is Active/Deployed, no expiration indicates perpetual/permanent license
        if (isActiveOrDeployed) {
            score += 3_500_000_000_000;
        }
    }

    // Priority 3: Maintenance support end date tiebreaker
    if (item.maintenanceSupportEndDate) {
        const maintTime = new Date(item.maintenanceSupportEndDate).getTime();
        if (!isNaN(maintTime)) {
            score += maintTime / 1_000_000;
        }
    }

    return score;
}

export const TicketRequestContext: React.FC<TicketRequestContextProps> = ({ ticket }) => {
    // Parse comma-separated site IDs from the ticket
    const ticketSiteIds = useMemo(() => {
        if (!ticket.siteId) return [];
        return ticket.siteId
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    }, [ticket.siteId]);

    // ── Site ID dropdown state (mapped to requester's site IDs) ─────────────────
    const [siteOptions, setSiteOptions] = useState<SiteOption[]>([]);
    const [siteOptionsLoading, setSiteOptionsLoading] = useState(false);
    // Selected site IDs from the multi-select; default to the ticket's first siteId
    const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>(
        ticketSiteIds.length > 0 ? [ticketSiteIds[0]] : []
    );

    // Keep selected site ID mapped to the requester's site ID once options load
    useEffect(() => {
        if (selectedSiteIds.length === 0) {
            if (ticketSiteIds.length > 0) {
                const match = siteOptions.find((o) => o.id.toLowerCase() === ticketSiteIds[0].toLowerCase());
                setSelectedSiteIds([match ? match.id : ticketSiteIds[0]]);
            } else if (siteOptions.length > 0) {
                setSelectedSiteIds([siteOptions[0].id]);
            }
        } else if (siteOptions.length > 0) {
            // Align selected ID to canonical option ID if casing differs
            const current = selectedSiteIds[0];
            const match = siteOptions.find((o) => o.id.toLowerCase() === current.toLowerCase());
            if (match && match.id !== current) {
                setSelectedSiteIds([match.id]);
            } else if (!match) {
                // If currently selected ID is not in siteOptions and not in ticket's site IDs, fallback to first option
                const isTicketSite = ticketSiteIds.some((id) => id.toLowerCase() === current.toLowerCase());
                if (!isTicketSite && siteOptions.length > 0) {
                    setSelectedSiteIds([siteOptions[0].id]);
                }
            }
        }
    }, [ticketSiteIds, siteOptions, selectedSiteIds]);

    // The active site ID driving the entitlement fetch:
    // - if exactly one is selected, use that
    // - if none selected, fall back to ticket's first siteId or first requester site option
    const activeSiteId =
        selectedSiteIds.length === 1
            ? selectedSiteIds[0]
            : (ticketSiteIds[0] ?? (siteOptions.length > 0 ? siteOptions[0].id : null));

    // ── Entitlement data state ────────────────────────────────────────────────
    const [entitlements, setEntitlements] = useState<Entitlement[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // ── Sort state ────────────────────────────────────────────────────────────
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);

    // ── Fetch requester site IDs for the dropdown ─────────────────────────────
    useEffect(() => {
        let isMounted = true;
        const loadSiteIds = async () => {
            setSiteOptionsLoading(true);
            const optionsMap = new Map<string, SiteOption>();

            const addSite = (id: string, name?: string) => {
                const cleanId = String(id).trim();
                if (!cleanId) return;
                const lowerId = cleanId.toLowerCase();
                const cleanName = (name && String(name).trim()) ? String(name).trim() : cleanId;

                const existing = optionsMap.get(lowerId);
                if (!existing) {
                    optionsMap.set(lowerId, {
                        id: cleanId,
                        name: cleanName,
                    });
                } else {
                    // If existing entry only had the raw ID as its label, upgrade to the descriptive FNO name
                    const hasDescriptiveName = cleanName.toLowerCase() !== lowerId;
                    const existingHasDescriptiveName = existing.name.toLowerCase() !== lowerId;

                    if (hasDescriptiveName && !existingHasDescriptiveName) {
                        existing.id = cleanId; // Use canonical FNO casing
                        existing.name = cleanName;
                    } else if (hasDescriptiveName && cleanName.length > existing.name.length) {
                        existing.name = cleanName;
                    }
                }
            };

            // 1. Add any site IDs explicitly recorded on the ticket
            ticketSiteIds.forEach((id) => addSite(id));

            // 2. Resolve requester email and account ID
            const requesterEmail =
                ticket.requesterEmail?.trim() ||
                (ticket.requester?.includes('@') ? ticket.requester.trim() : '') ||
                (Array.isArray(ticket.emailList) ? ticket.emailList.find((e) => typeof e === 'string' && e.includes('@'))?.trim() : '') ||
                '';
            const requesterAccountId = ticket.requesterId?.trim() || '';

            const params = new URLSearchParams();
            if (requesterEmail) params.set('email', requesterEmail);
            if (requesterAccountId) params.set('account_id', requesterAccountId);
            const query = params.toString();

            if (query) {
                try {
                    const fnoUrl = `${API_ENDPOINTS.SITE_IDS}?${query}`;
                    const res = await http.get(fnoUrl);
                    if (res.ok) {
                        const data = await res.json();
                        const accountIds: Array<{ id: string; name: string }> =
                            Array.isArray(data?.accountIds)
                                ? data.accountIds
                                : Array.isArray(data?.account_ids)
                                    ? data.account_ids
                                    : [];
                        accountIds.forEach((item) => addSite(String(item.id), String(item.name || item.id)));
                    }
                } catch {
                    // Ignore FNO error and fallback
                }

                // Also check Jira user site-ids endpoint for customer site IDs
                try {
                    const jiraSiteRes = await http.get(`/api/jira/user/site-ids?${query}`);
                    if (jiraSiteRes.ok) {
                        const data = await jiraSiteRes.json();
                        if (data.success && Array.isArray(data.site_ids)) {
                            data.site_ids.forEach((id: string) => addSite(id));
                        }
                    }
                } catch {
                    // Ignore
                }
            }

            if (isMounted) {
                setSiteOptions(Array.from(optionsMap.values()));
                setSiteOptionsLoading(false);
            }
        };

        loadSiteIds();

        return () => {
            isMounted = false;
        };
    }, [ticket.requesterEmail, ticket.requester, ticket.requesterId, ticket.emailList, ticketSiteIds]);

    // ── Fetch entitlements for the active site ID ─────────────────────────────
    const fetchEntitlements = useCallback(async () => {
        if (!activeSiteId) return;
        setLoading(true);
        setError(null);
        try {
            const url = `${API_ENDPOINTS.FNO_ENTITLEMENTS_BY_SITE}?siteId=${encodeURIComponent(activeSiteId)}`;
            const response = await http.get(url);

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.detail || errData.message || `Error ${response.status}`);
            }

            const data = await response.json();
            const raw: any[] = Array.isArray(data)
                ? data
                : Array.isArray(data?.entitlements)
                    ? data.entitlements
                    : Array.isArray(data?.data)
                        ? data.data
                        : [];

            const bestByPartNumber = new Map<string, { ent: Entitlement; score: number }>();

            raw.forEach((item: any, idx: number) => {
                const entitlementId = String(item.entitlement_id || item.entitlementId || '').trim();
                const productName = String(item.product_name || item.productName || item.product || '—').trim();
                const partNumber = String(item.part_number || item.partNumber || '—').trim();
                const expirationDate = item.expiration_date || item.expirationDate || null;
                const maintenanceSupportEndDate =
                    item.maintenance_support_end_date ||
                    item.maintenanceSupportEndDate ||
                    null;
                const state = String(item.state || item.status || 'Active').trim();

                const ent: Entitlement = {
                    id: entitlementId ? `${entitlementId}-${idx}` : `entitlement-${idx}`,
                    entitlementId,
                    productName,
                    partNumber,
                    expirationDate,
                    maintenanceSupportEndDate,
                    state,
                };

                // Deduplicate by Part Number (fallback to product name if part number is missing/dash)
                const partKey = partNumber && partNumber !== '—'
                    ? partNumber.toLowerCase()
                    : productName.toLowerCase();

                const score = getEntitlementScore(ent);
                const existing = bestByPartNumber.get(partKey);

                if (!existing || score > existing.score) {
                    bestByPartNumber.set(partKey, { ent, score });
                }
            });

            const deduplicated = Array.from(bestByPartNumber.values()).map((v) => v.ent);
            setEntitlements(deduplicated);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load entitlements');
        } finally {
            setLoading(false);
        }
    }, [activeSiteId]);

    useEffect(() => {
        fetchEntitlements();
    }, [fetchEntitlements]);



    // ── Dropdown options (merge ticket siteIds even if not in user's list) ────
    const dropdownOptions = React.useMemo(() => {
        // While loading requester accounts from FNO/Jira, avoid presenting an incomplete,
        // fluctuating list of un-enriched IDs that changes under the user
        if (siteOptionsLoading && siteOptions.length === 0) {
            return [];
        }

        const opts = siteOptions.map((s) => ({
            value: s.id,
            label: s.name && s.name !== s.id ? s.id : s.id,
        }));
        // Ensure each of the ticket's own site IDs appears in the list (case-insensitive check)
        for (const id of [...ticketSiteIds].reverse()) {
            const cleanId = id.trim();
            if (cleanId && !opts.some((o) => o.value.toLowerCase() === cleanId.toLowerCase())) {
                opts.unshift({ value: cleanId, label: `${cleanId} (Ticket Site ID)` });
            }
        }
        return opts;
    }, [siteOptions, ticketSiteIds, siteOptionsLoading]);

    // ── Handle sort ───────────────────────────────────────────────────────────
    const handleSort = (key: string) => {
        setSortConfig((prev) => {
            if (prev?.key === key) {
                return { key, direction: prev.direction === "asc" ? "desc" : "asc" };
            }
            return { key, direction: "asc" };
        });
    };

    // ── Sorted data ───────────────────────────────────────────────────────────
    const sortedEntitlements = useMemo(() => {
        if (!sortConfig) return entitlements;
        return [...entitlements].sort((a, b) => {
            const key = sortConfig.key as keyof Entitlement;
            const aVal = a[key];
            const bVal = b[key];

            if (key === 'expirationDate' || key === 'maintenanceSupportEndDate') {
                const parseDateScore = (val: string | null | undefined) => {
                    if (!val) return -1;
                    if (val.includes('9999')) return 9999999999999;
                    const time = new Date(val).getTime();
                    return isNaN(time) ? -1 : time;
                };
                const aTime = parseDateScore(aVal);
                const bTime = parseDateScore(bVal);
                return sortConfig.direction === 'asc' ? aTime - bTime : bTime - aTime;
            }

            const aStr = String(aVal || '').toLowerCase();
            const bStr = String(bVal || '').toLowerCase();
            if (aStr < bStr) return sortConfig.direction === 'asc' ? -1 : 1;
            if (aStr > bStr) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
    }, [entitlements, sortConfig]);



    // ── DataTable Columns ─────────────────────────────────────────────────────
    const columns: Column<Entitlement>[] = [
        {
            label: "Product Name",
            key: "productName",
            sortable: true,
            minWidth: 200,
            render: (ent: Entitlement) => (
                <span className="font-medium text-neutral-900 dark:text-neutral-800">{ent.productName}</span>
            ),
        },
        {
            label: "Part Number",
            key: "partNumber",
            sortable: true,
            minWidth: 140,
            render: (ent: Entitlement) => (
                <span className="font-normal text-neutral-900 dark:text-neutral-800">{ent.partNumber}</span>
            ),
        },
        {
            label: "State",
            key: "state",
            sortable: true,
            minWidth: 120,
            render: (ent: Entitlement) => (
                <Badge
                    variant={
                        ent.state?.toLowerCase() === 'active' ||
                            ent.state?.toLowerCase() === 'deployed'
                            ? 'success'
                            : ent.state?.toLowerCase() === 'expired'
                                ? 'danger'
                                : 'neutral'
                    }
                >
                    {ent.state}
                </Badge>
            ),
        },
        {
            label: "Expiration Date",
            key: "expirationDate",
            sortable: true,
            minWidth: 160,
            render: (ent: Entitlement) => {
                const expExpired = isExpired(ent.expirationDate);
                const expSoon = !expExpired && isExpiringSoon(ent.expirationDate);
                return (
                    <Flex align="center" gap="0.375rem">
                        <span
                            className={cx(
                                "text-sm",
                                expExpired
                                    ? "text-status-danger font-medium"
                                    : expSoon
                                        ? "text-status-warning font-medium"
                                        : "text-neutral-900 dark:text-neutral-800"
                            )}
                        >
                            {formatDate(ent.expirationDate)}
                        </span>
                        {expExpired && (
                            <Badge variant="danger" size="xs">
                                Expired
                            </Badge>
                        )}
                        {expSoon && (
                            <Badge variant="warning" size="xs">
                                Expiring soon
                            </Badge>
                        )}
                    </Flex>
                );
            },
        },
        {
            label: "Maintenance Support End",
            key: "maintenanceSupportEndDate",
            sortable: true,
            minWidth: 180,
            render: (ent: Entitlement) => {
                const maintExpired = isExpired(ent.maintenanceSupportEndDate);
                const maintSoon = !maintExpired && isExpiringSoon(ent.maintenanceSupportEndDate);
                return (
                    <Flex align="center" gap="0.375rem">
                        <span
                            className={cx(
                                "text-sm",
                                maintExpired
                                    ? "text-status-danger font-medium"
                                    : maintSoon
                                        ? "text-status-warning font-medium"
                                        : "text-neutral-900 dark:text-neutral-800"
                            )}
                        >
                            {formatDate(ent.maintenanceSupportEndDate)}
                        </span>
                        {maintExpired && (
                            <Badge variant="danger" size="xs">
                                Expired
                            </Badge>
                        )}
                        {maintSoon && (
                            <Badge variant="warning" size="xs">
                                Expiring soon
                            </Badge>
                        )}
                    </Flex>
                );
            },
        },
    ];

    // ── Pagination state ───────────────────────────────────────────────────────
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(10);

    const totalItems = sortedEntitlements.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
    const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

    const paginatedEntitlements = useMemo(() => {
        const start = (safeCurrentPage - 1) * itemsPerPage;
        return sortedEntitlements.slice(start, start + itemsPerPage);
    }, [sortedEntitlements, safeCurrentPage, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [activeSiteId, sortedEntitlements.length, sortConfig]);

    // ── Shared card header ─────────────────────────────────────────────────────
    const renderHeader = (withDropdown = true) => (
        <CardHeader withBorder className="flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
                </div>
                <span>Request Context — Entitlements</span>
                {!loading && entitlements.length > 0 && (
                    <Badge variant="neutral" className="bg-status-info/10 text-status-info border-status-info/20">
                        {entitlements.length} entitlement{entitlements.length !== 1 ? 's' : ''}
                    </Badge>
                )}
            </CardTitle>


            <Flex align="center" gap="0.625rem" wrap="wrap">
                {/* Site ID selector */}
                <MultiSelectFilter
                    placeholder="All Site Ids"
                    variant="compact"
                    value={selectedSiteIds}
                    onChange={(vals) => {
                        // Behave as single-select: keep only the last picked value
                        const newVal = vals.filter((v) => !selectedSiteIds.includes(v));
                        setSelectedSiteIds(newVal.length > 0 ? [newVal[0]] : vals.length > 0 ? [vals[vals.length - 1]] : []);
                    }}
                    options={dropdownOptions}
                    loading={siteOptionsLoading}
                    disabled={siteOptionsLoading}
                    className="shrink-0 min-w-[160px]"
                />

                {/* Entitlement count badge */}

            </Flex>

        </CardHeader>
    );

    // ── No Site ID on the ticket or requester ─────────────────────────────────
    if (!siteOptionsLoading && ticketSiteIds.length === 0 && dropdownOptions.length === 0) {
        return (
            <Card className="w-full min-w-0">
                {renderHeader(false)}
                <CardContent>
                    <Empty
                        icon={PackageSearch}
                        heading="No Site ID"
                        message="This requester does not have a Site ID associated with this request. Entitlement information is unavailable."
                    />
                </CardContent>
            </Card>
        );
    }

    // ── Error ─────────────────────────────────────────────────────────────────
    if (error) {
        return (
            <Card className="w-full min-w-0">
                {renderHeader()}
                <CardContent>
                    <Flex align="center" gap="0.5rem" className="text-status-danger p-4">
                        <AlertTriangle size={16} />
                        <Text size="sm">{error}</Text>
                    </Flex>
                </CardContent>
            </Card>
        );
    }

    // ── Entitlements table ────────────────────────────────────────────────────
    return (
        <Card className="w-full min-w-0">
            {renderHeader()}
            <CardContent>
                <DataTable<Entitlement>
                    data={paginatedEntitlements}
                    columns={columns}
                    loading={loading || siteOptionsLoading}
                    sortConfig={sortConfig}
                    onSort={handleSort}
                    actions={null}
                    shadow={false}
                    pagination={{
                        currentPage: safeCurrentPage,
                        totalPages,
                        totalItems,
                        itemsPerPage,
                        setPage: setCurrentPage,
                        setItemsPerPage: (count: number) => {
                            setItemsPerPage(count);
                            setCurrentPage(1);
                        },
                    }}
                    emptyState={{
                        icon: PackageSearch,
                        heading: "No Active Entitlements",
                        message: activeSiteId
                            ? `No active entitlements were found for Site ID: ${activeSiteId}`
                            : "No active entitlements found for this requester.",
                    }}
                />
            </CardContent>
        </Card>
    );
};

