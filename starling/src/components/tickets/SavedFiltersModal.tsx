import React, { useState } from 'react';
import { Modal, Button, Flex, Icon, Input, RichTooltip } from '@/components/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { SavedFilter } from '@/hooks/useSavedFilters';
import { MultiSelectFilter } from "@/components/ui/MultiSelectFilter/MultiSelectFilter";
import { Priority } from "@/components/ui";

interface SavedFiltersModalProps {
    isOpen: boolean;
    onClose: () => void;
    filters: SavedFilter[];
    onApply: (filter: SavedFilter) => void;
    onDelete: (id: string) => Promise<boolean>;
    onUpdate: (id: string, newName: string, filters?: SavedFilter['filters']) => Promise<boolean>;
    availableOrganizations?: string[];
    availablePriorities?: string[];
    availableStatuses?: string[];
    availableProductL1s?: string[];
    availableProductL2s?: string[];
    availableAssignees?: (string | { name: string; accountId: string })[];
    availableRequestTypes?: any[];
    availableSiteIds?: string[];
    availableLabels?: string[];
    canViewInternalFilters?: boolean;
}

export function SavedFiltersModal({
    isOpen,
    onClose,
    filters,
    onApply,
    onDelete,
    onUpdate,
    availableOrganizations = [],
    availablePriorities = [],
    availableStatuses = [],
    availableProductL1s = [],
    availableProductL2s = [],
    availableAssignees = [],
    availableRequestTypes = [],
    availableSiteIds = [],
    availableLabels = [],
    canViewInternalFilters = false
}: SavedFiltersModalProps) {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [editFilters, setEditFilters] = useState<SavedFilter['filters'] | null>(null);
    const [isUpdatingId, setIsUpdatingId] = useState<string | null>(null);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [selectedTabFilter, setSelectedTabFilter] = useState<string>('all');

    const handleDelete = async (id: string) => {
        setIsDeletingId(id);
        try {
            await onDelete(id);
        } finally {
            setIsDeletingId(null);
        }
    };

    const filterTabs = Array.from(new Set(filters.map((f) => f.tab))).filter(Boolean);
    const displayedFilters = selectedTabFilter === 'all' ? filters : filters.filter((f) => f.tab === selectedTabFilter);

    // Visibility helpers — mirror TicketsToolbar logic, keyed on the saved filter's own tab
    const showAssigneeFor = (tab: string) =>
        canViewInternalFilters &&
        tab !== 'My Requests' &&
        tab !== 'My Site Id Requests' &&
        tab !== 'All Unassigned Requests';

    const showSiteIdFor = (tab: string) => tab === 'My Site Id Requests';

    const handleEditStart = (filter: SavedFilter) => {
        setEditingId(filter.id);
        setEditName(filter.name);
        setEditFilters({ ...filter.filters });
    };

    const handleEditSave = async (id: string) => {
        if (!editName.trim() || !editFilters) return;
        setIsUpdatingId(id);
        const success = await onUpdate(id, editName.trim(), editFilters);
        if (success) {
            const filter = filters.find((f) => f.id === id);
            if (filter) {
                onApply({
                    ...filter,
                    name: editName.trim(),
                    filters: editFilters,
                });
            }
            onClose();
        }
        setIsUpdatingId(null);
        setEditingId(null);
    };

    const formatFilterSummary = (filterValues: SavedFilter['filters']) => {
        const parts: { label: string; value: string }[] = [];
        if (filterValues.searchQuery) parts.push({ label: 'Search', value: filterValues.searchQuery });
        if (filterValues.statusFilter) parts.push({ label: 'Status', value: filterValues.statusFilter });
        if (filterValues.priorityFilter) parts.push({ label: 'Priority', value: filterValues.priorityFilter });
        if (filterValues.typeFilter) parts.push({ label: 'Type', value: filterValues.typeFilter });
        if (filterValues.organizationFilter) parts.push({ label: 'Org', value: filterValues.organizationFilter });
        if (filterValues.productL1Filter) parts.push({ label: 'Product L1', value: filterValues.productL1Filter });
        if (filterValues.productL2Filter) parts.push({ label: 'Product L2', value: filterValues.productL2Filter });
        if (filterValues.assigneeFilter) {
            const resolvedNames = filterValues.assigneeFilter.split(',').map(idOrName => {
                const trimmed = idOrName.trim();
                const found = availableAssignees.find(a => {
                    if (typeof a === "object" && a !== null) {
                        return a.accountId === trimmed || a.name === trimmed;
                    }
                    return a === trimmed;
                });
                if (found) {
                    return typeof found === "object" ? found.name : found;
                }
                return trimmed;
            }).join(', ');
            parts.push({ label: 'Assignee', value: resolvedNames });
        }
        if (filterValues.siteIdFilter) parts.push({ label: 'Site ID', value: filterValues.siteIdFilter });
        if (filterValues.labelFilter) parts.push({ label: 'Labels', value: filterValues.labelFilter });
        return parts;
    };

    const formatFilterSummaryText = (filterValues: SavedFilter['filters']) => {
        const parts = formatFilterSummary(filterValues);
        return parts.length > 0 ? parts.map(p => `${p.label}: ${p.value}`).join(', ') : 'No specific filter values';
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Saved Filters" maxWidth="max-w-3xl" >
            <div className="px-4 pt-4 pb-1">
                {filterTabs.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-border mb-2">
                        <button
                            type="button"
                            onClick={() => setSelectedTabFilter('all')}
                            className={`px-3 py-1 text-xs rounded-full font-medium transition-colors whitespace-nowrap ${selectedTabFilter === 'all'
                                ? 'bg-brand-primary text-white'
                                : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                                }`}
                        >
                            All ({filters.length})
                        </button>
                        {filterTabs.map((t) => {
                            const count = filters.filter((f) => f.tab === t).length;
                            return (
                                <button
                                    key={t}
                                    type="button"
                                    onClick={() => setSelectedTabFilter(t)}
                                    className={`px-3 py-1 text-xs rounded-full font-medium transition-colors whitespace-nowrap ${selectedTabFilter === t
                                        ? 'bg-brand-primary text-white'
                                        : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                                        }`}
                                >
                                    {t} ({count})
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            <div className="space-y-3 max-h-[60vh] overflow-y-auto px-4 py-2">
                {displayedFilters.length === 0 ? (
                    <div className="text-center text-neutral-500 py-8">
                        {filters.length === 0 ? "No saved filters found." : "No saved filters for this category."}
                    </div>
                ) : (
                    displayedFilters.map((filter) => (
                        <div key={filter.id} className="border border-border rounded-lg p-4 flex items-center justify-between bg-card hover:border-brand-primary/50 transition-colors">
                            <div className="flex-1 min-w-0 pr-4">
                                {editingId === filter.id ? (
                                    <div className="flex flex-col gap-3 w-full mt-1 bg-neutral-50/50 p-3 rounded-md border border-border">
                                        <div>
                                            <label className="text-xs font-medium text-neutral-600 mb-1 block">Filter Name</label>
                                            <Input
                                                value={editName}
                                                onChange={(e) => setEditName(e.target.value)}
                                                autoFocus
                                                className="h-8 text-sm"
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleEditSave(filter.id);
                                                    if (e.key === 'Escape') setEditingId(null);
                                                }}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-xs font-medium text-neutral-600 mb-2 block">Edit Filter Values</label>
                                            <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                                                <MultiSelectFilter
                                                    label="Status"
                                                    value={editFilters?.statusFilter ? editFilters.statusFilter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, statusFilter: val.join(',') })}
                                                    options={availableStatuses.map(s => ({ label: s, value: s }))}
                                                    variant="compactFilter"
                                                />
                                                <MultiSelectFilter
                                                    label="Priority"
                                                    value={editFilters?.priorityFilter ? editFilters.priorityFilter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, priorityFilter: val.join(',') })}
                                                    options={availablePriorities.map(p => ({ label: p, value: p, render: () => <Priority level={p} showLabel /> }))}
                                                    variant="compactFilter"
                                                />
                                                {showAssigneeFor(filter.tab) && (
                                                    <MultiSelectFilter
                                                        label="Assignee"
                                                        value={editFilters?.assigneeFilter ? editFilters.assigneeFilter.split(',').filter(Boolean) : []}
                                                        onChange={(val) => setEditFilters({ ...editFilters!, assigneeFilter: val.join(',') })}
                                                        options={[
                                                            { label: "Unassigned", value: "Unassigned" },
                                                            ...availableAssignees.map(a => {
                                                                if (typeof a === "object" && a !== null) {
                                                                    return { label: a.name, value: a.accountId || a.name };
                                                                }
                                                                return { label: a as string, value: a as string };
                                                            })
                                                        ]}
                                                        variant="compactFilter"
                                                    />
                                                )}
                                                {canViewInternalFilters && (
                                                    <MultiSelectFilter
                                                        label="Organization"
                                                        value={editFilters?.organizationFilter ? editFilters.organizationFilter.split(',').filter(Boolean) : []}
                                                        onChange={(val) => setEditFilters({ ...editFilters!, organizationFilter: val.join(',') })}
                                                        options={availableOrganizations.map(o => ({ label: o, value: o }))}
                                                        variant="compactFilter"
                                                    />
                                                )}
                                                <MultiSelectFilter
                                                    label="Product L1"
                                                    value={editFilters?.productL1Filter ? editFilters.productL1Filter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, productL1Filter: val.join(',') })}
                                                    options={availableProductL1s.map(p => ({ label: p, value: p }))}
                                                    variant="compactFilter"
                                                />
                                                <MultiSelectFilter
                                                    label="Product L2"
                                                    value={editFilters?.productL2Filter ? editFilters.productL2Filter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, productL2Filter: val.join(',') })}
                                                    options={availableProductL2s.map(p => ({ label: p, value: p }))}
                                                    variant="compactFilter"
                                                />
                                                <MultiSelectFilter
                                                    label="Type"
                                                    value={editFilters?.typeFilter ? editFilters.typeFilter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, typeFilter: val.join(',') })}
                                                    options={availableRequestTypes.map(t => {
                                                        const rawName = typeof t === "object" && t !== null ? t.name : (t as string);
                                                        const label = rawName === "Submit a request or incident" ? "Support Request" : rawName;
                                                        return { label, value: rawName };
                                                    })}
                                                    variant="compactFilter"
                                                />
                                                {showSiteIdFor(filter.tab) && (
                                                    <MultiSelectFilter
                                                        label="Site ID"
                                                        value={editFilters?.siteIdFilter ? editFilters.siteIdFilter.split(',').filter(Boolean) : []}
                                                        onChange={(val) => setEditFilters({ ...editFilters!, siteIdFilter: val.join(',') })}
                                                        options={availableSiteIds.map(s => ({ label: s, value: s }))}
                                                        variant="compactFilter"
                                                    />
                                                )}
                                                <MultiSelectFilter
                                                    label="Labels"
                                                    value={editFilters?.labelFilter ? editFilters.labelFilter.split(',').filter(Boolean) : []}
                                                    onChange={(val) => setEditFilters({ ...editFilters!, labelFilter: val.join(',') })}
                                                    options={availableLabels.map(lbl => ({ label: lbl, value: lbl }))}
                                                    variant="compactFilter"
                                                />
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 pt-2 border-t border-border mt-1">
                                            <div className="ml-auto flex gap-2">
                                                <Button 
                                                    size="xs" 
                                                    variant="primary" 
                                                    onClick={() => handleEditSave(filter.id)} 
                                                    isLoading={isUpdatingId === filter.id}
                                                    disabled={
                                                        isUpdatingId === filter.id ||
                                                        !editName.trim() ||
                                                        !(
                                                            editFilters?.searchQuery?.trim() ||
                                                            editFilters?.statusFilter ||
                                                            editFilters?.priorityFilter ||
                                                            editFilters?.organizationFilter ||
                                                            editFilters?.assigneeFilter ||
                                                            editFilters?.productL1Filter ||
                                                            editFilters?.productL2Filter ||
                                                            editFilters?.typeFilter ||
                                                            editFilters?.siteIdFilter ||
                                                            editFilters?.labelFilter
                                                        )
                                                    }
                                                >
                                                    Save Changes
                                                </Button>
                                                <Button size="xs" variant="ghost" onClick={() => setEditingId(null)} disabled={isUpdatingId === filter.id}>Cancel</Button>
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                            <RichTooltip content={<span>{filter.name}</span>} position="top" wrapperClassName="max-w-[280px] min-w-0">
                                                <span className="font-semibold text-foreground truncate block">{filter.name}</span>
                                            </RichTooltip>
                                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary border border-brand-primary/20 shrink-0">
                                                {filter.tab}
                                            </span>
                                        </div>
                                        <RichTooltip
                                            content={
                                                <div className="space-y-1">
                                                    {formatFilterSummary(filter.filters).length > 0
                                                        ? formatFilterSummary(filter.filters).map((part, i) => (
                                                            <div key={i} className="flex items-start gap-1.5">
                                                                <span className="opacity-60 shrink-0">{part.label}:</span>
                                                                <span className="font-semibold break-all">{part.value}</span>
                                                            </div>
                                                        ))
                                                        : <div className="opacity-70">No filters applied</div>
                                                    }
                                                </div>
                                            }
                                            position="top"
                                            wrapperClassName="block w-full"
                                        >
                                            <div className="text-sm text-neutral-500 truncate mt-0.5 cursor-default max-w-[500px]">
                                                {formatFilterSummaryText(filter.filters)}
                                            </div>
                                        </RichTooltip>
                                    </>
                                )}
                            </div>

                            {editingId !== filter.id && (
                                <div className="flex items-center gap-2 shrink-0">
                                    <Button variant="ghost" size="xs" icon={Pencil} onClick={() => handleEditStart(filter)} disabled={isDeletingId !== null} className="text-neutral-500 hover:text-foreground p-1.5" />
                                    <Button variant="ghost" size="xs" icon={Trash2} onClick={() => handleDelete(filter.id)} isLoading={isDeletingId === filter.id} disabled={isDeletingId !== null && isDeletingId !== filter.id} className="text-neutral-500 hover:text-danger p-1.5" />
                                    <Button variant="primary" size="sm" onClick={() => { onApply(filter); onClose(); }} disabled={isDeletingId !== null} className="ml-1">
                                        Apply
                                    </Button>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
            <Flex justify="end" className="p-4 bg-neutral-50 border-t border-border flex justify-end gap-2">
                <Button variant="outline" onClick={onClose}>
                    Close
                </Button>
            </Flex>
        </Modal>
    );
}
