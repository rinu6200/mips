"use client";

import React from "react";
import { CheckCircle2, Circle, Download, FileText, Loader2, MapPin, RefreshCw, Trash2, Upload } from "lucide-react";
import { Alert, Button, Label, Progress, Skeleton, Text } from "../../../ui";
import { RadioGroup } from "../../../ui/Radio/Radio";
import type {
    AnswerValue,
    Answers,
    FormBlock,
    Geolocation,
    JiraQuestionnaire,
    QuestionnaireTemplate,
    SecondaryDocument,
    ValidationIssue,
    YesNo,
} from "@/types/evaluation";
import { sectionProgress, visibleStructure } from "@/utils/evaluation/questionnaireEngine";
import {
    jiraGroupProgress,
    overflowFieldIds,
    repeatableGroups,
    repeatEntries,
    visibleSections,
    type RepeatableGroup,
} from "@/utils/evaluation/jiraFormEngine";
import { RoutingDecision, US_PERSON_QUESTION } from "@/utils/evaluation/routing";
import { countryName } from "@/utils/evaluation/countries";
import { FieldError } from "../fields";
import { QuestionField } from "../questionnaire/QuestionField";
import { headingText, JiraBlocks, JiraFieldControl, JiraRepeatableGroup, splitGroupBlocks } from "../questionnaire/JiraFormRenderer";

export function GeolocationBanner({ geolocation, onRetry, attempts }: { geolocation: Geolocation; onRetry: () => void; attempts: number }) {
    if (geolocation.status === "loading" || geolocation.status === "idle") {
        return (
            <Alert variant="info">
                <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Confirming your location (IP geolocation)…</span>
            </Alert>
        );
    }
    if (geolocation.status === "failed") {
        return (
            <Alert variant="danger" title="IP geolocation failed">
                <div className="flex flex-col gap-2">
                    <span>
                        {geolocation.error || "We could not confirm your location, which is required to select the applicable questionnaire."} Your work is kept — you can save the draft and retry.
                        {attempts >= 3 && " If this keeps failing, contact Atlas Portal support."}
                    </span>
                    <Button type="button" size="sm" variant="outline" icon={RefreshCw} className="self-start" onClick={onRetry}>Retry lookup</Button>
                </div>
            </Alert>
        );
    }
    return (
        <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
            <MapPin className="w-4 h-4" aria-hidden />
            <span>
                IP geolocation: {geolocation.location || countryName(geolocation.countryCode)} ({geolocation.countryCode})
                {geolocation.source === "server" && " · verified by Atlas Portal"}
                {geolocation.source === "dev_override" && " · development override"}
            </span>
        </div>
    );
}

interface OnlineProps {
    template: QuestionnaireTemplate | null;
    templateError: string | null;
    route: RoutingDecision;
    usPersonAnswer: YesNo;
    onUsPersonAnswer: (value: YesNo) => void;
    answers: Answers;
    onAnswer: (id: string, value: AnswerValue) => void;
    sectionId: string;
    onSectionChange: (id: string) => void;
    errorFor: (questionId: string) => string | undefined;
}

