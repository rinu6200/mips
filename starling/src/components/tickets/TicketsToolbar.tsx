import React, { useState } from "react";
import { Search, X, SlidersHorizontal, Filter, Headset, Mail, ClipboardCheck, LifeBuoy, HelpCircle, ClipboardPlus, List, Save, Origami, GraduationCap } from "lucide-react";
import { Input, Select, Button, Flex, Badge, Title, Priority, Icon, MultiSelectFilter } from "@/components/ui";//MultiSelectFilter added on Support Requests view page
import { CustomerStatusInfoIcon, getCustomerStatusExplanation } from "./CustomerStatusInfoIcon";

const REQUEST_TYPE_CONFIG: Record<string, { icon: any; variant: any }> = {
    "Access Request": { icon: Headset, variant: "warning" },
    "Emailed request": { icon: Mail, variant: "secondary" },
    "Eval License Request": { icon: ClipboardCheck, variant: "success" },
    "GF Eval Request": { icon: Origami, variant: "danger" },
    "Support Request": { icon: LifeBuoy, variant: "info" },
    "On-Line Training Request": { icon: GraduationCap, variant: "warning" },
    "Online Training Request": { icon: GraduationCap, variant: "warning" },
    "Training Request": { icon: GraduationCap, variant: "warning" },
    // "Submit a request or incident": { icon: LifeBuoy, variant: "info" }, // keep as fallback for legacy tickets
};

interface TicketsToolbarProps {
    searchQuery: string;
    setSearchQuery: (val: string) => void;
    statusFilter: string[];
    setStatusFilter: (val: string[]) => void;
    priorityFilter: string[];
    setPriorityFilter: (val: string[]) => void;
    organizationFilter: string[];
    setOrganizationFilter: (val: string[]) => void;
    assigneeFilter: string[];
    setAssigneeFilter: (val: string[]) => void;
    productL1Filter: string[];
    setProductL1Filter: (val: string[]) => void;
    productL2Filter?: string[];
    setProductL2Filter?: (val: string[]) => void;
    typeFilter: string[];
    setTypeFilter: (val: string[]) => void;
    availableOrganizations?: string[];
    availablePriorities?: string[];
    availableStatuses?: string[];
    availableProductL1s?: string[];
    availableProductL2s?: string[];
    availableAssignees?: (string | { name: string; accountId: string })[];
    availableRequestTypes?: string[];
    canViewInternalFilters?: boolean;
    showAssigneeFilter?: boolean;
    onClearFilters: () => void;
    siteIdFilter?: string[];
    setSiteIdFilter?: (val: string[]) => void;
    availableSiteIds?: string[];
    showSiteIdFilter?: boolean;
    labelFilter?: string[];
    setLabelFilter?: (val: string[]) => void;
    availableLabels?: string[];
    savedFiltersCount?: number;
    onOpenSavedFilters?: () => void;
    onOpenSaveFilter?: () => void;
    hasActiveFilters?: boolean;
    showStatusExplanations?: boolean;
}

