"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

import { ActionRight, PageHeader, TitleMain } from "@/components/layout/PageHeader";
import { PageContent } from "@/components/layout/PageContent";
import { DataTable } from "@/components/ui/DataTable/DataTable";
import { Tabs } from "@/components/ui/Tabs/Tabs";
import { Badge } from "@/components/ui/Badge/Badge";
import { CustomerStatusInfoIcon, getCustomerStatusExplanation } from "./CustomerStatusInfoIcon";
import { TicketLabelsCell } from "./TicketLabelsCell";
import { Avatar } from "@/components/ui/Avatar/Avatar";
import { Dropdown } from "@/components/ui/Dropdown/Dropdown";
import { Button } from "@/components/ui/Button/Button";
import { ChevronDown, AlertCircle, MoreVertical, Download, Plus, HelpCircle, Copy, Wrench, ShieldAlert, Pencil, ClipboardCheck, LifeBuoy, X, Headset, Mail, Search, Columns as ColumnsIcon, List, Save, ClipboardPlus, Origami, Link2, GraduationCap } from "lucide-react";
import { Title, Empty, Flex, Spin, Priority, ConfirmModal, useToast, Tooltip, Icon, Modal, Space, Text, Select as UISelect, Skeleton, Input, Checkbox } from "../ui";
import { TicketsToolbar } from "./TicketsToolbar";
import { useSavedFilters } from "@/hooks/useSavedFilters";
import { SaveFilterModal } from "./SaveFilterModal";
import { SavedFiltersModal } from "./SavedFiltersModal";

import { useInfiniteTickets } from "@/hooks/useInfiniteTickets";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useJira } from "@/context/JiraContext";
import { useBackgroundExport } from "@/context/ExportContext";
import { http } from "@/lib/http";
import { TicketUpdateData } from "@/types/ticket";
import { isCustomerAccount, isInternalAccount, isReadOnlyAgentAccount } from "@/lib/accountRole";
import { isGtcUser } from "@/utils/gtcAuth";
import { getTicketCellValue, downloadCSV } from "@/utils/csvExportHelpers";
import { getTicketStatusVariant } from "@/utils/ticketStatus";

// const TABS = ["My Requests", "Open Requests", "Watched", "All Requests", "Saved Views"];
const TABS = ["My Requests", "All Unassigned Requests", "Open Requests", "All Requests", "My Site Id Requests"];

// Column visibility is persisted exclusively in DynamoDB.

// null means "all columns visible" (the default). Only set when user has customised.
const DEFAULT_VISIBLE_COLUMN_KEYS: string[] | null = null;

interface ConfigureColumnsDropdownProps {
    allColumns: any[];
    visibleColumnKeys: string[] | null;
    onToggleColumnVisibility: (key: string, allColumnKeys: string[]) => void;
    onResetColumnVisibility: () => void;
    showLabelText?: boolean;
}

