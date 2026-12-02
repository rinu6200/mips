"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardList, FileText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, Flex, Select, Text } from "../../ui";
import type { IntakeVersion, QuestionnaireTemplate } from "@/types/evaluation";
import { fetchQuestionnaire, fetchTicketIntake, ticketDocumentUrl } from "@/utils/evaluation/api";
import { IntakeSummary } from "./review/IntakeSummary";

interface Props {
    ticketKey: string;
    canAmend: boolean;
    onAvailability?: (available: boolean) => void;
}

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
                onAvailability?.(true);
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
    const templateId = current?.intake.path === "online" ? current.intake.questionnaireId : null;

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

    if (status === "missing" || status === "loading") return null;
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
