"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2, Save } from "lucide-react";
import { SectionHeader } from "../../layout/SectionHeader";
import { Alert, Button, Checkbox, Logo, Text, Title } from "../../ui";
import { useToast } from "../../ui/Toast/Toast";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useTicketService } from "@/hooks/useTicketService";
import { useUserSession } from "@/hooks/useUserSession";
import { http } from "@/lib/http";
import { trackDatadogAction, trackDatadogError } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import {
    getJiraLicenseTypeValue,
    getLicenseSpecs,
    getLicenseTypeOptionsForProduct,
    isSpecialMetaWareEvalProduct,
} from "@/utils/licenseUtils";
import { isRestrictedOsProduct } from "@/utils/evalFormUtils";
import type {
    AnswerValue,
    CustomerInfo,
    EvaluationDraft,
    Geolocation,
    IntakeVersion,
    QuestionnaireTemplate,
    RequestDetails,
    ValidationIssue,
    WizardStep,
    YesNo,
} from "@/types/evaluation";
import {
    buildIntake,
    emptyDraft,
    intakePath,
    resolvedOrganizations,
    validateCustomer,
    validateQuestionnaire,
    validateRequest,
} from "@/utils/evaluation/intake";
import { determineQuestionnaire } from "@/utils/evaluation/routing";
import {
    deleteDraft,
    deleteDraftDocument,
    draftDocumentUrl,
    EvaluationApiError,
    fetchQuestionnaire,
    fetchTicketIntake,
    loadDraft,
    lookupGeolocation,
    resubmitIntake,
    saveDraft,
    secondaryTemplateUrl,
    ticketDocumentUrl,
    uploadSecondaryDocument,
} from "@/utils/evaluation/api";
import { EvaluationAgreementModal } from "../EvaluationAgreementModal";
import { HostIdHelpModal } from "../HostIdHelpModal";
import { StepIndicator } from "./StepIndicator";
import { RequestDetailsStep } from "./steps/RequestDetailsStep";
import { CustomerStep } from "./steps/CustomerStep";
import { GeolocationBanner, OnlineQuestionnaire, SecondaryCustomerWorkflow } from "./steps/QuestionnaireStep";
import { IntakeSummary } from "./review/IntakeSummary";
import { FieldError } from "./fields";

const AUTOSAVE_DELAY_MS = 2000;
const DRAFT_DOCUMENT_ROOT = "eval-request-drafts/";
const RESUBMITTED_FOR_REVIEW = "resubmitted for review";

const STEPS = [
    { title: "Request details", description: "Product and license" },
    { title: "Customer & organizations", description: "Who is requesting and using" },
    { title: "Compliance questionnaire", description: "GTC questions" },
    { title: "Review & submit", description: "Check and submit" },
];

const STEP_BY_SECTION: Record<string, WizardStep> = { request: 0, customer: 1, questionnaire: 2, agreement: 3 };

const formatAgreementTimestamp = (date: Date) =>
    date.toLocaleString("en-US", {
        month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short",
    });

function draftFromIntake(version: IntakeVersion): EvaluationDraft {
    const { intake } = version;
    const base = emptyDraft();
    const { productLabel: _productLabel, ...request } = intake.license;
    return {
        ...base,
        request: { ...base.request, ...request },
        customer: { ...base.customer, ...intake.customer },
        usPersonAnswer: (intake.usPersonAnswer || "") as YesNo,
        answers: intake.answers || {},
        secondaryDocument: intake.secondaryDocument,
    };
}

export interface CreateEvaluationWizardProps {
    /** When set, the requestor is amending this ticket after GTC sent it back for rework. */
    amendTicketKey?: string;
}

