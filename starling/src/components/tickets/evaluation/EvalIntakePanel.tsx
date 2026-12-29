"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, FileText, Loader2, RefreshCw } from "lucide-react";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Flex, Select, Text } from "../../ui";
import type { IntakeVersion, QuestionnaireTemplate } from "@/types/evaluation";
import { fetchQuestionnaire, fetchTicketIntake, retryJiraForm, ticketDocumentUrl } from "@/utils/evaluation/api";
import { IntakeSummary } from "./review/IntakeSummary";

interface Props {
    ticketKey: string;
    canAmend: boolean;
    /** `jiraForms` is true when any stored version was answered on a Jira Forms questionnaire. */
    onAvailability?: (available: boolean, info?: { jiraForms: boolean }) => void;
}

const isJiraFormsVersion = (v: IntakeVersion) => v.intake.questionnaireSource === "jira_forms" || !!v.intake.questionnaireSnapshot;

/** Customer, end-user, questionnaire and supporting documents for an APINTAKE-49 request. */
export function EvalIntakePanel({ ticketKey, canAmend, onAvailability }: Props) {
    const [versions, setVersions] = useState<IntakeVersion[] | null>(null);
    const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
    const [selected, setSelected] = useState<string>("");
    const [template, setTemplate] = useState<QuestionnaireTemplate | null>(null);

    useEffect(() => {
        let cancelled = false;
        setStatus("loading");
        fetchTicketIntake(ticketKey)
            .then((result) => {
                if (cancelled) return;
                if (!result?.length) {
                    setStatus("missing");
                    onAvailability?.(false);
                    return;
                }
                setVersions(result);
                setSelected(String(result[result.length - 1].version));
                setStatus("ready");
                onAvailability?.(true, { jiraForms: result.some(isJiraFormsVersion) });
            })
            .catch(() => {
                if (!cancelled) {
                    setStatus("error");
                    onAvailability?.(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [ticketKey, onAvailability]);

    const current = versions?.find((v) => String(v.version) === selected) || null;
    const snapshot = current?.intake.questionnaireSnapshot;
    // History renders from the stored snapshot; only legacy JSON intakes fetch their template.
    const templateId = current?.intake.path === "online" && !snapshot ? current.intake.questionnaireId : null;
    const [retrying, setRetrying] = useState(false);
    const [retryError, setRetryError] = useState<string | null>(null);

    const handleRetry = async () => {
        if (!current) return;
        setRetrying(true);
        setRetryError(null);
        try {
            const state = await retryJiraForm(ticketKey);
            setVersions((all) => all?.map((v) => (v.version === current.version ? { ...v, jiraForm: state } : v)) || all);
        } catch (err) {
            setRetryError(err instanceof Error ? err.message : "The Jira form could not be saved.");
        } finally {
            setRetrying(false);
        }
    };

    useEffect(() => {
        if (!templateId) {
            setTemplate(null);
            return;
        }
        let cancelled = false;
        fetchQuestionnaire(templateId).then((t) => !cancelled && setTemplate(t)).catch(() => !cancelled && setTemplate(null));
        return () => {
            cancelled = true;
        };
    }, [templateId]);

    if (status === "missing") return null;
    if (status === "loading") {
        return (
            <Card aria-busy="true">
                <CardHeader withBorder>
                    <CardTitle className="flex items-center gap-2">
                        <ClipboardList className="w-4 h-4 text-brand-primary" aria-hidden />
                        <span>Customer &amp; Compliance Questionnaire</span>
                    </CardTitle>
                </CardHeader>
                <CardContent>
                    <div role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-neutral-500">
                        <Loader2 className="w-5 h-5 animate-spin text-brand-primary" aria-hidden />
                        Loading customer and questionnaire information…
                    </div>
                </CardContent>
            </Card>
        );
    }
    if (status === "error") {
        return (
            <Card>
                <CardContent><Text size="sm" className="text-red-600">Failed to load the customer and questionnaire information.</Text></CardContent>
            </Card>
        );
    }
    if (!current || !versions) return null;

    const label = (v: IntakeVersion) => (v.kind === "original" ? "Original submission" : `Resubmission ${v.version - 1}`);
    const doc = current.intake.secondaryDocument;
    const jiraForm = current.jiraForm;
    const isLatest = current.version === versions[versions.length - 1].version;

    return (
        <Card>
            <CardHeader withBorder>
                <Flex align="center" justify="between" gap="sm" wrap="wrap">
                    <CardTitle className="flex items-center gap-2">
                        <ClipboardList className="w-4 h-4 text-brand-primary" aria-hidden />
                        <span>Customer &amp; Compliance Questionnaire</span>
                    </CardTitle>
                    <Flex align="center" gap="sm">
                        {versions.length > 1 && (
                            <Select
                                aria-label="Submission version"
                                value={selected}
                                onValueChange={setSelected}
                                options={versions.map((v) => ({ value: String(v.version), label: `${label(v)} · ${new Date(v.submittedAt).toLocaleString()}` }))}
                                variant="compact"
                            />
                        )}
                        {canAmend && (
                            <Link
                                href={`/tickets/new?type=eval&amend=${encodeURIComponent(ticketKey)}`}
                                className="inline-flex items-center rounded-lg bg-brand-primary px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-primary/90"
                            >
                                Amend &amp; resubmit
                            </Link>
                        )}
                    </Flex>
                </Flex>
            </CardHeader>
            <CardContent>
                <Text size="xs" color="neutral-500" className="mb-6 block">
                    {label(current)} submitted {current.submittedAt ? new Date(current.submittedAt).toLocaleString() : ""} by {current.submittedBy}
                </Text>
                {jiraForm?.status === "failed" && (
                    <Alert variant="warning" title="Questionnaire not yet saved to the Jira form" className="mb-6">
                        <div className="flex flex-col gap-2">
                            <span>
                                The answers below are stored in Atlas Portal, but saving them to the Jira form failed
                                {jiraForm.failedStep ? ` (${jiraForm.failedStep})` : ""}: {jiraForm.error || "unknown error"}
                                {jiraForm.questions?.length ? ` Questions: ${jiraForm.questions.join(", ")}.` : ""}
                            </span>
                            {isLatest && (
                                <Button type="button" size="sm" variant="outline" icon={RefreshCw} className="self-start" onClick={handleRetry} disabled={retrying} isLoading={retrying}>
                                    Retry saving to Jira
                                </Button>
                            )}
                            {retryError && <span className="text-red-600">{retryError}</span>}
                        </div>
                    </Alert>
                )}
                {jiraForm?.status === "submitted" && (
                    <Text size="xs" color="neutral-500" className="-mt-4 mb-6 block">
                        Saved to the Jira form{jiraForm.formName ? ` "${jiraForm.formName}"` : ""}{jiraForm.submittedAt ? ` on ${new Date(jiraForm.submittedAt).toLocaleString()}` : ""}.
                    </Text>
                )}
                {!!jiraForm?.groupEntriesNotInForm?.length && (
                    <Alert variant="info" title="Some entries are not in the Jira form" className="mb-6">
                        {jiraForm.groupEntriesNotInForm.join(", ")} {jiraForm.groupEntriesNotInForm.length === 1 ? "is" : "are"} stored in Atlas Portal and listed in the Jira issue description.
                        The Jira form has no &quot;Additional …&quot; question to hold {jiraForm.groupEntriesNotInForm.length === 1 ? "it" : "them"} yet.
                    </Alert>
                )}
                <IntakeSummary
                    intake={current.intake}
                    template={template}
                    documentLink={doc ? (
                        <a href={ticketDocumentUrl(doc.objectKey)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 underline text-brand-primary">
                            <FileText className="w-4 h-4" aria-hidden />{doc.fileName}
                        </a>
                    ) : undefined}
                />
            </CardContent>
        </Card>
    );
}