export function OnlineQuestionnaire({
    template,
    templateError,
    route,
    usPersonAnswer,
    onUsPersonAnswer,
    answers,
    onAnswer,
    sectionId,
    onSectionChange,
    errorFor,
}: OnlineProps) {
    const structure = React.useMemo(() => (template ? visibleStructure(template, answers) : []), [template, answers]);
    const progress = React.useMemo(() => (template ? sectionProgress(template, answers) : []), [template, answers]);
    const current = structure.find((s) => s.section.id === sectionId) || structure[0];
    const currentIndex = current ? structure.indexOf(current) : -1;
    const answered = progress.reduce((sum, p) => sum + p.answered, 0);
    const total = progress.reduce((sum, p) => sum + p.total, 0);

    const usPersonBlock = route.requiresUsPersonAnswer && (
        <div className="rounded-xl border border-border p-4 flex flex-col gap-2 bg-white dark:bg-neutral-50">
            <Label required>{US_PERSON_QUESTION}</Label>
            <RadioGroup
                options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]}
                value={usPersonAnswer}
                onChange={(v) => onUsPersonAnswer(v as YesNo)}
                direction="horizontal"
            />
            <FieldError message={errorFor("usPersonAnswer")} />
        </div>
    );

    if (!route.templateId) {
        return <div className="flex flex-col gap-4">{usPersonBlock}</div>;
    }
    if (templateError) return <Alert variant="danger" title="Questionnaire unavailable" description={templateError} />;
    if (!template || !current) {
        return <div className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="w-4 h-4 animate-spin" /> Loading questionnaire…</div>;
    }

    return (
        <div className="flex flex-col gap-4">
            {usPersonBlock}
            <div className="flex flex-col gap-1">
                <Text size="lg" weight="semibold">{template.title}</Text>
                <Text size="xs" color="neutral-500">{template.shortTitle}</Text>
                {template.intro && <Text size="sm" color="neutral-600" className="leading-relaxed mt-1">{template.intro}</Text>}
            </div>
            <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-neutral-500">
                    <span>Overall progress</span>
                    <span>{answered}/{total} answered</span>
                </div>
                <Progress value={total ? Math.round((answered / total) * 100) : 0} size="sm" />
            </div>
            <div className="flex flex-col lg:flex-row gap-6">
                <nav aria-label="Questionnaire sections" className="lg:w-72 flex-shrink-0">
                    <ul className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0">
                        {progress.map((p) => {
                            const active = p.id === current.section.id;
                            return (
                                <li key={p.id} className="flex-shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => onSectionChange(p.id)}
                                        aria-current={active ? "step" : undefined}
                                        className={`w-full text-left rounded-lg px-3 py-2 flex items-start gap-2 transition-colors ${active ? "bg-brand-primary/10 text-brand-primary" : "hover:bg-neutral-100 dark:hover:bg-neutral-100"}`}
                                    >
                                        {p.complete
                                            ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-status-success flex-shrink-0" aria-label="Complete" />
                                            : <Circle className="w-4 h-4 mt-0.5 text-amber-500 flex-shrink-0" aria-label="Waiting for information" />}
                                        <span className="flex flex-col min-w-0">
                                            <span className="text-sm font-medium leading-snug">{p.title}</span>
                                            <span className="text-xs text-neutral-500">
                                                {p.complete ? "Complete" : `${p.total - p.answered} waiting for information`}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </nav>
                <section className="flex-1 min-w-0 flex flex-col gap-6" aria-labelledby="questionnaire-section-title">
                    <div>
                        <Text as="div" size="base" weight="semibold" id="questionnaire-section-title">{current.section.title}</Text>
                        {current.section.description && <Text size="sm" color="neutral-500">{current.section.description}</Text>}
                    </div>
                    {current.questions.map((q, i) => (
                        <QuestionField
                            key={q.id}
                            template={template}
                            question={q}
                            number={`${i + 1}.`}
                            value={answers[q.id]}
                            onChange={(v) => onAnswer(q.id, v)}
                            error={errorFor(q.id)}
                        />
                    ))}
                    <div className="flex justify-between gap-2 pt-2 border-t border-border">
                        <Button type="button" variant="ghost" size="sm" disabled={currentIndex <= 0} onClick={() => onSectionChange(structure[currentIndex - 1].section.id)}>
                            Previous section
                        </Button>
                        <Button type="button" variant="outline" size="sm" disabled={currentIndex >= structure.length - 1} onClick={() => onSectionChange(structure[currentIndex + 1].section.id)}>
                            Next section
                        </Button>
                    </div>
                </section>
            </div>
        </div>
    );
}

interface JiraOnlineProps {
    schema: JiraQuestionnaire | null;
    loading: boolean;
    error: string | null;
    onRetry?: () => void;
    route: RoutingDecision | null;
    usPersonAnswer: YesNo;
    onUsPersonAnswer: (value: YesNo) => void;
    answers: Answers;
    onAnswer: (key: string, value: AnswerValue) => void;
    groupId: string;
    onGroupChange: (id: string) => void;
    errorFor: (questionId: string) => string | undefined;
}

function QuestionnaireSkeleton() {
    return (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading questionnaire">
            <Skeleton height={24} width="45%" />
            <Skeleton height={8} />
            <div className="flex flex-col lg:flex-row gap-6">
                <div className="lg:w-72 flex flex-col gap-2"><Skeleton height={44} count={3} /></div>
                <div className="flex-1 flex flex-col gap-4"><Skeleton height={20} width="60%" /><Skeleton height={72} count={3} /></div>
            </div>
        </div>
    );
}

/** Step 3 for questionnaires sourced from Jira Forms (EVAL_JIRA_QUESTIONNAIRE). */
export function JiraOnlineQuestionnaire({
    schema,
    loading,
    error,
    onRetry,
    route,
    usPersonAnswer,
    onUsPersonAnswer,
    answers,
    onAnswer,
    groupId,
    onGroupChange,
    errorFor,
}: JiraOnlineProps) {
    const visible = React.useMemo(() => (schema ? visibleSections(schema, answers) : []), [schema, answers]);
    const progress = React.useMemo(() => (schema ? jiraGroupProgress(schema, answers) : []), [schema, answers]);
    const repeatable = React.useMemo(() => (schema ? repeatableGroups(schema) : []), [schema]);
    const current = progress.find((p) => p.id === groupId) || progress[0];
    const currentIndex = current ? progress.indexOf(current) : -1;
    const answered = progress.reduce((sum, p) => sum + p.answered, 0);
    const total = progress.reduce((sum, p) => sum + p.total, 0);

    const usPersonBlock = route?.requiresUsPersonAnswer && (
        <div className="rounded-xl border border-border p-4 flex flex-col gap-2 bg-white dark:bg-neutral-50">
            <Label required>{US_PERSON_QUESTION}</Label>
            <RadioGroup
                options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]}
                value={usPersonAnswer}
                onChange={(v) => onUsPersonAnswer(v as YesNo)}
                direction="horizontal"
            />
            <FieldError message={errorFor("usPersonAnswer")} />
        </div>
    );

    if (error) {
        return (
            <div className="flex flex-col gap-4">
                {usPersonBlock}
                <Alert variant="danger" title="Questionnaire unavailable">
                    <div className="flex flex-col gap-2">
                        <span>{error}</span>
                        {onRetry && <Button type="button" size="sm" variant="outline" icon={RefreshCw} className="self-start" onClick={onRetry} disabled={loading}>Retry</Button>}
                    </div>
                </Alert>
            </div>
        );
    }
    if (loading && !schema) return <div className="flex flex-col gap-4">{usPersonBlock}<QuestionnaireSkeleton /></div>;
    if (!route?.templateId) return <div className="flex flex-col gap-4">{usPersonBlock}</div>;
    if (!schema || schema.templateId !== route.templateId) return <div className="flex flex-col gap-4">{usPersonBlock}<QuestionnaireSkeleton /></div>;

    const group = schema.groups.find((g) => g.id === current?.id);
    const sections = visible.filter((s) => group?.sectionIds.includes(s.id));
    const showTitle = !!group && headingText(sections[0]?.elements || []) !== group.title;
    const hidden = overflowFieldIds(schema);
    const renderField = (fieldId: string) => {
        const field = schema.fields[fieldId];
        if (!field || hidden.has(fieldId)) return null;
        return <JiraFieldControl field={field} value={answers[field.key]} onChange={(v) => onAnswer(field.key, v)} error={errorFor(field.key)} />;
    };
    const renderSection = (blocks: FormBlock[], sectionGroups: RepeatableGroup[]): React.ReactNode => {
        for (const rg of sectionGroups) {
            const split = splitGroupBlocks(blocks, rg);
            if (!split) continue;
            const rest = sectionGroups.filter((g) => g !== rg);
            return (
                <>
                    {renderSection(split.before, rest)}
                    <JiraRepeatableGroup
                        group={rg}
                        blocks={split.group}
                        entries={repeatEntries(rg, answers)}
                        onEntriesChange={(entries) => onAnswer(rg.answerKey, entries)}
                        renderField={renderField}
                        errorFor={errorFor}
                    />
                    {renderSection(split.after, rest)}
                </>
            );
        }
        return <JiraBlocks blocks={blocks} renderField={renderField} />;
    };

    return (
        <div className="flex flex-col gap-4">
            {usPersonBlock}
            <div className="flex flex-col gap-1">
                <Text size="lg" weight="semibold">{schema.name}</Text>
                <Text size="xs" color="neutral-500">Jira questionnaire · version {new Date(schema.updated).toLocaleString()}</Text>
            </div>
            {schema.errors.length > 0 && (
                <Alert variant="danger" title="Questionnaire configuration problem">
                    This questionnaire is not configured correctly in Jira and can&apos;t be submitted yet. Contact Atlas Portal support.
                </Alert>
            )}
            {schema.intro.length > 0 && <div className="flex flex-col gap-3"><JiraBlocks blocks={schema.intro} renderField={renderField} /></div>}
            <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs text-neutral-500">
                    <span>Overall progress</span>
                    <span>{answered}/{total} answered</span>
                </div>
                <Progress value={total ? Math.round((answered / total) * 100) : 0} size="sm" />
            </div>
            <div className="flex flex-col lg:flex-row gap-6">
                <nav aria-label="Questionnaire sections" className="lg:w-72 flex-shrink-0">
                    <ul className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0">
                        {progress.map((p) => {
                            const active = p.id === current?.id;
                            const waiting = p.total - p.answered;
                            return (
                                <li key={p.id} className="flex-shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => onGroupChange(p.id)}
                                        aria-current={active ? "step" : undefined}
                                        className={`w-full text-left rounded-lg px-3 py-2 flex items-start gap-2 transition-colors ${active ? "bg-[#ff6012]/10 text-[#ff6012]" : "hover:bg-[#f7f8fa] dark:hover:bg-neutral-100"}`}
                                    >
                                        {p.complete
                                            ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-status-success flex-shrink-0" aria-label="Complete" />
                                            : <Circle className="w-4 h-4 mt-0.5 text-amber-500 flex-shrink-0" aria-label="Waiting for information" />}
                                        <span className="flex flex-col min-w-0">
                                            <span className="text-sm font-medium leading-snug">{p.title}</span>
                                            <span className="text-xs text-neutral-500">
                                                {p.complete ? "Complete" : waiting > 0 ? `${waiting} waiting for information` : "Check answers"}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </nav>
                <section className="flex-1 min-w-0 flex flex-col gap-6" aria-labelledby="jira-questionnaire-section-title">
                    <Text as="div" size="base" weight="semibold" id="jira-questionnaire-section-title" className={showTitle ? undefined : "sr-only"}>
                        {group?.title}
                    </Text>
                    {sections.map((section) => (
                        <div
                            key={section.id}
                            data-jira-section={section.id}
                            className={`flex flex-col gap-6 ${section.conditional ? "border-l-2 border-[#ff6012]/40 pl-4" : ""}`}
                        >
                            {renderSection(section.elements, repeatable.filter((g) => g.sectionId === section.id))}
                        </div>
                    ))}
                    <div className="flex justify-between gap-2 pt-2 border-t border-border">
                        <Button type="button" variant="ghost" size="sm" disabled={currentIndex <= 0} onClick={() => onGroupChange(progress[currentIndex - 1].id)}>
                            Previous section
                        </Button>
                        <Button type="button" variant="outline" size="sm" disabled={currentIndex >= progress.length - 1} onClick={() => onGroupChange(progress[currentIndex + 1].id)}>
                            Next section
                        </Button>
                    </div>
                </section>
            </div>
        </div>
    );
}

interface SecondaryProps {
    receivingOrgName: string;
    document: SecondaryDocument | null;
    uploading: boolean;
    onDownloadTemplate: () => void;
    onUpload: (file: File) => void;
    onView: () => void;
    onRemove: () => void;
    error?: string;
}

export function SecondaryCustomerWorkflow({ receivingOrgName, document, uploading, onDownloadTemplate, onUpload, onView, onRemove, error }: SecondaryProps) {
    const inputRef = React.useRef<HTMLInputElement>(null);
    const steps = [
        {
            title: "1. Download the questionnaire",
            body: "Download the GF Combined EPCI and Attestation questionnaire and send it to the receiving organization.",
            action: <Button type="button" variant="outline" size="sm" icon={Download} onClick={onDownloadTemplate}>Download questionnaire</Button>,
        },
        {
            title: "2. Receiving organization completes it",
            body: `${receivingOrgName || "The receiving organization"} must complete, sign and stamp the questionnaire itself, following the instructions in the document. You must not answer or certify on its behalf.`,
        },
        {
            title: "3. Upload the completed PDF",
            body: "Upload the returned, signed questionnaire as a PDF (max 20 MB).",
            action: (
                <>
                    <input
                        ref={inputRef}
                        type="file"
                        accept="application/pdf,.pdf"
                        className="hidden"
                        aria-label="Completed questionnaire PDF"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) onUpload(file);
                            e.target.value = "";
                        }}
                    />
                    <Button type="button" variant="primary" size="sm" icon={uploading ? Loader2 : Upload} disabled={uploading} onClick={() => inputRef.current?.click()}>
                        {document ? "Replace PDF" : "Upload PDF"}
                    </Button>
                </>
            ),
        },
    ];
    return (
        <div className="flex flex-col gap-4">
            <Alert variant="info" title="Secondary-customer questionnaire">
                Your organization will not receive and use the items itself, so the receiving organization completes its own GTC questionnaire.
            </Alert>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {steps.map((s) => (
                    <div key={s.title} className="rounded-xl border border-border p-4 flex flex-col gap-3 bg-white dark:bg-neutral-50">
                        <Text size="sm" weight="semibold">{s.title}</Text>
                        <Text size="sm" color="neutral-600" className="flex-1 leading-relaxed">{s.body}</Text>
                        {s.action}
                    </div>
                ))}
            </div>
            {document && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
                    <span className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-brand-primary flex-shrink-0" aria-hidden />
                        <span className="text-sm truncate">{document.fileName}</span>
                        <span className="text-xs text-neutral-500">{Math.max(1, Math.round(document.size / 1024))} KB</span>
                    </span>
                    <span className="flex gap-2">
                        <Button type="button" variant="ghost" size="xs" onClick={onView}>View</Button>
                        <Button type="button" variant="ghost" size="xs" icon={Trash2} onClick={onRemove}>Remove</Button>
                    </span>
                </div>
            )}
            <FieldError message={error} />
        </div>
    );
}
