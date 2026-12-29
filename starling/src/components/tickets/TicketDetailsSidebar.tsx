"use client";
import React from 'react';
import { FileText, PenLine, Plus, Save, X, LayoutList } from 'lucide-react';
import { TicketData } from './types';
import { Card, CardHeader, CardTitle, CardContent, Tooltip, EmailChipInput } from '@/components/ui';
import { useState, useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/Toast/Toast';
import { Button, Flex, Spin, Text, Input, Select, Textarea, Space, FormItem, Label, Avatar, AvatarGroup, Priority, AvatarDropdown, MultiSelect, MultiSelectOption } from '../ui';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useTicketService, TicketLabelsUpdateResult } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { TicketUpdateData } from '@/types/ticket';
import { formatPriorityLabel } from '@/utils/jiraAdapter';
import { validateEmailList, formatEmailListForJira, parseEmailListFromJira } from '@/utils/emailValidator';
import { JIRA_SUPPORT_REQUEST_TYPE_ID } from '@/config/constants';
import { isCustomerAccount, isFullAccessAgentAccount, isInternalAccount, isReadOnlyAgentAccount } from '@/lib/accountRole';
import { isGtcUser } from '@/utils/gtcAuth';
import { TicketLabelsSelect } from './TicketLabelsSelect';
import { CHIP_BASE_CLS } from './TicketLabelsCell';

interface TicketDetailsSidebarProps {
    ticket: TicketData;
    activities?: any[];
    onUpdateTicket: (ticket: TicketData) => void;
    accountInfo?: { accountType?: string; isMapped?: boolean; userCategory?: string; accountId?: string } | null;
    sessionUser?: any | null;
}

interface EditValues {
    title: string;
    description: string;
    priority: string;
    assigneeName: string;
    watchers: string[];
    internalCc: string[];
    tags: string[];
    internalPriorityId: string;
    requesterAccountId: string;
    productL1: string;
    productL2: string;
}




const getInitials = (name: string) => {
    return (name || '').split(' ').filter(Boolean).map((n) => n[0]).join('').substring(0, 2).toUpperCase();
};

const splitRequesterName = (name: string): { firstName: string; lastName: string } => {
    const trimmed = (name || '').trim();
    if (!trimmed || trimmed === '—' || trimmed.includes('@')) {
        return { firstName: '—', lastName: '—' };
    }
    const spaceIndex = trimmed.indexOf(' ');
    if (spaceIndex === -1) {
        return { firstName: trimmed, lastName: '—' };
    }
    const lastName = trimmed.slice(spaceIndex + 1).trim();
    return {
        firstName: trimmed.slice(0, spaceIndex),
        lastName: lastName || '—',
    };
};

interface AvatarMorePopoverProps {
    users: { name: string; email?: string; initials?: string }[];
    title?: string;
    isOpen?: boolean;
    onOpenChange?: (open: boolean) => void;
}