function ConfigureColumnsDropdown({
    allColumns,
    visibleColumnKeys,
    onToggleColumnVisibility,
    onResetColumnVisibility,
    showLabelText = true,
}: ConfigureColumnsDropdownProps) {
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const allColumnKeys = useMemo(() => allColumns.map((c) => c.key as string), [allColumns]);

    return (
        <div className="relative" ref={dropdownRef}>
            <Button
                variant="default"
                size="sm"
                icon={ColumnsIcon}
                onClick={() => setIsOpen((prev) => !prev)}
                className="gap-1"
                aria-label="Configure columns"
            >
                {showLabelText && (
                    <>
                        <span className="hidden sm:block text-neutral-700 font-medium">Columns</span>
                        <ChevronDown className="w-3 h-3 opacity-60 hidden sm:block" />
                    </>
                )}
            </Button>

            {isOpen && (
                <div className="absolute right-0 top-full mt-1 w-64 bg-card border border-border rounded-xl shadow-lg z-50 p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between border-b border-border pb-2">
                        <span className="text-xs font-bold text-foreground">Configure Columns</span>
                        <button
                            type="button"
                            onClick={onResetColumnVisibility}
                            className="text-[11px] font-medium text-brand-primary hover:underline"
                        >
                            Reset to default
                        </button>
                    </div>
                    <div className="max-h-60 overflow-y-auto flex flex-col gap-1.5 py-1 custom-scrollbar">
                        {allColumns.map((col) => {
                            const key = col.key as string;
                            const isChecked =
                                visibleColumnKeys === null ||
                                key === "id" ||
                                key === "subject" ||
                                visibleColumnKeys.includes(key);
                            const isMandatory = key === "id" || key === "subject";
                            return (
                                <div
                                    key={key}
                                    className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs select-none ${isMandatory
                                        ? "opacity-70 cursor-not-allowed"
                                        : "hover:bg-neutral-50 dark:hover:bg-neutral-10 cursor-pointer"
                                        }`}
                                >
                                    <Checkbox
                                        checked={isChecked}
                                        disabled={isMandatory}
                                        label={
                                            <span className="text-xs text-foreground font-medium">
                                                {col.label.replace(/\u00A0/g, " ")}
                                            </span>
                                        }
                                        onChange={() => {
                                            if (!isMandatory) {
                                                onToggleColumnVisibility(key, allColumnKeys);
                                            }
                                        }}
                                    />
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}

interface TabFilterValues {
    searchQuery: string;
    statusFilter: string[];
    priorityFilter: string[];
    organizationFilter: string[];
    assigneeFilter: string[];
    productL1Filter: string[];
    productL2Filter: string[];
    typeFilter: string[];
    siteIdFilter: string[];
    labelFilter?: string[];
}

const EMPTY_TAB_FILTERS: TabFilterValues = {
    searchQuery: "",
    statusFilter: [],
    priorityFilter: [],
    organizationFilter: [],
    assigneeFilter: [],
    productL1Filter: [],
    productL2Filter: [],
    typeFilter: [],
    siteIdFilter: [],
    labelFilter: [],
};

const SESSION_TAB_FILTERS_KEY = "starling_requests_tab_filters";

const getSessionTabFilters = (): Record<string, TabFilterValues> => {
    /* istanbul ignore next -- SSR guard in client component */
    if (typeof window === "undefined") return {};
    try {
        const stored = sessionStorage.getItem(SESSION_TAB_FILTERS_KEY);
        return stored ? JSON.parse(stored) : {};
    } catch {
        return {};
    }
};

const saveSessionTabFilters = (tabFilters: Record<string, TabFilterValues>) => {
    /* istanbul ignore next -- SSR guard in client component */
    if (typeof window === "undefined") return;
    try {
        sessionStorage.setItem(SESSION_TAB_FILTERS_KEY, JSON.stringify(tabFilters));
    } catch {}
};

const clearSessionTabFilters = () => {
    /* istanbul ignore next -- SSR guard in client component */
    if (typeof window === "undefined") return;
    try {
        sessionStorage.removeItem(SESSION_TAB_FILTERS_KEY);
    } catch {}
};

export function TicketsView() {
    const router = useRouter();
    const { showToast } = useToast();

    // Column visibility: null = show all columns (default). An array = user-customised selection.
    // Initialise to null; DynamoDB value is loaded in the preferences useEffect below.
    const [visibleColumnKeys, setVisibleColumnKeys] = useState<string[] | null>(DEFAULT_VISIBLE_COLUMN_KEYS);

    const saveColumnPreferenceToBackend = useCallback(async (columns: string[] | null) => {
        try {
            await http.put("/api/user/preferences", {
                key: "ticketsTableColumns",
                value: columns,
            });
        } catch (e) {
            console.error("Failed to persist column preferences to backend:", e);
        }
    }, []);

    const handleToggleColumnVisibility = (key: string, allColumnKeys: string[]) => {
        const prevKeys = visibleColumnKeys ?? allColumnKeys;
        const next = prevKeys.includes(key) ? prevKeys.filter((k) => k !== key) : [...prevKeys, key];

        // Optimistic UI update
        setVisibleColumnKeys(next);

        // Persist to DynamoDB (sole source of truth)
        saveColumnPreferenceToBackend(next);
    };

    const handleResetColumnVisibility = () => {
        // Optimistic UI update
        setVisibleColumnKeys(DEFAULT_VISIBLE_COLUMN_KEYS); // null → revert to "show all"

        // Persist default (null) to DynamoDB (sole source of truth)
        saveColumnPreferenceToBackend(null);
    };

    const [isSaveFilterModalOpen, setIsSaveFilterModalOpen] = useState(false);
    const [isSavedFiltersModalOpen, setIsSavedFiltersModalOpen] = useState(false);

    const {
        savedFilters,
        fetchSavedFilters,
        saveFilter,
        updateFilter,
        deleteFilter,
    } = useSavedFilters();

    useEffect(() => {
        fetchSavedFilters();
    }, [fetchSavedFilters]);

    // ── Infinite-scroll state (replaces numbered pagination) ──────────────────
    const {
        tickets,
        loading: ticketsLoading,
        loadingMore,
        error,
        hasMore,
        totalCount,
        loadMore,
        reset: resetTickets,
        retry,
        sentinelRef,
    } = useInfiniteTickets();

    // Legacy service for non-listing operations (update, transitions, etc.)
    const {
        hasAccess,
    } = useTicketService();

    const { user, loading: userLoading } = useUserSession();
    const {
        fetchAccountType,
        fetchEvalEligibility,
        fetchBulkOptions,
        fetchJiraConfig,
    } = useTicketOptions();
    const [accountInfo, setAccountInfo] = useState<{ userCategory: string; isMapped?: boolean; accountType?: string } | null>(null);
    const [canCreateEval, setCanCreateEval] = useState(false);
    const [isAccountLoading, setIsAccountLoading] = useState(true);

    useEffect(() => {
        if (userLoading) return; // Wait until MSAL and backend user session loads

        // Only fetch when username is populated
        if (user?.username) {
            setIsAccountLoading(true);
            Promise.all([
                fetchAccountType(user.username),
                fetchEvalEligibility(),
            ])
                .then(([info, eligibility]) => {
                    setAccountInfo(info);
                    setCanCreateEval(!!eligibility?.canCreateEval);
                    setIsAccountLoading(false);
                })
                .catch(() => setIsAccountLoading(false));
        } else {
            setIsAccountLoading(false);
        }
    }, [user?.username, userLoading, fetchAccountType, fetchEvalEligibility]);


    // Fetch user-customized preferences from DynamoDB backend
    useEffect(() => {
        if (userLoading) return;

        let isMounted = true;
        const fetchUserPreferences = async () => {
            try {
                const res = await http.get("/api/user/preferences");
                if (res.ok) {
                    const data = await res.json();
                    if (isMounted && data.success && data.preferences) {
                        // 1. Column preferences (DynamoDB is the sole source of truth)
                        if ("ticketsTableColumns" in data.preferences) {
                            let savedCols = data.preferences.ticketsTableColumns;
                            if (Array.isArray(savedCols) && isGtcUser(user?.email) && !savedCols.includes("eccn")) {
                                savedCols = [...savedCols, "eccn"];
                            }
                            if (Array.isArray(savedCols) && !savedCols.includes("customLabels")) {
                                savedCols = [...savedCols, "customLabels"];
                            }
                            if (savedCols === null || Array.isArray(savedCols)) {
                                setVisibleColumnKeys(savedCols);
                            }
                        }
                    }
                }
            } catch (e) {
                console.error("Failed to fetch user preferences from backend:", e);
            } finally {
                if (isMounted) {
                    setFiltersHydrated(true);
                }
            }
        };

        fetchUserPreferences();
        return () => {
            isMounted = false;
        };
    }, [userLoading, user?.email || user?.username]);

    const { organizations, hasAccess: jiraContextAccess } = useJira();

    const isCustomer = isCustomerAccount(user?.accountType);
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType) || Boolean(user?.isImpersonating);
    const isInternal = isInternalAccount(user?.accountType, user?.email, user?.groups);
    const isGtc = isGtcUser(user?.email);

    const canCreate = useMemo(() => {
        if (!accountInfo) return false;
        if (isReadOnly) return false;

        // If customer, they must be part of at least one organization to create tickets
        if (isCustomer && organizations.length === 0) return false;

        return isInternal || isCustomer || accountInfo.isMapped === true;
    }, [accountInfo, organizations, isInternal, isCustomer, isReadOnly]);

    const visibleTabs = useMemo(() => {
        if (isCustomer) {
            if (organizations.length === 0) {
                return ["My Requests"];
            }
            return ["My Requests", "Open Requests", "All Requests", "My Site Id Requests"];
        }
        if (isReadOnly) {
            return ["All Unassigned Requests", "Open Requests", "All Requests"];
        }
        return TABS.filter(tab => {
            if (tab === "All Unassigned Requests") return isInternal;
            if (tab === "My Site Id Requests") return false;
            return true;
        });
    }, [isInternal, isCustomer, isReadOnly, organizations]);

    const customEmptyState = useMemo(() => {
        if (isCustomer && organizations.length === 0) {
            if (!canCreateEval || isReadOnly) {
                return {
                    heading: "No Requests Yet",
                    message: "You have not submitted any requests yet.",
                };
            }
            return {
                heading: "No Requests Yet",
                message: "You have not submitted any requests. Click 'Create New Request' and select 'Create Eval Request' to get started.",
                action: (
                    <Button
                        variant="primary"
                        icon={Plus}
                        onClick={() => router.push("/tickets/new?type=eval")}
                    >
                        Create Eval Request
                    </Button>
                )
            };
        }
        return undefined;
    }, [isCustomer, organizations, router, canCreateEval, isReadOnly]);



    const loading = ticketsLoading || userLoading || isAccountLoading;


    const searchParams = useSearchParams();
    const tabParam = searchParams.get("tab");

    const initialActiveTab = useMemo(() => {
        const filter = searchParams.get("filter");
        if (tabParam) return tabParam;
        if (filter === "unassigned") return "All Unassigned Requests";
        if (filter === "critical" || filter === "in-progress") return "Open Requests";
        if (isReadOnly) return "Open Requests";
        return "My Requests";
    }, [tabParam, searchParams, isReadOnly]);

    const [activeTab, setActiveTab] = useState(initialActiveTab);
    const tabFiltersRef = useRef<Record<string, TabFilterValues>>({});
    const prevActiveTabRef = useRef<string>(initialActiveTab);
    const isTabSwitchingRef = useRef<boolean>(false);

    useEffect(() => {
        if (isCustomer && organizations.length === 0 && activeTab !== "My Requests") {
            setActiveTab("My Requests");
        }
    }, [isCustomer, organizations, activeTab]);
    const SHOW_GF_EVAL = false;
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<string[]>([]);
    const [priorityFilter, setPriorityFilter] = useState<string[]>([]);
    const [organizationFilter, setOrganizationFilter] = useState<string[]>([]);
    const [assigneeFilter, setAssigneeFilter] = useState<string[]>([]);
    const [productL1Filter, setProductL1Filter] = useState<string[]>([]);
    const [productL2Filter, setProductL2Filter] = useState<string[]>([]);
    const [typeFilter, setTypeFilter] = useState<string[]>([]);
    const [siteIdFilter, setSiteIdFilter] = useState<string[]>([]);
    const [labelFilter, setLabelFilter] = useState<string[]>([]);
    const [availableLabels, setAvailableLabels] = useState<string[]>([]);
    const [filtersHydrated, setFiltersHydrated] = useState(false);

    const applyFilterValues = useCallback((filters: TabFilterValues) => {
        setSearchQuery(filters.searchQuery || "");
        setStatusFilter(filters.statusFilter || []);
        setPriorityFilter(filters.priorityFilter || []);
        setOrganizationFilter(filters.organizationFilter || []);
        setAssigneeFilter(filters.assigneeFilter || []);
        setProductL1Filter(filters.productL1Filter || []);
        setProductL2Filter(filters.productL2Filter || []);
        setTypeFilter(filters.typeFilter || []);
        setSiteIdFilter(filters.siteIdFilter || []);
        setLabelFilter(filters.labelFilter || []);
    }, []);

    // Tab switching handler that preserves the active filters per tab during the session on the Requests page
    const switchTab = useCallback((newTab: string, updateUrl: boolean = true) => {
        if (newTab === activeTab) return;

        // 1. Save current filters for the tab we are leaving
        const currentFilters: TabFilterValues = {
            searchQuery,
            statusFilter,
            priorityFilter,
            organizationFilter,
            assigneeFilter,
            productL1Filter,
            productL2Filter,
            typeFilter,
            siteIdFilter,
            labelFilter,
        };
        tabFiltersRef.current[activeTab] = currentFilters;
        saveSessionTabFilters(tabFiltersRef.current);

        // 2. Load saved filters for the new tab (or empty default if untouched)
        const nextFilters = tabFiltersRef.current[newTab] || EMPTY_TAB_FILTERS;
        prevActiveTabRef.current = newTab;
        isTabSwitchingRef.current = true;
        applyFilterValues(nextFilters);

        // 3. Update active tab & sort
        setSortConfig(getDefaultSort(newTab));
        setActiveTab(newTab);

        // 4. Update URL if requested
        if (updateUrl) {
            const params = new URLSearchParams(searchParams.toString());
            params.set("tab", newTab);
            params.delete("filter");
            router.replace(`/tickets?${params.toString()}`, { scroll: false });
        }
    }, [
        activeTab,
        searchQuery,
        statusFilter,
        priorityFilter,
        organizationFilter,
        assigneeFilter,
        productL1Filter,
        productL2Filter,
        typeFilter,
        siteIdFilter,
        labelFilter,
        applyFilterValues,
        searchParams,
        router,
    ]);

    // Auto-save active tab filters to tabFiltersRef and sessionStorage whenever filter values change
    useEffect(() => {
        if (!filtersHydrated) return;

        /* istanbul ignore next -- defensive tab-switch race guard */
        if (prevActiveTabRef.current !== activeTab) {
            prevActiveTabRef.current = activeTab;
            return;
        }

        if (isTabSwitchingRef.current) {
            isTabSwitchingRef.current = false;
            return;
        }

        const currentFilters: TabFilterValues = {
            searchQuery,
            statusFilter,
            priorityFilter,
            organizationFilter,
            assigneeFilter,
            productL1Filter,
            productL2Filter,
            typeFilter,
            siteIdFilter,
            labelFilter,
        };

        tabFiltersRef.current[activeTab] = currentFilters;
        saveSessionTabFilters(tabFiltersRef.current);
    }, [
        filtersHydrated,
        activeTab,
        searchQuery,
        statusFilter,
        priorityFilter,
        organizationFilter,
        assigneeFilter,
        productL1Filter,
        productL2Filter,
        typeFilter,
        siteIdFilter,
        labelFilter,
    ]);

    // Initial mount: load any saved session filters for initial active tab,
    // or start fresh if user navigates to root /tickets with no query params.
    useEffect(() => {
        // Clean up any obsolete lastAppliedFilter_ keys from localStorage
        try {
            Object.keys(localStorage)
                .filter(k => k.startsWith("lastAppliedFilter_"))
                .forEach(k => localStorage.removeItem(k));
        } catch (e) {}

        if (searchParams.size === 0) {
            clearSessionTabFilters();
            tabFiltersRef.current = {};
            setFiltersHydrated(true);
            return;
        }

        const filterP = searchParams.get("filter");
        if (filterP) {
            setFiltersHydrated(true);
            return;
        }

        const sessionFilters = getSessionTabFilters();
        tabFiltersRef.current = sessionFilters;

        const initialFilters = sessionFilters[initialActiveTab];
        if (initialFilters) {
            applyFilterValues(initialFilters);
        }
        setFiltersHydrated(true);
    }, []);

    // When the user moves out of Support Requests (client-side navigation to another section),
    // clear the session tab filters so they start fresh when they return.
    useEffect(() => {
        let isUnloading = false;
        const handleBeforeUnload = () => {
            isUnloading = true;
        };
        window.addEventListener("beforeunload", handleBeforeUnload);

        return () => {
            window.removeEventListener("beforeunload", handleBeforeUnload);
            if (!isUnloading && typeof window !== "undefined") {
                setTimeout(() => {
                    if (!window.location.pathname.startsWith("/tickets")) {
                        clearSessionTabFilters();
                    }
                }, 100);
            }
        };
    }, []);

    const hasActiveFilters = useMemo(() =>
        searchQuery.trim().length > 0 ||
        statusFilter.length > 0 ||
        priorityFilter.length > 0 ||
        organizationFilter.length > 0 ||
        assigneeFilter.length > 0 ||
        productL1Filter.length > 0 ||
        productL2Filter.length > 0 ||
        typeFilter.length > 0 ||
        siteIdFilter.length > 0 ||
        labelFilter.length > 0,
        [searchQuery, statusFilter, priorityFilter, organizationFilter, assigneeFilter, productL1Filter, productL2Filter, typeFilter, siteIdFilter, labelFilter]);

    const handleSaveFilter = async (name: string) => {
        await saveFilter(name, activeTab, {
            searchQuery,
            statusFilter: statusFilter.join(','),
            priorityFilter: priorityFilter.join(','),
            organizationFilter: organizationFilter.join(','),
            assigneeFilter: assigneeFilter.join(','),
            productL1Filter: productL1Filter.join(','),
            productL2Filter: productL2Filter.join(','),
            typeFilter: typeFilter.join(','),
            siteIdFilter: siteIdFilter.join(','),
            labelFilter: labelFilter.join(','),
        });
    };

    const handleApplyFilter = useCallback((filter: any) => {
        const targetTab = filter.tab || activeTab;
        const appliedFilters: TabFilterValues = {
            searchQuery: filter.filters.searchQuery || "",
            statusFilter: filter.filters.statusFilter ? filter.filters.statusFilter.split(',').filter(Boolean) : [],
            priorityFilter: filter.filters.priorityFilter ? filter.filters.priorityFilter.split(',').filter(Boolean) : [],
            organizationFilter: filter.filters.organizationFilter ? filter.filters.organizationFilter.split(',').filter(Boolean) : [],
            assigneeFilter: filter.filters.assigneeFilter ? filter.filters.assigneeFilter.split(',').filter(Boolean) : [],
            productL1Filter: filter.filters.productL1Filter ? filter.filters.productL1Filter.split(',').filter(Boolean) : [],
            productL2Filter: filter.filters.productL2Filter ? filter.filters.productL2Filter.split(',').filter(Boolean) : [],
            typeFilter: filter.filters.typeFilter ? filter.filters.typeFilter.split(',').filter(Boolean) : [],
            siteIdFilter: filter.filters.siteIdFilter ? filter.filters.siteIdFilter.split(',').filter(Boolean) : [],
            labelFilter: filter.filters.labelFilter ? filter.filters.labelFilter.split(',').filter(Boolean) : [],
        };

        if (filter.tab && filter.tab !== activeTab) {
            setSortConfig(getDefaultSort(filter.tab));
            setActiveTab(filter.tab);
            prevActiveTabRef.current = filter.tab;
            const params = new URLSearchParams(searchParams.toString());
            params.set("tab", filter.tab);
            params.delete("filter");
            router.replace(`/tickets?${params.toString()}`, { scroll: false });
        }

        applyFilterValues(appliedFilters);

        const updated = {
            ...tabFiltersRef.current,
            [targetTab]: appliedFilters,
        };
        tabFiltersRef.current = updated;
        saveSessionTabFilters(updated);
    }, [activeTab, searchParams, router, applyFilterValues]);

    const [userSiteIds, setUserSiteIds] = useState<string[]>([]);

    useEffect(() => {
        if (isCustomer) {
            http.get("/api/jira/user/site-ids")
                .then(res => res.json())
                .then(data => {
                    if (data.success && data.site_ids) {
                        setUserSiteIds(data.site_ids);
                    }
                })
                .catch(err => console.error("Failed to fetch user site IDs", err));
        }
    }, [isCustomer]);

    useEffect(() => {
        if (userLoading) return;
        http.get("/api/jira/labels")
            .then(res => res.json())
            .then(data => {
                if (data.success && Array.isArray(data.labels)) {
                    setAvailableLabels(data.labels);
                }
            })
            .catch(err => console.error("Failed to fetch available labels", err));
    }, [userLoading]);

    const handleClearFilters = React.useCallback(() => {
        setSearchQuery("");
        setStatusFilter([]);
        setPriorityFilter([]);
        setOrganizationFilter([]);
        setAssigneeFilter([]);
        setProductL1Filter([]);
        setProductL2Filter([]);
        setTypeFilter([]);
        setSiteIdFilter([]);
        setLabelFilter([]);

        const updated = {
            ...tabFiltersRef.current,
            [activeTab]: { ...EMPTY_TAB_FILTERS },
        };
        tabFiltersRef.current = updated;
        saveSessionTabFilters(updated);
    }, [activeTab]);

    const [selectedIds, setSelectedIds] = useState<string[]>([]);

    // ── Sorting ───────────────────────────────────────────────────────────────
    // Maps frontend column keys to their JQL field names.
    const COLUMN_TO_JQL_FIELD: Record<string, string> = {
        id: "key",
        subject: "summary",
        priority: "priority",
        status: "status",
        assignee: "assignee",
        reporter: "reporter",
        createdDate: "created",
        updatedDate: "updated",
        closedDate: "closedDate",
        requestType: "issuetype",
        caseNumber: "caseNumber",
        organization: "organization",
        productL1: "productL1",
        productL2: "productL2",
    };
    // Returns the appropriate default sort for a given tab.
    // All tabs default to sorting by Updated Date desc.
    const getDefaultSort = (tab: string): { key: string; direction: "asc" | "desc" } =>
        ({ key: "updatedDate", direction: "desc" });

    const [sortConfig, setSortConfig] = useState<{ key: string; direction: "asc" | "desc" }>(
        getDefaultSort(initialActiveTab)
    );

    // Bulk Edit State
    const [isBulkEditModalOpen, setIsBulkEditModalOpen] = useState(false);
    const [isBulkUpdating, setIsBulkUpdating] = useState(false);
    const [bulkEditData, setBulkEditData] = useState({
        assignee: "Keep as is",
        priority: "Keep as is",
        status: "Keep as is",
    });

    const { updateTicket, doTransition, fetchTransitions } = useTicketService();

    // Delete Confirmation State (Unused dead code - preserved for reference)
    // const [ticketToDelete, setTicketToDelete] = useState<any>(null);
    // const [isDeleting, setIsDeleting] = useState(false);
    // const handleDeleteTicket = async () => {
    //     if (!ticketToDelete) return;
    //     setIsDeleting(true);
    //     try {
    //         setTicketToDelete(null);
    //         showToast("Request deleted successfully", "success");
    //     } catch (error) {
    //         console.error("Failed to delete ticket", error);
    //     } finally {
    //         setIsDeleting(false);
    //     }
    // };

    // Debounce search query to prevent excessive API calls
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearchQuery(searchQuery);
        }, 200);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    // ── Trigger a fresh load whenever API-level filters change ────────────────
    // hasInitialLoadedRef prevents this effect from running before the first load.
    const hasInitialLoadedRef = useRef(false);

    const loadData = useCallback((overrideSort?: { key: string; direction: "asc" | "desc" }) => {
        const activeSort = overrideSort ?? sortConfig;
        const jqlField = activeSort ? COLUMN_TO_JQL_FIELD[activeSort.key] : undefined;
        resetTickets({
            search: debouncedSearchQuery || undefined,
            status: statusFilter.length > 0 ? statusFilter : undefined,
            priority: priorityFilter.length > 0 ? priorityFilter : undefined,
            assignee: assigneeFilter.length > 0 ? assigneeFilter : undefined,
            organization: organizationFilter.length > 0 ? organizationFilter : undefined,
            requestType: typeFilter.length > 0 ? typeFilter.flatMap(t => t === "Support Request" ? ["Support Request", "Submit a request or incident"] : [t]) : undefined,
            product: productL1Filter.length > 0 ? productL1Filter : undefined,
            productL2: productL2Filter.length > 0 ? productL2Filter : undefined,
            filter: activeTab,
            orderBy: jqlField || "key",
            orderDirection: activeSort?.direction ?? "desc",
            siteId: siteIdFilter.length > 0 ? siteIdFilter : undefined,
            customLabels: labelFilter.length > 0 ? labelFilter : undefined,
        });
    }, [
        resetTickets,
        statusFilter,
        priorityFilter,
        assigneeFilter,
        organizationFilter,
        typeFilter,
        productL1Filter,
        productL2Filter,
        debouncedSearchQuery,
        activeTab,
        sortConfig,
        siteIdFilter,
        labelFilter,
    ]);

    // Effect 1 — re-run when filters change (after initial load)
    // Deps array is always size 1 — no HMR size-change warning.
    useEffect(() => {
        if (!hasInitialLoadedRef.current) return;  // skip until first load is done
        loadData();
    }, [loadData]);

    // Effect 2 — trigger the ONE initial load after sessionStorage is hydrated
    // Deps array is always size 2 — no HMR size-change warning.
    useEffect(() => {
        if (!filtersHydrated) return;
        hasInitialLoadedRef.current = true;
        loadData();
    }, [filtersHydrated, loadData]);

    const filterParam = searchParams.get("filter");



    // Sync activeTab with URL (handles browser back/forward)
    useEffect(() => {
        let targetTab: string | null = null;
        if (tabParam && visibleTabs.includes(tabParam)) {
            targetTab = tabParam;
        } else if (!tabParam && !filterParam) {
            targetTab = isReadOnly ? "Open Requests" : "My Requests";
        } else if (tabParam === "All Unassigned Requests" && !isInternal) {
            targetTab = "All Requests";
        } else if (tabParam && !visibleTabs.includes(tabParam)) {
            targetTab = isReadOnly ? "Open Requests" : "My Requests";
        }

        if (targetTab && targetTab !== activeTab) {
            switchTab(targetTab, false);
        }
    }, [tabParam, filterParam, visibleTabs, isInternal, isReadOnly, activeTab, switchTab]);

    // ─── Force Reset on Root Navigation ──────────────────────────────────
    // If the user navigates to exactly "/tickets" (no params at all), 
    // we reset all filters and stored session tab filters to ensure a clean state.
    useEffect(() => {
        if (searchParams.size === 0 && filtersHydrated) {
            tabFiltersRef.current = {};
            clearSessionTabFilters();
            handleClearFilters();
        }
    }, [searchParams, filtersHydrated, handleClearFilters]);

    useEffect(() => {
        if (!filterParam) return;
        if (filterParam === "unassigned") {
            setSortConfig(getDefaultSort("All Unassigned Requests"));
            setActiveTab("All Unassigned Requests");
            prevActiveTabRef.current = "All Unassigned Requests";
            setAssigneeFilter([]);
            setStatusFilter([]);
            setPriorityFilter([]);
            setSearchQuery("");
            setOrganizationFilter([]);
            setTypeFilter(["Support Request"]);
            setProductL1Filter([]);
            setProductL2Filter([]);
            setSiteIdFilter([]);
        } else if (filterParam === "critical") {
            setSortConfig(getDefaultSort("Open Requests"));
            setActiveTab("Open Requests");
            prevActiveTabRef.current = "Open Requests";
            setPriorityFilter(["Critical"]);
            setAssigneeFilter([]);
            setStatusFilter([]);
            setSearchQuery("");
            setOrganizationFilter([]);
            setTypeFilter(["Support Request"]);
            setProductL1Filter([]);
            setProductL2Filter([]);
            setSiteIdFilter([]);
        } else if (filterParam === "in-progress") {
            setSortConfig(getDefaultSort("Open Requests"));
            setActiveTab("Open Requests");
            prevActiveTabRef.current = "Open Requests";
            setStatusFilter(["In Progress"]);
            setAssigneeFilter([]);
            setPriorityFilter([]);
            setSearchQuery("");
            setOrganizationFilter([]);
            setTypeFilter(["Support Request"]);
            setProductL1Filter([]);
            setProductL2Filter([]);
            setSiteIdFilter([]);
        }
    }, [filterParam]);

    const normalizedTickets = useMemo(() => {
        const userEmailPrefix = user?.username?.split("@")[0].toLowerCase();

        return tickets.map((t: any) => {
            const orgData = t.organizations?.[0];
            const organizationName = typeof orgData === 'object' && orgData !== null
                ? (orgData.name || orgData.label || "—")
                : (orgData || "—");

            const statusLabel = typeof t.status === 'object' && t.status !== null
                ? (t.status.name || t.status.label || "Unknown")
                : (t.status || "Unknown");

            const priorityLabel = typeof t.priority === 'object' && t.priority !== null
                ? (t.priority.name || t.priority.label || "Medium")
                : (t.priority || "Medium");

            return {
                id: t.issueKey,
                caseNumber: t.caseNumber,
                subject: t.summary,
                description: t.description,
                organization: organizationName,
                status: statusLabel,
                priority: priorityLabel,
                createdDate: t.createdDate || t.created,
                updatedDate: t.updatedDate,
                closedDate: t.closedDate,
                daysInStatus: t.daysInStatus,
                productL1: t.productL1,
                productL2: (t as any).productL2,
                eccn: (t as any).eccn,
                customLabels: Array.isArray(t.customLabels)
                    ? t.customLabels
                    : typeof t.customLabels === "string" && t.customLabels.trim()
                        ? t.customLabels.split(",").map((s: string) => s.trim()).filter(Boolean)
                        : (Array.isArray(t.labels) ? t.labels : []),
                requestType: (() => {
                    const raw = t.requestType ? (typeof t.requestType === 'string' ? t.requestType : t.requestType.name) : "";
                    return (typeof raw === 'string' && raw.trim() === "Submit a request or incident") ? "Support Request" : raw;
                })(),
                assignee: {
                    name: t.assignee
                        ? (() => {
                            const displayName = (typeof t.assignee === "string" ? t.assignee : t.assignee.displayName)?.trim();
                            if (!displayName || displayName === "Unassigned") return "Unassigned";
                            const parts = displayName.split(" ").filter(Boolean);
                            if (parts.length >= 2) {
                                const firstName = parts[0];
                                const lastInitial = parts[parts.length - 1][0];
                                return `${firstName} ${lastInitial}.`;
                            }
                            return displayName;
                        })()
                        : "Unassigned",
                    fullName: t.assignee
                        ? (typeof t.assignee === "string" ? t.assignee : t.assignee.displayName || "Unassigned").trim()
                        : "Unassigned",
                    accountId: t.assignee && typeof t.assignee === "object" ? (t.assignee.accountId || "") : "",
                    initials: (typeof t.assignee === "string" ? t.assignee : t.assignee?.displayName || "Unassigned").trim().toLowerCase() === "unassigned"
                        ? "U"
                        : (typeof t.assignee === "string" ? t.assignee : t.assignee.displayName)
                            .split(" ")
                            .map((n: string) => n[0])
                            .join("")
                            .substring(0, 2)
                            .toUpperCase(),
                    isMe: Boolean(
                        user?.username &&
                        (typeof t.assignee === "string"
                            ? t.assignee.toLowerCase() === user.name.toLowerCase() ||
                            t.assignee.toLowerCase() === user.username.toLowerCase() ||
                            (userEmailPrefix && (t.assignee.toLowerCase() === userEmailPrefix || t.assignee.toLowerCase().startsWith(userEmailPrefix + "@")))
                            : (t.assignee?.emailAddress?.toLowerCase() === user.username.toLowerCase() ||
                                t.assignee?.displayName?.toLowerCase() === user.name.toLowerCase() ||
                                t.assignee?.displayName?.toLowerCase() === user.username.toLowerCase() ||
                                (userEmailPrefix && (t.assignee?.emailAddress?.toLowerCase() === userEmailPrefix ||
                                    t.assignee?.emailAddress?.toLowerCase().startsWith(userEmailPrefix + "@") ||
                                    t.assignee?.displayName?.toLowerCase() === userEmailPrefix))))
                    ),
                },
                reporter: {
                    name: t.reporter
                        ? (() => {
                            // (JSM often stores email as displayName; person names still show, not "—").
                            if (typeof t.reporter === "string") {
                                const raw = t.reporter.trim();
                                if (!raw) return "—";
                                if (raw.includes("@")) return raw;
                                const parts = raw.split(" ").filter(Boolean);
                                if (parts.length >= 2) {
                                    return `${parts[0]} ${parts[parts.length - 1][0]}.`;
                                }
                                return raw;
                            }
                            const email = (t.reporter.emailAddress || "").trim();
                            if (email) return email;
                            const displayName = (t.reporter.displayName || "").trim();
                            if (!displayName) return "—";
                            if (displayName.includes("@")) return displayName;
                            const parts = displayName.split(" ").filter(Boolean);
                            if (parts.length >= 2) {
                                return `${parts[0]} ${parts[parts.length - 1][0]}.`;
                            }
                            return displayName;
                        })()
                        : "—",
                    initials: t.reporter
                        ? (() => {
                            const label = typeof t.reporter === "string"
                                ? t.reporter.trim()
                                : (
                                    (t.reporter.emailAddress || "").trim()
                                    || (t.reporter.displayName || "").trim()
                                );
                            if (!label) return "—";
                            if (label.includes("@")) {
                                return label.split("@")[0].substring(0, 2).toUpperCase();
                            }
                            return label
                                .split(" ")
                                .filter(Boolean)
                                .map((n: string) => n[0])
                                .join("")
                                .substring(0, 2)
                                .toUpperCase();
                        })()
                        : "—",
                    isMe: Boolean(
                        user?.username && t.reporter &&
                        (typeof t.reporter === "string"
                            ? t.reporter.toLowerCase() === user.name.toLowerCase() ||
                            t.reporter.toLowerCase() === user.username.toLowerCase() ||
                            (userEmailPrefix && (t.reporter.toLowerCase() === userEmailPrefix || t.reporter.toLowerCase().startsWith(userEmailPrefix + "@")))
                            : (t.reporter.emailAddress?.toLowerCase() === user.username.toLowerCase() ||
                                t.reporter.displayName?.toLowerCase() === user.name.toLowerCase() ||
                                t.reporter.displayName?.toLowerCase() === user.username.toLowerCase() ||
                                (userEmailPrefix && (t.reporter.emailAddress?.toLowerCase() === userEmailPrefix ||
                                    t.reporter.emailAddress?.toLowerCase().startsWith(userEmailPrefix + "@") ||
                                    t.reporter.displayName?.toLowerCase() === userEmailPrefix))))
                    )
                },
                watchers: (t.watchers || []).map((w: any) => ({
                    name: typeof w === 'string' ? w : w.displayName,
                    isMe: Boolean(
                        user?.username &&
                        (typeof w === "string"
                            ? w.toLowerCase() === user.name.toLowerCase() ||
                            w.toLowerCase() === user.username.toLowerCase() ||
                            (userEmailPrefix && (w.toLowerCase() === userEmailPrefix || w.toLowerCase().startsWith(userEmailPrefix + "@")))
                            : (w.emailAddress?.toLowerCase() === user.username.toLowerCase() ||
                                w.displayName?.toLowerCase() === user.name.toLowerCase() ||
                                w.displayName?.toLowerCase() === user.username.toLowerCase() ||
                                (userEmailPrefix && (w.emailAddress?.toLowerCase() === userEmailPrefix ||
                                    w.emailAddress?.toLowerCase().startsWith(userEmailPrefix + "@") ||
                                    w.displayName?.toLowerCase() === userEmailPrefix))))
                    )
                })),
            };
        });
    }, [tickets, user]);

    // ─── Cumulative Filter Discovery ──────────────────────────────────────────
    // Instead of deriving available filters from the current (filtered) list,
    // we keep a "Master List" that grows as we discover new values across pages.
    const [masterStatuses, setMasterStatuses] = useState<Set<string>>(new Set());
    const [masterPriorities, setMasterPriorities] = useState<Set<string>>(new Set());
    const [masterOrgs, setMasterOrgs] = useState<Set<string>>(new Set());
    const [masterProducts, setMasterProducts] = useState<Set<string>>(new Set());
    const [masterProductL2s, setMasterProductL2s] = useState<Set<string>>(new Set());
    const [masterProductHierarchy, setMasterProductHierarchy] = useState<Record<string, string[]>>({});
    const [productHierarchyLoaded, setProductHierarchyLoaded] = useState(false);
    const [masterAssignees, setMasterAssignees] = useState<Set<string>>(new Set());
    const [masterTypes, setMasterTypes] = useState<Set<string>>(new Set());

    // Fetch authoritative metadata from JIRA on mount
    useEffect(() => {
        const fetchMetadata = async () => {
            try {
                const resp = await http.get("/api/jira/metadata");
                const data = await resp.json();
                if (data.success) {
                    if (data.statuses) setMasterStatuses(prev => new Set([...Array.from(prev), ...data.statuses]));
                    if (data.priorities) setMasterPriorities(prev => new Set([...Array.from(prev), ...data.priorities]));
                    if (data.assignees) setMasterAssignees(prev => new Set([...Array.from(prev), ...data.assignees]));
                    if (data.organizations) setMasterOrgs(prev => new Set([...Array.from(prev), ...data.organizations]));
                    if (data.products) setMasterProducts(prev => new Set([...Array.from(prev), ...data.products]));
                    if (data.productL2s) setMasterProductL2s(prev => new Set([...Array.from(prev), ...data.productL2s]));
                    if (data.requestTypes) {
                        const mapped = data.requestTypes.map((rt: string) => rt === "Submit a request or incident" ? "Support Request" : rt);
                        setMasterTypes(prev => new Set([...Array.from(prev), ...mapped]));
                    }
                }
            } catch (err) {
                console.error("Failed to fetch JIRA metadata", err);
            }
        };
        fetchMetadata();
    }, []);

    useEffect(() => {
        let isMounted = true;

        const fetchProductHierarchy = async () => {
            try {
                const config = await fetchJiraConfig();
                const requestTypeId = config?.support_request_type_id;
                if (!requestTypeId) return;

                const bulkOptions = await fetchBulkOptions(requestTypeId);
                const hierarchyOptions = bulkOptions["product-hierarchy"] as Array<{
                    value: string;
                    label: string;
                    children?: Array<{ value?: string; label?: string; name?: string }>;
                }> | undefined;
                if (!isMounted || !hierarchyOptions?.length) return;

                const hierarchy: Record<string, string[]> = {};
                hierarchyOptions.forEach(parent => {
                    const productL1 = parent.label?.trim();
                    if (!productL1) return;

                    hierarchy[productL1] = Array.from(new Set(
                        (parent.children || [])
                            .map(child => (child.label || child.name || child.value || "").trim())
                            .filter(Boolean)
                    ));
                });

                if (Object.keys(hierarchy).length === 0) return;

                setMasterProductHierarchy(hierarchy);
                setMasterProducts(previous => new Set([...Array.from(previous), ...Object.keys(hierarchy)]));
                setMasterProductL2s(previous => new Set([
                    ...Array.from(previous),
                    ...Object.values(hierarchy).flat(),
                ]));
                setProductHierarchyLoaded(true);
            } catch (error) {
                console.error("Failed to fetch Product L1/L2 filter options", error);
            }
        };

        fetchProductHierarchy();
        return () => {
            isMounted = false;
        };
    }, [fetchBulkOptions, fetchJiraConfig]);

    useEffect(() => {
        if (normalizedTickets.length === 0) return;

        let changed = false;
        const newStatuses = new Set(masterStatuses);
        const newPriorities = new Set(masterPriorities);
        const newOrgs = new Set(masterOrgs);
        const newProducts = new Set(masterProducts);
        const newProductL2s = new Set(masterProductL2s);
        const newAssignees = new Set(masterAssignees);
        const newTypes = new Set(masterTypes);

        normalizedTickets.forEach(t => {
            if (t.status && !newStatuses.has(t.status)) { newStatuses.add(t.status); changed = true; }
            if (t.priority && !newPriorities.has(t.priority)) { newPriorities.add(t.priority); changed = true; }
            if (t.organization && t.organization !== "—" && !newOrgs.has(t.organization)) { newOrgs.add(t.organization); changed = true; }
            if (t.productL1 && !newProducts.has(t.productL1)) { newProducts.add(t.productL1); changed = true; }
            if (t.productL2 && !newProductL2s.has(t.productL2)) { newProductL2s.add(t.productL2); changed = true; }
            if (t.requestType && !newTypes.has(t.requestType)) { newTypes.add(t.requestType); changed = true; }

            const assigneeObj = t.assignee;
            if (assigneeObj) {
                const fullName = assigneeObj.fullName;
                const accountId = assigneeObj.accountId;
                if (fullName && fullName !== "Unassigned" && fullName !== "—") {
                    const val = accountId ? `${fullName}:${accountId}` : fullName;
                    if (!newAssignees.has(val)) {
                        newAssignees.add(val);
                        changed = true;
                    }
                }
            }
        });

        if (changed) {
            setMasterStatuses(newStatuses);
            setMasterPriorities(newPriorities);
            setMasterOrgs(newOrgs);
            setMasterProducts(newProducts);
            setMasterProductL2s(newProductL2s);
            setMasterAssignees(newAssignees);
            setMasterTypes(newTypes);
        }
    }, [normalizedTickets]);

    useEffect(() => {
        if (normalizedTickets.length === 0) return;

        setMasterProductHierarchy(previous => {
            const next = { ...previous };
            let changed = false;

            normalizedTickets.forEach(ticket => {
                const productL1 = ticket.productL1?.trim();
                const productL2 = ticket.productL2?.trim();
                if (!productL1 || !productL2) return;

                const children = next[productL1] || [];
                if (!children.includes(productL2)) {
                    next[productL1] = [...children, productL2];
                    changed = true;
                }
            });

            return changed ? next : previous;
        });
    }, [normalizedTickets]);

    const availablePriorities = useMemo(() => {
        const PRIORITY_ORDER = ["Blocker", "Critical", "High", "Major", 'Medium', "Minor", 'Low', "Trivial"];
        const unique = new Set<string>();
        const seen = new Set<string>();

        masterPriorities.forEach(p => {
            if (p) {
                // Strip digit prefix (e.g., "3-High" -> "High", "2-Medium" -> "Medium")
                const clean = p.trim().replace(/^\d+-/, "");
                const lower = clean.toLowerCase();
                if (!seen.has(lower)) {
                    seen.add(lower);
                    unique.add(clean);
                }
            }
        });

        return Array.from(unique).sort((a, b) => {
            const indexA = PRIORITY_ORDER.indexOf(a);
            const indexB = PRIORITY_ORDER.indexOf(b);
            if (indexA !== -1 && indexB !== -1) return indexA - indexB;
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;
            return a.localeCompare(b);
        });
    }, [masterPriorities]);

    // Map clean priority name -> original Jira priority name (e.g. "High" -> "3-High")
    const priorityOriginalMap = useMemo(() => {
        const map = new Map<string, string>();
        masterPriorities.forEach(p => {
            if (p) {
                const clean = p.trim().replace(/^\d+-/, "");
                if (!map.has(clean)) {
                    map.set(clean, p.trim());
                }
            }
        });
        return map;
    }, [masterPriorities]);

    const availableStatuses = useMemo(() => Array.from(masterStatuses).sort(), [masterStatuses]);
    const availableOrganizations = useMemo(() => Array.from(masterOrgs).sort(), [masterOrgs]);
    const availableProductL1s = useMemo(() => Array.from(masterProducts).sort(), [masterProducts]);
    const availableProductL2s = useMemo(() => {
        if (!productHierarchyLoaded || productL1Filter.length === 0) {
            return Array.from(masterProductL2s).sort();
        }

        const matchingProductL2s = productL1Filter.flatMap(productL1 => masterProductHierarchy[productL1] || []);
        return Array.from(new Set(matchingProductL2s)).sort();
    }, [masterProductL2s, masterProductHierarchy, productHierarchyLoaded, productL1Filter]);

    useEffect(() => {
        if (!productHierarchyLoaded || productL1Filter.length === 0) return;

        const validProductL2s = new Set(availableProductL2s);
        setProductL2Filter(current => {
            const filtered = current.filter(productL2 => validProductL2s.has(productL2));
            return filtered.length === current.length ? current : filtered;
        });
    }, [availableProductL2s, productHierarchyLoaded, productL1Filter]);
    const availableAssignees = useMemo(() => {
        const unique = new Map<string, string>(); // accountId -> name

        Array.from(masterAssignees).forEach(item => {
            const index = item.indexOf(":");
            if (index !== -1) {
                const name = item.substring(0, index);
                const accountId = item.substring(index + 1);

                if (unique.has(accountId)) {
                    const existingName = unique.get(accountId) || "";
                    if (name.length > existingName.length) {
                        unique.set(accountId, name);
                    }
                } else {
                    unique.set(accountId, name);
                }
            } else {
                if (!unique.has(item)) {
                    unique.set(item, item);
                }
            }
        });

        return Array.from(unique.entries())
            .map(([accountId, name]) => ({ name, accountId }))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [masterAssignees]);
    const availableRequestTypes = useMemo(() => Array.from(masterTypes).sort(), [masterTypes]);

    const filteredTickets = useMemo(() => {
        let result = [...normalizedTickets];

        if (sortConfig) {
            result.sort((a: any, b: any) => {
                let aVal: any = "";
                let bVal: any = "";

                if (sortConfig.key === "assignee") {
                    aVal = a.assignee?.name || a.assignee?.fullName || "";
                    bVal = b.assignee?.name || b.assignee?.fullName || "";
                } else if (sortConfig.key === "reporter") {
                    aVal = a.reporter?.name || "";
                    bVal = b.reporter?.name || "";
                } else if (sortConfig.key === "createdDate" || sortConfig.key === "updatedDate" || sortConfig.key === "closedDate") {
                    const aDate = a[sortConfig.key] ? new Date(a[sortConfig.key]).getTime() : 0;
                    const bDate = b[sortConfig.key] ? new Date(b[sortConfig.key]).getTime() : 0;
                    return sortConfig.direction === "asc" ? aDate - bDate : bDate - aDate;
                } else if (sortConfig.key === "priority") {
                    const PRIORITY_ORDER: Record<string, number> = {
                        blocker: 1,
                        highest: 1,
                        "1-highest": 1,
                        critical: 2,
                        urgent: 2,
                        "6-urgent": 2,
                        high: 3,
                        "2-high": 3,
                        medium: 4,
                        "3-medium": 4,
                        normal: 5,
                        "8-normal": 5,
                        low: 6,
                        "4-low": 6,
                        lowest: 7,
                        "5-lowest": 7,
                        trivial: 8,
                    };
                    const aClean = String(a.priority || "").trim().toLowerCase();
                    const bClean = String(b.priority || "").trim().toLowerCase();
                    const aRank = PRIORITY_ORDER[aClean] ?? 99;
                    const bRank = PRIORITY_ORDER[bClean] ?? 99;
                    if (aRank !== bRank) {
                        return sortConfig.direction === "asc" ? aRank - bRank : bRank - aRank;
                    }
                } else if (sortConfig.key === "id") {
                    const aNum = parseInt(String(a.id || "").replace(/^\D+/, ""), 10);
                    const bNum = parseInt(String(b.id || "").replace(/^\D+/, ""), 10);
                    if (!isNaN(aNum) && !isNaN(bNum)) {
                        return sortConfig.direction === "asc" ? aNum - bNum : bNum - aNum;
                    }
                    aVal = a.id || "";
                    bVal = b.id || "";
                } else {
                    aVal = a[sortConfig.key] || "";
                    bVal = b[sortConfig.key] || "";
                }

                // Push empty / null / "—" values to the bottom regardless of sort direction
                const aEmpty = !aVal || aVal === "—" || aVal === "Unassigned" || aVal === "Unknown";
                const bEmpty = !bVal || bVal === "—" || bVal === "Unassigned" || bVal === "Unknown";
                if (aEmpty && bEmpty) return 0;
                if (aEmpty) return 1;
                if (bEmpty) return -1;

                const comparison = String(aVal).localeCompare(String(bVal), undefined, {
                    numeric: true,
                    sensitivity: "base",
                });
                return sortConfig.direction === "asc" ? comparison : -comparison;
            });
        }

        return result;
    }, [
        normalizedTickets,
        searchQuery,
        activeTab,
        statusFilter,
        priorityFilter,
        organizationFilter,
        assigneeFilter,
        productL1Filter,
        productL2Filter,
        typeFilter,
        sortConfig,
    ]);

    // Infinite scroll: all filtered tickets are already accumulated in memory.
    // No client-side page slicing needed.

    const { isExporting, startFullDatasetExport } = useBackgroundExport();
    const isExportingAll = isExporting(activeTab);


    const handleExportFullDataset = async () => {
        await startFullDatasetExport({
            activeTab,
            debouncedSearchQuery,
            statusFilter,
            priorityFilter,
            assigneeFilter,
            organizationFilter,
            typeFilter,
            productL1Filter,
            siteIdFilter,
            sortConfig,
            userEmail: user?.email || user?.username,
            isCustomer,
            visibleColumns: visibleColumnKeys,
        });
    };

    // UI helpers
    const handleSelectRow = (id: string) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
        );
    };

    const handleBulkUpdate = async () => {
        if (selectedIds.length === 0) return;
        setIsBulkUpdating(true);

        try {
            const promises = selectedIds.map(async (id) => {
                const fields: any = {};
                if (bulkEditData.assignee !== "Keep as is") {
                    fields.assignee = bulkEditData.assignee === "Unassigned" ? null : { accountId: bulkEditData.assignee };
                }
                if (bulkEditData.priority !== "Keep as is") {
                    const priorityMap: Record<string, string> = {
                        'Critical': '1', 'Highest': '1', '1-Highest': '1',
                        'Urgent': '6', '6-Urgent': '6',
                        'High': '2', '2-High': '2',
                        'Medium': '3', '3-Medium': '3',
                        'Normal': '8', '8-Normal': '8',
                        'Low': '4', '4-Low': '4',
                        'Lowest': '5', '5-Lowest': '5',
                        'Blocker': '1', 'Major': '3', 'Minor': '4', 'Trivial': '5'
                    };
                    const origPriority = priorityOriginalMap.get(bulkEditData.priority) ?? bulkEditData.priority;
                    const match = origPriority.match(/^(\d+)-/);
                    const priorityId = match ? match[1] : (priorityMap[bulkEditData.priority] || '3');
                    fields.priority = { id: priorityId };
                }

                const updateData: TicketUpdateData = {};
                if (Object.keys(fields).length > 0) {
                    updateData.fields = fields;
                }

                // Update standard fields
                if (Object.keys(updateData).length > 0) {
                    await updateTicket(id, updateData);
                }

                // Handle status transition if needed
                if (bulkEditData.status !== "Keep as is") {
                    const transitions = await fetchTransitions(id);
                    const targetTransition = transitions.find(t =>
                        t.name.toLowerCase() === bulkEditData.status.toLowerCase() ||
                        t.to.name.toLowerCase() === bulkEditData.status.toLowerCase()
                    );
                    if (targetTransition) {
                        await doTransition(id, targetTransition.id);
                    }
                }
            });

            await Promise.all(promises);
            showToast(`Successfully updated ${selectedIds.length} requests`, "success");
            setIsBulkEditModalOpen(false);
            setSelectedIds([]);
            loadData();
        } catch (err) {
            console.error("Bulk update failed", err);
            showToast("Failed to update some requests", "error");
        } finally {
            setIsBulkUpdating(false);
        }
    };

    const handleSelectAll = () => {
        setSelectedIds((prev) =>
            prev.length === filteredTickets.length
                ? []
                : filteredTickets.map((t) => t.id)
        );
    };

    const handleSort = (key: string) => {
        const newDirection: "asc" | "desc" =
            sortConfig?.key === key && sortConfig.direction === "asc" ? "desc" : "asc";
        const newSort = { key, direction: newDirection };
        setSortConfig(newSort);

        // If this column maps to a JQL field, trigger a backend reload with the new sort.
        if (COLUMN_TO_JQL_FIELD[key]) {
            loadData(newSort);
        }
    };

    const getStatusVariant = (status: string) => getTicketStatusVariant(status);

    const REQUEST_TYPE_CONFIG: Record<string, { icon: any; variant: any }> = {
        "Access Request": { icon: Headset, variant: "warning" },
        "Emailed request": { icon: Mail, variant: "secondary" },
        "Eval License Request": { icon: ClipboardCheck, variant: "success" },
        "GF Eval Request": { icon: Origami, variant: "danger" },
        "Support Request": { icon: LifeBuoy, variant: "info" },
        "On-Line Training Request": { icon: GraduationCap, variant: "warning" },
        "Online Training Request": { icon: GraduationCap, variant: "warning" },
        "Training Request": { icon: GraduationCap, variant: "warning" },
        "Submit a request or incident": { icon: LifeBuoy, variant: "info" },
    };

    const allColumns = [
        {
            label: "Type",
            width: "80px",
            minWidth: "80px",
            key: "requestType",
            sticky: true,
            sortable: true,
            render: (t: any) => {
                const config = REQUEST_TYPE_CONFIG[t.requestType] || { icon: HelpCircle, variant: "neutral" };
                return (
                    <div className="flex items-center justify-center" title={t.requestType}>
                        <Icon icon={config.icon} variant={config.variant} size="sm" withBackground />
                    </div>
                );
            }
        },
        {
            label: "ID",
            key: "id",
            width: "100px",
            minWidth: "100px",
            sticky: true,
            sortable: true,
            render: (t: any) => (
                <Link
                    href={`/tickets/${t.id}?fromTab=${encodeURIComponent(activeTab)}`}
                    className="underline font-medium text-brand-primary"
                >
                    {t.id.replace(/^[A-Z]+-/, "")}
                </Link>
            )
        },
        {
            label: "Subject",
            key: "subject",
            sortable: true,
            sticky: true,
            width: "320px",
            minWidth: "220px",
            render: (t: any) => (
                <Link
                    href={`/tickets/${t.id}?fromTab=${encodeURIComponent(activeTab)}`}
                    className="underline font-medium text-brand-primary block truncate max-w-full"
                    title={t.subject}
                >
                    {t.subject}
                </Link>
            ),
        },
        {
            label: "Case\u00A0Number",
            key: "caseNumber",
            width: "140px",
            minWidth: "130px",
            sortable: true,
            render: (t: any) => <span className="truncate block max-w-full">{t.caseNumber || "—"}</span>
        },
        { label: "Priority", key: "priority", sortable: true, width: "135px", minWidth: "135px", render: (t: any) => <Priority level={t.priority} showLabel /> },
        {
            label: "Status",
            key: "status",
            sortable: true,
            width: "320px",
            minWidth: "200px",
            render: (t: any) => {
                const explanation = getCustomerStatusExplanation(t.status);
                return (
                    <div className="flex items-center gap-2">
                        <Badge variant={getStatusVariant(t.status) as any}>{t.status}</Badge>
                        {explanation && (
                            <CustomerStatusInfoIcon
                                status={t.status}
                                wrapperClassName="md:hidden md:group-hover:inline-flex"
                            />
                        )}
                        {typeof t.daysInStatus === 'number' && (
                            <span className="text-xs text-neutral-400 dark:text-neutral-500 whitespace-nowrap shrink-0">
                                {t.daysInStatus} day{t.daysInStatus === 1 ? '' : 's'}
                            </span>
                        )}
                    </div>
                );
            },
        },
        ...(!isCustomer ? [{
            label: "Organization",
            key: "organization",
            width: "180px",
            minWidth: "140px",
            sortable: true,
            render: (t: any) => (
                <div className="truncate max-w-[200px]" title={t.organization}>
                    {t.organization}
                </div>
            ),
        }] : []),
        {
            label: "Labels",
            key: "customLabels",
            width: "180px",
            minWidth: "140px",
            sortable: false,
            render: (t: any) => <TicketLabelsCell labels={t.customLabels ?? t.labels} />,
        },
        { label: "Product L1", key: "productL1", width: "180px", minWidth: "140px", sortable: true },
        { label: "Product L2", key: "productL2", width: "180px", minWidth: "140px", sortable: true },
        ...(isGtc && (activeTab === "All Requests" || activeTab === "Open Requests") ? [{
            label: "Eval Product ECCN",
            key: "eccn",
            width: "160px",
            minWidth: "140px",
            sortable: false,
            render: (t: any) => <span>{t.eccn ? (t.eccn.eccn || "N/A") : "—"}</span>,
        }] : []),
        ...(!isCustomer && activeTab !== "All Unassigned Requests" ? [{
            label: "Assignee",
            key: "assignee",
            width: "160px",
            minWidth: "140px",
            sortable: true,
            render: (t: any) => (
                <div className="flex items-center gap-2 truncate max-w-full">
                    {t.assignee.initials === "+" ? (
                        <div className="w-6 h-6 flex items-center justify-center bg-neutral-100 rounded-full shrink-0">+</div>
                    ) : (
                        <Avatar name={t.assignee.name} initials={t.assignee.initials} size="xs" title={t.assignee.name} />
                    )}
                    <span className="truncate max-w-[120px]" title={t.assignee.name}>{t.assignee.name}</span>
                </div>
            ),
        }] : []),
        {
            label: "Created Date",
            key: "createdDate",
            sortable: true,
            width: "120px",
            minWidth: "100px",
            render: (t: any) => (
                <span className="whitespace-nowrap truncate block">
                    {t.createdDate
                        ? new Date(t.createdDate).toLocaleString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                        })
                        : "—"}
                </span>
            ),
        },
        {
            label: "Updated Date",
            key: "updatedDate",
            sortable: true,
            width: "120px",
            minWidth: "100px",
            render: (t: any) => (
                <span className="whitespace-nowrap truncate block">
                    {t.updatedDate
                        ? new Date(t.updatedDate).toLocaleString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                        })
                        : "—"}
                </span>
            ),
        },
        {
            label: "Case Closed Date",
            key: "closedDate",
            sortable: true,
            width: "140px",
            minWidth: "120px",
            render: (t: any) => (
                <span className="whitespace-nowrap truncate block">
                    {t.closedDate
                        ? new Date(t.closedDate).toLocaleString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                        })
                        : "—"}
                </span>
            ),
        },
        {
            label: "Reporter",
            key: "reporter",
            sortable: true,
            width: "160px",
            minWidth: "140px",
            render: (t: any) => (
                <div className="flex items-center gap-2 whitespace-nowrap truncate max-w-full">
                    <Avatar name={t.reporter.name} initials={t.reporter.initials} size="xs" title={t.reporter.name} />
                    <span title={t.reporter.name} className="truncate">{t.reporter.name}</span>
                </div>
            ),
        },
    ];

    const columns = useMemo(() => {
        // null means all columns visible
        if (visibleColumnKeys === null) return allColumns;
        return allColumns.filter((col) =>
            col.key === "id" || col.key === "subject" || visibleColumnKeys.includes(col.key as string)
        );
    }, [allColumns, visibleColumnKeys]);

    // Option 2 — Filtered & Selected: export current in-memory data (selected rows first, else all filtered)
    const exportFilteredToCSV = () => {
        const source =
            selectedIds.length > 0
                ? filteredTickets.filter(t => selectedIds.includes(t.id))
                : filteredTickets;
        if (!source.length) {
            showToast('No records to export', 'info');
            return;
        }
        const headers = columns.map(c => c.label.replace(/\u00A0/g, ' '));
        const rows = source.map(t => columns.map(c => getTicketCellValue(t, c.key as string)).join(','));
        const label = selectedIds.length > 0 ? `selected_${selectedIds.length}` : 'filtered';
        downloadCSV(headers, rows, `requests_${label}_export_${new Date().toISOString().split('T')[0]}.csv`);
        showToast(`Exported ${rows.length} records`, 'success');
    };

    if (!loading && !hasAccess && !isCustomer) {
        return (
            <PageContent>
                <Empty
                    icon={AlertCircle}
                    heading="Access Restricted"
                    message="You do not have permission to view requests for this organization."
                />
            </PageContent>
        );
    }

    return (
        <>
            <div className="flex flex-col h-[calc(100vh-5rem)] max-h-[calc(100vh-5rem)] overflow-hidden">
                <PageHeader>
                    <TitleMain>
                        <Title level={1}>Requests</Title>
                    </TitleMain>

                    <ActionRight>
                        <Dropdown
                            trigger={
                                <Tooltip content={isExportingAll ? "Exporting CSV..." : "Export as CSV"} position="bottom" wrapperClassName="md:hidden">
                                    <Button
                                        variant="action"
                                        icon={Download}
                                    //isLoading={isExportingAll}
                                    // disabled={isExportingAll}
                                    />
                                </Tooltip>
                            }
                            items={[
                                {
                                    label: `Full Dataset (${activeTab})`,
                                    onClick: handleExportFullDataset,
                                },
                                {
                                    label: selectedIds.length > 0
                                        ? `Current View (${selectedIds.length} selected)`
                                        : 'Current View',
                                    onClick: exportFilteredToCSV,
                                },
                            ]}
                        />

                        {!isCustomer && (
                            <Button
                                variant="default"
                                size="sm"
                                icon={Link2}
                                onClick={() => router.push(`/tickets/linked-requests?fromTab=${encodeURIComponent(activeTab)}`)}
                            >
                                Linked Jira Requests
                            </Button>
                        )}

                        {!isReadOnly && (canCreate || canCreateEval) && (
                            <Dropdown
                                trigger={
                                    <Button variant="primary" size="sm" icon={Plus}>
                                        Create New Request
                                    </Button>
                                }
                                items={[
                                    ...(canCreate ? [{
                                        label: "Create Support Request",
                                        onClick: () => router.push("/tickets/new"),
                                    }] : []),
                                    ...(canCreateEval ? [{
                                        label: "Create Eval Request",
                                        onClick: () => router.push("/tickets/new?type=eval"),
                                    }, {
                                        label: "Create On-Line Training Request",
                                        onClick: () => router.push("/tickets/new?type=training"),
                                    }] : []),
                                    // ...(SHOW_GF_EVAL && (accountInfo?.accountType !== 'customer' || ["internal", "staff", "agent", "atlassian"].includes((accountInfo?.userCategory || "").toLowerCase())) ? [{
                                    //     label: "Create GF-initiated Eval Request",
                                    //     onClick: () => router.push("/tickets/new?type=gf-eval"),
                                    // }] : []),
                                ]}

                            />
                        )}
                    </ActionRight>

                </PageHeader>

                <PageContent
                    outerClassName="flex-1 min-h-0 flex-col overflow-hidden !bg-card"
                    className="!py-0 flex-1 flex flex-col min-h-0 overflow-hidden h-full"
                >
                    <div className="">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 w-full">
                            <Tabs
                                tabs={visibleTabs}
                                activeTab={activeTab}
                                onTabChange={(tab) => switchTab(tab, true)}
                                variant="underline"
                            />


                            {/* Desktop: Search Bar & Column Config */}
                            <div className="hidden md:flex items-center justify-end gap-2.5">
                                {isCustomer && activeTab === "My Site Id Requests" && (
                                    <Button
                                        variant="default"
                                        size="sm"
                                        icon={Link2}
                                        className="whitespace-nowrap shrink-0"
                                        onClick={() => router.push(`/tickets/linked-requests?fromTab=${encodeURIComponent(activeTab)}`)}
                                    >
                                        Linked Jira Requests
                                    </Button>
                                )}
                                <div className="w-full max-w-[240px]">
                                    <Input
                                        icon={Search}
                                        size="sm"
                                        placeholder="Search requests"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                </div>
                                <Dropdown
                                    trigger={
                                        <Tooltip content={isExportingAll ? "Exporting CSV..." : "Export as CSV"} position="bottom">
                                            <Button
                                                variant="default"
                                                icon={Download}
                                            //isLoading={isExportingAll}
                                            // disabled={isExportingAll}
                                            />
                                        </Tooltip>
                                    }
                                    items={[
                                        {
                                            label: `Full Dataset (${activeTab})`,
                                            onClick: handleExportFullDataset,
                                        },
                                        {
                                            label: selectedIds.length > 0
                                                ? `Current View (${selectedIds.length} selected)`
                                                : 'Current View',
                                            onClick: exportFilteredToCSV,
                                        },
                                    ]}
                                />
                                <ConfigureColumnsDropdown
                                    allColumns={allColumns}
                                    visibleColumnKeys={visibleColumnKeys}
                                    onToggleColumnVisibility={handleToggleColumnVisibility}
                                    onResetColumnVisibility={handleResetColumnVisibility}
                                    showLabelText={true}
                                />
                            </div>
                        </div>

                        {/* Mobile: Search + action buttons row */}
                        <div className="flex md:hidden items-center gap-2 pt-2 pb-1">
                            {isCustomer && activeTab === "My Site Id Requests" && (
                                <Tooltip content="Linked Jira Requests" position="bottom">
                                    <Button
                                        variant="default"
                                        size="sm"
                                        icon={Link2}
                                        aria-label="Linked Jira Requests"
                                        onClick={() => router.push(`/tickets/linked-requests?fromTab=${encodeURIComponent(activeTab)}`)}
                                    />
                                </Tooltip>
                            )}
                            <div className="flex-1">
                                <Input
                                    icon={Search}
                                    size="sm"
                                    placeholder="Search requests"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                            <Tooltip content="View saved filters" position="bottom">
                                <Button variant="default" size="sm" icon={List} onClick={() => setIsSavedFiltersModalOpen(true)} aria-label="View saved filters" />
                            </Tooltip>
                            <Tooltip content={hasActiveFilters ? "Save current filter" : "Select at least one filter to save"} position="bottom">
                                <Button variant="default" size="sm" icon={Save} onClick={() => setIsSaveFilterModalOpen(true)} disabled={!hasActiveFilters} aria-label="Save filter" />
                            </Tooltip>
                            <Dropdown
                                trigger={
                                    <Tooltip content={isExportingAll ? "Exporting CSV..." : "Export as CSV"} position="bottom">
                                        <Button
                                            variant="default"
                                            size="sm"
                                            icon={Download}
                                        // isLoading={isExportingAll}
                                        // disabled={isExportingAll}
                                        />
                                    </Tooltip>
                                }
                                items={[
                                    {
                                        label: `Full Dataset (${activeTab})`,
                                        onClick: handleExportFullDataset,
                                    },
                                    {
                                        label: selectedIds.length > 0
                                            ? `Current View (${selectedIds.length} selected)`
                                            : 'Current View',
                                        onClick: exportFilteredToCSV,
                                    },
                                ]}
                            />
                            <ConfigureColumnsDropdown
                                allColumns={allColumns}
                                visibleColumnKeys={visibleColumnKeys}
                                onToggleColumnVisibility={handleToggleColumnVisibility}
                                onResetColumnVisibility={handleResetColumnVisibility}
                                showLabelText={false}
                            />
                        </div>



                        <TicketsToolbar
                            searchQuery={searchQuery}
                            setSearchQuery={setSearchQuery}
                            statusFilter={statusFilter}
                            setStatusFilter={setStatusFilter}
                            priorityFilter={priorityFilter}
                            setPriorityFilter={setPriorityFilter}
                            organizationFilter={organizationFilter}
                            setOrganizationFilter={setOrganizationFilter}
                            assigneeFilter={assigneeFilter}
                            setAssigneeFilter={setAssigneeFilter}
                            productL1Filter={productL1Filter}
                            setProductL1Filter={setProductL1Filter}
                            productL2Filter={productL2Filter}
                            setProductL2Filter={setProductL2Filter}
                            typeFilter={typeFilter}
                            setTypeFilter={setTypeFilter}
                            onClearFilters={handleClearFilters}
                            availableOrganizations={availableOrganizations}
                            availablePriorities={availablePriorities}
                            availableStatuses={
                                activeTab === "Open Requests"
                                    ? availableStatuses.filter((status) =>
                                        !["declined", "closed", "resolved"].includes(status.trim().toLowerCase())
                                    )
                                    : availableStatuses
                            }
                            availableProductL1s={availableProductL1s}
                            availableProductL2s={availableProductL2s}
                            availableAssignees={availableAssignees}
                            availableRequestTypes={availableRequestTypes}
                            canViewInternalFilters={isInternal}
                            showAssigneeFilter={activeTab !== "My Requests" && activeTab !== "My Site Id Requests" && activeTab !== "All Unassigned Requests"}
                            siteIdFilter={siteIdFilter}
                            setSiteIdFilter={setSiteIdFilter}
                            availableSiteIds={userSiteIds}
                            showSiteIdFilter={activeTab === "My Site Id Requests"}
                            labelFilter={labelFilter}
                            setLabelFilter={setLabelFilter}
                            availableLabels={availableLabels}
                            savedFiltersCount={savedFilters?.length || 0}
                            onOpenSavedFilters={() => setIsSavedFiltersModalOpen(true)}
                            onOpenSaveFilter={() => setIsSaveFilterModalOpen(true)}
                            hasActiveFilters={hasActiveFilters}
                            showStatusExplanations={true}
                        />
                    </div>

                    <div className="flex-1 min-h-0 flex flex-col pb-4">
                        {error ? (
                            <div className="bg-red-50 border border-red-200 text-red-700 p-8 rounded-xl text-center my-8">
                                <p className="mb-4 font-medium">{error}</p>
                                <Button variant="outline" className="mx-auto" onClick={() => retry()}>
                                    Retry
                                </Button>
                            </div>
                        ) : (
                            <div className="flex-1 min-h-0 flex flex-col min-w-0">
                                <DataTable
                                    variant="condensed"
                                    shadow
                                    noBorder
                                    loading={loading}
                                    data={filteredTickets}
                                    columns={columns}
                                    selectable={!isReadOnly}
                                    infiniteScroll
                                    totalCount={totalCount}
                                    onSelectionChange={isReadOnly ? undefined : setSelectedIds}
                                    selectedIds={selectedIds}
                                    onSelectRow={isReadOnly ? undefined : handleSelectRow}
                                    onSelectAll={isReadOnly ? undefined : handleSelectAll}
                                    onSort={handleSort}
                                    sortConfig={sortConfig}
                                    maxHeight="100%"
                                    emptyState={customEmptyState || {
                                        message: "Try adjusting your filters or creating a new request.",
                                        action: !isReadOnly && (canCreate || canCreateEval) ? (
                                            <Dropdown
                                                trigger={
                                                    <Button variant="primary" icon={Plus}>
                                                        Create New
                                                    </Button>
                                                }
                                                items={[
                                                    ...(canCreate ? [{
                                                        label: "Create Support Request",
                                                        onClick: () => router.push("/tickets/new"),
                                                    }] : []),
                                                    ...(canCreateEval ? [{
                                                        label: "Create Eval Request",
                                                        onClick: () => router.push("/tickets/new?type=eval"),
                                                    }, {
                                                        label: "Create On-Line Training Request",
                                                        onClick: () => router.push("/tickets/new?type=training"),
                                                    }] : []),
                                                    // ...(SHOW_GF_EVAL && (accountInfo?.accountType !== 'customer' || ["internal", "staff", "agent", "atlassian"].includes((accountInfo?.userCategory || "").toLowerCase())) ? [{
                                                    //     label: "Create GF-initiated Eval Request",
                                                    //     onClick: () => router.push("/tickets/new?type=gf-eval"),
                                                    // }] : []),
                                                ]}

                                            />
                                        ) : undefined
                                    }}
                                    footer={
                                        <>
                                            {/* ── Infinite-scroll sentinel ───────────────────────── */}
                                            {hasMore && (
                                                <div ref={sentinelRef} className="h-8 w-full" aria-hidden />
                                            )}

                                            {/* Loading indicator for subsequent pages */}
                                            {loadingMore && (
                                                <div className="flex items-center justify-center py-6 gap-3 text-neutral-500">
                                                    <Spin size="sm" />
                                                    <span className="text-sm">Loading more requests…</span>
                                                </div>
                                            )}
                                        </>
                                    }
                                    actions={(t) => (
                                        <Dropdown
                                            trigger={<Button variant="ghost" size="sm" icon={MoreVertical} className="hover:bg-neutral-100 dark:hover:bg-neutral-10" />}
                                            items={[
                                                { label: "View Details", onClick: () => router.push(`/tickets/${t.id}?tab=overview&fromTab=${encodeURIComponent(activeTab)}`) },
                                                ...(!isCustomer
                                                    ? [
                                                        {
                                                            label: "View Activity",
                                                            onClick: () =>
                                                                router.push(
                                                                    `/tickets/${t.id}?tab=activity&fromTab=${encodeURIComponent(activeTab)}`
                                                                ),
                                                        },
                                                    ]
                                                    : []), {
                                                    label: "Copy Link",
                                                    onClick: () => {
                                                        const url = `${window.location.origin}/tickets/${t.id}`;
                                                        navigator.clipboard.writeText(url);
                                                        showToast("Link copied to clipboard", "success");
                                                    }
                                                },
                                            ]}
                                        />
                                    )}
                                />
                            </div>
                        )}

                        {/* End-of-list indicator */}
                        {!hasMore && filteredTickets.length > 0 && !loadingMore && (
                            <p className="shrink-0 text-center text-xs text-neutral-400 py-2">
                                All {filteredTickets.length} requests loaded
                            </p>
                        )}
                    </div>
                </PageContent>
            </div>

            {/* Bulk Edit Floating Bar */}
            {selectedIds.length > 0 && (
                <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 animate-in slide-in-from-bottom-4 duration-300 w-[calc(100%-2rem)] max-w-2xl sm:w-auto">
                    <div className="bg-neutral-900 dark:bg-neutral-500 text-white dark:text-black px-4 sm:px-6 py-3 rounded-xl shadow-2xl flex items-center justify-between sm:justify-start gap-4 sm:gap-6 border border-white/10 backdrop-blur-md bg-opacity-90">
                        <div className="flex items-center gap-2 sm:gap-3 pr-4 sm:pr-6 border-r border-white/10">
                            <button
                                onClick={() => setSelectedIds([])}
                                className="p-1 hover:bg-white/10 dark:hover:bg-neutral-600 rounded-full transition-colors"
                            >
                                <X className="w-4 h-4" />
                            </button>
                            <span className="font-medium text-xs sm:text-sm whitespace-nowrap">
                                {selectedIds.length} <span className="hidden sm:inline">work items</span> selected
                            </span>
                        </div>

                        <div className="flex items-center gap-2 sm:gap-4">
                            {!isCustomer && (
                                <button
                                    onClick={() => {
                                        setBulkEditData({
                                            assignee: "Keep as is",
                                            priority: "Keep as is",
                                            status: "Keep as is",
                                        });
                                        setIsBulkEditModalOpen(true);
                                    }}
                                    className="flex items-center gap-2 px-2 sm:px-3 py-1.5 hover:bg-white/10 dark:hover:bg-neutral-600 rounded-lg transition-colors text-xs sm:text-sm font-medium"
                                >
                                    <Icon icon={Pencil} size="sm" className="text-white dark:text-neutral-100" />
                                    Edit
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    const selectedTickets = filteredTickets.filter(t => selectedIds.includes(t.id));
                                    const text = selectedTickets.map(t =>
                                        `${t.id.replace(/^[A-Z]+-/, "")} | ${t.priority} | ${t.subject} | ${t.status}`
                                    ).join("\n");
                                    navigator.clipboard.writeText(text);
                                    showToast("Copied details to clipboard", "info");
                                }}
                                className="flex items-center gap-2 px-2 sm:px-3 py-1.5 hover:bg-white/10 dark:hover:bg-neutral-600 rounded-lg transition-colors text-xs sm:text-sm font-medium"
                                title="Copy to clipboard"
                            >
                                <Icon icon={Copy} size="sm" className="text-white dark:text-neutral-100" />
                                <span className="hidden sm:inline">Copy to clipboard</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}


            {/* Bulk Edit Modal */}
            <Modal
                isOpen={isBulkEditModalOpen}
                onClose={() => setIsBulkEditModalOpen(false)}
                title={
                    <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-bold text-neutral-900">Bulk edit</span>
                        <span className="text-xl text-neutral-400 font-medium">{selectedIds.length} work items</span>
                    </div>
                }
                maxWidth="max-w-md"
            >
                <div className="p-4 sm:p-8 space-y-6 sm:space-y-8">
                    <Text variant="muted" size="sm" className="block">
                        Modify any of the below fields to continue.
                    </Text>

                    <div className="p-4 sm:p-6 bg-neutral-50 rounded-xl border border-neutral-100 space-y-6">
                        {!isCustomer && (
                            <div className="flex flex-col sm:grid sm:grid-cols-[100px_1fr] sm:items-center gap-2 sm:gap-4">
                                <label className="text-sm font-medium text-neutral-600">Assignee</label>
                                <div className="min-w-0">
                                    <UISelect
                                        value={bulkEditData.assignee}
                                        onValueChange={(val) => setBulkEditData(prev => ({ ...prev, assignee: val }))}
                                        options={[
                                            { label: "Keep as is", value: "Keep as is" },
                                            { label: "Unassigned", value: "Unassigned" },
                                            ...availableAssignees.map(a => ({ label: a.name, value: a.accountId || a.name }))
                                        ]}
                                    />
                                </div>
                            </div>
                        )}

                        {!isCustomer && (
                            <div className="flex flex-col sm:grid sm:grid-cols-[100px_1fr] sm:items-center gap-2 sm:gap-4">
                                <label className="text-sm font-medium text-neutral-600">Status</label>
                                <div className="min-w-0">
                                    <UISelect
                                        searchable={false}
                                        value={bulkEditData.status}
                                        onValueChange={(val) => setBulkEditData(prev => ({ ...prev, status: val }))}
                                        options={[
                                            { label: "Keep as is", value: "Keep as is" },
                                            ...availableStatuses.map(s => ({ label: s, value: s }))
                                        ]}
                                    />
                                </div>
                            </div>
                        )}

                        <div className="flex flex-col sm:grid sm:grid-cols-[100px_1fr] sm:items-center gap-2 sm:gap-4">
                            <label className="text-sm font-medium text-neutral-600">Priority</label>
                            <div className="min-w-0">
                                <UISelect
                                    searchable={false}
                                    value={bulkEditData.priority}
                                    onValueChange={(val) => setBulkEditData(prev => ({ ...prev, priority: val }))}
                                    options={[
                                        { label: "Keep as is", value: "Keep as is" },
                                        ...availablePriorities.map(p => ({
                                            label: p,
                                            value: p,
                                            render: () => <Priority level={p} showLabel />
                                        }))
                                    ]}
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 pt-4">
                        <Button
                            variant="primary"
                            className="w-full sm:w-auto px-8 py-2.5 font-bold shadow-lg shadow-brand-primary/20"
                            onClick={handleBulkUpdate}
                            isLoading={isBulkUpdating}
                        >
                            Save
                        </Button>
                        <Button
                            variant="ghost"
                            className="w-full sm:w-auto px-6 py-2.5 font-medium text-neutral-500 hover:text-neutral-700"
                            onClick={() => setIsBulkEditModalOpen(false)}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            </Modal>

            {/* <ConfirmModal
                isOpen={!!ticketToDelete}
                onClose={() => setTicketToDelete(null)}
                onConfirm={handleDeleteTicket}
                title="Delete Request"
                message={`Are you sure you want to delete request ${ticketToDelete?.id}? This action cannot be undone.`}
                confirmText="Delete request"
                cancelText="Cancel"
                type="danger"
                isLoading={isDeleting}
            /> */}

            <SaveFilterModal
                isOpen={isSaveFilterModalOpen}
                onClose={() => setIsSaveFilterModalOpen(false)}
                onSave={handleSaveFilter}
                hasActiveFilters={hasActiveFilters}
            />

            <SavedFiltersModal
                isOpen={isSavedFiltersModalOpen}
                onClose={() => setIsSavedFiltersModalOpen(false)}
                filters={savedFilters}
                availableOrganizations={availableOrganizations}
                availablePriorities={availablePriorities}
                availableStatuses={availableStatuses}
                availableProductL1s={availableProductL1s}
                availableProductL2s={availableProductL2s}
                availableAssignees={availableAssignees}
                availableRequestTypes={availableRequestTypes}
                availableSiteIds={userSiteIds}
                availableLabels={availableLabels}
                canViewInternalFilters={isInternal}
                onApply={handleApplyFilter}
                onDelete={deleteFilter}
                onUpdate={updateFilter}
            />
        </>
    );
}