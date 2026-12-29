"use client";

import React from "react";
import { AlertTriangle, FileText } from "lucide-react";
import { Text } from "../../../ui";
import type {
    Answers,
    AnswerValue,
    EvaluationIntake,
    JiraQuestionnaire,
    Organization,
    Party,
    QuestionDefinition,
    QuestionnaireTemplate,
} from "@/types/evaluation";
import { formatAnswer, visibleStructure } from "@/utils/evaluation/questionnaireEngine";
import { displayNumber, formatJiraAnswer, jiraReviewGroups, type JiraReviewRow } from "@/utils/evaluation/jiraFormEngine";
import { countryName, isHighlightedCountry } from "@/utils/evaluation/countries";
import { resolvedOrganizations } from "@/utils/evaluation/intake";
import { RichText } from "../questionnaire/JiraFormRenderer";

function Row({ label, value, flagged }: { label: string; value: React.ReactNode; flagged?: boolean }) {
    return (
        <div className={`grid grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-1 md:gap-4 py-2 border-b border-border last:border-0 ${flagged ? "bg-amber-50 dark:bg-amber-900/20 -mx-2 px-2 rounded" : ""}`}>
            <Text size="sm" color="neutral-600" className="leading-snug">{label}</Text>
            <div className="text-sm text-neutral-900 dark:text-neutral-800 whitespace-pre-wrap break-words flex items-start gap-1.5">
                {flagged && <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" aria-label="Requires GTC attention" />}
                <span>{value || "—"}</span>
            </div>
        </div>
    );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="flex flex-col gap-1">
            <Text size="sm" weight="bold" className="uppercase tracking-wide mb-1">{title}</Text>
            {children}
        </section>
    );
}

function Country({ code }: { code?: string }) {
    if (!code) return null;
    return (
        <span className={isHighlightedCountry(code) ? "font-semibold text-amber-700 dark:text-amber-400" : undefined}>
            {countryName(code)}
        </span>
    );
}

function address(p: Partial<Organization & Party>) {
    return [p.street, p.city, p.state, p.postalCode].filter(Boolean).join(", ");
}

function OrgValue({ org }: { org: Partial<Organization & Party> | null | undefined }) {
    if (!org || !org.legalName) return <>—</>;
    return (
        <span className="flex flex-col">
            <span className="font-medium">{org.legalName}{org.legalNameLocal ? ` (${org.legalNameLocal})` : ""}</span>
            <span>{address(org)}{org.country ? ", " : ""}<Country code={org.country} /></span>
            {org.role && <span>Role: {org.role}</span>}
            {org.website && <span>{org.website}</span>}
            {org.registrationNumber && <span>Registration: {org.registrationNumber}</span>}
        </span>
    );
}

function AnswerView({ template, question, value }: { template: QuestionnaireTemplate; question: QuestionDefinition; value: AnswerValue }) {
    if (question.type === "party") return <OrgValue org={value as Party} />;
    if (question.type === "party_list" && Array.isArray(value)) {
        return (
            <span className="flex flex-col gap-2">
                {(value as Party[]).map((p, i) => <OrgValue key={i} org={p} />)}
            </span>
        );
    }
    return <>{formatAnswer(template, question, value)}</>;
}

export function isFlagged(sectionId: string, value: AnswerValue) {
    return value === "does_not_certify" || value === "does_not_agree" || (sectionId === "restricted_activities" && value === "yes");
}

function JiraContentRow({ row }: { row: Exclude<JiraReviewRow, { kind: "field" }> }) {
    if (row.kind === "entry") return <Text size="sm" weight="semibold" className="pt-3 leading-snug">{row.title}</Text>;
    if (row.kind === "heading") {
        return (
            <Text role="heading" aria-level={Math.min(row.level + 3, 6)} size="sm" weight="semibold" className="pt-4 leading-snug">
                <RichText spans={row.content} />
            </Text>
        );
    }
    return <Text as="p" size="sm" color="neutral-600" className="pt-2 leading-relaxed whitespace-pre-wrap break-words"><RichText spans={row.content} /></Text>;
}