export function TicketsToolbar({
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    priorityFilter,
    setPriorityFilter,
    organizationFilter,
    setOrganizationFilter,
    assigneeFilter,
    setAssigneeFilter,
    productL1Filter,
    setProductL1Filter,
    productL2Filter = [],
    setProductL2Filter,
    typeFilter,
    setTypeFilter,
    availableOrganizations = [],
    availablePriorities = [],
    availableStatuses = [],
    availableProductL1s = [],
    availableProductL2s = [],
    availableAssignees = [],
    availableRequestTypes = [],
    canViewInternalFilters,
    showAssigneeFilter = true,
    onClearFilters,
    siteIdFilter = [],
    setSiteIdFilter,
    availableSiteIds = [],
    showSiteIdFilter = false,
    labelFilter = [],
    setLabelFilter,
    availableLabels = [],
    savedFiltersCount,
    onOpenSavedFilters,
    onOpenSaveFilter,
    hasActiveFilters = false,
    showStatusExplanations = false,
}: TicketsToolbarProps) {
    const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);

    const activeFiltersCount = [
        statusFilter.length > 0 ? "yes" : "",
        priorityFilter.length > 0 ? "yes" : "",
        organizationFilter.length > 0 ? "yes" : "",
        (showAssigneeFilter && assigneeFilter.length > 0) ? "yes" : "",
        productL1Filter.length > 0 ? "yes" : "",
        (productL2Filter && productL2Filter.length > 0) ? "yes" : "",
        typeFilter.length > 0 ? "yes" : "",
        (showSiteIdFilter && siteIdFilter.length > 0) ? "yes" : "",
        (labelFilter && labelFilter.length > 0) ? "yes" : ""
    ].filter(Boolean).length;

    const hasFilters = searchQuery ||
        statusFilter.length > 0 ||
        priorityFilter.length > 0 ||
        (showAssigneeFilter && assigneeFilter.length > 0) ||
        organizationFilter.length > 0 ||
        productL1Filter.length > 0 ||
        (productL2Filter && productL2Filter.length > 0) ||
        typeFilter.length > 0 ||
        (showSiteIdFilter && siteIdFilter.length > 0) ||
        (labelFilter && labelFilter.length > 0);

    const renderFilterOptions = (isMobile: boolean = false) => (
        <>
            <MultiSelectFilter
                label={isMobile ? "Type" : undefined}
                value={typeFilter}
                onChange={setTypeFilter}
                placeholder="All Types"
                variant="compact"
                options={availableRequestTypes.map(t => {
                    const displayLabel = t === "Submit a request or incident" ? "Support Request" : t;
                    const config = REQUEST_TYPE_CONFIG[displayLabel] || REQUEST_TYPE_CONFIG[t] || { icon: HelpCircle, variant: "neutral" };
                    return {
                        label: displayLabel,
                        value: t,
                        render: () => (
                            <div className="flex items-center gap-2">
                                <Icon icon={config.icon} variant={config.variant} size="xs" withBackground className="shrink-0" />
                                <span className="shrink-0 flex-1">{displayLabel}</span>
                            </div>
                        )
                    };
                })}
                className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
            />

            <MultiSelectFilter
                label={isMobile ? "Status" : undefined}
                value={statusFilter}
                onChange={setStatusFilter}
                placeholder="All Status"
                variant="compact"
                options={availableStatuses.map(s => ({
                    label: s,
                    value: s,
                    ...(showStatusExplanations && getCustomerStatusExplanation(s) ? {
                        render: () => (
                            <div className="group/status flex items-center justify-between gap-2 w-full">
                                <span>{s}</span>
                                <CustomerStatusInfoIcon
                                    status={s}
                                    wrapperClassName={
                                        isMobile
                                            ? "inline-flex"
                                            : "md:hidden md:group-hover:inline-flex md:group-hover/status:inline-flex"
                                    }
                                />
                            </div>
                        )
                    } : {})
                }))}
                className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
            />

            <MultiSelectFilter
                label={isMobile ? "Priority" : undefined}
                value={priorityFilter}
                onChange={setPriorityFilter}
                placeholder="All Priority"
                variant="compact"
                options={availablePriorities.map(p => ({
                    label: p,
                    value: p,
                    render: () => <Priority level={p} showLabel />
                }))}
                className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
            />

            {canViewInternalFilters && showAssigneeFilter && (
                <MultiSelectFilter
                    label={isMobile ? "Assignee" : undefined}
                    value={assigneeFilter}
                    onChange={setAssigneeFilter}
                    placeholder="All Assignees"
                    variant="compact"
                    options={[
                        { label: "Unassigned", value: "Unassigned" },
                        ...availableAssignees.map(a => {
                            if (typeof a === "object" && a !== null) {
                                return { label: a.name, value: a.accountId || a.name };
                            }
                            return { label: a, value: a };
                        })
                    ]}
                    className={isMobile ? "w-full" : "shrink-0"}
                />
            )}

            {canViewInternalFilters && (
                <MultiSelectFilter
                    label={isMobile ? "Organization" : undefined}
                    value={organizationFilter}
                    onChange={setOrganizationFilter}
                    placeholder="All Organizations"
                    variant="compact"
                    options={availableOrganizations.map(org => ({ label: org, value: org }))}
                    className={isMobile ? "w-full" : "shrink-0"}
                />
            )}

            <MultiSelectFilter
                label={isMobile ? "Product L1" : undefined}
                value={productL1Filter}
                onChange={setProductL1Filter}
                placeholder="All Product L1"
                variant="compact"
                options={availableProductL1s.map(p => ({ label: p, value: p }))}
                className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
            />

            {setProductL2Filter && (
                <MultiSelectFilter
                    label={isMobile ? "Product L2" : undefined}
                    value={productL2Filter}
                    onChange={setProductL2Filter}
                    placeholder="All Product L2"
                    variant="compact"
                    options={availableProductL2s.map(p => ({ label: p, value: p }))}
                    className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
                />
            )}

            {showSiteIdFilter && setSiteIdFilter && (
                <MultiSelectFilter
                    label={isMobile ? "Site ID" : undefined}
                    value={siteIdFilter}
                    onChange={setSiteIdFilter}
                    placeholder="All Site Ids"
                    variant="compact"
                    options={availableSiteIds.map(sid => ({ label: sid, value: sid }))}
                    className={isMobile ? "w-full" : "shrink-0 w-[160px]"}
                />
            )}

            {setLabelFilter && (
                <MultiSelectFilter
                    label={isMobile ? "Labels" : undefined}
                    value={labelFilter}
                    onChange={setLabelFilter}
                    placeholder="All Labels"
                    variant="compact"
                    options={availableLabels.map(lbl => ({ label: lbl, value: lbl }))}
                    className={isMobile ? "w-full" : "shrink-0 min-w-[160px]"}
                />
            )}
        </>
    );

    return (
        <div className="mb-2">
            <div className="hidden md:flex items-center justify-between gap-2 w-full">
                {/* Scrollable Filter Options */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1 px-0.5 flex-1 min-w-0">
                    {renderFilterOptions(false)}
                </div>

                {/* Divider Line */}
                <div className="h-6 w-px bg-border shrink-0 mx-1 self-center" />

                {/* Filter Actions */}
                <div className="flex items-center gap-2 shrink-0 py-1">
                    {hasFilters && (
                        <button
                            type="button"
                            onClick={onClearFilters}
                            className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-neutral-50 hover:border-neutral-300 text-neutral-700 hover:text-neutral-900 text-xs font-medium inline-flex items-center gap-1.5 transition-all active:scale-95 shadow-sm whitespace-nowrap cursor-pointer"
                        >
                            <X className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Clear Filter</span>
                        </button>
                    )}

                    {onOpenSavedFilters && (
                        <button
                            type="button"
                            onClick={onOpenSavedFilters}
                            aria-label="Saved filters"
                            className="relative h-8 px-3 rounded-lg border border-border bg-card hover:bg-neutral-50 hover:border-neutral-300 text-neutral-700 hover:text-neutral-900 text-xs font-medium inline-flex items-center gap-1.5 transition-all active:scale-95 shadow-sm whitespace-nowrap cursor-pointer"
                        >
                            <List className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Saved Filters</span>
                            {typeof savedFiltersCount === "number" && savedFiltersCount > 0 && (
                                <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-semibold bg-neutral-200 text-neutral-700 rounded-full shadow-xs border border-card">
                                    {savedFiltersCount}
                                </span>
                            )}
                        </button>
                    )}

                    {onOpenSaveFilter && (
                        <button
                            type="button"
                            onClick={onOpenSaveFilter}
                            disabled={!hasActiveFilters}
                            aria-label="Save filter"
                            className="h-8 px-3 rounded-lg border border-border bg-card hover:bg-neutral-50 hover:border-neutral-300 text-neutral-700 hover:text-neutral-900 text-xs font-medium inline-flex items-center gap-1.5 transition-all active:scale-95 shadow-sm whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                        >
                            <Save className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Save Filter</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Mobile: Filter drawer trigger — pinned to bottom-right */}
            <div className="absolute bottom-2 right-3 z-50 md:hidden">
                <div className="relative shrink-0">
                    <Button
                        variant={activeFiltersCount > 0 ? "primary" : "default"}
                        icon={SlidersHorizontal}
                        onClick={() => setIsFilterDrawerOpen(true)}
                    />
                    {activeFiltersCount > 0 && (
                        <Badge
                            variant="danger"
                            notification
                            className="!bg-status-danger text-white"
                        >
                            {activeFiltersCount}
                        </Badge>
                    )}
                </div>
            </div>


            {/* Mobile Filter Drawer */}
            {isFilterDrawerOpen && (
                <div className="fixed inset-0 z-[100] md:hidden">
                    <div
                        className="absolute inset-0 bg-neutral-900/40 backdrop-blur-sm animate-in fade-in duration-300"
                        onClick={() => setIsFilterDrawerOpen(false)}
                    />
                    <div className="absolute right-0 top-0 bottom-0 w-full max-w-[320px] bg-card shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
                        <div className="p-5 border-b border-neutral-100 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <div className="p-2 bg-brand-primary/10 rounded-lg">
                                    <Filter className="w-4 h-4 text-brand-primary" />
                                </div>
                                <Title level={4} className="!mb-0">Filters</Title>
                            </div>
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={X}
                                onClick={() => setIsFilterDrawerOpen(false)}
                                className="text-neutral-400 hover:text-neutral-600"
                            />
                        </div>

                        <div className="flex-grow overflow-y-auto p-6 space-y-6">
                            {renderFilterOptions(true)}
                        </div>

                        <div className="p-6 border-t border-neutral-100 flex gap-3">
                            <Button
                                variant="outline"
                                className="flex-1 font-bold"
                                onClick={() => {
                                    onClearFilters();
                                    setIsFilterDrawerOpen(false);
                                }}
                            >
                                Clear All
                            </Button>
                            <Button
                                variant="primary"
                                className="flex-1 font-bold shadow-lg shadow-brand-primary/20"
                                onClick={() => setIsFilterDrawerOpen(false)}
                            >
                                Apply
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
