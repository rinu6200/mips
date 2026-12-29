"use client";

import React, { useState, useEffect, useRef } from "react";
import { Layout, Loader2 } from "lucide-react";
import { Select, Option, Input, Textarea, Avatar, Button, Modal, Label, Priority, useToast } from "@/components/ui";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { IssueTypeIcon } from "./issueTypeUtils";
import { SUBMISSION_TIMEOUT_MESSAGE, newIdempotencyKey, sendIdempotent } from "@/lib/idempotentRequest";
import { useUserSession } from "@/hooks/useUserSession";
import { isReadOnlyAgentAccount } from "@/lib/accountRole";

interface CreateLinkedRequestModalProps {
    isOpen: boolean;
    onClose: () => void;
    ticketKey: string;
    onSuccess?: () => void;
}

const parseErrorMessage = (err: any): string => {
    if (!err) return "Failed to create linked request";
    if (typeof err === "string") {
        try {
            const parsed = JSON.parse(err);
            return parseErrorMessage(parsed);
        } catch {
            return err;
        }
    }
    if (err.errors && typeof err.errors === "object") {
        const errorValues = Object.values(err.errors);
        if (errorValues.length > 0 && typeof errorValues[0] === "string") {
            return errorValues.join(", ");
        }
    }
    if (Array.isArray(err.errorMessages) && err.errorMessages.length > 0) {
        return err.errorMessages.join(", ");
    }
    if (err.error) return parseErrorMessage(err.error);
    if (err.message) return parseErrorMessage(err.message);
    return "Failed to create linked request";
};

