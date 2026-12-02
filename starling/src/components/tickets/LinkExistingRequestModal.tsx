"use client";

import React, { useState, useEffect } from "react";
import { Loader2, Link2, Layout } from "lucide-react";
import { Button, Modal, Label, Select, Option, useToast } from "@/components/ui";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { JiraIssuePicker, LinkableIssue } from "./JiraIssuePicker";
import { http } from "@/lib/http";
import { JIRA_PROJECT_KEY } from "@/config/constants";
import { useUserSession } from "@/hooks/useUserSession";
import { isReadOnlyAgentAccount } from "@/lib/accountRole";

interface LinkExistingRequestModalProps {
    isOpen: boolean;
    onClose: () => void;
    ticketKey: string;
    organization?: string;
    existingLinkedKeys?: string[];
    onSuccess?: () => void;
    onSwitchToCreate?: () => void;
}

export const LinkExistingRequestModal: React.FC<LinkExistingRequestModalProps> = ({
    isOpen,
    onClose,
    ticketKey,
    organization,
    existingLinkedKeys,
    onSuccess,
    onSwitchToCreate,
}) => {
    const { showToast } = useToast();
    const { fetchProjects } = useTicketOptions();
    const { user } = useUserSession();
    const isReadOnly = isReadOnlyAgentAccount(user?.accountType);

    const [projects, setProjects] = useState<Option[]>([]);
    const [selectedProject, setSelectedProject] = useState<string>("all");
    const [selectedIssues, setSelectedIssues] = useState<LinkableIssue[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [errorMessage, setErrorMessage] = useState("");
    const [fetchedLinkedKeys, setFetchedLinkedKeys] = useState<string[]>([]);

    useEffect(() => {
        if (isOpen && ticketKey && !existingLinkedKeys) {
            http.get(`/api/jira/tickets/${ticketKey}/linked-requests`)
                .then((res) => res.json())
                .then((data) => {
                    if (data.success && Array.isArray(data.linked_issues)) {
                        setFetchedLinkedKeys(data.linked_issues.map((i: any) => i.jiraId || i.id));
                    }
                })
                .catch(() => { });
        }
    }, [isOpen, ticketKey, existingLinkedKeys]);

    const allExcludedKeys = existingLinkedKeys || fetchedLinkedKeys;

    useEffect(() => {
        if (isOpen) {
            fetchProjects().then((opts) => {
                setProjects(opts);
            });
        }
    }, [isOpen, fetchProjects]);

    const projectFilterOptions: Option[] = [
        { value: "all", label: "All Projects" },
        ...projects.map((p) => ({
            ...p,
            render: () => (
                <div className="flex items-center gap-2">
                    <Layout className="w-4 h-4 text-blue-500" />
                    <span>{p.label}</span>
                </div>
            ),
        })),
    ];

    const handleClose = () => {
        if (isLoading) return;
        setSelectedIssues([]);
        setSelectedProject("all");
        setErrorMessage("");
        onClose();
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isReadOnly) {
            showToast("Read Only mode", "info");
            return;
        }
        if (selectedIssues.length === 0) return;

        setIsLoading(true);
        setErrorMessage("");

        try {
            const res = await http.post(`/api/jira/tickets/${ticketKey}/link-existing`, {
                issueKeys: selectedIssues.map((item) => item.key),
                linkType: "Relates",
                organization: organization,
            });

            const data = await res.json();

            if (data.success) {
                const count = data.total_linked ?? selectedIssues.length;
                showToast(`Successfully linked ${count} issue${count > 1 ? "s" : ""} to ${ticketKey}`, "success");
                setSelectedIssues([]);
                if (onSuccess) await onSuccess();
                onClose();
            } else {
                setErrorMessage(data.error || "Failed to link issues");
                showToast(data.error || "Failed to link issues", "error");
            }
        } catch (err: any) {
            console.error("Error linking existing issues:", err);
            setErrorMessage("A network error occurred while linking issues");
            showToast("A network error occurred while linking issues", "error");
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={handleClose}
            title="Link Issue"
            maxWidth="max-w-lg"
        >
            <form onSubmit={handleSubmit}>
                <div className="p-6 space-y-5 min-h-[350px]">
                    {errorMessage && (
                        <div className="p-3 bg-red-50 text-red-600 border border-red-200 rounded-lg text-xs font-medium">
                            {errorMessage}
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label required>Work items / Support Requests</Label>
                        <JiraIssuePicker
                            ticketKey={ticketKey}
                            project={selectedProject}
                            organization={organization}
                            selectedIssues={selectedIssues}
                            onChange={setSelectedIssues}
                            placeholder={`Search by ticket ID (e.g. ${JIRA_PROJECT_KEY}-105, NEWSCRUM-8) or URL...`}
                            disabled={isLoading}
                            excludeKeys={allExcludedKeys}
                            singleLineSelected={true}
                        />
                        <p className="text-[11px] text-neutral-400">
                            Search by ticket ID (e.g. {JIRA_PROJECT_KEY}-105), ticket number, summary, or paste URL. You can link both customer support tickets ({JIRA_PROJECT_KEY}) and engineering Jira issues.
                        </p>
                    </div>
                </div>

                <div className="px-6 py-4 border-t border-border flex justify-end gap-3 bg-muted/50">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={handleClose}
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
                            onClick={isReadOnly ? (e) => {
                                e.stopPropagation();
                                showToast("Read Only mode", "info");
                            } : undefined}
                            disabled={!isReadOnly && (isLoading || selectedIssues.length === 0)}
                            className={`px-6 py-2.5 flex items-center justify-center gap-2 text-white bg-brand-primary text-sm font-bold rounded-xl transition-all shadow-lg min-w-[100px] ${
                                isReadOnly
                                    ? "opacity-50 cursor-not-allowed hover:opacity-50 shadow-none active:scale-100"
                                    : "hover:opacity-90 shadow-brand-primary/20 disabled:opacity-50"
                            }`}
                            aria-disabled={isReadOnly || undefined}
                        >
                            {isLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                                <>
                                    <Link2 className="w-4 h-4" />
                                    <span>Link</span>
                                </>
                            )}
                        </Button>
                    </div>
                </div>
            </form>
        </Modal>
    );
};