function JiraAnswers({ schema, answers }: { schema: JiraQuestionnaire; answers: Answers }) {
    return (
        <>
            {jiraReviewGroups(schema, answers).map((group) => (
                <Group key={group.id} title={group.title}>
                    {group.rows.map((row, i) => row.kind === "field"
                        ? (
                            <Row
                                key={row.key}
                                label={[displayNumber(row.field), row.field.label].filter(Boolean).join(" ")}
                                value={formatJiraAnswer(row.field, row.value)}
                            />
                        )
                        : <JiraContentRow key={`c-${i}`} row={row} />)}
                </Group>
            ))}
        </>
    );
}

interface Props {
    intake: EvaluationIntake;
    template: QuestionnaireTemplate | null;
    /** Jira questionnaire being answered; history uses intake.questionnaireSnapshot instead. */
    jiraSchema?: JiraQuestionnaire | null;
    productLabel?: string;
    documentLink?: React.ReactNode;
}

export function IntakeSummary({ intake, template, jiraSchema, productLabel, documentLink }: Props) {
    const { customer, license, geolocation } = intake;
    const orgs = resolvedOrganizations(customer);
    const jira = intake.path === "online" ? intake.questionnaireSnapshot || jiraSchema || null : null;
    const structure = template && !jira ? visibleStructure(template, intake.answers || {}) : [];
    const questionnaireLabel = intake.path === "secondary"
        ? "Secondary customer – completed GF Combined EPCI and Attestation questionnaire (PDF)"
        : jira
            ? `${jira.name} (Jira questionnaire, version ${new Date(jira.updated).toLocaleString()})`
            : template ? `${template.title} (${template.shortTitle})` : "—";

    return (
        <div className="flex flex-col gap-8">
            <Group title="Request">
                <Row label="Product" value={productLabel || license.productLabel} />
                <Row label="Operating system" value={license.operatingSystem} />
                <Row label="Host ID" value={license.hostId} />
                <Row label="License start date" value={license.licenseStartDate} />
                {license.comments && <Row label="Comments" value={license.comments} />}
            </Group>
            <Group title="Customer">
                <Row label="Requestor" value={`${customer.requestor.firstName} ${customer.requestor.lastName}\n${customer.requestor.email}\n${customer.requestor.phone}${customer.requestor.jobTitle ? `\n${customer.requestor.jobTitle}` : ""}`} />
                <Row label="Receives and uses the items" value={customer.receivesAndUses === "yes" ? "Yes" : "No – secondary customer"} />
                <Row label="Requesting organization" value={<OrgValue org={orgs.requesting} />} />
                <Row label="Receiving organization" value={<OrgValue org={orgs.receiving} />} />
                <Row label="Ultimate end user" value={<OrgValue org={orgs.endUser} />} />
                <Row label="Trade Compliance contact" value={`${customer.tradeComplianceContact.name}, ${customer.tradeComplianceContact.title}\n${customer.tradeComplianceContact.email}\n${customer.tradeComplianceContact.phone}`} />
            </Group>
            <Group title="Trade compliance">
                <Row label="IP geolocation" value={geolocation.status === "success" ? <span>{geolocation.location ? `${geolocation.location} — ` : ""}<Country code={geolocation.countryCode} />{geolocation.source === "server" ? " · verified by Atlas Portal" : geolocation.source === "dev_override" ? " · development override" : ""}</span> : "Not confirmed"} />
                <Row label="Questionnaire" value={questionnaireLabel} />
                {intake.usPersonAnswer && <Row label="U.S. juridical person" value={intake.usPersonAnswer === "yes" ? "Yes" : "No"} />}
                {intake.path === "secondary" && (
                    <Row label="Completed questionnaire" value={intake.secondaryDocument ? (documentLink || <span className="flex items-center gap-1.5"><FileText className="w-4 h-4" />{intake.secondaryDocument.fileName}</span>) : "Not uploaded"} />
                )}
            </Group>
            {jira && <JiraAnswers schema={jira} answers={intake.answers || {}} />}
            {template && !jira && structure.map(({ section, questions }) => (
                <Group key={section.id} title={section.title}>
                    {questions.map((q) => (
                        <Row
                            key={q.id}
                            label={q.label}
                            flagged={isFlagged(section.id, intake.answers[q.id])}
                            value={<AnswerView template={template} question={q} value={intake.answers[q.id]} />}
                        />
                    ))}
                </Group>
            ))}
        </div>
    );
}