export default function CreateEvaluationWizard({ amendTicketKey }: CreateEvaluationWizardProps) {
    const router = useRouter();
    const { showToast } = useToast();
    const { user, loading: isSessionLoading } = useUserSession();
    const { fetchOrganizationList, fetchAccountType, fetchEvalProductOptions, fetchJiraConfig, fetchEvalEligibility } = useTicketOptions();
    const { addComment, fetchTransitions, doTransition } = useTicketService();
    const draftKey = amendTicketKey || "new";

    const [ready, setReady] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [draft, setDraft] = useState<EvaluationDraft>(emptyDraft);
    const [productOptions, setProductOptions] = useState<{ value: string; label: string }[]>([]);
    const [jira, setJira] = useState({ serviceDeskId: "", requestTypeId: "", orgId: "", accountId: "" });
    const [agreementVersion, setAgreementVersion] = useState("May 29, 2026");
    const [geolocation, setGeolocation] = useState<Geolocation>({ status: "idle" });
    const [geoAttempts, setGeoAttempts] = useState(0);
    const [template, setTemplate] = useState<QuestionnaireTemplate | null>(null);
    const [templateError, setTemplateError] = useState<string | null>(null);
    const [attempted, setAttempted] = useState<boolean[]>([false, false, false, false]);
    const [serverIssues, setServerIssues] = useState<ValidationIssue[]>([]);
    const [saveState, setSaveState] = useState<{ status: "idle" | "saving" | "saved" | "error"; at?: string }>({ status: "idle" });
    const [uploading, setUploading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [agreementChecked, setAgreementChecked] = useState(false);
    const [agreementTimestamp, setAgreementTimestamp] = useState("");
    const [agreementOpen, setAgreementOpen] = useState(false);
    const [hostIdHelpOpen, setHostIdHelpOpen] = useState(false);
    const skipAutosave = useRef(true);

    // ── Initial load ────────────────────────────────────────────────────────
    useEffect(() => {
        if (isSessionLoading || !user?.username) return;
        let cancelled = false;
        (async () => {
            try {
                if (!amendTicketKey) {
                    const eligibility = await fetchEvalEligibility();
                    if (!eligibility?.canCreateEval) {
                        showToast("You are not authorized to create an Eval License Request", "error");
                        router.replace("/tickets");
                        return;
                    }
                }
                const config = await fetchJiraConfig();
                const requestTypeId = config?.eval_request_type_id || "";
                const [products, accountType, saved, agreement] = await Promise.all([
                    requestTypeId ? fetchEvalProductOptions(requestTypeId) : Promise.resolve([]),
                    fetchAccountType(user.username),
                    loadDraft(draftKey).catch(() => ({ draft: null, updatedAt: null })),
                    http.get("/api/jira/evaluation-agreement").then((r) => (r.ok ? r.json() : null)).catch(() => null),
                ]);
                const accountId = accountType?.accountId || "";
                const orgIds = await fetchOrganizationList(accountId || user.username).catch(() => []);

                let initial: EvaluationDraft | null = saved.draft;
                if (!initial && amendTicketKey) {
                    const versions = await fetchTicketIntake(amendTicketKey);
                    if (!versions?.length) throw new Error("This request has no questionnaire to amend.");
                    initial = draftFromIntake(versions[versions.length - 1]);
                }
                if (!initial) {
                    initial = emptyDraft();
                    const [firstName, ...rest] = (user.name || "").split(" ");
                    initial.customer.requestor = { ...initial.customer.requestor, firstName: firstName || "", lastName: rest.join(" "), email: user.email || "", jobTitle: user.title || "" };
                    try {
                        const pendingProduct = sessionStorage.getItem("pendingEvalProduct");
                        const pendingSummary = sessionStorage.getItem("pendingEvalSummary");
                        sessionStorage.removeItem("pendingEvalProduct");
                        sessionStorage.removeItem("pendingEvalSummary");
                        if (pendingSummary) initial.request.summary = pendingSummary.slice(0, 255);
                        const match = products.find((p) => p.label === pendingProduct);
                        if (match) initial.request.productId = match.value;
                    } catch {
                        // sessionStorage unavailable
                    }
                } else if (saved.draft) {
                    showToast("Your saved evaluation request was restored.", "info");
                }
                if (cancelled) return;
                setProductOptions(products || []);
                setJira({ serviceDeskId: config?.service_desk_id || "", requestTypeId, orgId: orgIds?.[0] ? String(orgIds[0]) : "", accountId });
                if (agreement?.version) setAgreementVersion(agreement.version);
                setDraft(initial);
                if (saved.updatedAt) setSaveState({ status: "saved", at: saved.updatedAt });
                setReady(true);
            } catch (err) {
                if (!cancelled) setLoadError(err instanceof Error ? err.message : "Failed to load the evaluation request.");
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isSessionLoading, user, amendTicketKey, draftKey, fetchEvalEligibility, fetchJiraConfig, fetchEvalProductOptions, fetchAccountType, fetchOrganizationList, router, showToast]);

    const runGeolocation = useCallback(async () => {
        setGeolocation({ status: "loading" });
        setGeoAttempts((n) => n + 1);
        setGeolocation(await lookupGeolocation());
    }, []);

    useEffect(() => {
        if (ready) runGeolocation();
    }, [ready, runGeolocation]);

    // ── Autosave ────────────────────────────────────────────────────────────
    const persist = useCallback(async (value: EvaluationDraft) => {
        setSaveState({ status: "saving" });
        try {
            setSaveState({ status: "saved", at: await saveDraft(draftKey, value) });
            return true;
        } catch {
            setSaveState({ status: "error" });
            return false;
        }
    }, [draftKey]);

    useEffect(() => {
        if (!ready || submitting) return;
        if (skipAutosave.current) {
            skipAutosave.current = false;
            return;
        }
        const timer = setTimeout(() => persist(draft), AUTOSAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [draft, ready, submitting, persist]);

    // ── Derived license details ─────────────────────────────────────────────
    const productLabel = useMemo(
        () => productOptions.find((p) => p.value === draft.request.productId)?.label || "",
        [productOptions, draft.request.productId],
    );
    const licenseSpecs = useMemo(() => getLicenseSpecs(productLabel), [productLabel]);
    const licenseTypeEditable = isSpecialMetaWareEvalProduct(productLabel);
    const licenseType = (licenseTypeEditable && draft.request.licenseType) || (productLabel ? getJiraLicenseTypeValue(productLabel) : "");
    const durationEditable = (process.env.NEXT_PUBLIC_BU_APPROVAL_USERS || "")
        .split(",").map((u) => u.trim().toLowerCase()).filter(Boolean)
        .includes((user?.username || "").toLowerCase());
    const durationDays = durationEditable ? draft.request.durationDays : String(parseInt(licenseSpecs.duration, 10) || 30);

    const setRequest = (next: RequestDetails) => setDraft((d) => {
        if (next.productId === d.request.productId) return { ...d, request: next };
        const label = productOptions.find((p) => p.value === next.productId)?.label || "";
        const os = isRestrictedOsProduct(label) && next.operatingSystem === "Windows" ? "" : next.operatingSystem;
        return {
            ...d,
            request: { ...next, licenseType: "", operatingSystem: os, durationDays: String(parseInt(getLicenseSpecs(label).duration, 10) || 30) },
        };
    });
    const setCustomer = (customer: CustomerInfo) => setDraft((d) => ({ ...d, customer }));

    // ── Routing & questionnaire ─────────────────────────────────────────────
    const path = intakePath(draft.customer);
    const route = determineQuestionnaire(draft.customer.requestingOrg.country, geolocation.countryCode, draft.usPersonAnswer);

    useEffect(() => {
        if (path !== "online" || !route.templateId) return;
        if (template?.id === route.templateId) return;
        let cancelled = false;
        setTemplate(null);
        setTemplateError(null);
        fetchQuestionnaire(route.templateId)
            .then((t) => !cancelled && setTemplate(t))
            .catch((err) => !cancelled && setTemplateError(err.message));
        return () => {
            cancelled = true;
        };
    }, [path, route.templateId, template?.id]);

    const activeTemplate = template && template.id === route.templateId ? template : null;

    // ── Validation ──────────────────────────────────────────────────────────
    const requestForValidation = { ...draft.request, durationDays };
    const stepIssues: ValidationIssue[][] = [
        validateRequest(requestForValidation, licenseType),
        validateCustomer(draft.customer),
        path ? validateQuestionnaire(draft, geolocation, activeTemplate) : [{ sectionId: "questionnaire", questionId: "path", message: "Complete the customer step to choose the questionnaire." }],
        agreementChecked ? [] : [{ sectionId: "agreement", questionId: "agreement", message: "Accept the Software Evaluation Agreement." }],
    ];
    const allIssues = stepIssues.flat();

    const errorFor = (step: WizardStep) => (field: string) => {
        const server = serverIssues.find((i) => i.questionId === field);
        if (server) return server.message;
        if (!attempted[step]) return undefined;
        return stepIssues[step].find((i) => i.questionId === field)?.message;
    };

    const markAttempted = (steps: number[]) => setAttempted((a) => a.map((v, i) => v || steps.includes(i)));

    const goTo = (step: number, sectionId?: string) => {
        markAttempted([draft.step]);
        setDraft((d) => ({ ...d, step: step as WizardStep, sectionId: sectionId ?? d.sectionId }));
        if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const jumpToIssue = (issue: ValidationIssue) => {
        const step = STEP_BY_SECTION[issue.sectionId] ?? 2;
        goTo(step, step === 2 && !STEP_BY_SECTION[issue.sectionId] ? issue.sectionId : undefined);
    };

    // ── Secondary-customer document ─────────────────────────────────────────
    const isDraftDocument = (key?: string) => !!key && key.startsWith(DRAFT_DOCUMENT_ROOT);

    const handleUpload = async (file: File) => {
        if (file.type && file.type !== "application/pdf") {
            showToast("Upload the completed questionnaire as a PDF file", "error");
            return;
        }
        setUploading(true);
        try {
            const uploaded = await uploadSecondaryDocument(draftKey, file);
            const previous = draft.secondaryDocument;
            setDraft((d) => ({ ...d, secondaryDocument: uploaded }));
            if (previous && isDraftDocument(previous.objectKey)) deleteDraftDocument(previous.objectKey).catch(() => undefined);
            showToast("Questionnaire uploaded", "success");
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to upload the questionnaire", "error");
        } finally {
            setUploading(false);
        }
    };

    const handleViewDocument = async () => {
        const key = draft.secondaryDocument?.objectKey;
        if (!key) return;
        try {
            window.open(isDraftDocument(key) ? await draftDocumentUrl(key) : ticketDocumentUrl(key), "_blank", "noopener");
        } catch (err) {
            showToast(err instanceof Error ? err.message : "Failed to open the document", "error");
        }
    };

    const handleRemoveDocument = () => {
        const key = draft.secondaryDocument?.objectKey;
        if (isDraftDocument(key)) deleteDraftDocument(key as string).catch(() => undefined);
        setDraft((d) => ({ ...d, secondaryDocument: null }));
    };

    const handleDownloadTemplate = async () => {
        try {
            window.open(await secondaryTemplateUrl(), "_blank", "noopener");
        } catch (err) {
            showToast(err instanceof Error ? err.message : "The questionnaire template is not available", "error");
        }
    };

    // ── Agreement ───────────────────────────────────────────────────────────
    const openAgreement = () => {
        if (!agreementTimestamp) setAgreementTimestamp(formatAgreementTimestamp(new Date()));
        setAgreementOpen(true);
    };

    // ── Save / discard ──────────────────────────────────────────────────────
    const handleSaveDraft = async () => {
        if (await persist(draft)) showToast("Draft saved. You can return to it later.", "success");
        else showToast("Failed to save the draft. Please try again.", "error");
    };

    const handleDiscard = async () => {
        if (!window.confirm("Discard this saved evaluation request? This cannot be undone.")) return;
        if (isDraftDocument(draft.secondaryDocument?.objectKey)) deleteDraftDocument(draft.secondaryDocument!.objectKey).catch(() => undefined);
        await deleteDraft(draftKey).catch(() => undefined);
        skipAutosave.current = true;
        setDraft(emptyDraft());
        setAttempted([false, false, false, false]);
        setSaveState({ status: "idle" });
        showToast("Draft discarded", "success");
    };

    // ── Submit ──────────────────────────────────────────────────────────────
    const handleSubmit = async () => {
        setServerIssues([]);
        if (allIssues.length) {
            markAttempted([0, 1, 2, 3]);
            showToast(`Please complete ${allIssues.length} item${allIssues.length === 1 ? "" : "s"} before submitting.`, "error");
            return;
        }
        const intake = buildIntake(draft, geolocation, activeTemplate, productLabel);
        const duration = Number(durationDays);
        setSubmitting(true);
        try {
            if (amendTicketKey) {
                await resubmitIntake(amendTicketKey, {
                    summary: draft.request.summary,
                    evalProductId: draft.request.productId,
                    licenseType,
                    evalDuration: duration,
                    intake,
                });
                const transitions = await fetchTransitions(amendTicketKey);
                const review = transitions.find((t) => (t.to?.name || "").trim().toLowerCase() === RESUBMITTED_FOR_REVIEW);
                if (!review || !(await doTransition(amendTicketKey, review.id))) {
                    showToast("Changes saved, but the status could not be updated", "error");
                } else {
                    showToast("Resubmitted for review", "success");
                }
                router.push(`/tickets/${amendTicketKey}`);
                return;
            }

            const response = await http.post("/api/jira/eval-request", {
                serviceDeskId: jira.serviceDeskId,
                requestTypeId: jira.requestTypeId,
                requestFieldValues: {
                    summary: draft.request.summary,
                    eval_product: { id: draft.request.productId },
                    eval_duration: duration,
                    ...(jira.orgId ? { organizations: [parseInt(jira.orgId, 10)] } : {}),
                },
                licenseType,
                ...(jira.accountId ? { raiseOnBehalfOf: jira.accountId } : {}),
                agreementVersion,
                intake,
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || result?.success === false) {
                throw new EvaluationApiError(result?.error || result?.detail || "We're experiencing technical difficulties. Please try again in a few minutes.", response.status, result?.issues || []);
            }
            const issueKey: string | undefined = result.data?.issueKey;
            if (issueKey) {
                let stamp = agreementTimestamp;
                if (result.ticketCreatedAt) {
                    const created = new Date(String(result.ticketCreatedAt).replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
                    if (!Number.isNaN(created.getTime())) stamp = formatAgreementTimestamp(created);
                }
                const email = user?.email || user?.username || "";
                await addComment(issueKey, `${email} accepted the Software Evaluation Agreement on ${stamp} (Agreement Version: ${agreementVersion})`, undefined, true).catch(() => undefined);
            }
            trackDatadogAction(RUM_ACTION_EVENTS.EVAL_TICKET_CREATED, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_product: draft.request.productId,
                ticket_summary: draft.request.summary,
                ticket_key: issueKey,
                questionnaire: intake.questionnaireId || intake.path,
            });
            showToast(
                <span>
                    Evaluation request created successfully: {issueKey && <a href={`/tickets/${issueKey}`} className="underline font-bold">{issueKey}</a>}
                </span>,
                "success",
            );
            router.push("/tickets");
        } catch (err) {
            const apiError = err instanceof EvaluationApiError ? err : null;
            if (apiError?.issues.length) {
                setServerIssues(apiError.issues);
                markAttempted([0, 1, 2, 3]);
            }
            showToast(err instanceof Error ? err.message : "Failed to submit the evaluation request", "error");
            trackDatadogError(err, { page: window.location.pathname, feature: "tickets", action: "eval_intake_failed" });
        } finally {
            setSubmitting(false);
        }
    };

    // ── Render ──────────────────────────────────────────────────────────────
    if (loadError) {
        return (
            <div className="min-h-[100dvh] bg-neutral-10 flex items-center justify-center p-6">
                <Alert variant="danger" title="Unable to open the evaluation request" description={loadError} />
            </div>
        );
    }
    if (!ready) {
        return (
            <div className="min-h-[100dvh] bg-neutral-10 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-neutral-500" aria-label="Loading" />
            </div>
        );
    }

    const step = draft.step;
    const orgs = resolvedOrganizations(draft.customer);
    const steps = STEPS.map((s, i) => ({ ...s, complete: stepIssues[i].length === 0 }));
    const displayedIssues = serverIssues.length ? serverIssues : allIssues;
    const saveLabel = saveState.status === "saving"
        ? "Saving…"
        : saveState.status === "saved" && saveState.at
            ? `Draft saved ${new Date(saveState.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : saveState.status === "error" ? "Draft not saved" : "";

    const actions = (
        <div className="flex flex-wrap items-center gap-3 justify-end w-full sm:w-auto">
            {saveLabel && <Text size="xs" color={saveState.status === "error" ? "danger" : "neutral-500"} aria-live="polite">{saveLabel}</Text>}
            {!amendTicketKey && <Button type="button" variant="ghost" size="sm" onClick={handleDiscard}>Discard draft</Button>}
            <Button type="button" variant="outline" size="sm" icon={Save} onClick={handleSaveDraft} disabled={saveState.status === "saving"}>Save draft</Button>
        </div>
    );

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">
                <SectionHeader
                    title={amendTicketKey ? `Amend Eval Request ${amendTicketKey}` : "Create Eval Request"}
                    showHamburgerNav
                    icon={<Link href="/dashboard"><Logo width="137" height="32" iconClassName="-ml-1" /></Link>}
                    className="!relative sm:!sticky"
                    actions={actions}
                />
                <div className="max-w-[1240px] mx-auto flex flex-col gap-6">
                    <Title level={3} className="font-normal text-text-body">
                        {amendTicketKey
                            ? "Update the information GTC asked you to correct, then resubmit the request for review."
                            : "Welcome! Request an evaluation license and provide the customer and trade-compliance information GTC needs for review."}
                    </Title>
                    <StepIndicator steps={steps} current={step} onSelect={(i) => goTo(i)} />

                    <div className="rounded-2xl border border-border bg-white dark:bg-neutral-50 p-5 md:p-8">
                        {step === 0 && (
                            <RequestDetailsStep
                                request={{ ...draft.request, durationDays }}
                                onChange={setRequest}
                                productOptions={productOptions}
                                licenseSpecs={licenseSpecs}
                                licenseType={licenseType}
                                licenseTypeEditable={licenseTypeEditable}
                                licenseTypeOptions={getLicenseTypeOptionsForProduct(productLabel).map((v) => ({ value: v, label: v }))}
                                durationEditable={durationEditable}
                                restrictedOs={isRestrictedOsProduct(productLabel)}
                                errorFor={errorFor(0)}
                                onHostIdHelp={() => setHostIdHelpOpen(true)}
                            />
                        )}
                        {step === 1 && <CustomerStep customer={draft.customer} onChange={setCustomer} errorFor={errorFor(1)} />}
                        {step === 2 && (
                            <div className="flex flex-col gap-6">
                                <GeolocationBanner geolocation={geolocation} onRetry={runGeolocation} attempts={geoAttempts} />
                                {!path && <Alert variant="warning">Tell us in the Customer step whether your organization will receive and use the items to see the applicable questionnaire.</Alert>}
                                {path === "secondary" && (
                                    <SecondaryCustomerWorkflow
                                        receivingOrgName={orgs.receiving?.legalName || ""}
                                        document={draft.secondaryDocument}
                                        uploading={uploading}
                                        onDownloadTemplate={handleDownloadTemplate}
                                        onUpload={handleUpload}
                                        onView={handleViewDocument}
                                        onRemove={handleRemoveDocument}
                                        error={errorFor(2)("secondaryDocument")}
                                    />
                                )}
                                {path === "online" && geolocation.status === "success" && (
                                    <OnlineQuestionnaire
                                        template={activeTemplate}
                                        templateError={templateError}
                                        route={route}
                                        usPersonAnswer={draft.usPersonAnswer}
                                        onUsPersonAnswer={(v) => setDraft((d) => ({ ...d, usPersonAnswer: v }))}
                                        answers={draft.answers}
                                        onAnswer={(id: string, value: AnswerValue) => setDraft((d) => ({ ...d, answers: { ...d.answers, [id]: value } }))}
                                        sectionId={draft.sectionId}
                                        onSectionChange={(sectionId) => setDraft((d) => ({ ...d, sectionId }))}
                                        errorFor={errorFor(2)}
                                    />
                                )}
                            </div>
                        )}
                        {step === 3 && (
                            <div className="flex flex-col gap-6">
                                {attempted[3] && displayedIssues.length > 0 && (
                                    <Alert variant="warning" title={`${displayedIssues.length} item${displayedIssues.length === 1 ? "" : "s"} need${displayedIssues.length === 1 ? "s" : ""} your attention`}>
                                        <ul className="list-disc pl-5 flex flex-col gap-1">
                                            {displayedIssues.slice(0, 25).map((issue, i) => (
                                                <li key={`${issue.questionId}-${i}`}>
                                                    <button type="button" className="underline text-left" onClick={() => jumpToIssue(issue)}>{issue.message}</button>
                                                </li>
                                            ))}
                                            {displayedIssues.length > 25 && <li>…and {displayedIssues.length - 25} more</li>}
                                        </ul>
                                    </Alert>
                                )}
                                <IntakeSummary intake={buildIntake(draft, geolocation, activeTemplate, productLabel)} template={path === "online" ? activeTemplate : null} />
                                <div className="flex flex-col gap-1 p-4 border border-border rounded-xl">
                                    <Checkbox
                                        id="eval-agreement-checkbox"
                                        checked={agreementChecked}
                                        onChange={(checked) => (checked && !agreementChecked ? openAgreement() : setAgreementChecked(checked))}
                                        label={
                                            <span className="text-sm font-medium">
                                                WE ACKNOWLEDGE AND AGREE to the terms of the{" "}
                                                <button type="button" onClick={(e) => { e.preventDefault(); openAgreement(); }} className="underline text-brand-primary font-bold">
                                                    Software Evaluation Agreement
                                                </button>.
                                            </span>
                                        }
                                    />
                                    <FieldError message={errorFor(3)("agreement")} />
                                </div>
                                <Text size="xs" color="neutral-500">
                                    Completing this form does not itself grant GTC approval. Denied-party screening is performed separately.
                                </Text>
                            </div>
                        )}
                    </div>

                    <div className="flex justify-between gap-3">
                        <Button type="button" variant="outline" icon={ArrowLeft} disabled={step === 0} onClick={() => goTo(step - 1)}>Back</Button>
                        {step < 3 ? (
                            <Button type="button" variant="primary" icon={ArrowRight} iconPosition="right" onClick={() => goTo(step + 1)}>Continue</Button>
                        ) : (
                            <Button type="button" variant="primary" onClick={handleSubmit} disabled={submitting} isLoading={submitting}>
                                {amendTicketKey ? "Resubmit for review" : "Submit request"}
                            </Button>
                        )}
                    </div>
                </div>
            </div>

            <HostIdHelpModal isOpen={hostIdHelpOpen} onClose={() => setHostIdHelpOpen(false)} />
            <EvaluationAgreementModal
                isOpen={agreementOpen}
                onClose={() => setAgreementOpen(false)}
                onAccept={() => {
                    setAgreementChecked(true);
                    if (!agreementTimestamp) setAgreementTimestamp(formatAgreementTimestamp(new Date()));
                    setAgreementOpen(false);
                }}
            />
        </div>
    );
}
