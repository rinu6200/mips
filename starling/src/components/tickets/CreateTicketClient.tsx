"use client";

import React, { useState } from "react";
import { Loader2, CloudUpload } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useCreateTicketWithAttachments } from "@/hooks/useCreateTicketWithAttachments";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";
import { useUploadManager } from "@/context/UploadContext";
import { trackDatadogAction, trackDatadogError } from "@/lib/datadog";
import { EXTERNAL_ATTACHMENT_CONFIRM } from "@/config/constants";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { validateEmailList, formatEmailListForJira } from "@/utils/emailValidator";
import { hasNewInlineImages } from "@/utils/validation";
import { isInternalAccount, isFullAccessAgentAccount } from "@/lib/accountRole";
import { SectionHeader } from "../layout/SectionHeader";
import {
    Button,
    Input,
    Select,
    MultiSelect,
    MultiSelectOption,
    Checkbox,
    Form,
    Grid,
    Title,
    Text,
    Space,
    Logo,
    Label,
    Upload,
    Skeleton,
    Priority,
    Progress,
    Modal,
    Flex,
    Spin,
    EmailChipInput,
    ConfirmModal
} from "../ui";
import { useToast } from "../ui/Toast/Toast";
import { RichTextEditor } from "../ui/RichTextEditor/RichTextEditor";
import { formatPriorityLabel } from "@/utils/jiraAdapter";