const AvatarMorePopover: React.FC<AvatarMorePopoverProps> = ({ users, title, isOpen: controlledIsOpen, onOpenChange }) => {
    const [internalIsOpen, setInternalIsOpen] = useState(false);
    const isOpen = controlledIsOpen !== undefined ? controlledIsOpen : internalIsOpen;
    const setIsOpen = (val: boolean) => {
        /* istanbul ignore else -- defensive fallback: onOpenChange is always provided */
        if (onOpenChange) {
            onOpenChange(val);
        } else {
            setInternalIsOpen(val);
        }
    };

    const containerRef = useRef<HTMLDivElement>(null);
    const [dropLeft, setDropLeft] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        if (containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            if (rect.left + 260 > window.innerWidth) {
                setDropLeft(true);
            } else {
                setDropLeft(false);
            }
        }
        const handleClickOutside = (e: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    return (
        <div ref={containerRef} className="relative inline-block">
            <Avatar
                key="more"
                size="sm"
                initials={`+${users.length}`}
                variant="neutral"
                title={users.map(u => u.name).join('\n')}
                className="bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 cursor-pointer hover:ring-brand-primary/60 transition-all select-none"
                onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(!isOpen);
                }}
            />
            {isOpen && (
                <div
                    className={`absolute top-full mt-2 z-50 w-64 bg-card text-foreground dark:text-neutral-100 border border-border rounded-xl shadow-xl overflow-hidden ${dropLeft ? 'right-0' : 'left-0'}`}
                >
                    {title && (
                        <div className="sticky top-0 px-3 py-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider border-b border-border bg-card z-10">
                            {title} ({users.length})
                        </div>
                    )}
                    <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto custom-scrollbar p-1.5">
                        {users.map((u, idx) => (
                            <div
                                key={idx}
                                className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted dark:hover:bg-neutral-800/70 transition-colors"
                            >
                                <Avatar
                                    size="xs"
                                    name={u.name}
                                    initials={u.initials || getInitials(u.name)}
                                    className="shrink-0 ring-1 ring-border"
                                />
                                <div className="min-w-0 flex-1">
                                    <span className="text-xs font-medium text-neutral-900 truncate block leading-tight" title={u.name}>
                                        {u.name}
                                    </span>
                                    {u.email && (
                                        <span className="text-[10px] text-neutral-500 truncate block leading-tight" title={u.email}>
                                            {u.email}
                                        </span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export const TicketDetailsSidebar: React.FC<TicketDetailsSidebarProps> = ({ ticket: initialTicket, activities, onUpdateTicket, accountInfo, sessionUser }) => {
    const { showToast } = useToast();
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [ticket, setTicket] = useState<TicketData>(initialTicket);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [inlineEditField, setInlineEditField] = useState<'assigneeName' | 'watchers' | 'internalCc' | 'tags' | 'requesterAccountId' | 'emailList' | 'trackingNumber' | 'customLabels' | null>(null);
    const [emailList, setEmailList] = useState<string[]>([]);
    const [emailListErrors, setEmailListErrors] = useState<string[]>([]);
    const [trackingNumberDraft, setTrackingNumberDraft] = useState<string>(initialTicket.trackingNumber || "");
    const [trackingNumberFieldId, setTrackingNumberFieldId] = useState<string>("");
    const [customLabelsDraft, setCustomLabelsDraft] = useState<string[]>(initialTicket.customLabels || []);
    const [availableCustomLabels, setAvailableCustomLabels] = useState<string[]>([]);
    const [isLabelsLoading, setIsLabelsLoading] = useState(false);
    const [isWatchersMoreOpen, setIsWatchersMoreOpen] = useState(false);
    const [isInternalCcMoreOpen, setIsInternalCcMoreOpen] = useState(false);
    const { fetchFieldOptions, fetchUsersByOrganization, fetchAllServiceDeskUsers, fetchAllOrganizations, fetchServiceDeskAgents, fetchAccountType, fetchJiraConfig } = useTicketOptions();
    const [requestTypeId, setRequestTypeId] = useState("");
    const [evalRequestTypeId, setEvalRequestTypeId] = useState("");
    const [gfEvalRequestTypeId, setGfEvalRequestTypeId] = useState("");
    const [accessRequestTypeId, setAccessRequestTypeId] = useState("");
    const [trainingRequestTypeId, setTrainingRequestTypeId] = useState("");

    useEffect(() => {
        const loadConfig = async () => {
            const config = await fetchJiraConfig();
            if (config) {
                if (config.support_request_type_id) setRequestTypeId(config.support_request_type_id);
                if (config.eval_request_type_id) setEvalRequestTypeId(config.eval_request_type_id);
                if (config.gf_eval_request_type_id) setGfEvalRequestTypeId(config.gf_eval_request_type_id);
                if (config.access_request_type_id) setAccessRequestTypeId(config.access_request_type_id);
                if (config.training_request_type_id) setTrainingRequestTypeId(config.training_request_type_id);
                if (config.custom_fields?.tracking_number) setTrackingNumberFieldId(config.custom_fields.tracking_number);
            }
        };
        loadConfig();
    }, [fetchJiraConfig]);
    const { user: localUser } = useUserSession();
    const user = sessionUser || localUser;

    const [jiraAccountId, setJiraAccountId] = useState<string>(accountInfo?.accountId || "");

    const isCustomer = isCustomerAccount(user?.accountType);
    const isInternalUser = isInternalAccount(user?.accountType, user?.email, user?.groups);
    const { updateTicket, fetchAvailableLabels, updateTicketLabels, fetchTicket } = useTicketService();
    const [userOptions, setUserOptions] = useState<(MultiSelectOption & { name: string; emailAddress?: string; email?: string })[]>([]);
    const [isUsersLoading, setIsUsersLoading] = useState(false);

    // Agent options for Assignee field
    const [agentOptions, setAgentOptions] = useState<(MultiSelectOption & { name: string; emailAddress?: string; email?: string })[]>([]);
    const [isAgentsLoading, setIsAgentsLoading] = useState(false);

    // Priority options
    const [priorityOptions, setPriorityOptions] = useState<{ value: string; label: string }[]>([]);
    const [internalPriorityOptions, setInternalPriorityOptions] = useState<{ value: string; label: string }[]>([]);
    const [isPrioritiesLoading, setIsPrioritiesLoading] = useState(false);

    const [productParentOptions, setProductParentOptions] = useState<{ value: string; label: string }[]>([]);
    const [productChildOptions, setProductChildOptions] = useState<Record<string, { value: string; label: string }[]>>({});
    const [isProductsLoading, setIsProductsLoading] = useState(false);

    const [editValues, setEditValues] = useState<EditValues>({
        title: initialTicket.title,
        description: initialTicket.description || '',
        priority: initialTicket.priority,
        assigneeName: initialTicket.assignee.name,
        watchers: initialTicket.watchers
            .filter(w => {
                const reqName = initialTicket.requester?.toLowerCase();
                const wName = w.name?.toLowerCase();
                const isRequester = (initialTicket.requesterId && w.id === initialTicket.requesterId) ||
                    (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                return !isRequester;
            })
            .map(w => w.id || w.name),
        internalCc: (initialTicket.internalCc || []).map(w => w.id || w.name),
        tags: [...initialTicket.tags],
        internalPriorityId: initialTicket.internalPriorityId || '',
        requesterAccountId: initialTicket.requesterId || initialTicket.requester,
        productL1: (initialTicket as any).productL1 || '',
        productL2: (initialTicket as any).productL2 || '',
    });

    // Helper to resolve priority value from label (for Select value)
    const resolvePriorityValue = (pLabel: string, options: { value: string; label: string }[]) => {
        if (!pLabel || options.length === 0) return pLabel;
        const normalized = pLabel.toLowerCase().replace(/^\d+-/, "");
        const match = options.find(opt =>
            opt.label.toLowerCase() === normalized ||
            opt.label.toLowerCase() === pLabel.toLowerCase() ||
            opt.value === normalized ||
            opt.value === pLabel
        );
        return match ? match.value : pLabel;
    };

    // Helper to resolve priority label from value (for display)
    const resolvePriorityLabel = (pValue: string, options: { value: string; label: string }[]) => {
        const option = options.find(opt => opt.value === pValue);
        return option ? option.label : pValue;
    };

    // Update priority in editValues once options load
    useEffect(() => {
        if (priorityOptions.length > 0 || internalPriorityOptions.length > 0) {
            setEditValues(prev => ({
                ...prev,
                priority: resolvePriorityValue(prev.priority, priorityOptions),
                internalPriorityId: resolvePriorityValue(prev.internalPriorityId || ticket.internalPriority || '', internalPriorityOptions),
            }));
        }
    }, [priorityOptions, internalPriorityOptions, ticket.internalPriorityId]);

    // Sync state with prop updates from parent
    useEffect(() => {
        setTicket(initialTicket);
        setTrackingNumberDraft(initialTicket.trackingNumber || "");
        setCustomLabelsDraft(initialTicket.customLabels || []);
        // Backend now returns emailList as array, handle both array and string formats
        if (initialTicket?.emailList) {
            if (Array.isArray(initialTicket.emailList)) {
                setEmailList(initialTicket.emailList);
            } else {
                setEmailList(parseEmailListFromJira(initialTicket.emailList));
            }
        } else {
            setEmailList([]);
        }
    }, [initialTicket]);

    const isRequesterOrMe = (opt: { value: string; label: string }) => {
        const reqId = ticket.requesterId;
        const reqName = ticket.requester?.toLowerCase();
        const optVal = opt.value;
        const optLab = opt.label?.toLowerCase();

        const matchRequester = (reqId && optVal === reqId) ||
            (reqName && (optLab === reqName || reqName.startsWith(optLab + '@') || optLab.startsWith(reqName + '@')));

        const myId = jiraAccountId || user?.accountId;
        const myName = user?.name?.toLowerCase();
        const matchMe = (myId && optVal === myId) ||
            (myName && (optLab === myName || myName.startsWith(optLab + '@') || optLab.startsWith(myName + '@')));

        return matchRequester || matchMe;
    };

    // Reset edit values when entering edit mode or when ticket prop changes
    useEffect(() => {
        if (isEditing) {
            setEditValues({
                title: ticket.title,
                description: ticket.description || '',
                priority: resolvePriorityValue(ticket.priority, priorityOptions),
                internalPriorityId: ticket.internalPriorityId || resolvePriorityValue(ticket.internalPriority || '', internalPriorityOptions),
                assigneeName: ticket.assignee.name,
                watchers: ticket.watchers
                    .filter(w => {
                        const reqName = ticket.requester?.toLowerCase();
                        const wName = w.name?.toLowerCase();
                        const isRequester = (ticket.requesterId && w.id === ticket.requesterId) ||
                            (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                        return !isRequester;
                    })
                    .map(w => {
                        // Priority 1: Match by accountId
                        if (w.id) {
                            const match = userOptions.find(opt => opt.value === w.id);
                            if (match) return match.value;
                        }

                        // Priority 2: Match by name if ID is missing or not found
                        const nameMatch = userOptions.find(opt => {
                            const optLab = opt.label?.toLowerCase();
                            const wName = w.name?.toLowerCase();
                            return optLab === wName || (wName && optLab.startsWith(wName.split('@')[0]));
                        });

                        if (nameMatch) return nameMatch.value;

                        return w.id || w.name;
                    }),
                internalCc: (ticket.internalCc || [])
                    .map(w => {
                        if (w.id) {
                            const match = agentOptions.find(opt => opt.value === w.id);
                            if (match) return match.value;
                        }
                        const nameMatch = agentOptions.find(opt => {
                            const optLab = opt.label?.toLowerCase();
                            const wName = w.name?.toLowerCase();
                            return optLab === wName || (wName && optLab.startsWith(wName.split('@')[0]));
                        });
                        if (nameMatch) return nameMatch.value;
                        return w.id || w.name;
                    }),
                requesterAccountId: ticket.requesterId || ticket.requester,
                tags: [...ticket.tags],
                productL1: productParentOptions?.find((opt) => opt.label === ticket.productL1)?.value || '',
                productL2: productChildOptions[productParentOptions?.find((opt) => opt.label === ticket.productL1)?.value || ""]?.find((opt) => opt.label === (ticket as any).productL2)?.value || '',
            });
        }
    }, [isEditing, ticket.id, ticket.title, ticket.description, ticket.priority, ticket.assignee.name, ticket.watchers, ticket.internalCc, ticket.tags, ticket.internalPriorityId, (ticket as any).productL1, (ticket as any).productL2, userOptions, agentOptions]);

    useEffect(() => {
        if (inlineEditField === 'requesterAccountId') {
            setEditValues(prev => ({
                ...prev,
                requesterAccountId: ticket.requesterId || ticket.requester
            }));
        }
    }, [inlineEditField, ticket.requesterId, ticket.requester]);

    useEffect(() => {
        if (inlineEditField === 'watchers') {
            setEditValues(prev => ({
                ...prev,
                watchers: ticket.watchers
                    .filter(w => {
                        const reqName = ticket.requester?.toLowerCase();
                        const wName = w.name?.toLowerCase();
                        const isRequester = (ticket.requesterId && w.id === ticket.requesterId) ||
                            (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                        return !isRequester;
                    })
                    .map(w => {
                        if (w.id) {
                            const match = userOptions.find(opt => opt.value === w.id);
                            if (match) return match.value;
                        }

                        const nameMatch = userOptions.find(opt => {
                            const optLab = opt.label?.toLowerCase();
                            const wName = w.name?.toLowerCase();
                            return optLab === wName || (wName && optLab.startsWith(wName.split('@')[0]));
                        });

                        if (nameMatch) return nameMatch.value;

                        return w.id || w.name;
                    })
            }));
        }
    }, [inlineEditField, ticket.watchers, ticket.requesterId, ticket.requester, userOptions]);

    useEffect(() => {
        if (inlineEditField === 'internalCc') {
            setEditValues(prev => ({
                ...prev,
                internalCc: (ticket.internalCc || [])
                    .map(w => {
                        if (w.id) {
                            const match = agentOptions.find(opt => opt.value === w.id);
                            if (match) return match.value;
                        }
                        const nameMatch = agentOptions.find(opt => {
                            const optLab = opt.label?.toLowerCase();
                            const wName = w.name?.toLowerCase();
                            return optLab === wName || (wName && optLab.startsWith(wName.split('@')[0]));
                        });
                        if (nameMatch) return nameMatch.value;
                        return w.id || w.name;
                    })
            }));
        }
    }, [inlineEditField, ticket.internalCc, agentOptions]);

    // Fetch users for the current organization
    // Improved logic: resolves organization name to ID if only name is available
    useEffect(() => {
        const loadUsers = async () => {
            setIsUsersLoading(true);
            try {
                let currentOrgId = ticket.organizationId;

                // If orgId is missing or non-numeric (e.g. just a name), try to resolve it
                if ((!currentOrgId || isNaN(Number(currentOrgId))) && ticket.organization && ticket.organization !== "—") {

                    const allOrgs = await fetchAllOrganizations();
                    const match = allOrgs.find((o: any) => o.label === ticket.organization || o.value === ticket.organization);
                    if (match) {

                        currentOrgId = match.value;
                    }
                }

                let users: any[] = [];
                if (currentOrgId && !isNaN(Number(currentOrgId))) {
                    users = await fetchUsersByOrganization(currentOrgId);
                } else {
                    // If organization is not resolved, watchers list should be empty
                    users = [];
                }

                if (users && users.length > 0) {
                    // Map TicketOption {value, label} to dropdown format
                    const mapped = users.map(u => {
                        const emailHandle = u.emailAddress?.split('@')[0].toLowerCase();
                        const labelLower = u.label?.toLowerCase();
                        const isSimpleUsername = labelLower === emailHandle;

                        return {
                            label: (u.emailAddress && !isSimpleUsername)
                                ? `${u.label} (${u.emailAddress})`
                                : (u.emailAddress || u.label),
                            name: u.emailAddress || u.label,
                            value: u.value,
                            emailAddress: u.emailAddress,
                            email: undefined
                        };
                    });
                    setUserOptions(mapped);
                } else {

                }
            } catch (err) {
                console.error("Error loading users for sidebar:", err);
            } finally {
                setIsUsersLoading(false);
            }
        };
        loadUsers();
    }, [ticket.organizationId, ticket.organization, fetchUsersByOrganization, fetchAllServiceDeskUsers, fetchAllOrganizations]);

    // Fetch agents for Assignee dropdown
    useEffect(() => {
        const loadAgents = async () => {
            setIsAgentsLoading(true);
            try {
                const agents = await fetchServiceDeskAgents();
                if (agents && agents.length > 0) {
                    const mapped = agents.map(a => {
                        const emailHandle = a.emailAddress?.split('@')[0].toLowerCase();
                        const labelLower = a.label?.toLowerCase();
                        const isSimpleUsername = labelLower === emailHandle;

                        return {
                            label: (a.emailAddress && !isSimpleUsername)
                                ? `${a.label} (${a.emailAddress})`
                                : (a.emailAddress || a.label),
                            name: a.label,
                            value: a.value,
                            emailAddress: a.emailAddress,
                            email: a.emailAddress
                        };
                    });
                    setAgentOptions(mapped);
                }
            } catch (err) {
                console.error("Error loading agents for sidebar:", err);
            } finally {
                setIsAgentsLoading(false);
            }
        };

        const loadPriorities = async () => {
            if (!requestTypeId) return;
            setIsPrioritiesLoading(true);
            try {
                // Use current service desk request type to fetch priorities
                const [priorities, internalPriorities] = await Promise.all([
                    fetchFieldOptions(requestTypeId, "priority"),
                    fetchFieldOptions(requestTypeId, "internal-priority")
                ]);

                if (priorities && priorities.length > 0) {
                    const seen = new Set();
                    const mapped = priorities
                        .map(p => {
                            const label = formatPriorityLabel(p.label || p.value);
                            return {
                                value: p.value,
                                label,
                                render: () => <Priority level={label} showLabel />
                            };
                        })
                        .filter(p => {
                            if (seen.has(p.label)) return false;
                            seen.add(p.label);
                            return true;
                        });
                    setPriorityOptions(mapped);
                }

                if (internalPriorities && internalPriorities.length > 0) {
                    const seen = new Set();
                    const mapped = internalPriorities
                        .map(p => {
                            const label = formatPriorityLabel(p.label || p.value);
                            return {
                                value: p.value,
                                label,
                                render: () => <Priority level={label} showLabel />
                            };
                        })
                        .filter(p => {
                            if (seen.has(p.label)) return false;
                            seen.add(p.label);
                            return true;
                        });
                    setInternalPriorityOptions(mapped);
                }
            } catch (err) {
                console.error("Error loading priorities for sidebar:", err);
            } finally {
                setIsPrioritiesLoading(false);
            }
        };

        const loadProducts = async () => {
            if (!requestTypeId) return;
            setIsProductsLoading(true);
            try {
                const products = await fetchFieldOptions(requestTypeId, "product-hierarchy");
                if (products && products.length > 0) {
                    const parents = products.map((h: any) => ({ value: h.value, label: h.label }));
                    const childrenMap: Record<string, { value: string; label: string }[]> = {};
                    products.forEach((h: any) => {
                        if (h.children && Array.isArray(h.children)) {
                            childrenMap[h.value] = h.children.map((c: any) => {
                                const rawCId = c.id || c.value || "";
                                const resolvedCId = typeof rawCId === 'object' && rawCId !== null
                                    ? (rawCId.id || rawCId.value || JSON.stringify(rawCId))
                                    : rawCId;

                                return {
                                    value: resolvedCId?.toString() || "",
                                    label: c.label || c.name || c.value || "Unknown"
                                };
                            });
                        }
                    });
                    setProductParentOptions(parents);
                    setProductChildOptions(childrenMap);
                }
            } catch (err) {
                console.error("Error loading products for sidebar:", err);
            } finally {
                setIsProductsLoading(false);
            }
        };

        loadAgents();
        loadPriorities();
        loadProducts();
    }, [fetchServiceDeskAgents, fetchFieldOptions, requestTypeId]);

    useEffect(() => {
        if ((isEditing || inlineEditField === 'customLabels') && ticket.id && typeof fetchAvailableLabels === 'function') {
            setIsLabelsLoading(true);
            Promise.resolve(fetchAvailableLabels(ticket.id))
                .then(labels => setAvailableCustomLabels(Array.isArray(labels) ? labels : []))
                .catch(() => setAvailableCustomLabels([]))
                .finally(() => setIsLabelsLoading(false));
        }
    }, [isEditing, inlineEditField, ticket.id, fetchAvailableLabels]);

    useEffect(() => {
        if (accountInfo?.accountId) {
            setJiraAccountId(accountInfo.accountId);
        }
    }, [accountInfo]);

    useEffect(() => {
        if (!accountInfo && user?.username) {
            fetchAccountType(user.username).then(res => {
                if (res.accountId) setJiraAccountId(res.accountId);
            }).catch(err => {
                console.error("Error fetching account type:", err);
            });
        }
    }, [user?.username, fetchAccountType, accountInfo]);

    // Use the Jira account ID resolved from fetchAccountType (not the MSAL Azure AD object ID)
    // to correctly match ticket.requesterId and ticket.assignee?.id.
    const isRequester = !!(jiraAccountId && ticket.requesterId === jiraAccountId);
    const isAssignee = !!(jiraAccountId && ticket.assignee?.id === jiraAccountId);

    const isEvalRequest = ticket.requestTypeId === evalRequestTypeId || ticket.requestTypeId === gfEvalRequestTypeId;
    const isGfEvalRequest = ticket.requestTypeId === gfEvalRequestTypeId;
    const isGtc = isGtcUser(localUser?.email);
    const isAccessRequest = ticket.requestTypeId === accessRequestTypeId;
    const isTrainingRequest = trainingRequestTypeId
        ? ticket.requestTypeId === trainingRequestTypeId
        : Boolean(ticket.requestType?.toLowerCase().includes("training"));
    const isEvalOrTraining = isEvalRequest || isTrainingRequest;
    const requesterDisplayName = isEvalOrTraining
        ? (activities?.find(a => a.action === 'CREATE_TICKET' || a.action === 'Ticket created' || a.action?.toLowerCase().includes('create'))?.username || ticket.requester || '')
        : '';
    const { firstName: requesterFirstName, lastName: requesterLastName } = splitRequesterName(requesterDisplayName);
    const isSupportRequest = !isEvalRequest && !isAccessRequest && !isTrainingRequest && (
        !requestTypeId || !ticket.requestTypeId || ticket.requestTypeId === requestTypeId || ticket.requestType === "Support Request" || ticket.requestType === "Submit a request or incident"
    );
    const canEdit = (isFullAccessAgentAccount(user?.accountType) || isRequester || isAssignee) && !isEvalRequest && !isTrainingRequest;
    const canEditInternalCc = (isFullAccessAgentAccount(user?.accountType) || isRequester || isAssignee) && !isAccessRequest;
    const canEditEmailList = isFullAccessAgentAccount(user?.accountType);
    const canEditTrackingNumber = !isReadOnlyAgentAccount(user?.accountType);
    const canEditReporter = canEdit && !!ticket.organization && ticket.organization !== "—";
    const TRACKING_NUMBER_MAX_LENGTH = 255;

    const handleEdit = () => {
        setTrackingNumberDraft(ticket.trackingNumber || "");
        setEmailList(ticket.emailList || []);
        setEmailListErrors([]);
        setInlineEditField(null);
        setIsEditing(true);
        setErrors({});
    };

    const handleCancel = () => {
        setIsEditing(false);
        setErrors({});
    };

    const validate = () => {
        const newErrors: Record<string, string> = {};
        if (!editValues.title.trim()) {
            newErrors.title = 'Summary is required';
        } else if (editValues.title.length > 120) {
            newErrors.title = 'Summary must not exceed 120 characters';
        }
        if (!editValues.assigneeName.trim()) newErrors.assigneeName = 'Assignee is required';
        if (canEditReporter && editValues.requesterAccountId !== (ticket.requesterId || ticket.requester)) {
            const opt = userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId);
            /* istanbul ignore next -- defensive check: user can only select valid options */
            if (!opt) {
                newErrors.requesterAccountId = 'Please select a valid requester from the list';
            }
        }
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const toADF = (text: string) => ({
        type: "doc",
        version: 1,
        content: [
            {
                type: "paragraph",
                content: [{ type: "text", text }]
            }
        ]
    });

    const getWatcherDiff = (currentIds: string[]) => {
        const initialIds = (ticket.watchers || []).map(w => {
            if (w.id) {
                const match = userOptions.find(opt => opt.value === w.id);
                if (match) return match.value;
            }

            const nameMatch = userOptions.find(opt => {
                const optLab = opt.label?.toLowerCase();
                const wName = w.name?.toLowerCase();
                return optLab === wName || (wName && optLab.startsWith(wName.split('@')[0]));
            });

            if (nameMatch) return nameMatch.value;

            return w.id || w.name;
        }).filter((id): id is string => typeof id === 'string' && id.length > 0);

        const validCurrentIds = currentIds.filter(id => id);
        return {
            add: validCurrentIds.filter(id => !initialIds.includes(id)),
            remove: initialIds.filter(id => {
                if (validCurrentIds.includes(id)) return false;
                if (id === ticket.requesterId) return false;
                const opt = userOptions.find(o => o.value === id);
                if (opt && isRequesterOrMe(opt)) return false;
                return true;
            })
        };
    };

    const handleEmailListChange = (emails: string[]) => {
        setEmailList(emails);
        setEmailListErrors([]);
    };

    const validateEmailListDraft = () => {
        if (emailList.length > 0) {
            const validation = validateEmailList(emailList.join(", "));
            if (!validation.valid) {
                setEmailListErrors(validation.errors);
                showToast(validation.errors[0], "error");
                return false;
            }
        }
        return true;
    };

    const handleSaveEmailList = async () => {
        if (!validateEmailListDraft()) return;

        setIsSaving(true);
        try {
            const updateData: TicketUpdateData = {
                fields: {
                    email_list: emailList.length > 0
                        ? formatEmailListForJira(emailList)
                        : null
                }
            };

            const updated = await updateTicket(ticket.id, updateData);
            if (updated) {
                setTicket({ ...ticket, emailList: emailList });
                onUpdateTicket({ ...ticket, emailList: emailList });
                showToast("Email list updated successfully", "success");
                setInlineEditField(null);
            }
        } catch (error) {
            showToast("Failed to update email list", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveTrackingNumber = async () => {
        if (!canEditTrackingNumber) {
            showToast("Read-only agents cannot modify Tracking Number", "error");
            return;
        }
        if (!trackingNumberFieldId) return;
        const nextValue = trackingNumberDraft.trim();
        /* istanbul ignore next -- defensive guard: Save button is disabled when length > TRACKING_NUMBER_MAX_LENGTH */
        if (nextValue.length > TRACKING_NUMBER_MAX_LENGTH) {
            return;
        }

        setIsSaving(true);
        try {
            const updateData: TicketUpdateData = {
                fields: {
                    tracking_number: nextValue || null
                }
            };
            const updated = await updateTicket(ticket.id, updateData);
            if (updated) {
                const nextTicket = { ...ticket, trackingNumber: nextValue || null };
                setTicket(nextTicket);
                onUpdateTicket(nextTicket);
                setTrackingNumberDraft(nextValue);
                showToast("Tracking Number updated successfully", "success");
                setInlineEditField(null);
            }
        } catch (error: any) {
            showToast(error?.message || "Failed to update Tracking Number", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleSaveCustomLabels = async () => {
        setIsSaving(true);
        try {
            const res = await updateTicketLabels(ticket.id, customLabelsDraft);
            const savedLabels = res.labels;
            const nextTicket = { ...ticket, customLabels: savedLabels };
            setTicket(nextTicket);
            onUpdateTicket(nextTicket);
            setCustomLabelsDraft(savedLabels);
            setAvailableCustomLabels(prev => Array.from(new Set([...prev, ...savedLabels])).sort());

            if (res.status === 'partial-success') {
                showToast(res.warning || "Labels updated in Jira, but local index sync is pending", "warning");
            } else {
                showToast("Labels updated successfully", "success");
            }
            setInlineEditField(null);

            if (typeof fetchTicket === 'function') {
                try {
                    const refreshed = await fetchTicket(ticket.id);
                    if (refreshed && Array.isArray(refreshed.customLabels)) {
                        const mergedTicket: TicketData = {
                            ...ticket,
                            customLabels: refreshed.customLabels,
                        };
                        setTicket(mergedTicket);
                        onUpdateTicket(mergedTicket);
                    }
                } catch (e) {
                    console.debug("Re-fetch after label update failed:", e);
                }
            }
        } catch (error: any) {
            showToast(error?.message || "Failed to update labels", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleSave = async () => {
        if (!validate()) return;
        if (isInternalUser && canEditEmailList && !validateEmailListDraft()) return;

        const nextTrackingNumber = trackingNumberDraft.trim();
        if (canEditTrackingNumber && trackingNumberFieldId && nextTrackingNumber.length > TRACKING_NUMBER_MAX_LENGTH) {
            showToast(`Tracking Number can't exceed ${TRACKING_NUMBER_MAX_LENGTH} characters.`, "error");
            return;
        }

        setIsSaving(true);

        // Map display name to accountId/email from agentOptions
        const assigneeOption = agentOptions.find(opt => opt.value === editValues.assigneeName || opt.label === editValues.assigneeName || opt.name === editValues.assigneeName);

        // Map priority name to ID
        const priorityMap: Record<string, string> = {
            'Critical': '1', 'Highest': '1', '1-Highest': '1',
            'Urgent': '6', '6-Urgent': '6',
            'High': '2', '2-High': '2',
            'Medium': '3', '3-Medium': '3',
            'Normal': '8', '8-Normal': '8',
            'Low': '4', '4-Low': '4',
            'Lowest': '5', '5-Lowest': '5'
        };
        // If it's already a pure numeric ID string (from resolvePriorityValue), use it directly
        const priorityId = /^\d+$/.test(editValues.priority)
            ? editValues.priority
            : (priorityMap[editValues.priority] || '3');

        // Strip HTML tags from description before wrapping in ADF
        // (editValues.description is HTML from adfToHtml; we need plain text for ADF)
        const plainDescription = editValues.description.replace(/<[^>]*>/g, '').trim();

        const fields: TicketUpdateData['fields'] = {
            summary: editValues.title,
            priority: { id: priorityId },
            // Only include internal_priority if we have a valid ID
            ...(editValues.internalPriorityId ? { internal_priority: { id: editValues.internalPriorityId } } : {}),
            ...(editValues.tags.length > 0 ? { labels: editValues.tags } : {}),
            ...(isInternalUser && editValues.productL1
                ? {
                    product_hierarchy: {
                        id: editValues.productL1,
                        ...(editValues.productL2 ? { child: { id: editValues.productL2 } } : {})
                    }
                }
                : {}),
            ...(isInternalUser ? { internalCc: editValues.internalCc.map(id => ({ accountId: id })) } : {}),
            ...(canEditTrackingNumber && trackingNumberFieldId ? { tracking_number: nextTrackingNumber || null } : {}),
            ...(isInternalUser && canEditEmailList
                ? { email_list: emailList.length > 0 ? formatEmailListForJira(emailList) : null }
                : {}),
            ...(canEditReporter && editValues.requesterAccountId !== (ticket.requesterId || ticket.requester)
                ? (() => {
                    const opt = userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId);
                    return opt ? { reporter: { accountId: opt.value, email: opt.emailAddress || opt.email } } : {};
                })()
                : {}),
        }

        // Only set assignee if we resolved a valid accountId
        const assigneeAccountId = assigneeOption?.value;
        if (assigneeAccountId && !assigneeAccountId.includes('@')) {
            fields.assignee = { accountId: assigneeAccountId };
        }



        // Send both watchers and participants so backend can pick whichever logic it uses
        const watcherDiff = getWatcherDiff(editValues.watchers);
        const updateData: TicketUpdateData = {
            fields,
            watchers: watcherDiff,
            participants: watcherDiff
        };
        try {
            const updated = await updateTicket(ticket.id, updateData);
            if (!updated) {
                showToast('Please review your content for any special characters or formatting issues and try again.', 'error');
                return;
            }

            let latestCustomLabels = ticket.customLabels || [];
            let labelUpdateFailed = false;
            let labelWarning: string | null = null;
            if (isSupportRequest && canEdit && typeof updateTicketLabels === 'function') {
                const currentSorted = [...(ticket.customLabels || [])].sort().join(",");
                const draftSorted = [...customLabelsDraft].sort().join(",");
                if (currentSorted !== draftSorted) {
                    try {
                        const res = await updateTicketLabels(ticket.id, customLabelsDraft);
                        latestCustomLabels = res.labels;
                        if (res.status === 'partial-success') {
                            labelWarning = res.warning || "Labels updated in Jira, but local index sync is pending";
                        }
                    } catch (lblErr: any) {
                        labelUpdateFailed = true;
                        console.error("Failed to update labels after ticket update:", lblErr);
                        showToast(`Ticket updated, but failed to update labels: ${lblErr?.message || ""}`, "warning");
                    }
                }
            }

            if (labelUpdateFailed && typeof fetchTicket === 'function') {
                try {
                    const refreshed = await fetchTicket(ticket.id);
                    if (refreshed && Array.isArray(refreshed.customLabels)) {
                        latestCustomLabels = refreshed.customLabels;
                    }
                } catch (refreshErr) {
                    console.debug("Could not re-fetch ticket labels after partial failure:", refreshErr);
                }
            }
            setCustomLabelsDraft(latestCustomLabels);

            const updatedTicket: TicketData = {
                    ...ticket,
                    customLabels: latestCustomLabels,
                    title: editValues.title,
                    description: editValues.description,
                    priority: resolvePriorityLabel(editValues.priority, priorityOptions),
                    requester: (() => {
                        const opt = userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId);
                        return opt?.emailAddress || opt?.name || ticket.requester;
                    })(),
                    requesterId: userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId)?.value,
                    requesterEmail: userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId)?.emailAddress || ticket.requesterEmail,
                    assignee: {
                        ...ticket.assignee,
                        name: assigneeOption ? assigneeOption.name : editValues.assigneeName,
                        email: assigneeOption?.email || ticket.assignee.email,
                        initials: getInitials(assigneeOption ? assigneeOption.name : editValues.assigneeName),
                    },
                    watchers: editValues.watchers.map(id => {
                        const option = userOptions.find(opt => opt.value === id);
                        const name = option ? (option as any).name || option.label : id;
                        const email = (option as any)?.emailAddress;
                        return {
                            id,
                            name,
                            email,
                            initials: getInitials(name),
                            backgroundColor: ""
                        };
                    }),
                    tags: editValues.tags,
                    internalCc: editValues.internalCc.map(id => {
                        const option = agentOptions.find(opt => opt.value === id);
                        const name = option ? (option as any).name || option.label : id;
                        const email = (option as any)?.email;
                        return {
                            id,
                            name,
                            email,
                            initials: getInitials(name),
                            backgroundColor: ""
                        };
                    }),
                    internalPriority: resolvePriorityLabel(editValues.internalPriorityId, internalPriorityOptions),
                    internalPriorityId: editValues.internalPriorityId,
                    productL1: productParentOptions.find(o => o.value === editValues.productL1)?.label || editValues.productL1,
                    productL2: (productChildOptions[editValues.productL1] || []).find(o => o.value === editValues.productL2)?.label || editValues.productL2,
                    ...(canEditTrackingNumber && trackingNumberFieldId ? { trackingNumber: nextTrackingNumber || null } : {}),
                    ...(isInternalUser && canEditEmailList ? { emailList } : {}),
                };

                setTicket(updatedTicket);
                onUpdateTicket(updatedTicket);
                setIsEditing(false);
                setInlineEditField(null);
                setTrackingNumberDraft(updatedTicket.trackingNumber || "");
                if (labelWarning) {
                    showToast(`Ticket updated, but ${labelWarning}`, 'warning');
                } else {
                    showToast('Ticket updated successfully!', 'success');
                }

                if (typeof fetchTicket === 'function') {
                    try {
                        const refreshed = await fetchTicket(ticket.id);
                        if (refreshed && Array.isArray(refreshed.customLabels)) {
                            const mergedTicket: TicketData = {
                                ...updatedTicket,
                                customLabels: refreshed.customLabels,
                            };
                            setTicket(mergedTicket);
                            onUpdateTicket(mergedTicket);
                        }
                    } catch (e) {
                        console.debug("Re-fetch after ticket update failed:", e);
                    }
                }
        } catch (err: any) {
            console.error("Error saving ticket updates:", err);
            showToast(err.message || 'Please review your content for any special characters or formatting issues and try again.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleInlineSave = async (field: 'assigneeName' | 'watchers' | 'internalCc' | 'tags' | 'requesterAccountId') => {
        setIsSaving(true);
        let updateData: TicketUpdateData = {};

        if (field === 'assigneeName') {
            const opt = agentOptions.find(o => o.value === editValues.assigneeName || o.label === editValues.assigneeName || o.name === editValues.assigneeName);
            updateData = {
                fields: {
                    assignee: { accountId: opt?.value }
                },
                watchers: { add: [], remove: [] },
                participants: { add: [], remove: [] }
            };
        } else if (field === 'watchers') {
            const watcherDiff = getWatcherDiff(editValues.watchers);
            updateData = {
                fields: {},
                watchers: watcherDiff,
                participants: watcherDiff
            };
        } else if (field === 'internalCc') {
            updateData = {
                fields: {
                    internalCc: editValues.internalCc.map(id => ({ accountId: id }))
                },
                watchers: { add: [], remove: [] },
                participants: { add: [], remove: [] }
            };
        } else if (field === 'tags') {
            /* istanbul ignore next -- tags cannot be inline edited */
            updateData = {
                fields: {
                    labels: editValues.tags
                },
                watchers: { add: [], remove: [] },
                participants: { add: [], remove: [] }
            };
        } else if (field === 'requesterAccountId') {
            const opt = userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId);
            if (!opt) {
                showToast("Please select a valid requester from the dropdown", "error");
                setIsSaving(false);
                return;
            }
            updateData = {
                fields: {
                    reporter: { accountId: opt.value, email: opt.emailAddress }
                },
                watchers: { add: [], remove: [] },
                participants: { add: [], remove: [] }
            };
        }

        try {
            const updated = await updateTicket(ticket.id, updateData);
            if (updated) {
                const updatedTicket = { ...ticket };
                if (field === 'requesterAccountId') {
                    const match = userOptions.find(o => o.value === editValues.requesterAccountId || o.name === editValues.requesterAccountId);
                    updatedTicket.requester = match?.emailAddress || match?.name || editValues.requesterAccountId;
                    updatedTicket.requesterId = match?.value;
                    updatedTicket.requesterEmail = match?.emailAddress;
                } else if (field === 'assigneeName') {
                    const match = agentOptions.find(o => o.value === editValues.assigneeName || o.label === editValues.assigneeName || o.name === editValues.assigneeName);
                    updatedTicket.assignee = {
                        ...ticket.assignee,
                        name: match ? match.name : editValues.assigneeName,
                        email: match?.email || ticket.assignee.email,
                        initials: getInitials(match ? match.name : editValues.assigneeName),
                    };
                } else if (field === 'watchers') {
                    updatedTicket.watchers = editValues.watchers.map(id => {
                        const option = userOptions.find(opt => opt.value === id);
                        const name = option ? (option as any).name || option.label : id;
                        const email = (option as any)?.emailAddress;
                        return {
                            id,
                            name,
                            email,
                            initials: getInitials(name),
                            backgroundColor: ""
                        };
                    });
                } else if (field === 'internalCc') {
                    updatedTicket.internalCc = editValues.internalCc.map(id => {
                        const option = agentOptions.find(opt => opt.value === id);
                        const name = option ? (option as any).name || option.label : id;
                        const email = (option as any)?.email;
                        return {
                            id,
                            name,
                            email,
                            initials: getInitials(name),
                            backgroundColor: ""
                        };
                    });
                } else if (field === 'tags') {
                    updatedTicket.tags = editValues.tags;
                }

                setTicket(updatedTicket);
                onUpdateTicket(updatedTicket);
                setInlineEditField(null);
                const fieldLabel = field === 'assigneeName' ? 'Assignee' : field === 'watchers' ? 'Watchers' : field === 'internalCc' ? 'Internal CC' : field === 'tags' ? 'Tags' : 'Requester';
                showToast(`${fieldLabel} updated successfully!`, 'success');
            } else {
                showToast(`Failed to update ${field}. Please try again.`, 'error');
            }
        } catch (err: any) {
            console.error(`Error saving inline update for ${field}:`, err);
            showToast(err.message || 'An error occurred while saving. Please try again.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleInlineCancel = (field: 'assigneeName' | 'watchers' | 'internalCc' | 'tags' | 'requesterAccountId' | 'emailList' | 'trackingNumber' | 'customLabels') => {
        setInlineEditField(null);
        if (field === 'assigneeName') setEditValues(prev => ({ ...prev, assigneeName: ticket.assignee.name }));
        if (field === 'watchers') setEditValues(prev => ({ ...prev, watchers: ticket.watchers.map(w => w.id || w.name) }));
        if (field === 'internalCc') setEditValues(prev => ({ ...prev, internalCc: (ticket.internalCc || []).map(w => w.id || w.name) }));
        if (field === 'tags') setEditValues(prev => ({ ...prev, tags: [...ticket.tags] }));
        if (field === 'requesterAccountId') setEditValues(prev => ({ ...prev, requesterAccountId: ticket.requesterId || ticket.requester }));
        if (field === 'emailList') {
            setEmailList((ticket.emailList || []));
            setEmailListErrors([]);
        }
        if (field === 'trackingNumber') {
            setTrackingNumberDraft(ticket.trackingNumber || "");
        }
        if (field === 'customLabels') {
            setCustomLabelsDraft(ticket.customLabels || []);
        }
    };

    const isModified = (field: keyof typeof editValues) => {
        /* istanbul ignore next -- isModified is never called for tags, watchers, or internalCc */
        if (field === 'tags') {
            return JSON.stringify(editValues.tags) !== JSON.stringify(ticket.tags);
        }
        /* istanbul ignore next -- isModified is never called for tags, watchers, or internalCc */
        if (field === 'watchers') {
            return JSON.stringify(editValues.watchers.sort()) !== JSON.stringify(ticket.watchers.map(w => w.id || w.name).sort());
        }
        /* istanbul ignore next -- isModified is never called for tags, watchers, or internalCc */
        if (field === 'internalCc') {
            return JSON.stringify(editValues.internalCc.sort()) !== JSON.stringify((ticket.internalCc || []).map(w => w.id || w.name).sort());
        }
        if (field === 'assigneeName') {
            const opt = agentOptions.find(o => o.value === editValues.assigneeName || o.label === editValues.assigneeName || o.name === editValues.assigneeName);
            const currentAssigneeName = ticket.assignee.name;
            const selectedName = opt ? opt.name : editValues.assigneeName;
            return selectedName !== currentAssigneeName;
        }
        if (field === 'internalPriorityId') {
            return editValues.internalPriorityId !== (ticket.internalPriorityId || '');
        }
        if (field === 'requesterAccountId') {
            return editValues.requesterAccountId !== (ticket.requesterId || ticket.requester);
        }
        return editValues[field as keyof typeof editValues] !== (ticket as any)[field];
    };

    const itemBorderClass = !isEditing ? "pb-3.5 border-b border-border" : "";

    return (
        <Card className="relative">
            {isSaving && (
                <Flex className="absolute inset-0 bg-card/50 z-20 items-center justify-center backdrop-blur-[2px]">
                    <Flex direction="column" justify="center" align="center" gap="0.5rem">
                        <Spin size="lg" />
                        <Text size="sm" weight="bold" variant="primary">Saving changes...</Text>
                    </Flex>
                </Flex>
            )}
            <CardHeader withBorder>
                <CardTitle className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                        <LayoutList className="w-3.5 h-3.5 text-brand-primary" />
                    </div>
                    <span>Request Details</span>
                </CardTitle>
                {!isEditing ? (
                    canEdit && (
                        <Tooltip content="Edit Request">
                            <Button
                                onClick={handleEdit}
                                variant='ghost'
                                icon={PenLine}
                                size="sm"
                            />
                        </Tooltip>
                    )
                ) : (
                    <Flex gap="sm" align="center">
                        <Tooltip content="Cancel Changes">
                            <Button
                                onClick={handleCancel}
                                variant='ghost'
                                icon={X}
                                size="sm"
                            />
                        </Tooltip>
                    </Flex>
                )}
            </CardHeader>

            <CardContent>
                <Space direction="vertical" size={isEditing ? "lg" : "md"} className="w-full">
                    {/* Summary (Only in Edit Mode for non-customers) */}
                    {isEditing && !isCustomer && (
                        <FormItem
                            label="Summary"
                            error={errors.title}
                            required
                        >
                            <Space direction="vertical" size={4} fullWidth>
                                <Input
                                    value={editValues.title}
                                    onChange={(e) => setEditValues({ ...editValues, title: e.target.value })}
                                    placeholder="Request title"
                                    maxLength={120}
                                />
                                <Text size="xs" color="neutral-400" weight="medium" className="ml-1 block">
                                    {(editValues.title || '').length}/120 characters
                                </Text>
                            </Space>
                        </FormItem>
                    )}

                    {/* Priority */}
                    {!isEvalRequest && !isTrainingRequest && (
                        <>
                            <Flex direction="column" gap="xs" className={itemBorderClass}>
                                <Flex direction='column' gap='xs'>
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Priority</Text>
                                    {!isEditing ? (
                                        <Priority level={ticket.priority} showLabel />
                                    ) : (
                                        isModified('priority')
                                    )}

                                </Flex>
                                {isEditing && (
                                    <Select
                                        searchable={false}
                                        clearable={false}
                                        value={editValues.priority}
                                        onValueChange={(val) => setEditValues({ ...editValues, priority: val })}
                                        options={priorityOptions}
                                        loading={isPrioritiesLoading}
                                    />
                                )}
                            </Flex>

                            {/* Internal Priority (Internal Only) */}
                            {isInternalUser && (
                                <Flex direction="column" gap="xs" className={itemBorderClass}>
                                    <Flex direction='column' gap='xs'>
                                        <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Internal Priority</Text>
                                        {!isEditing ? (
                                            <Priority level={ticket.internalPriority || "Medium"} showLabel />
                                        ) : (
                                            isModified('internalPriorityId')
                                        )}
                                    </Flex>
                                    {isEditing && (
                                        <Select
                                            searchable={false}
                                            value={editValues.internalPriorityId}
                                            onValueChange={(val) => setEditValues({ ...editValues, internalPriorityId: val })}
                                            options={internalPriorityOptions}
                                            loading={isPrioritiesLoading}
                                        />
                                    )}
                                </Flex>
                            )}
                        </>
                    )}

                    {/* Assignee */}
                    {isInternalUser && (
                        <Flex direction="column" gap="xs" className={`${itemBorderClass} group`}>
                            <Flex direction='column' gap='sm'>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Assignee</Text>
                                {isInternalUser ? (
                                    (!isEditing && inlineEditField !== 'assigneeName') ? (
                                        <Flex
                                            align="center"
                                            gap="sm"
                                            className={isFullAccessAgentAccount(user?.accountType) ? "cursor-pointer" : ""}
                                            onClick={isFullAccessAgentAccount(user?.accountType) ? () => setInlineEditField('assigneeName') : undefined}
                                        >
                                            <Avatar
                                                size="sm"
                                                initials={ticket.assignee.initials}
                                                name={ticket.assignee.name}
                                                title={`${ticket.assignee.name}${ticket.assignee.email ? ` (${ticket.assignee.email})` : ''}`}
                                            />
                                            <Text size="sm" weight="normal">{ticket.assignee.name}</Text>
                                            {isFullAccessAgentAccount(user?.accountType) && (
                                                <Button size="xs" variant="default" title='Edit Assignee' icon={PenLine} pill onClick={(e) => { e.stopPropagation(); setInlineEditField('assigneeName'); }} />
                                            )}
                                        </Flex>
                                    ) : (
                                        isModified('assigneeName')
                                    )
                                ) : (
                                    <Flex align="center" gap="sm">
                                        <Avatar
                                            size="sm"
                                            initials={ticket.assignee.initials}
                                            name={ticket.assignee.name}
                                            title={`${ticket.assignee.name}${ticket.assignee.email ? ` (${ticket.assignee.email})` : ''}`}
                                        />
                                        <Text size="sm" weight="normal" className="break-all">{ticket.assignee.name}</Text>
                                    </Flex>
                                )}
                            </Flex>
                            {isInternalUser && isFullAccessAgentAccount(user?.accountType) && (isEditing || inlineEditField === 'assigneeName') && (
                                <FormItem error={errors.assigneeName}>
                                    <AvatarDropdown
                                        value={editValues.assigneeName}
                                        onChange={(val) => setEditValues({ ...editValues, assigneeName: val })}
                                        options={agentOptions}
                                        placeholder={isAgentsLoading ? "Loading agents..." : "Search assignee..."}
                                        loading={isAgentsLoading}
                                    />
                                    {inlineEditField === 'assigneeName' && (
                                        <Flex gap="sm" justify="end" className="mt-2">
                                            <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('assigneeName')} disabled={isSaving}>Cancel</Button>
                                            <Button size="xs" variant="primary" onClick={() => handleInlineSave('assigneeName')} isLoading={isSaving}>Save</Button>
                                        </Flex>
                                    )}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Product L1 & L2 (Editable for Agents Only, read-only for customers) */}
                    {!isEvalRequest && !isAccessRequest && !isTrainingRequest && (
                        <>
                            <Flex direction="column" gap="xs" className={itemBorderClass}>
                                <Flex direction='column' gap='xs'>
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Product L1</Text>
                                    {!isEditing || !isInternalUser ? (
                                        <Text size="sm" weight="normal">{(ticket as any).productL1 || "—"}</Text>
                                    ) : (
                                        isModified('productL1')
                                    )}
                                </Flex>
                                {isEditing && isInternalUser && (
                                    <Select
                                        required
                                        options={productParentOptions}
                                        value={editValues.productL1}
                                        defaultValue={ticket.productL1}
                                        onValueChange={(val) => {
                                            setEditValues(prev => ({
                                                ...prev,
                                                productL1: val,
                                                productL2: "", // Reset L2 when L1 changes
                                            }));
                                        }}
                                        placeholder="Select Product L1"
                                        loading={isProductsLoading}
                                    />
                                )}
                            </Flex>

                            <Flex direction="column" gap="xs" className={itemBorderClass}>
                                <Flex direction='column' gap='xs'>
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Product L2</Text>
                                    {!isEditing || !isInternalUser ? (
                                        <Text size="sm" weight="normal">{(ticket as any).productL2 || "—"}</Text>
                                    ) : (
                                        isModified('productL2')
                                    )}
                                </Flex>
                                {isEditing && isInternalUser && (
                                    <Select
                                        options={
                                            editValues.productL1
                                                ? productChildOptions[editValues.productL1] || []
                                                : []
                                        }
                                        value={editValues.productL2}
                                        onValueChange={(val) => {
                                            setEditValues(prev => ({
                                                ...prev,
                                                productL2: val,
                                            }));
                                        }}
                                        placeholder="Select Product L2"
                                        disabled={!editValues.productL1}
                                        loading={isProductsLoading}
                                    />
                                )}
                            </Flex>
                        </>
                    )}

                    {/* Read-only fields */}
                    <Space direction="vertical" size={isEditing ? "lg" : "md"} className="w-full">
                        {!isGfEvalRequest && (
                            <Flex direction='column' gap='xs' className={`${itemBorderClass} group`}>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">{isEvalOrTraining ? "Requester Email" : "Requester"}</Text>
                                {(!isEditing || !canEditReporter) && inlineEditField !== 'requesterAccountId' ? (
                                    <Flex
                                        align="center"
                                        gap="sm"
                                        className={canEditReporter ? "cursor-pointer" : ""}
                                        onClick={canEditReporter ? () => setInlineEditField('requesterAccountId') : undefined}
                                    >
                                        {!isEvalOrTraining && (
                                            <Avatar
                                                size="sm"
                                                name={ticket.requester || ticket.requesterEmail || ''}
                                                title={`${ticket.requester || ''}${ticket.requesterEmail ? ` (${ticket.requesterEmail})` : ''}`}
                                            />
                                        )}
                                        {ticket.requesterEmail ? (
                                            <Tooltip content={ticket.requesterEmail}>
                                                <Text size="sm" weight="normal" className="break-all">
                                                    {isEvalOrTraining
                                                        ? (ticket.requesterEmail || ticket.requester)
                                                        : (ticket.requester || ticket.requesterEmail || "—")}
                                                </Text>
                                            </Tooltip>
                                        ) : (
                                            <Text size="sm" weight="normal" className="break-all">
                                                {isEvalOrTraining
                                                    ? (ticket.requesterEmail || ticket.requester)
                                                    : (ticket.requester || ticket.requesterEmail || "—")}
                                            </Text>
                                        )}
                                        {canEditReporter && (
                                            <Button size="xs" variant="default" title='Edit Requester' icon={PenLine} pill onClick={(e) => { e.stopPropagation(); setInlineEditField('requesterAccountId'); }} />
                                        )}
                                    </Flex>
                                ) : (
                                    isModified('requesterAccountId')
                                )}
                                {(isEditing || inlineEditField === 'requesterAccountId') && canEditReporter && (
                                    <FormItem error={errors.requesterAccountId}>
                                        <AvatarDropdown
                                            value={editValues.requesterAccountId}
                                            onChange={(val) => setEditValues({ ...editValues, requesterAccountId: val })}
                                            options={userOptions}
                                            placeholder={isUsersLoading ? "Loading users..." : "Search requester..."}
                                            loading={isUsersLoading}
                                        />
                                        {inlineEditField === 'requesterAccountId' && (
                                            <Flex gap="sm" justify="end" className="mt-2">
                                                <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('requesterAccountId')} disabled={isSaving}>Cancel</Button>
                                                <Button size="xs" variant="primary" onClick={() => handleInlineSave('requesterAccountId')} isLoading={isSaving}>Save</Button>
                                            </Flex>
                                        )}
                                    </FormItem>
                                )}
                            </Flex>
                        )}
                        {isEvalOrTraining && (
                            <>
                                <Flex direction='column' gap='xs' className={itemBorderClass}>
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Requester First Name</Text>
                                    <Text size="sm" weight="normal" className="break-all">{requesterFirstName}</Text>
                                </Flex>
                                <Flex direction='column' gap='xs' className={itemBorderClass}>
                                    <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Requester Last Name</Text>
                                    <Text size="sm" weight="normal" className="break-all">{requesterLastName}</Text>
                                </Flex>
                            </>
                        )}
                        {ticket.supportRequestType && !isTrainingRequest && (
                            <Flex direction='column' gap='xs' className={itemBorderClass}>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Request Type</Text>
                                <Text size="sm" weight="normal" className="break-all">{ticket.supportRequestType}</Text>
                            </Flex>
                        )}
                        {[
                            (!isCustomer && !isAccessRequest && !isGfEvalRequest)
                                ? { label: "Organization", value: ticket.organization }
                                : null
                        ].filter(Boolean).map((item: any) => (
                            <Flex direction='column' gap='xs' key={item.label} className={itemBorderClass}>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">{item.label}</Text>
                                <Text size="sm" weight="normal" variant='default' className="break-all">{item.value}</Text>
                            </Flex>
                        ))}

                    </Space>


                    {/* Watchers */}
                    {!isEvalRequest && !isAccessRequest && !isTrainingRequest && (
                        <Flex direction="column" gap="xs" className={itemBorderClass}>
                            <Flex direction='column' gap='sm'>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Watchers</Text>
                                {(!isEditing && inlineEditField !== 'watchers') ? (
                                    <Flex gap="sm" align="center">
                                        <AvatarGroup isExpanded={isWatchersMoreOpen}>
                                            {ticket.watchers
                                                .filter(w => {
                                                    const reqName = ticket.requester?.toLowerCase();
                                                    const wName = w.name?.toLowerCase();
                                                    const isRequester = (ticket.requesterId && w.id === ticket.requesterId) ||
                                                        (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                                                    return !isRequester;
                                                })
                                                .slice(0, 3)
                                                .map((w, i) => (
                                                    <Avatar
                                                        key={i}
                                                        size="sm"
                                                        initials={w.initials}
                                                        name={w.name}
                                                        className="shadow-[0_1px_1px_rgba(0,0,0,0.25)]"
                                                        title={`${w.name}${w.email ? ` (${w.email})` : ''}`}
                                                    />
                                                ))}
                                            {ticket.watchers.filter(w => {
                                                const reqName = ticket.requester?.toLowerCase();
                                                const wName = w.name?.toLowerCase();
                                                const isRequester = (ticket.requesterId && w.id === ticket.requesterId) ||
                                                    (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                                                return !isRequester;
                                            }).length > 3 && (
                                                    <AvatarMorePopover
                                                        title="Watchers"
                                                        isOpen={isWatchersMoreOpen}
                                                        onOpenChange={setIsWatchersMoreOpen}
                                                        users={ticket.watchers.filter(w => {
                                                            const reqName = ticket.requester?.toLowerCase();
                                                            const wName = w.name?.toLowerCase();
                                                            const isRequester = (ticket.requesterId && w.id === ticket.requesterId) ||
                                                                (reqName && (wName === reqName || reqName.startsWith(wName + '@') || wName.startsWith(reqName + '@')));
                                                            return !isRequester;
                                                        }).slice(3)}
                                                    />
                                                )}
                                        </AvatarGroup>
                                        {canEdit &&
                                            <Button size="xs" variant="default" title='Add Watchers' icon={Plus} pill onClick={() => setInlineEditField('watchers')} />
                                        }
                                    </Flex>
                                ) : null}
                            </Flex>
                            {(isEditing || inlineEditField === 'watchers') && (
                                <FormItem>
                                    <MultiSelect
                                        value={editValues.watchers}
                                        onChange={(val: string[]) => setEditValues({ ...editValues, watchers: val })}
                                        options={userOptions.filter(opt => !isRequesterOrMe(opt))}
                                        placeholder={isUsersLoading ? "Loading users..." : "Add watchers..."}
                                        loading={isUsersLoading}
                                    />
                                    {inlineEditField === 'watchers' && (
                                        <Flex gap="sm" justify="end" className="mt-2 text-right">
                                            <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('watchers')} disabled={isSaving}>Cancel</Button>
                                            <Button size="xs" variant="primary" onClick={() => handleInlineSave('watchers')} isLoading={isSaving}>Save</Button>
                                        </Flex>
                                    )}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Internal CC */}
                    {isInternalUser && !isAccessRequest && !isTrainingRequest && (
                        <Flex direction="column" gap="xs" className={itemBorderClass}>
                            <Flex direction='column' gap='sm'>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Internal CC</Text>
                                {(!isEditing && inlineEditField !== 'internalCc') ? (
                                    <Flex gap="sm" align="center">
                                        <AvatarGroup isExpanded={isInternalCcMoreOpen}>
                                            {(ticket.internalCc || [])
                                                .slice(0, 3)
                                                .map((w, i) => (
                                                    <Avatar
                                                        key={i}
                                                        size="sm"
                                                        initials={w.initials}
                                                        name={w.name}
                                                        className="shadow-[0_1px_1px_rgba(0,0,0,0.25)]"
                                                        title={`${w.name}${w.email ? ` (${w.email})` : ''}`}
                                                    />
                                                ))}
                                            {(ticket.internalCc || []).length > 3 && (
                                                <AvatarMorePopover
                                                    title="Internal CC"
                                                    isOpen={isInternalCcMoreOpen}
                                                    onOpenChange={setIsInternalCcMoreOpen}
                                                    users={(ticket.internalCc || []).slice(3)}
                                                />
                                            )}
                                        </AvatarGroup>
                                        {canEditInternalCc &&
                                            <Button size="xs" variant="default" title='Add Internal CC' icon={Plus} pill onClick={() => setInlineEditField('internalCc')} />
                                        }
                                    </Flex>
                                ) : null}
                            </Flex>
                            {((isEditing && canEditInternalCc) || inlineEditField === 'internalCc') && (
                                <FormItem>
                                    <MultiSelect
                                        value={editValues.internalCc}
                                        onChange={(val: string[]) => setEditValues({ ...editValues, internalCc: val })}
                                        options={agentOptions}
                                        placeholder={isAgentsLoading ? "Loading agents..." : "Select Internal CC..."}
                                        loading={isAgentsLoading}
                                    />
                                    {inlineEditField === 'internalCc' && (
                                        <Flex gap="sm" justify="end" className="mt-2 text-right">
                                            <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('internalCc')} disabled={isSaving}>Cancel</Button>
                                            <Button size="xs" variant="primary" onClick={() => handleInlineSave('internalCc')} isLoading={isSaving}>Save</Button>
                                        </Flex>
                                    )}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Email List (Agent-only) */}
                    {isInternalUser && !isTrainingRequest && (
                        <Flex direction="column" gap="xs" className={itemBorderClass}>
                            <Flex direction='column' gap='sm'>
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Email List</Text>
                                {(!isEditing && inlineEditField !== 'emailList') ? (
                                    <Flex gap="sm" align="center" justify="start" className="w-full min-w-0">
                                        {(ticket.emailList && ticket.emailList.length > 0) ? (
                                            <Flex direction="column" gap="xs" className="flex-1 min-w-0">
                                                {ticket.emailList.map((email, idx) => (
                                                    <Tooltip key={idx} content={email}>
                                                        <Text
                                                            size="sm"
                                                            color="neutral-600"
                                                            className="block w-full min-w-0 cursor-default break-all"
                                                        >
                                                            {email}
                                                        </Text>
                                                    </Tooltip>
                                                ))}
                                            </Flex>
                                        ) : (
                                            !canEditEmailList ? (
                                                <Text size="sm" color="neutral-600" className="flex-1 min-w-0">—</Text>
                                            ) : <div className="" />
                                        )}
                                        {canEditEmailList && (
                                            <Button
                                                size="xs"
                                                variant="default"
                                                title={ticket.emailList && ticket.emailList.length > 0 ? "Edit Email List" : "Add to Email List"}
                                                icon={ticket.emailList && ticket.emailList.length > 0 ? PenLine : Plus}
                                                pill
                                                onClick={() => setInlineEditField('emailList')}
                                                className="shrink-0"
                                            />
                                        )}
                                    </Flex>
                                ) : null}
                            </Flex>
                            {((isEditing && canEditEmailList) || inlineEditField === 'emailList') && (
                                <FormItem>
                                    <EmailChipInput
                                        value={emailList}
                                        onChange={handleEmailListChange}
                                        placeholder="Type email and press Enter..."
                                        maxEmails={10}
                                        onError={setEmailListErrors}
                                    />
                                    <Text size="xs" color="neutral-500" className="mt-2">Up to 10 emails. Allowed domains: @globalfoundries.com, @gf.com, @mips.com</Text>
                                    {inlineEditField === 'emailList' && (
                                        <Flex gap="sm" justify="end" className="mt-2 text-right">
                                            <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('emailList')} disabled={isSaving}>Cancel</Button>
                                            <Button size="xs" variant="primary" onClick={handleSaveEmailList} isLoading={isSaving}>Save</Button>
                                        </Flex>
                                    )}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Site ID */}
                    {ticket.siteId && !isTrainingRequest && (
                        <Flex direction='column' gap='xs' className={itemBorderClass}>
                            <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Site ID</Text>
                            <Text size="sm" weight="normal" className="break-all">{ticket.siteId}</Text>
                        </Flex>
                    )}

                    {/* Labels (Support Requests Only) */}
                    {isSupportRequest && (
                        <Flex direction="column" gap="xs" className={itemBorderClass}>
                            <Flex direction="column" gap="sm">
                                <Text size="xs" color="neutral-400" weight="bold" uppercase leading="none" tracking="wider">Labels</Text>
                                {(!isEditing && inlineEditField !== 'customLabels') ? (
                                    <Flex gap="sm" align="center" justify="start" className="w-full min-w-0 flex-wrap">
                                        {(ticket.customLabels && ticket.customLabels.length > 0) ? (
                                            <div className="flex flex-wrap gap-1.5 flex-1 min-w-0">
                                                {ticket.customLabels.map((lbl, idx) => (
                                                    <span
                                                        key={`${lbl}-${idx}`}
                                                        className={CHIP_BASE_CLS}
                                                        style={{ maxWidth: '200px', textOverflow: 'ellipsis' }}
                                                        title={lbl}
                                                    >
                                                        {lbl}
                                                    </span>
                                                ))}
                                            </div>
                                        ) : (
                                            !canEdit && <Text size="sm" color="neutral-400">—</Text>
                                        )}
                                        {canEdit && (
                                            <Tooltip content={ticket.customLabels && ticket.customLabels.length > 0 ? "Edit Labels" : "Add Labels"}>
                                                <Button
                                                    size="xs"
                                                    variant="default"
                                                    title={ticket.customLabels && ticket.customLabels.length > 0 ? "Edit Labels" : "Add Labels"}
                                                    icon={ticket.customLabels && ticket.customLabels.length > 0 ? PenLine : Plus}
                                                    pill
                                                    onClick={() => {
                                                        setCustomLabelsDraft(ticket.customLabels || []);
                                                        setInlineEditField('customLabels');
                                                    }}
                                                    className="shrink-0"
                                                />
                                            </Tooltip>
                                        )}
                                    </Flex>
                                ) : null}
                            </Flex>
                            {((isEditing && canEdit) || inlineEditField === 'customLabels') && (
                                <FormItem>
                                    <TicketLabelsSelect
                                        value={customLabelsDraft}
                                        onChange={setCustomLabelsDraft}
                                        availableLabels={availableCustomLabels}
                                        loading={isLabelsLoading}
                                        disabled={isSaving}
                                        placeholder="Select or type to create label..."
                                    />
                                    {inlineEditField === 'customLabels' && (
                                        <Flex gap="sm" justify="end" className="mt-2 text-right">
                                            <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('customLabels')} disabled={isSaving}>Cancel</Button>
                                            <Button size="xs" variant="primary" onClick={handleSaveCustomLabels} isLoading={isSaving}>Save</Button>
                                        </Flex>
                                    )}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Tracking Number */}
                    {trackingNumberFieldId && !isTrainingRequest && (
                        <Flex direction='column' gap='xs'>
                            <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Tracking Number</Text>
                            {!canEditTrackingNumber || (!isEditing && inlineEditField !== 'trackingNumber') ? (
                                <Flex align="center" gap="sm">
                                    {ticket.trackingNumber && (
                                        <Text size="sm" weight="medium" className="break-all">
                                            {ticket.trackingNumber}
                                        </Text>
                                    )}
                                    {canEditTrackingNumber && (
                                        <Tooltip content={ticket.trackingNumber ? "Edit Tracking Number" : "Add Tracking Number"}>
                                            <Button
                                                size="xs"
                                                variant="default"
                                                icon={ticket.trackingNumber ? PenLine : Plus}
                                                pill
                                                onClick={() => {
                                                    setTrackingNumberDraft(ticket.trackingNumber || "");
                                                    setInlineEditField('trackingNumber');
                                                }}
                                            />
                                        </Tooltip>
                                    )}
                                </Flex>
                            ) : (
                                <FormItem>
                                    <div className="flex justify-end mb-1">
                                        <span className={`text-xs ${trackingNumberDraft.length > TRACKING_NUMBER_MAX_LENGTH ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                            {trackingNumberDraft.length}/{TRACKING_NUMBER_MAX_LENGTH}
                                        </span>
                                    </div>
                                    <Input
                                        value={trackingNumberDraft}
                                        onChange={(e) => setTrackingNumberDraft(e.target.value)}
                                        placeholder="Enter tracking number"
                                        disabled={isSaving}
                                        error={trackingNumberDraft.length > TRACKING_NUMBER_MAX_LENGTH ? `Tracking Number can't exceed ${TRACKING_NUMBER_MAX_LENGTH} characters.` : undefined}
                                    />
                                    {!isEditing && <Flex gap="sm" justify="end" className="mt-2">
                                        <Button size="xs" variant="ghost" onClick={() => handleInlineCancel('trackingNumber')} disabled={isSaving}>Cancel</Button>
                                        <Button
                                            size="xs"
                                            variant="primary"
                                            onClick={handleSaveTrackingNumber}
                                            isLoading={isSaving}
                                            disabled={trackingNumberDraft.length > TRACKING_NUMBER_MAX_LENGTH}
                                        >
                                            Save
                                        </Button>
                                    </Flex>}
                                </FormItem>
                            )}
                        </Flex>
                    )}

                    {/* Case Number */}
                    {ticket.requestTypeId === requestTypeId && ticket.caseNumber != null && (
                        <Flex direction='column' gap='xs' className={itemBorderClass}>
                            <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Case Number</Text>
                            <Text size="sm" weight="normal" className="break-all">{ticket.caseNumber}</Text>
                        </Flex>
                    )}

                    {/* ECCN — Eval requests only, GTC-authorized viewers only */}
                    {isGtc && !isGfEvalRequest && !isTrainingRequest && ticket.eccn && (
                        <Flex direction='column' gap='xs' className={itemBorderClass}>
                            <Text size="xs" color="neutral-400" weight="bold" uppercase leading='none' tracking="wider">Eval Product ECCN</Text>
                            <Text size="sm" weight="normal" className="break-all">{ticket.eccn.eccn || "N/A"}</Text>
                        </Flex>
                    )}

                    {/* Action Buttons */}
                    {isEditing && (
                        <Flex gap="sm" align="center" className="pt-2 border-t border-border">
                            <Button
                                onClick={handleCancel}
                                disabled={isSaving}
                                variant="ghost"
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={handleSave}
                                disabled={isSaving}
                                variant="primary"
                                fullWidth
                                icon={Save}
                                isLoading={isSaving}
                            >
                                Update
                            </Button>
                        </Flex>
                    )}
                </Space>
            </CardContent>
        </Card>
    );
};