export const CreateLinkedRequestModal: React.FC<CreateLinkedRequestModalProps> = ({ isOpen, onClose, ticketKey, onSuccess }) => {
    const { fetchProjects, fetchIssueTypes, fetchPriorities, fetchOccurredAtOptions, fetchProjectProductHierarchy } = useTicketOptions();
    const { showToast } = useToast();
    const { user } = useUserSession();
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType);

    const [isLoading, setIsLoading] = useState(false);
    // Kept after a failed create so a retry cannot duplicate a request created behind a timeout.
    const idempotencyKeyRef = useRef<string | null>(null);
    const [isProjectsLoading, setIsProjectsLoading] = useState(false);
    const [isHierarchyLoading, setIsHierarchyLoading] = useState(false);
    const [isIssueTypesLoading, setIsIssueTypesLoading] = useState(false);
    const [isPrioritiesLoading, setIsPrioritiesLoading] = useState(false);
    const [isOccurredAtLoading, setIsOccurredAtLoading] = useState(false);

    const [projects, setProjects] = useState<Option[]>([]);
    const [issueTypes, setIssueTypes] = useState<Option[]>([]);
    const [priorities, setPriorities] = useState<Option[]>([]);
    const [occurredAtOptions, setOccurredAtOptions] = useState<Option[]>([]);

    const [project, setProject] = useState<string>("");
    const [issueType, setIssueType] = useState<string>("");
    const [priority, setPriority] = useState<string>("");
    const [occurredAt, setOccurredAt] = useState<string>("");
    const [summary, setSummary] = useState<string>("");
    const [description, setDescription] = useState<string>("");

    const [hasProductHierarchy, setHasProductHierarchy] = useState(false);
    const [productL1, setProductL1] = useState<string>("");
    const [productL2, setProductL2] = useState<string>("");
    const [l2Options, setL2Options] = useState<Option[]>([]);

    const hasPriority = priorities.length > 0;
    const hasOccurredAt = occurredAtOptions.length > 0;
    const isOptionsLoading = isProjectsLoading || isHierarchyLoading || isIssueTypesLoading || isPrioritiesLoading || isOccurredAtLoading;

    const resetForm = () => {
        setProjects([]);
        setProject("");
        setIssueType("");
        setIssueTypes([]);
        setPriorities([]);
        setPriority("");
        setOccurredAtOptions([]);
        setOccurredAt("");
        setSummary("");
        setDescription("");
        setProductL1("");
        setProductL2("");
        setL2Options([]);
        setHasProductHierarchy(false);
        setIsProjectsLoading(false);
        setIsHierarchyLoading(false);
        setIsIssueTypesLoading(false);
        setIsPrioritiesLoading(false);
        setIsOccurredAtLoading(false);
    };

    useEffect(() => {
        let isActive = true;
        if (isOpen) {
            setIsProjectsLoading(true);
            fetchProjects(true).then(opts => {
                if (!isActive) return;
                setProjects(opts);
                if (opts.length > 0 && opts[0].value) {
                    setIsIssueTypesLoading(true);
                    setIsHierarchyLoading(true);
                    setProject(opts[0].value);
                }
            }).catch(() => {
                if (!isActive) return;
                setProjects([]);
                setProject("");
            }).finally(() => {
                if (!isActive) return;
                setIsProjectsLoading(false);
            });
        } else {
            resetForm();
        }
        return () => {
            isActive = false;
        };
    }, [isOpen, fetchProjects]);

    useEffect(() => {
        let isActive = true;
        if (project) {
            // Reset dependent fields immediately so stale issueType/priority from previous project
            // never triggers mismatched fetches for (newProject, oldIssueType)
            setIssueTypes([]);
            setIssueType("");
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            setIsIssueTypesLoading(true);
            setIsPrioritiesLoading(false);
            setIsOccurredAtLoading(false);

            fetchIssueTypes(project).then(opts => {
                if (!isActive) return;
                // Double-layer filter: Backend already filters, but we filter here too 
                // in case of stale cache or name variations.
                const filtered = opts.filter(opt =>
                    !opt.label.toLowerCase().includes("subtask") &&
                    !opt.label.toLowerCase().includes("sub-task")
                );
                setIssueTypes(filtered);
                if (filtered.length > 0 && filtered[0].value) {
                    setIsPrioritiesLoading(true);
                    setIsOccurredAtLoading(true);
                    setIssueType(filtered[0].value);
                }
            }).catch(() => {
                if (!isActive) return;
                setIssueTypes([]);
                setIssueType("");
            }).finally(() => {
                if (!isActive) return;
                setIsIssueTypesLoading(false);
            });
        } else {
            setIssueTypes([]);
            setIssueType("");
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            setIsIssueTypesLoading(false);
            setIsPrioritiesLoading(false);
            setIsOccurredAtLoading(false);
        }
        return () => {
            isActive = false;
        };
    }, [project, fetchIssueTypes]);

    useEffect(() => {
        let isActive = true;
        if (project && issueType) {
            // Only fetch once issueTypes for the current project have loaded and include issueType
            if (!issueTypes.some(it => it.value === issueType)) {
                return;
            }
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            setIsPrioritiesLoading(true);
            setIsOccurredAtLoading(true);

            fetchPriorities(project, issueType).then(opts => {
                if (!isActive) return;
                setPriorities(opts);
                setPriority(opts.length > 0 ? opts[0].value : "");
            }).catch(() => {
                if (!isActive) return;
                setPriorities([]);
                setPriority("");
            }).finally(() => {
                if (!isActive) return;
                setIsPrioritiesLoading(false);
            });

            fetchOccurredAtOptions(project, issueType).then(opts => {
                if (!isActive) return;
                setOccurredAtOptions(opts);
                setOccurredAt(opts.length > 0 ? opts[0].value : "");
            }).catch(() => {
                if (!isActive) return;
                setOccurredAtOptions([]);
                setOccurredAt("");
            }).finally(() => {
                if (!isActive) return;
                setIsOccurredAtLoading(false);
            });
        } else {
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            setIsPrioritiesLoading(false);
            setIsOccurredAtLoading(false);
        }
        return () => {
            isActive = false;
        };
    }, [project, issueType, issueTypes, fetchPriorities, fetchOccurredAtOptions]);

    useEffect(() => {
        let isActive = true;
        if (project) {
            const selectedProj = projects.find(p => p.value === project) as (Option & { key?: string; name?: string; label?: string }) | undefined;
            const projectName = selectedProj?.name || selectedProj?.label;
            const projectKey = selectedProj?.key;
            setIsHierarchyLoading(true);
            fetchProjectProductHierarchy(project, projectName, projectKey).then(res => {
                if (!isActive) return;
                if (res.hasProductHierarchy) {
                    setHasProductHierarchy(true);
                    setProductL1(res.l1 || "");
                    const opts: Option[] = (res.l2Options || []).map((opt: any) => ({
                        value: typeof opt === "string" ? opt : (opt.value ?? opt.label ?? ""),
                        label: typeof opt === "string" ? opt : (opt.label ?? opt.value ?? "")
                    }));
                    setL2Options(opts);
                    setProductL2(opts.length > 0 ? opts[0].value : "None");
                } else {
                    setHasProductHierarchy(false);
                    setProductL1("");
                    setProductL2("");
                    setL2Options([]);
                }
            }).catch(() => {
                if (!isActive) return;
                setHasProductHierarchy(false);
                setProductL1("");
                setProductL2("");
                setL2Options([]);
            }).finally(() => {
                if (!isActive) return;
                setIsHierarchyLoading(false);
            });
        } else {
            setHasProductHierarchy(false);
            setProductL1("");
            setProductL2("");
            setL2Options([]);
            setIsHierarchyLoading(false);
        }
        return () => {
            isActive = false;
        };
    }, [project, projects, fetchProjectProductHierarchy]);

    const handleProjectChange = (newProject: string) => {
        if (newProject !== project) {
            setIssueTypes([]);
            setIssueType("");
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            if (newProject) {
                setIsIssueTypesLoading(true);
                setIsHierarchyLoading(true);
            }
        }
        setProject(newProject);
    };

    const handleIssueTypeChange = (newIssueType: string) => {
        if (newIssueType !== issueType) {
            setPriorities([]);
            setPriority("");
            setOccurredAtOptions([]);
            setOccurredAt("");
            if (newIssueType) {
                setIsPrioritiesLoading(true);
                setIsOccurredAtLoading(true);
            }
        }
        setIssueType(newIssueType);
    };

    const projectOptions: Option[] = projects.map(p => ({
        ...p,
        render: () => (
            <div className="flex items-center gap-2">
                <Layout className="w-4 h-4 text-blue-500" />
                <span>{p.label}</span>
            </div>
        )
    }));

    const issueTypeOptions: Option[] = issueTypes.map(it => ({
        ...it,
        render: () => (
            <div className="flex items-center gap-2">
                <IssueTypeIcon issueType={it.label} />
                <span>{it.label}</span>
            </div>
        )
    }));

    const priorityOptions: Option[] = priorities.map(p => ({
        ...p,
        render: () => <Priority level={p.label} showLabel />
    }));

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (isReadOnly) {
            showToast("Read Only mode", "info");
            return;
        }

        if (isOptionsLoading) {
            return;
        }

        const missingFields: string[] = [];
        if (!project) missingFields.push("Project");
        if (!issueType) missingFields.push("Issue Type");
        if (hasPriority && !priority) missingFields.push("Priority");
        if (hasOccurredAt && !occurredAt) missingFields.push("Occurred At");
        if (hasProductHierarchy) {
            if (!productL1) missingFields.push("Product L1");
            if (!productL2) missingFields.push("Product L2");
        }
        if (!summary.trim()) missingFields.push("Summary");

        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }

        setIsLoading(true);

        try {
            const selectedProj = projects.find(p => p.value === project) as (Option & { key?: string; name?: string; label?: string }) | undefined;
            const payload: any = {
                projectId: project,
                issueTypeId: issueType,
                summary: summary,
                description: description,
            };

            if (hasPriority && priority) {
                payload.priorityId = priority;
            }

            if (hasOccurredAt && occurredAt) {
                payload.occurredAt = occurredAt;
            }

            if (selectedProj?.name) {
                payload.projectName = selectedProj.name;
            } else if (selectedProj?.label) {
                payload.projectName = selectedProj.label;
            }

            if (selectedProj?.key) {
                payload.projectKey = selectedProj.key;
            }

            if (hasProductHierarchy) {
                payload.productL1 = productL1;
                payload.productL2 = productL2;
            }

            idempotencyKeyRef.current ??= newIdempotencyKey();
            const response = await sendIdempotent("post", `/api/jira/tickets/${ticketKey}/linked-requests`, payload, idempotencyKeyRef.current);

            const data = await response.json().catch(() => null);
            if (!data && response.status >= 500) {
                showToast(SUBMISSION_TIMEOUT_MESSAGE, "error");
            } else if (data?.success) {
                idempotencyKeyRef.current = null;
                showToast("Linked request created successfully", "success");
                resetForm();
                onClose();
                if (onSuccess) onSuccess();
            } else {
                const errorMsg = parseErrorMessage(data ?? {});
                showToast(errorMsg, "error");
            }
        } catch (err) {
            console.error("Error creating linked request:", err);
            showToast("Network error occurred", "error");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} title="Create Linked Request" maxWidth="max-w-lg">
            <form onSubmit={handleSubmit}>
                <div className="p-6 space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Select
                            label="Project"
                            placeholder="Select project"
                            value={project}
                            onValueChange={handleProjectChange}
                            options={projectOptions}
                            clearable={false}
                            required
                        />
                        <Select
                            label="Issue type"
                            placeholder="Select issue type"
                            searchable={false}
                            value={issueType}
                            onValueChange={handleIssueTypeChange}
                            options={issueTypeOptions}
                            clearable={false}
                            required
                        />
                    </div>

                    {(hasPriority || hasOccurredAt) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {hasPriority && (
                                <Select
                                    label="Priority"
                                    placeholder="Select priority"
                                    searchable={false}
                                    value={priority}
                                    onValueChange={setPriority}
                                    options={priorityOptions}
                                    clearable={false}
                                    required
                                />
                            )}
                            {hasOccurredAt && (
                                <Select
                                    label="Occurred At"
                                    placeholder="Select occurred at"
                                    searchable={false}
                                    value={occurredAt}
                                    onValueChange={setOccurredAt}
                                    options={occurredAtOptions}
                                    clearable={false}
                                    required
                                />
                            )}
                        </div>
                    )}

                    {hasProductHierarchy && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Input
                                label="Product L1"
                                value={productL1}
                                readOnly
                                disabled
                                required
                                className="!bg-muted/60 dark:!bg-muted/30 !text-muted-foreground border-border cursor-not-allowed font-medium"
                            />
                            <Select
                                label="Product L2"
                                placeholder="Select Product L2"
                                searchable={true}
                                value={productL2}
                                onValueChange={setProductL2}
                                options={l2Options}
                                clearable={false}
                                required
                            />
                        </div>
                    )}

                    <div className="space-y-1.5">
                        <div className="flex justify-between items-center">
                            <Label required>Summary</Label>
                            <span className={`text-xs transition-colors ${summary.length >= 255 ? "text-status-danger font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                {summary.length}/255
                            </span>
                        </div>
                        <Input
                            placeholder="Brief summary of the request"
                            value={summary}
                            maxLength={255}
                            onChange={(e) => {
                                if (e.target.value.length <= 255) {
                                    setSummary(e.target.value);
                                }
                            }}
                            className={summary.length >= 255 ? "!border-status-danger focus:!ring-status-danger/20 focus:!border-status-danger" : ""}
                            required
                        />
                    </div>

                    <Textarea
                        label="Description"
                        placeholder="Detailed description..."
                        rows={4}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                    />
                </div>

                <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-muted/50">
                    <Button
                        type="button"
                        variant='ghost'
                        onClick={onClose}
                        disabled={isLoading}
                        className="px-6 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-sm font-bold rounded-xl transition-all disabled:opacity-50"
                    >
                        Cancel
                    </Button>
                    <div
                        onClick={isReadOnly ? () => showToast("Read Only mode", "info") : undefined}
                        className={isReadOnly ? "cursor-not-allowed inline-block" : "inline-block"}
                    >
                        <Button
                            type={isReadOnly ? "button" : "submit"}
                            aria-label="Create"
                            onClick={isReadOnly ? (e) => {
                                e.stopPropagation();
                                showToast("Read Only mode", "info");
                            } : undefined}
                            disabled={!isReadOnly && (isLoading || isOptionsLoading)}
                            className={`px-6 py-2.5 flex items-center justify-center gap-2 text-white bg-brand-primary text-sm font-bold rounded-xl transition-all shadow-lg min-w-[100px] ${isReadOnly
                                ? "opacity-50 cursor-not-allowed hover:opacity-50 shadow-none active:scale-100"
                                : "hover:opacity-90 shadow-brand-primary/20 disabled:opacity-50"
                                }`}
                            aria-disabled={isReadOnly || undefined}
                        >
                            {isLoading || isOptionsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create"}
                        </Button>
                    </div>
                </div>
            </form>
        </Modal>
    );
};