export default function CreateTicketClient() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { createTicketWithAttachments, isLoading, progressMessage } = useCreateTicketWithAttachments();
    const { startUploadJob } = useUploadManager();
    const { fetchBulkOptions, fetchFieldOptions, fetchAllServiceDeskUsers, fetchColleagues, fetchAccountType, fetchOrganizationList, fetchAllOrganizations, fetchUsersByOrganization, fetchJiraConfig, fetchServiceDeskAgents } = useTicketOptions();
    const { user, loading: isSessionLoading } = useUserSession();
    const { showToast } = useToast();
    const [isDataFetching, setIsDataFetching] = useState(false);
    const [organizationIds, setOrganizationIds] = useState<number[]>([]);
    const [selectedOrganization, setSelectedOrganization] = useState<string>("");
    const [allOrganizations, setAllOrganizations] = useState<{ value: string; label: string }[]>([]);

    // Normalized check for internal staff/agents (full-access, read-only, or MIPS employee)
    const isInternalUser = isInternalAccount(user?.accountType, user?.email, user?.groups);

    const [issueDescription, setIssueDescription] = useState("<p>Briefly describe the problem</p>");
    const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
    const [isExternalUploadConfirmOpen, setIsExternalUploadConfirmOpen] = useState(false);
    const [selectedWatchers, setSelectedWatchers] = useState<string[]>([]);
    const [selectedInternalCc, setSelectedInternalCc] = useState<string[]>([]);
    const [agentOptions, setAgentOptions] = useState<{ value: string; label: string; emailAddress?: string }[]>([]);
    const [selectedTicketType, setSelectedTicketType] = useState("");
    const [selectedPriority, setSelectedPriority] = useState("");
    const [ticketSummary, setTicketSummary] = useState("");
    const [selectedProductParent, setSelectedProductParent] = useState("");
    const [selectedProductChild, setSelectedProductChild] = useState("");
    const [selectedSupportRequestType, setSelectedSupportRequestType] = useState("");
    const [priorityOptions, setPriorityOptions] = useState<{ value: string; label: string }[]>([]);
    const [supportRequestTypeOptions, setSupportRequestTypeOptions] = useState<{ value: string; label: string }[]>([]);
    const [productParentOptions, setProductParentOptions] = useState<{ value: string; label: string; disabled?: boolean }[]>([]);
    const [productChildOptions, setProductChildOptions] = useState<Record<string, { value: string; label: string }[]>>({});
    const [internalPriorityOptions, setInternalPriorityOptions] = useState<{ value: string; label: string }[]>([]);
    const [userOptions, setUserOptions] = useState<{ value: string; label: string }[]>([]);
    const [watcherOptions, setWatcherOptions] = useState<{ value: string; label: string }[]>([]);
    const [selectedBehalfOf, setSelectedBehalfOf] = useState("");
    const [isUsersLoading, setIsUsersLoading] = useState(false);
    const [resolvedJiraId, setResolvedJiraId] = useState<string>("");
    const [serviceDeskId, setServiceDeskId] = useState<string>("");
    const [emailList, setEmailList] = useState<string[]>([]);
    const [emailListErrors, setEmailListErrors] = useState<string[]>([]);

    const [ticketTypeOptions, setTicketTypeOptions] = useState<{ value: string; label: string }[]>([]);
    const [formTemplateOptions, setFormTemplateOptions] = useState<{ value: string; label: string }[]>([]);

    React.useEffect(() => {
        const loadConfig = async () => {
            const config = await fetchJiraConfig();
            if (config) {
                if (config.support_request_type_id) {
                    const newId = config.support_request_type_id;
                    setSelectedTicketType(newId);
                    setTicketTypeOptions([{ value: newId, label: "Issue" }, { value: "105", label: "Request" }]);
                    setFormTemplateOptions([{ value: newId, label: "Issue" }, { value: "105", label: "Request" }]);
                }
                if (config.service_desk_id) {
                    setServiceDeskId(config.service_desk_id);
                }
            }
        };
        loadConfig();
    }, [fetchJiraConfig]);

    React.useEffect(() => {
        if (selectedTicketType && !isSessionLoading && user) {
            const currentUser = user;
            const loadOptions = async () => {
                setIsDataFetching(true);
                try {
                    const [bulkData, type, globalOrgs, hOptions] = await Promise.all([
                        fetchBulkOptions(selectedTicketType),
                        fetchAccountType(currentUser.username),
                        fetchAllOrganizations(),
                        fetchFieldOptions(selectedTicketType, "product-hierarchy"),
                    ]);
                    // Temporarily bypass heavy all-users fetch to resolve backend slowness/socket hang up
                    const allUsers: any[] = [];

                    const pOptions = bulkData["priority"] || [];
                    const sOptions = bulkData["support-request-type"] || [];
                    const iOptions = bulkData["internal-priority"] || [];

                    setResolvedJiraId(type.accountId || "");

                    const seen = new Set();
                    const formattedPriorities = (pOptions || [])
                        .map(opt => {
                            const label = formatPriorityLabel(opt.label || opt.value);
                            return {
                                ...opt,
                                label,
                                render: () => <Priority level={label} showLabel />
                            };
                        })
                        .filter(p => {
                            if (seen.has(p.label)) return false;
                            seen.add(p.label);
                            return true;
                        });
                    setPriorityOptions(formattedPriorities);
                    setInternalPriorityOptions((iOptions || []).map(opt => {
                        const label = formatPriorityLabel(opt.label || opt.value);
                        return {
                            ...opt,
                            label,
                            render: () => <Priority level={label} showLabel />
                        };
                    }));
                    setSupportRequestTypeOptions(sOptions || []);

                    /* Dead/unused allUsers mapping commented out (allUsers is hardcoded []):
                    const mappedUsers = (allUsers || []).map(u => {
                        const emailHandle = u.emailAddress?.split('@')[0].toLowerCase();
                        const labelLower = u.label?.toLowerCase();
                        const isSimpleUsername = labelLower === emailHandle;

                        return {
                            ...u,
                            label: (u.emailAddress && !isSimpleUsername)
                                ? `${u.label} (${u.emailAddress})`
                                : (u.emailAddress || u.label)
                        };
                    });
                    */
                    const mappedUsers: any[] = [];

                    if (!isInternalUser) {
                        setUserOptions(mappedUsers);
                    } else {
                        setUserOptions([]);
                    }

                    setAllOrganizations(globalOrgs || []);

                    // Customer filtering: anyone who isn't a full-access/read-only internal agent
                    if (!isInternalUser) {
                        setIsUsersLoading(true);
                        try {
                            const identifier = type.accountId || currentUser.accountId || currentUser.username;
                            const [colleagues, orgs] = await Promise.all([
                                fetchColleagues(identifier),
                                fetchOrganizationList(identifier)
                            ]);

                            if (orgs && orgs.length > 0) {
                                setOrganizationIds(orgs);
                                setSelectedOrganization(orgs[0].toString());
                            }

                            if (colleagues && colleagues.length > 0) {
                                setWatcherOptions(colleagues.map(u => {
                                    const emailHandle = u.emailAddress?.split('@')[0].toLowerCase();
                                    const labelLower = u.label?.toLowerCase();
                                    const isSimpleUsername = labelLower === emailHandle;

                                    return {
                                        ...u,
                                        label: (u.emailAddress && !isSimpleUsername)
                                            ? `${u.label} (${u.emailAddress})`
                                            : (u.emailAddress || u.label)
                                    };
                                }));
                            } else {
                                /* Dead/unused allUsers fallback mapping commented out (allUsers is hardcoded []):
                                setWatcherOptions((allUsers || []).map(u => {
                                    const emailHandle = u.emailAddress?.split('@')[0].toLowerCase();
                                    const labelLower = u.label?.toLowerCase();
                                    const isSimpleUsername = labelLower === emailHandle;

                                    return {
                                        ...u,
                                        label: (u.emailAddress && !isSimpleUsername)
                                            ? `${u.label} (${u.emailAddress})`
                                            : (u.emailAddress || u.label)
                                    };
                                }));
                                */
                                setWatcherOptions([]);
                            }
                        } catch (err) {
                            console.error("Error in colleague/org fetch:", err);
                            setWatcherOptions(allUsers || []);
                        } finally {
                            setIsUsersLoading(false);
                        }
                    } else {
                        setWatcherOptions([]); // Internal staff see empty until organization is selected
                    }

                    // Process cascading product-hierarchy
                    const parents = hOptions.map((h: any) => ({ value: h.value, label: h.label, disabled: h.disabled === true }));
                    const childrenMap: Record<string, { value: string; label: string }[]> = {};
                    hOptions.forEach((h: any) => {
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

                    const l1Param = searchParams.get("L1");
                    if (l1Param) {
                        const match = parents.find(
                            (opt) => opt.label.toLowerCase() === l1Param.toLowerCase()
                        );
                        if (match) setSelectedProductParent(match.value);
                    }
                } catch (err) {
                    console.error("Error loading field options:", err);
                } finally {
                    setIsDataFetching(false);
                }
            };
            loadOptions();
        }
    }, [selectedTicketType, isSessionLoading, user?.username, user?.accountType, fetchFieldOptions, fetchAllServiceDeskUsers, fetchAllOrganizations, fetchAccountType, fetchColleagues, fetchOrganizationList, user?.accountId, user?.name]);



    React.useEffect(() => {
        if (isInternalUser && !isSessionLoading) {
            if (selectedOrganization) {
                setIsUsersLoading(true);
                fetchUsersByOrganization(selectedOrganization).then((users) => {
                    const mapped = (users || []).map(u => {
                        const emailHandle = u.emailAddress?.split('@')[0].toLowerCase();
                        const labelLower = u.label?.toLowerCase();
                        const isSimpleUsername = labelLower === emailHandle;

                        return {
                            ...u,
                            label: (u.emailAddress && !isSimpleUsername)
                                ? `${u.label} (${u.emailAddress})`
                                : (u.emailAddress || u.label)
                        };
                    });
                    setUserOptions(mapped);
                    setWatcherOptions(mapped);
                    setIsUsersLoading(false);
                }).catch(() => setIsUsersLoading(false));
            } else {
                setUserOptions([]);
                setWatcherOptions([]);
                setSelectedBehalfOf("");
                setSelectedWatchers([]);
            }
        }
    }, [selectedOrganization, isInternalUser, isSessionLoading, fetchUsersByOrganization, fetchAllServiceDeskUsers]);

    React.useEffect(() => {
        if (isInternalUser && !isSessionLoading) {
            fetchServiceDeskAgents().then((agents) => {
                setAgentOptions(agents);
            }).catch((err) => console.error("Failed to load agents", err));
        }
    }, [isInternalUser, isSessionLoading, fetchServiceDeskAgents]);

    const handleEmailListChange = (emails: string[]) => {
        setEmailList(emails);
        setEmailListErrors([]);
    };

    const handleCreateTicket = async () => {
        const missingFields = [];
        if (!selectedProductParent) missingFields.push("Product L1");
        if (!selectedPriority) missingFields.push("Priority");
        if (!ticketSummary.trim()) missingFields.push("Summary");
        if (!selectedSupportRequestType) missingFields.push("Support Request Type");
        
        // If organization is selected, Request on Behalf Of is mandatory for agents
        if (isInternalUser && selectedOrganization && !selectedBehalfOf) {
            missingFields.push("Request on Behalf Of");
        }

        // Organization and Behalf Of are not mandatory fields for agents
        if (!issueDescription || issueDescription === "<p>Briefly describe the problem</p>" || issueDescription.trim() === "<p></p>") {
            missingFields.push("Issue Description");
        }

        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }

        // Validate email list if provided
        if (emailList.length > 0) {
            const validation = validateEmailList(emailList.join(", "));
            if (!validation.valid) {
                setEmailListErrors(validation.errors);
                showToast(validation.errors[0], "error");
                return;
            }
        }

        // Agents confirm before a new request's attachments and inline images become
        // visible to external parties. Customers skip this.
        const willUploadAttachments = selectedFiles.length > 0 || hasNewInlineImages(issueDescription, true);
        if (isFullAccessAgentAccount(user?.accountType) && willUploadAttachments) {
            setIsExternalUploadConfirmOpen(true);
            return;
        }

        await submitTicket();
    };

    const getExternalUploadContext = () => ({
        source: 'ticket_create',
        file_count: selectedFiles.length,
        has_inline_images: hasNewInlineImages(issueDescription, true),
    });

    const handleConfirmExternalUpload = async () => {
        setIsExternalUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CONFIRMED, getExternalUploadContext());
        await submitTicket();
    };

    const handleCancelExternalUpload = () => {
        setIsExternalUploadConfirmOpen(false);
        trackDatadogAction(RUM_ACTION_EVENTS.ATTACHMENT_EXTERNAL_UPLOAD_CANCELLED, getExternalUploadContext());
    };

    const submitTicket = async () => {
        const result = await createTicketWithAttachments({
            serviceDeskId: serviceDeskId,
            requestTypeId: selectedTicketType,
            summary: ticketSummary,
            description: issueDescription || "User submitted a request from the creation portal.",
            priority: { id: selectedPriority },
            participants: (() => {
                const watchers = [...selectedWatchers];
                const requesterId = (isInternalUser && selectedBehalfOf) ? selectedBehalfOf : (resolvedJiraId || undefined);

                // Ensure the requester (behalf-of or self) is added to watchers silently
                if (requesterId && !watchers.includes(requesterId)) {
                    watchers.push(requesterId);
                }
                return watchers.map(id => ({ accountId: id }));
            })(),
            internal_cc: isInternalUser ? selectedInternalCc.map(id => ({ accountId: id })) : undefined,
            product_hierarchy: selectedProductParent ? {
                id: selectedProductParent,
                ...(selectedProductChild ? { child: { id: selectedProductChild } } : {})
            } : undefined,
            productL1: productParentOptions.find(opt => opt.value === selectedProductParent)?.label,
            productL2: selectedProductParent && selectedProductChild ? productChildOptions[selectedProductParent]?.find(opt => opt.value === selectedProductChild)?.label : undefined,
            internal_priority: (() => {
                const selectedPriorityLabel = priorityOptions.find(opt => opt.value === selectedPriority)?.label || "";
                // Extract base name from formatted label like "2-High" -> "High"
                const baseName = selectedPriorityLabel.includes("-") ? selectedPriorityLabel.split("-").slice(1).join("-") : selectedPriorityLabel;

                // Find matching internal priority by label
                const match = internalPriorityOptions.find(opt =>
                    opt.label.toLowerCase() === baseName.toLowerCase() ||
                    opt.label.toLowerCase().includes(baseName.toLowerCase()) ||
                    baseName.toLowerCase().includes(opt.label.toLowerCase())
                );
                return match?.value;
            })(),
            support_request_type: selectedSupportRequestType ? { id: selectedSupportRequestType } : undefined,
            organizations: selectedOrganization ? [parseInt(selectedOrganization, 10)] : undefined,
            ...(isInternalUser && emailList.length > 0 && {
                email_list: formatEmailListForJira(emailList)
            }),
            raiseOnBehalfOf: (() => {
                if (isInternalUser && selectedOrganization && selectedBehalfOf) {
                    return selectedBehalfOf;
                }
                return resolvedJiraId || undefined;
            })(),
            attachments: selectedFiles
        });

        if (result.status !== "error" && result.issue_key) {
            trackDatadogAction(RUM_ACTION_EVENTS.SUPPORT_TICKET_CREATED, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: result.issue_key,
                ticket_type: selectedTicketType,
                ticket_priority: priorityOptions.find(opt => opt.value === selectedPriority)?.label || selectedPriority,
                ticket_product_l1: productParentOptions.find(opt => opt.value === selectedProductParent)?.label,
                ticket_product_l2: productChildOptions[selectedProductParent]?.find(opt => opt.value === selectedProductChild)?.label,
                ticket_support_request_type: supportRequestTypeOptions.find(opt => opt.value === selectedSupportRequestType)?.label || selectedSupportRequestType,
                ticket_org: allOrganizations.find(opt => opt.value === selectedOrganization)?.label || selectedOrganization || "None",
                ticket_behalf_of: userOptions.find(opt => opt.value === selectedBehalfOf)?.label || selectedBehalfOf || (isInternalUser && !selectedOrganization ? (user?.email || user?.username) : ""),
            });
            trackDatadogAction(RUM_ACTION_EVENTS.SUPPORT_TICKET_STATE, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: result.issue_key,
                ticket_status: "New",
                ticket_priority: priorityOptions.find(opt => opt.value === selectedPriority)?.label || selectedPriority,
                ticket_updated_duration: 0
            });

            // Start background upload job if there are any attachments or inline images
            if (selectedFiles.length > 0 || (result.inlineFiles && result.inlineFiles.length > 0)) {
                startUploadJob(result.issue_key, selectedFiles, result.processedDescription, result.inlineFiles);
            }

            showToast(
                <span>
                    Ticket created successfully: <a href={`/tickets/${result.issue_key}`} className="underline" target="_blank" rel="noopener noreferrer">{result.issue_key}</a>
                </span>,
                "success"
            );
            // Redirect to the newly created ticket's detail page
            router.push('/tickets');
        } else {
            trackDatadogError(result.message, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_type: selectedTicketType,
                ticket_priority: priorityOptions.find(opt => opt.value === selectedPriority)?.label || selectedPriority,
                ticket_product_l1: productParentOptions.find(opt => opt.value === selectedProductParent)?.label,
                ticket_product_l2: productChildOptions[selectedProductParent]?.find(opt => opt.value === selectedProductChild)?.label,
                ticket_support_request_type: supportRequestTypeOptions.find(opt => opt.value === selectedSupportRequestType)?.label || selectedSupportRequestType,
                ticket_org: allOrganizations.find(opt => opt.value === selectedOrganization)?.label || selectedOrganization,
                ticket_behalf_of: userOptions.find(opt => opt.value === selectedBehalfOf)?.label || selectedBehalfOf,
            });
            showToast(result.message || "We're experiencing technical difficulties. Please try again in a few minutes.", "error");
            console.error("Failed to create ticket:", result.message);
        }
    };

    const actionsContent = (
        <>
            {progressMessage && (
                <Text size="sm" color="neutral-500" className="mr-2 animate-pulse text-xs sm:text-sm">
                    {progressMessage}
                </Text>
            )}
            <Button
                variant="ghost"
                onClick={() => router.back()}
                disabled={isLoading}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                Cancel
            </Button>
            <Button
                variant="primary"
                onClick={handleCreateTicket}
                disabled={isLoading}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                {isLoading ? (
                    <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Creating...
                    </>
                ) : (
                    "Create Request"
                )}
            </Button>
        </>
    );

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">
                <SectionHeader
                    title="Create Support Request"
                    showHamburgerNav={true}
                    icon={
                        <Link href="/dashboard">
                            <Logo width="137" height="32" iconClassName="-ml-1" />
                        </Link>
                    }
                    className="!relative sm:!sticky"
                    actions={
                        <div className="hidden sm:flex flex-wrap items-center gap-3 sm:gap-4 justify-end w-full sm:w-auto">
                            {actionsContent}
                        </div>
                    }
                />

                {(isSessionLoading || (isDataFetching && productParentOptions.length === 0) || (isUsersLoading && watcherOptions.length === 0)) ? (
                    <div className="flex flex-col items-center justify-center min-h-[450px] gap-4">
                        <Spin size="lg" />
                        <Text size="sm" color="neutral-500" className="animate-pulse">
                            Preparing ticket form options...
                        </Text>
                    </div>
                ) : (
                    <Form layout="vertical" className="max-w-[1240px] mx-auto">
                        <Grid cols={{ base: 1, lg: 12 }} className="gap-8 lg:gap-16" align="start">
                            {/* Left Column: Request Information */}
                            <div className="lg:col-span-5">
                                <Space direction="vertical" size="lg" fullWidth>
                                    <Title level={2}>Request Information</Title>
                                    <Grid cols={{ base: 1, sm: 2 }} gap={16}>
                                        <Select
                                            label="Product L1"
                                            required
                                            options={productParentOptions}
                                            value={selectedProductParent}
                                            onValueChange={(val) => {
                                                setSelectedProductParent(val);
                                                setSelectedProductChild("");
                                            }}
                                            placeholder="Select Product L1"
                                            loading={isDataFetching}
                                        />
                                        <Select
                                            label="Product L2"
                                            options={selectedProductParent ? productChildOptions[selectedProductParent] : []}
                                            value={selectedProductChild}
                                            onValueChange={setSelectedProductChild}
                                            placeholder="Select Product L2"
                                            disabled={!selectedProductParent}
                                            loading={isDataFetching && !!selectedProductParent}
                                        />
                                    </Grid>
                                    <Grid cols={{ base: 1, sm: 2 }} gap={16}>
                                        <Select
                                            label="Priority"
                                            required
                                            searchable={false}
                                            placeholder="Select Priority"
                                            options={priorityOptions}
                                            value={selectedPriority}
                                            onValueChange={setSelectedPriority}
                                            loading={isDataFetching}
                                        />
                                    </Grid>

                                    <Space direction="vertical" size={4} fullWidth>
                                        <Input
                                            label="Summary"
                                            required
                                            placeholder="Brief Summary of the request"
                                            value={ticketSummary}
                                            onChange={(e) => setTicketSummary(e.target.value)}
                                            maxLength={120}
                                        />
                                        <Text size="xs" color="neutral-400" weight="medium" className="ml-1 block">
                                            {ticketSummary.length}/120 characters
                                        </Text>
                                    </Space>
                                    <Grid cols={{ base: 1, sm: 2 }} gap={16}>
                                        <Select
                                            label="Support Request Type"
                                            required
                                            placeholder="Select Support Request Type"
                                            options={supportRequestTypeOptions}
                                            value={selectedSupportRequestType}
                                            onValueChange={setSelectedSupportRequestType}
                                            loading={isDataFetching}
                                        />

                                        {isInternalUser && (
                                            <Select
                                                label="Organization"
                                                placeholder="Select Organization"
                                                options={allOrganizations}
                                                value={selectedOrganization}
                                                onValueChange={setSelectedOrganization}
                                                loading={isDataFetching}
                                            />
                                        )}
                                    </Grid>

                                    <Space direction="vertical" size="lg" fullWidth>
                                        {isInternalUser && (
                                            <Select
                                                label="Request on Behalf Of"
                                                placeholder="Select User"
                                                options={userOptions}
                                                value={selectedBehalfOf}
                                                loading={isUsersLoading || isDataFetching}
                                                onValueChange={setSelectedBehalfOf}
                                            />
                                        )}

                                        <MultiSelect
                                            label="Watchers"
                                            placeholder="Select watchers"
                                            options={watcherOptions.filter(opt => {
                                                const myAccountId = resolvedJiraId || user?.accountId;
                                                const myUsername = user?.username?.toLowerCase();
                                                const optVal = opt.value;
                                                const optLab = opt.label?.toLowerCase() || "";

                                                // 1. Filter out currently logged-in user
                                                const isMe = (myAccountId && optVal === myAccountId) ||
                                                    (myUsername && (
                                                        optVal.toLowerCase() === myUsername ||
                                                        optVal.toLowerCase().startsWith(myUsername + "@") ||
                                                        myUsername === optVal.toLowerCase().split("@")[0] ||
                                                        optLab.includes(myUsername)
                                                    ));

                                                if (isMe) return false;

                                                // 2. Filter out "Behalf Of" user
                                                if (selectedBehalfOf) {
                                                    if (optVal === selectedBehalfOf) return false;
                                                    if (optLab === selectedBehalfOf.toLowerCase()) return false;
                                                }

                                                return true;
                                            })}
                                            value={selectedWatchers}
                                            onChange={setSelectedWatchers}
                                            loading={isUsersLoading}
                                        />

                                        {isInternalUser && (
                                            <MultiSelect
                                                label="Internal CC"
                                                placeholder="Select internal users to CC"
                                                options={agentOptions}
                                                value={selectedInternalCc}
                                                onChange={setSelectedInternalCc}
                                                loading={isUsersLoading}
                                            />
                                        )}

                                        {/* Email List Field - Agent Only */}
                                        {isInternalUser && (
                                            <Space direction="vertical" size={6} fullWidth>
                                                <Flex direction="column" gap="xs">
                                                    <Label>Email List</Label>
                                                    <Text size="xs" color="neutral-500">
                                                        Add up to 10 internal emails. Only @globalfoundries.com or @gf.com or @mips.com domains allowed.
                                                    </Text>
                                                </Flex>
                                                <EmailChipInput
                                                    value={emailList}
                                                    onChange={handleEmailListChange}
                                                    placeholder="Type email and press Enter..."
                                                    maxEmails={10}
                                                    onError={setEmailListErrors}
                                                />
                                            </Space>
                                        )}
                                    </Space>
                                </Space>
                            </div>

                            {/* Right Column: Supporting Information */}
                            <div className="lg:col-span-7">
                                <Space direction="vertical" size="lg" fullWidth>
                                    <Title level={2}>Supporting Information</Title>

                                    <Space direction="vertical" size={6} fullWidth>
                                        <Label required>Issue Description</Label>
                                        <RichTextEditor
                                            value={issueDescription}
                                            onChange={setIssueDescription}
                                            placeholder="Briefly describe the problem"
                                            hideAttachments={true}
                                            disableMentions={true}
                                        />
                                    </Space>

                                    <Space direction="vertical" size={6} fullWidth>
                                        <Label>Attachments</Label>
                                        <Upload
                                            selectedFiles={selectedFiles}
                                            onFilesSelect={setSelectedFiles}
                                        />
                                    </Space>

                                </Space>
                            </div>
                        </Grid>
                    </Form>
                )}
            </div>

            {/* Mobile Fixed Bottom Action Bar */}
            {!isSessionLoading && !(isDataFetching && productParentOptions.length === 0) && !(isUsersLoading && watcherOptions.length === 0) && (
                <div
                    className="sm:hidden fixed bottom-0 left-0 right-0 z-40 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-100 p-4 shadow-[0_-4px_12px_rgba(0,0,0,0.05)]"
                    style={{
                        backgroundColor: "color-mix(in srgb, var(--neutral-50) 90%, transparent)",
                    }}
                >
                    <div className="flex items-center justify-between gap-3 w-full max-w-[480px] mx-auto">
                        {actionsContent}
                    </div>
                </div>
            )}

            {isLoading && (
                <div className="fixed inset-0 bg-white/80 dark:bg-neutral-950/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center gap-4">
                    <Spin size="lg" />
                    <div className="text-center space-y-1">
                        <Title level={3} className="font-bold text-lg">
                            Creating Ticket...
                        </Title>
                        <Text size="sm" color="neutral-500" className="block">
                            {progressMessage || "Please wait while we process your request."}
                        </Text>
                    </div>
                </div>
            )}

            <ConfirmModal
                isOpen={isExternalUploadConfirmOpen}
                onClose={handleCancelExternalUpload}
                onConfirm={handleConfirmExternalUpload}
                message={EXTERNAL_ATTACHMENT_CONFIRM.message}
                confirmText={EXTERNAL_ATTACHMENT_CONFIRM.confirmText}
                cancelText={EXTERNAL_ATTACHMENT_CONFIRM.cancelText}
                initialFocus="confirm"
                type="warning"
            />
        </div>
    );
}
