"use client";

import React, { useRef, useState } from "react";
import { TicketData } from "./types";
import { Card, CardHeader, CardTitle, CardContent, Text, Space, Badge, Flex, Modal, Button, Input, Label, Select, Checkbox, Tooltip } from "../ui";
import { getJiraLicenseTypeValue, getLicenseSpecs, getLicenseTypeOptionsForProduct, isSpecialMetaWareEvalProduct } from "@/utils/licenseUtils";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";
import { useToast } from "../ui/Toast/Toast";
import { EvaluationAgreementModal } from "./EvaluationAgreementModal";
import { Check, X, HelpCircle, ClipboardCheck } from "lucide-react";
import { http } from "@/lib/http";
import { useTicketService } from "@/hooks/useTicketService";
import { isGtcUser } from "@/utils/gtcAuth";
import { PhoneNumberInput } from "./PhoneNumberInput";
import { RichTextEditor, type Attachment } from "../ui/RichTextEditor/RichTextEditor";
import { CommentInput } from "./CommentInput";
import { EvalIntakePanel } from "./evaluation/EvalIntakePanel";
import { htmlToPlainText, sanitizeRichHtml } from "@/utils/htmlSanitizer";
import {
    COMPANY_ADDRESS_LABELS,
    getCharacterLimitForQuestion,
    getQuestionValidation,
    isEvalAnswerEmpty,
    isLegacyCompanyAddressQuestion,
    isRestrictedOsProduct,
    mandatoryFieldLabel,
    normalizeQuestionLabel,
    toFormAnswer,
} from "@/utils/evalFormUtils";

const SENT_BACK_FOR_REWORK = "sent back to requestor for rework";
const RESUBMITTED_FOR_REVIEW = "resubmitted for review";

interface EvalSubmission {
    version: number;
    kind: "original" | "resubmitted";
    label: string;
    submittedAt?: string;
    summary?: string;
    evalLicenseProduct?: string;
    licenseType?: string | null;
    duration?: string | number | null;
    formData?: Record<string, string>;
}

interface EvalRequestDetailsProps {
    ticket: TicketData;
    onUpdated?: () => void;
}

function submissionKey(item: EvalSubmission) {
    return item.kind === "original" ? "original" : String(item.version);
}

function questionLabel(q: any) {
    if (q?.label && q?.description && q.label !== q.description) {
        return `[${q.label}] ${q.description}`;
    }
    return q?.description || q?.label || "";
}

function plainAnswer(value: string) {
    return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function storedAnswer(q: any, formData: Record<string, string>) {
    const normalized = normalizeQuestionLabel(q);
    const exact = [questionLabel(q), q?.label, q?.description, normalized];
    for (const key of exact) {
        if (key && formData[key]) return plainAnswer(String(formData[key]));
    }
    const match = Object.keys(formData).find((key) =>
        key.replace(/^\[[^\]]+\]\s*/, "").trim() === normalized
    );
    return match ? plainAnswer(String(formData[match])) : "";
}

function questionError(q: any, value: string) {
    if (isLegacyCompanyAddressQuestion(q)) return "";
    const label = normalizeQuestionLabel(q) || "This field";
    const required = !!(q?.validation?.rq || q?.required || q?.label === "Operating System");
    const empty = isEvalAnswerEmpty(value);
    const validation = getQuestionValidation(q, value, true);
    if (required && empty) {
        if (value.length > 0 && validation.hasError) return validation.message || `${label} is required.`;
        return `${label} is required.`;
    }
    if (empty) return "";
    return validation.hasError ? (validation.message || "") : "";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

// ─── Sub-components ───────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Space direction="vertical" size="md" fullWidth className="mb-8">
            <Text size="sm" weight="bold" className="uppercase tracking-wide">
                {title}
            </Text>
            <Space direction="vertical" size="sm" fullWidth className="pl-1">
                {children}
            </Space>
        </Space>
    );
}

function Field({ label, value }: { label: string; value?: string | null }) {
    const isHtml = value && /<[a-z][\s\S]*>/i.test(value);

    // Unused helper preserved for reference:
    // const cleanValue = (val: string) => {
    //     if (!val) return val;
    //     // If it's just <p>text</p>, extract the text
    //     const match = val.match(/^<p>(.*)<\/p>$/i);
    //     if (match) return match[1];
    //     return val;
    // };

    return (
        <Space direction="vertical" size={4} fullWidth className="py-1 min-w-0">
            <Text size="xs" weight="medium" color="neutral-400" className="uppercase">{label}</Text>
            {isHtml ? (
                <div
                    className="text-sm text-neutral-900 leading-relaxed break-all"
                    dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(value) }}
                />
            ) : (
                <Text size="sm" color="neutral-900" className="whitespace-pre-wrap break-all leading-relaxed">
                    {value && value.trim() ? value : <span className="text-neutral-300 italic">—</span>}
                </Text>
            )}
        </Space>
    );
}

function DurationField({
    days,
    editable,
    isSaving,
    onSave,
}: {
    days: number;
    editable: boolean;
    isSaving: boolean;
    onSave: (value: number) => Promise<boolean>;
}) {
    const [value, setValue] = useState(String(days));
    const [savedValue, setSavedValue] = useState(String(days));
    const isEditing = value !== savedValue;

    if (!editable) {
        return <Field label="License Duration" value={`${days} days`} />;
    }

    return (
        <Space direction="vertical" size={4} fullWidth className="py-1">
            <Text size="xs" weight="medium" color="neutral-400" className="uppercase">License Duration</Text>
            <Flex gap="xs" align="center">
                <input
                    type="number"
                    min={1}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="w-16 h-7 px-1.5 text-xs border border-border rounded-md bg-card"
                />
                <Button
                    type="button"
                    size="xs"
                    variant="primary"
                    isLoading={isSaving}
                    disabled={!isEditing || isSaving}
                    onClick={async () => {
                        const saved = await onSave(Number(value));
                        if (saved) setSavedValue(value);
                    }}
                >
                    Save
                </Button>
            </Flex>
        </Space>
    );
}

function AckField({
    num,
    label,
    value,
}: {
    num: string;
    label: string;
    value: string;
}) {
    const isYes = value.trim().toLowerCase() === "yes";
    const isNo = value.trim().toLowerCase() === "no";
    const answered = isYes || isNo;

    return (
        <Flex align="start" gap="lg" className="py-1">
            <div className="mt-0.5 flex-shrink-0">
                <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 ${answered
                    ? isYes
                        ? "bg-green-100 text-green-600 dark:bg-green-900/40 dark:text-green-400"
                        : "bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400"
                    : "bg-neutral-100 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-500"
                    }`}>
                    {answered
                        ? isYes
                            ? <span title="Yes"><Check className="w-3.5 h-3.5" strokeWidth={2.5} /><span className="sr-only">Yes</span></span>
                            : <span title="No"><X className="w-3.5 h-3.5" strokeWidth={2.5} /><span className="sr-only">No</span></span>
                        : <span title="Not Answered"><HelpCircle className="w-3.5 h-3.5" /><span className="sr-only">Not Answered</span></span>
                    }
                </div>
            </div>
            <div className="flex-1 min-w-0">
                <Text size="xs" weight="semibold" color="neutral-500" className="mr-1">{num}</Text>
                <Text size="sm" color="neutral-600" className="leading-snug">{label}</Text>
            </div>
        </Flex>
    );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function EvalRequestDetails({ ticket, onUpdated }: EvalRequestDetailsProps) {
    const { fetchEvalFormDesign, fetchEvalProductOptions } = useTicketOptions();
    const { addComment, fetchTransitions, doTransition } = useTicketService();
    const { user } = useUserSession();
    const isGtc = isGtcUser(user?.email);
    const { showToast } = useToast();
    const [formDesign, setFormDesign] = React.useState<any>(null);
    const [isAgreementModalOpen, setIsAgreementModalOpen] = useState(false);
    const [agreementModalVersion, setAgreementModalVersion] = useState<string | undefined>(undefined);
    const [isSavingDuration, setIsSavingDuration] = useState(false);
    const [reworkTransitionId, setReworkTransitionId] = useState<string | null>(null);
    const [isAmendmentOpen, setIsAmendmentOpen] = useState(false);
    const [isReworkEditing, setIsReworkEditing] = useState(false);
    const [editAnswers, setEditAnswers] = useState<Record<string, string>>({});
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [isResubmitting, setIsResubmitting] = useState(false);
    const [productOptions, setProductOptions] = useState<{ value: string; label: string }[]>([]);
    const [editSummary, setEditSummary] = useState("");
    const [editProductId, setEditProductId] = useState("");
    const [editLicenseType, setEditLicenseType] = useState("");
    const [editDuration, setEditDuration] = useState("");
    const [agreementChecked, setAgreementChecked] = useState(false);
    const [submissions, setSubmissions] = useState<EvalSubmission[]>([]);
    const [submissionsStatus, setSubmissionsStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
    const [selectedSubmission, setSelectedSubmission] = useState("current");
    const [submissionReload, setSubmissionReload] = useState(0);
    // APINTAKE-49 requests carry their customer/questionnaire data in the intake instead of ProForma.
    // Until the intake panel has checked, nothing is derived from formData: for Jira Forms intakes,
    // formData is the questionnaire form flattened by label, which the panel already shows from the
    // stored snapshot, so the legacy ProForma sections would only duplicate it.
    const [intakeState, setIntakeState] = useState({ checked: false, available: false, jiraForms: false });
    const { checked: intakeChecked, available: hasIntake, jiraForms: jiraFormsIntake } = intakeState;
    const handleIntakeAvailability = React.useCallback((available: boolean, info?: { jiraForms: boolean }) => {
        setIntakeState({ checked: true, available, jiraForms: available && !!info?.jiraForms });
    }, []);
    React.useEffect(() => {
        setIntakeState({ checked: false, available: false, jiraForms: false });
    }, [ticket.id]);

    const isReworkStatus = (ticket.status || "").trim().toLowerCase() === SENT_BACK_FOR_REWORK;
    const requestorEmail = (ticket.requesterEmail || (ticket.requester?.includes("@") ? ticket.requester : "")).toLowerCase();
    const canRework = isReworkStatus && !!user?.email && user.email.toLowerCase() === requestorEmail;

    const canRequestAmendment = isGtcUser(user?.email) && !!reworkTransitionId
        && (ticket.status || "").trim().toLowerCase() !== SENT_BACK_FOR_REWORK;

    React.useEffect(() => {
        if (!isGtcUser(user?.email)) {
            setReworkTransitionId(null);
            return;
        }
        let cancelled = false;
        fetchTransitions(ticket.id).then((transitions) => {
            if (cancelled) return;
            const match = transitions.find(
                (t) => (t.to?.name || "").trim().toLowerCase() === SENT_BACK_FOR_REWORK
            );
            setReworkTransitionId(match?.id ?? null);
        });
        return () => {
            cancelled = true;
        };
    }, [ticket.id, ticket.status, user?.email, fetchTransitions]);

    const submitAmendmentRequest = async (content: string, _isInternal: boolean, attachments: Attachment[]) => {
        /* istanbul ignore next -- defensive guard: canRequestAmendment requires !!reworkTransitionId */
        if (!reworkTransitionId) {
            showToast("This status change is not available", "error");
            throw new Error("This status change is not available");
        }
        const standardFiles = attachments.filter((item) => item.file && !item.isInline).map((item) => item.file as File);
        let updatedContent = content;
        const inlineFiles: File[] = [];
        if (typeof document !== "undefined") {
            const doc = new DOMParser().parseFromString(content, "text/html");
            const images = Array.from(doc.querySelectorAll("img"));
            for (let index = 0; index < images.length; index++) {
                const img = images[index];
                const src = img.getAttribute("src") || "";
                if (!src.startsWith("data:image/") && !src.startsWith("blob:")) continue;
                const response = await fetch(src);
                const blob = await response.blob();
                const mime = blob.type || "image/png";
                const extension = mime.split("/")[1] || "png";
                const file = new File([blob], `inline-${Date.now()}-${index}.${extension}`, { type: mime });
                img.setAttribute("src", file.name);
                img.setAttribute("alt", file.name);
                inlineFiles.push(file);
            }
            updatedContent = doc.body.innerHTML;
        }
        const files = [...standardFiles, ...inlineFiles];
        const existingNames = (ticket.attachments || []).map((item) => item.name).filter(Boolean);
        const comment = await addComment(
            ticket.id,
            updatedContent,
            files,
            true,
            existingNames,
            standardFiles.map((file) => file.name)
        );
        if (!comment.success) {
            showToast(comment.message || "Failed to send the amendment request", "error");
            throw new Error(comment.message || "Failed to send the amendment request");
        }
        const moved = await doTransition(ticket.id, reworkTransitionId);
        if (!moved) {
            showToast("Comment posted, but the status could not be updated", "error");
            onUpdated?.();
            throw new Error("Comment posted, but the status could not be updated");
        }
        showToast("Amendment requested", "success");
        try {
            localStorage.removeItem(`ticket_draft_${ticket.id}-amendment`);
        } catch {
            // ignore storage errors
        }
        setIsAmendmentOpen(false);
        onUpdated?.();
    };

    const isBuApprovalUser = (process.env.NEXT_PUBLIC_BU_APPROVAL_USERS || "")
        .split(",")
        .map(u => u.trim().toLowerCase())
        .filter(Boolean)
        .includes((user?.username || "").toLowerCase());

    const agreementComment = ticket.messages?.find(msg =>
        msg.content && msg.content.includes("accepted the Software Evaluation Agreement on")
    );

    const renderAgreementComment = (content: string) => {
        const cleanText = htmlToPlainText(content);
        const matchWithVersion = cleanText.match(/^([^\s]+)\s+accepted the Software Evaluation Agreement on\s+(.+?)\s*\(Agreement Version:\s*(.+?)\)$/);
        const matchWithoutVersion = cleanText.match(/^([^\s]+)\s+accepted the Software Evaluation Agreement on\s+(.+)$/);

        if (matchWithVersion) {
            const email = matchWithVersion[1];
            const dateTime = matchWithVersion[2];
            const ver = matchWithVersion[3];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setAgreementModalVersion(ver);
                            setIsAgreementModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Software Evaluation Agreement
                    </button>{" "}
                    on {dateTime} (Agreement Version: {ver})
                </span>
            );
        } else if (matchWithoutVersion) {
            const email = matchWithoutVersion[1];
            const dateTime = matchWithoutVersion[2];
            return (
                <span>
                    {email} accepted the{" "}
                    <button
                        type="button"
                        onClick={() => {
                            setAgreementModalVersion("May 29, 2026");
                            setIsAgreementModalOpen(true);
                        }}
                        className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                    >
                        Software Evaluation Agreement
                    </button>{" "}
                    on {dateTime}
                </span>
            );
        }

        return <span dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(content) }} />;
    };

    React.useEffect(() => {
        if (ticket.requestTypeId) {
            fetchEvalFormDesign(ticket.requestTypeId).then(setFormDesign);
            fetchEvalProductOptions(ticket.requestTypeId).then(setProductOptions);
        }
    }, [ticket.requestTypeId, fetchEvalFormDesign, fetchEvalProductOptions]);

    const loadSubmissions = React.useCallback(() => {
        if (!isGtc || !ticket.id || !intakeChecked || jiraFormsIntake) {
            setSubmissions([]);
            setSubmissionsStatus("idle");
            setSelectedSubmission("current");
            return;
        }
        let cancelled = false;
        setSubmissionsStatus("loading");
        http.get(`/api/jira/tickets/${ticket.id}/eval-submissions`)
            .then(async (response) => {
                const body = await response.json().catch(() => ({}));
                if (cancelled) return;
                if (!response.ok || body?.success === false) {
                    setSubmissionsStatus("error");
                    return;
                }
                const versions = Array.isArray(body?.versions) ? body.versions as EvalSubmission[] : [];
                setSubmissions(versions);
                setSubmissionsStatus("ready");
            })
            .catch(() => {
                if (!cancelled) setSubmissionsStatus("error");
            });
        return () => {
            cancelled = true;
        };
    }, [isGtc, ticket.id, intakeChecked, jiraFormsIntake]);

    React.useEffect(() => {
        return loadSubmissions();
    }, [loadSubmissions, ticket.status, submissionReload]);

    React.useEffect(() => {
        if (selectedSubmission === "current" || submissionsStatus !== "ready") return;
        if (!submissions.some((item) => submissionKey(item) === selectedSubmission)) {
            setSelectedSubmission("current");
        }
    }, [submissions, submissionsStatus, selectedSubmission]);

    const formQuestions = React.useMemo(() => {
        const questions = formDesign?.questions || {};
        const doc = formDesign?.layout?.[0];
        const ordered: string[] = [];
        const walk = (content: any[]) => {
            content.forEach((node: any) => {
                if (node.type === "extension" && node.attrs?.parameters?.id) {
                    const id = String(node.attrs.parameters.id);
                    if (questions[id] && !ordered.includes(id)) ordered.push(id);
                }
                if (node.content) walk(node.content);
            });
        };
        if (doc?.content) walk(doc.content);
        Object.keys(questions).forEach((id) => {
            if (!ordered.includes(id)) ordered.push(id);
        });
        return ordered
            .filter((id) => !isLegacyCompanyAddressQuestion(questions[id]))
            .map((id) => ({ id, question: questions[id] }));
    }, [formDesign]);

    const selectedProductLabel = productOptions.find((option) => option.value === editProductId)?.label || "";
    const licenseSpecsForEdit = getLicenseSpecs(selectedProductLabel);
    const defaultLicenseType = getJiraLicenseTypeValue(selectedProductLabel);
    const licenseTypeEditable = isSpecialMetaWareEvalProduct(selectedProductLabel);

    const seededAnswersRef = useRef(false);

    const openRework = () => {
        setEditSummary(ticket.summary || "");
        setEditProductId("");
        setEditAnswers({});
        setAgreementChecked(false);
        setFieldErrors({});
        setIsReworkEditing(true);
    };

    React.useEffect(() => {
        if (!isReworkEditing) {
            seededAnswersRef.current = false;
            return;
        }
        if (seededAnswersRef.current || formQuestions.length === 0) return;
        seededAnswersRef.current = true;

        const currentAnswers = (ticket.formData || {}) as Record<string, string>;
        const next: Record<string, string> = {};
        formQuestions.forEach(({ id, question }) => {
            next[id] = storedAnswer(question, currentAnswers);
        });
        setEditAnswers(next);

        const productLabel = ticket.evalLicenseProduct || "";
        const savedDuration = ticket.duration != null && String(ticket.duration).trim() !== ""
            ? parseInt(String(ticket.duration), 10)
            : parseInt(getLicenseSpecs(productLabel).duration, 10);
        setEditLicenseType(ticket.licenseType || getJiraLicenseTypeValue(productLabel));
        setEditDuration(String(savedDuration || 30));
    }, [isReworkEditing, formQuestions, ticket]);

    React.useEffect(() => {
        if (!isReworkEditing || editProductId || productOptions.length === 0) return;
        const matched = productOptions.find((option) => option.label === ticket.evalLicenseProduct);
        if (matched) setEditProductId(matched.value);
    }, [isReworkEditing, editProductId, productOptions, ticket.evalLicenseProduct]);

    const changeProduct = (productId: string) => {
        const label = productOptions.find((option) => option.value === productId)?.label || "";
        setEditProductId(productId);
        setEditLicenseType(getJiraLicenseTypeValue(label));
        setEditDuration(String(parseInt(getLicenseSpecs(label).duration, 10) || 30));
        if (isRestrictedOsProduct(label)) {
            setEditAnswers((prev) => {
                const os = formQuestions.find(({ question }) => question.label === "Operating System");
                if (!os || prev[os.id] !== "Windows") return prev;
                return { ...prev, [os.id]: "" };
            });
        }
    };

    const resubmitForReview = async () => {
        const errors: Record<string, string> = {};
        const missingFields: string[] = [];
        if (!editProductId) {
            errors.product = "Eval License Product is required.";
            missingFields.push("Eval License Product");
        }
        if (!editSummary.trim()) {
            errors.summary = "Summary is required.";
            missingFields.push("Summary");
        } else if (editSummary.length > 255) {
            errors.summary = "Summary can't exceed 255 characters.";
            missingFields.push("Summary (can't exceed 255 characters)");
        }
        const selectedLicenseType = (licenseTypeEditable ? (editLicenseType || defaultLicenseType) : defaultLicenseType).trim();
        /* istanbul ignore next -- defensive guard: getJiraLicenseTypeValue always returns a non-empty string */
        if (!selectedLicenseType) {
            errors.licenseType = "License Type is required.";
            missingFields.push("License Type");
        }
        const durationNumber = Number(editDuration);
        if (!editDuration.trim() || Number.isNaN(durationNumber) || durationNumber <= 0) {
            errors.duration = "License Duration is required.";
            missingFields.push("License Duration");
        }
        if (!agreementChecked) {
            errors.agreement = "You must check the agreement checkbox.";
            missingFields.push("Software Evaluation Agreement (You must check the agreement checkbox)");
        }
        formQuestions.forEach(({ id, question }) => {
            const value = editAnswers[id] || "";
            const message = questionError(question, value);
            const required = !!(question.validation?.rq || question.required || question.label === "Operating System");
            const empty = isEvalAnswerEmpty(value);
            if (message) errors[id] = message;
            else if (value.trim() && !toFormAnswer(question, value)) errors[id] = "Select a valid option.";
            if (required && empty) {
                const validation = getQuestionValidation(question, value, true);
                missingFields.push(value.length > 0 && validation.hasError
                    ? (validation.message || mandatoryFieldLabel(question))
                    : mandatoryFieldLabel(question));
            } else if (!empty && errors[id]) {
                missingFields.push(errors[id]);
            }
        });
        setFieldErrors(errors);
        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }
        if (Object.keys(errors).length > 0) return;

        const answers: Record<string, any> = {};
        formQuestions.forEach(({ id, question }) => {
            const value = (editAnswers[id] || "").trim();
            if (!value) return;
            const formatted = toFormAnswer(question, editAnswers[id]);
            if (formatted) answers[id] = formatted;
        });

        setIsResubmitting(true);
        try {
            const response = await http.put(`/api/jira/tickets/${ticket.id}/eval-form`, {
                answers,
                summary: editSummary,
                evalProductId: editProductId,
                licenseType: selectedLicenseType,
                evalDuration: durationNumber,
            });
            const saved = await response.json().catch(() => ({}));
            if (!response.ok || saved?.success === false) {
                showToast(saved?.error || saved?.detail || "Failed to update the evaluation form", "error");
                return;
            }
            const transitions = await fetchTransitions(ticket.id);
            const review = transitions.find(
                (t) => (t.to?.name || "").trim().toLowerCase() === RESUBMITTED_FOR_REVIEW
            );
            if (!review) {
                showToast("Form saved, but Resubmitted for review is not available", "error");
                return;
            }
            const moved = await doTransition(ticket.id, review.id);
            if (!moved) {
                showToast("Form saved, but the status could not be updated", "error");
                return;
            }
            showToast("Resubmitted for review", "success");
            setIsReworkEditing(false);
            onUpdated?.();
        } finally {
            setIsResubmitting(false);
        }
    };

    const layoutLabels = React.useMemo(() => {
        const doc = formDesign?.layout?.[0];
        if (!doc || !doc.content || !formDesign.questions) return [];

        const labels: string[] = [];
        const extractLabels = (content: any[]) => {
            content.forEach((node: any) => {
                if (node.type === 'extension' && node.attrs?.extensionKey === 'question' && node.attrs?.parameters?.id) {
                    const qId = node.attrs.parameters.id.toString();
                    const q = formDesign.questions[qId];
                    if (q && q.label) {
                        labels.push(q.label);
                    }
                }
                if (node.content) extractLabels(node.content);
            });
        };
        extractLabels(doc.content);
        return labels;
    }, [formDesign]);

    const historyView = !jiraFormsIntake
        && submissionsStatus !== "error"
        && submissionsStatus !== "idle"
        && selectedSubmission !== "current"
        ? submissions.find((item) => submissionKey(item) === selectedSubmission) || null
        : null;
    const viewSummary = historyView ? (historyView.summary || "") : ticket.summary;
    const viewProduct = historyView ? (historyView.evalLicenseProduct || "") : (ticket.evalLicenseProduct || "");
    const viewLicenseType = historyView ? historyView.licenseType : ticket.licenseType;
    const viewDuration = historyView ? historyView.duration : ticket.duration;
    const fd = (!intakeChecked || jiraFormsIntake ? {} : (historyView ? historyView.formData : ticket.formData) || {}) as Record<string, string>;
    const licenseSpecs = getLicenseSpecs(viewProduct || "");
    const isSpecialLicenseProduct = isSpecialMetaWareEvalProduct(viewProduct || "");
    const persistedLicenseType = (
        viewLicenseType
        || fd["License Type"]
        || fd["license_type"]
    )?.trim();
    const displayedLicenseType = !isSpecialLicenseProduct
        ? licenseSpecs.type
        : persistedLicenseType === "Network/Floating"
            ? "Network/Floating"
            : persistedLicenseType === "Uncounted Node-Locked"
                ? "Uncounted Node-Locked"
                : licenseSpecs.type;
    const durationDays = viewDuration != null && String(viewDuration).trim() !== ""
        ? parseInt(String(viewDuration), 10)
        : parseInt(licenseSpecs.duration, 10);

    const handleSaveDuration = async (value: number): Promise<boolean> => {
        if (!value || value <= 0) {
            showToast("Enter a valid duration", "error");
            return false;
        }
        setIsSavingDuration(true);
        try {
            const response = await http.put(`/api/jira/tickets/${ticket.id}`, { fields: { eval_duration: value } });
            if (!response.ok) throw new Error();
            showToast("License Duration updated", "success");
            return true;
        } catch {
            showToast("Failed to update License Duration", "error");
            return false;
        } finally {
            setIsSavingDuration(false);
        }
    };

    const productInfoPriority = [
        "Full Legal Name for Company/Institution",
        ...COMPANY_ADDRESS_LABELS,
        "Company/Institution Phone Number",
        "Company/Institution Website",
        "Operating System",
        "License Start Date",
        "Host ID",
        "Comments",
    ];

    const sortedKeys = Object.keys(fd).sort((a, b) => {
        const getOrderValue = (s: string) => {
            const match = s.match(/^\[([^\]]+)\]/);
            const val = match ? match[1] : s;

            // If we have layout info, use it (match against labels)
            if (layoutLabels.length > 0) {
                const lIdx = layoutLabels.indexOf(val);
                if (lIdx !== -1) return lIdx - 100;
            }

            // Priority fields (fallback or non-numeric IDs)
            const pIdx = productInfoPriority.indexOf(val);
            if (pIdx !== -1) return pIdx - 50;

            if (!match) return 999;
            const num = parseInt(val, 10);
            return isNaN(num) ? 900 : num;
        };
        return getOrderValue(a) - getOrderValue(b);
    });

    // Helper to render a field with potential [ID] extraction or sequential numbering
    const renderDynamicField = (key: string, index: number, offset: number = 0, headingText?: string) => {
        const value = fd[key] || "";
        const idMatch = key.match(/^\[([^\]]+)\]\s*(.*)/);

        let displayId = "";
        let displayLabel = key;

        if (idMatch) {
            const idContent = idMatch[1];
            const cleanId = idContent.replace(/\./g, "").trim();
            if (/^[0-9a-zA-Z]+$/.test(cleanId) && idContent.length <= 4) {
                displayId = `[${idContent}]`;
                displayLabel = idMatch[2];
            } else {
                displayId = "";
                displayLabel = key;
            }
        } else if (offset > 0) {
            // If no ID in label but we are in a numbered section, generate one
            displayId = (index + offset) + ".";
        }

        // If this is a Section 6 child question (e.g. 6a, 6b, 6c, 6d, 6e), strip the redundant parent heading text dynamically
        if (idMatch && /^6[a-e]$/i.test(idMatch[1])) {
            if (headingText && displayLabel.startsWith(headingText)) {
                displayLabel = displayLabel.slice(headingText.length).replace(/^[\.\s]+/, "");
            } else {
                const firstDotIdx = displayLabel.indexOf(".");
                if (firstDotIdx > 0 && firstDotIdx < displayLabel.length - 1) {
                    displayLabel = displayLabel.slice(firstDotIdx + 1).trim();
                }
            }
        }

        const lowerVal = value.toLowerCase().trim();
        const isChoice = lowerVal === "yes" || lowerVal === "no";

        if (isChoice) {
            return (
                <AckField
                    key={key}
                    num={displayId}
                    label={displayLabel}
                    value={value}
                />
            );
        }

        return (
            <Field
                key={key}
                label={displayId ? `${displayId} ${displayLabel}` : displayLabel}
                value={value}
            />
        );
    };

    // Grouping logic based on common patterns
    const productInfoKeys = sortedKeys.filter(k =>
        k.includes("Full Legal Name for Company/Institution") ||
        COMPANY_ADDRESS_LABELS.some(label => k.includes(label)) ||
        k.includes("Company/Institution Phone Number") ||
        k.includes("Company/Institution Website") ||
        k.includes("Operating System") ||
        k.includes("License Start Date") ||
        k.includes("Comments") ||
        k.includes("Host ID") ||
        k.toLowerCase().includes("ip geolocation")
    );

    const acknowledgmentKeys = sortedKeys.filter(k =>
        (k.includes("ACKNOWLEDGE") || k.includes("AGREE") || k.match(/^\[[1-8][a-e]?\]/)) &&
        !productInfoKeys.includes(k)
    );

    const businessKeys = sortedKeys.filter(k =>
        !productInfoKeys.includes(k) &&
        !acknowledgmentKeys.includes(k)
    );

    // Calculate offset for business details. Acknowledgements now go up to 8.
    const businessOffset = 9;

    return (
        <>
            <Card>
                <CardHeader withBorder>
                    <Flex align="center" justify="between" gap="sm" wrap="wrap">
                        <CardTitle className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-neutral-50 dark:bg-neutral-900/30 flex items-center justify-center flex-shrink-0 text-neutral-500 dark:text-neutral-400">
                                <ClipboardCheck className="w-3.5 h-3.5 text-status-success" />
                            </div>
                            <span>Eval License Request Details</span>
                        </CardTitle>
                        {canRequestAmendment && !isAmendmentOpen && (
                            <Tooltip content="Ask the requestor to correct this evaluation and send it back for rework" position="bottom">
                                <Button type="button" size="sm" variant="primary" onClick={() => setIsAmendmentOpen(true)}>
                                    Request Amendment
                                </Button>
                            </Tooltip>
                        )}
                        {canRework && !isReworkEditing && intakeChecked && !hasIntake && (
                            <Tooltip content="Edit the submitted answers and resubmit them for review" position="bottom">
                                <Button type="button" size="sm" variant="primary" onClick={openRework}>
                                    Rework Requested
                                </Button>
                            </Tooltip>
                        )}
                    </Flex>
                </CardHeader>
                <CardContent>
                    {canRequestAmendment && isAmendmentOpen && (
                        <div className="mb-8">
                            <CommentInput
                                ticketId={ticket.id}
                                draftId={`${ticket.id}-amendment`}
                                accountType={user?.accountType}
                                publicOnly
                                onDiscard={() => setIsAmendmentOpen(false)}
                                onSubmit={submitAmendmentRequest}
                            />
                        </div>
                    )}

                    {isReworkEditing && (
                        <Space direction="vertical" size="md" fullWidth className="mb-8">
                            <div className="flex flex-col gap-1">
                                <Label required>Eval License Product</Label>
                                <Select
                                    placeholder="Select a product"
                                    value={editProductId}
                                    onValueChange={changeProduct}
                                    options={productOptions}
                                    additionalClassName="w-full"
                                />
                                {fieldErrors.product && <Text size="xs" className="text-red-600">{fieldErrors.product}</Text>}
                            </div>
                            <div className="flex flex-col gap-1">
                                <div className="flex justify-between items-center">
                                    <Label required>Summary</Label>
                                    <span className={`text-xs ${editSummary.length > 255 ? "text-red-500 font-medium" : "text-neutral-500"}`}>
                                        {editSummary.length}/255
                                    </span>
                                </div>
                                <Input
                                    placeholder="Brief summary of your request"
                                    value={editSummary}
                                    onChange={(e) => setEditSummary(e.target.value)}
                                    error={editSummary.length > 255 ? "Summary can't exceed 255 characters." : fieldErrors.summary}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label>License Duration</Label>
                                <Input
                                    type={isBuApprovalUser ? "number" : "text"}
                                    min={1}
                                    value={isBuApprovalUser ? editDuration : `${editDuration} days`}
                                    onChange={(e) => setEditDuration(e.target.value)}
                                    disabled={!isBuApprovalUser}
                                    error={fieldErrors.duration}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label>License Quantity</Label>
                                <Input value={licenseSpecsForEdit.quantity} disabled />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label required>License Type</Label>
                                {licenseTypeEditable ? (
                                    <Select
                                        placeholder="Select License Type"
                                        value={editLicenseType || defaultLicenseType}
                                        onValueChange={setEditLicenseType}
                                        options={getLicenseTypeOptionsForProduct(selectedProductLabel).map((value) => ({ value, label: value }))}
                                        additionalClassName="w-full"
                                    />
                                ) : (
                                    <Input value={licenseSpecsForEdit.type} disabled />
                                )}
                                {fieldErrors.licenseType && <Text size="xs" className="text-red-600">{fieldErrors.licenseType}</Text>}
                            </div>
                            <div className="flex flex-col gap-1">
                                <Label>License Use</Label>
                                <Input value={licenseSpecsForEdit.use} disabled />
                            </div>
                            <div className="flex flex-col gap-1">
                                <Checkbox
                                    id="rework-eval-agreement"
                                    checked={agreementChecked}
                                    onChange={(checked) => {
                                        if (checked && !agreementChecked) {
                                            setIsAgreementModalOpen(true);
                                            return;
                                        }
                                        setAgreementChecked(checked);
                                    }}
                                    label={
                                        <span className="text-sm">
                                            WE ACKNOWLEDGE AND AGREE to the terms of the{" "}
                                            <button
                                                type="button"
                                                className="underline font-bold"
                                                onClick={() => setIsAgreementModalOpen(true)}
                                            >
                                                Software Evaluation Agreement
                                            </button>
                                            .
                                        </span>
                                    }
                                />
                                {fieldErrors.agreement && <Text size="xs" className="text-red-600">{fieldErrors.agreement}</Text>}
                            </div>
                            {formQuestions.map(({ id, question }) => {
                                const label = questionLabel(question);
                                const normalized = normalizeQuestionLabel(question);
                                const value = editAnswers[id] || "";
                                const required = !!(question.validation?.rq || question.required || question.label === "Operating System");
                                const limit = getCharacterLimitForQuestion(question);
                                const liveError = getQuestionValidation(question, value).message || "";
                                const empty = isEvalAnswerEmpty(value);
                                const choiceInvalid = !!value.trim() && !toFormAnswer(question, value);
                                const error = liveError || (empty ? fieldErrors[id] : "") || (choiceInvalid ? "Select a valid option." : "");
                                const setValue = (next: string) => setEditAnswers((prev) => ({ ...prev, [id]: next }));
                                const isChoice = question.type === "choice" || question.type === "cs" || question.type === "cd";
                                const isDate = question.type === "date" || question.type === "da";
                                const isLong = question.type === "rt" || question.type === "paragraph" || question.type === "tl";
                                const isPhone = normalized === "Company/Institution Phone Number";
                                const isIpLocation = normalized.toLowerCase().includes("ip geolocation");

                                if (isPhone) {
                                    return (
                                        <PhoneNumberInput
                                            key={id}
                                            label={label}
                                            required={required}
                                            value={value}
                                            onChange={setValue}
                                            error={error || undefined}
                                        />
                                    );
                                }

                                if (isIpLocation) {
                                    return (
                                        <div key={id} className="flex flex-col gap-1 opacity-60">
                                            <Label>{label}</Label>
                                            <Input value={value} disabled onChange={() => undefined} />
                                            {fieldErrors[id] && <Text size="xs" className="text-red-600">{fieldErrors[id]}</Text>}
                                        </div>
                                    );
                                }

                                return (
                                    <div key={id} className="flex flex-col gap-1">
                                        <div className="flex items-center justify-between gap-2">
                                            <Label required={required}>{label}</Label>
                                            {limit != null && (
                                                <span className={`text-xs ${value.length > limit ? "text-red-500 font-medium" : "text-neutral-500"}`}>
                                                    {value.length}/{limit}
                                                </span>
                                            )}
                                        </div>
                                        {isChoice ? (
                                            <select
                                                value={value}
                                                onChange={(e) => setValue(e.target.value)}
                                                className="h-9 rounded-md border border-border bg-card px-2 text-sm"
                                            >
                                                <option value="">Select</option>
                                                {(question.choices || [])
                                                    .filter((choice: any) => !(
                                                        question.label === "Operating System"
                                                        && isRestrictedOsProduct(selectedProductLabel)
                                                        && choice.label === "Windows"
                                                    ))
                                                    .map((choice: any) => (
                                                    <option key={choice.id} value={choice.label}>{choice.label}</option>
                                                ))}
                                            </select>
                                        ) : isLong ? (
                                            <RichTextEditor
                                                value={value}
                                                onChange={setValue}
                                                placeholder={`Enter ${label}...`}
                                                hideAttachments={true}
                                            />
                                        ) : (
                                            <Input
                                                type={isDate ? "date" : "text"}
                                                placeholder={isDate ? undefined : `Enter ${label}`}
                                                value={value}
                                                onChange={(e) => setValue(e.target.value)}
                                                error={error || undefined}
                                            />
                                        )}
                                        {(isChoice || isLong) && error && (
                                            <Text size="xs" className="text-red-600">{error}</Text>
                                        )}
                                    </div>
                                );
                            })}
                            <Flex gap="sm" justify="end">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    disabled={isResubmitting}
                                    onClick={() => setIsReworkEditing(false)}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="primary"
                                    isLoading={isResubmitting}
                                    disabled={isResubmitting || formQuestions.length === 0}
                                    onClick={resubmitForReview}
                                >
                                    Resubmit for Review
                                </Button>
                            </Flex>
                        </Space>
                    )}

                    {/* ── License Request ───────────────────────────────────── */}
                    {!isReworkEditing && (<>
                    {isGtc && intakeChecked && !jiraFormsIntake && (
                        <div className="mb-6 pb-4 border-b border-border">
                            <Flex align="center" justify="between" gap="sm" wrap="wrap">
                                <Text size="xs" weight="medium" color="neutral-400" className="uppercase tracking-wide">
                                    Submission History
                                </Text>
                                {submissionsStatus === "loading" ? (
                                    <Text size="sm" color="neutral-400">Loading previous submissions...</Text>
                                ) : submissionsStatus === "error" ? (
                                    <Flex align="center" gap="xs">
                                        <Text size="sm" className="text-red-600">Couldn&apos;t load previous submissions.</Text>
                                        <Button
                                            type="button"
                                            size="xs"
                                            variant="ghost"
                                            onClick={() => setSubmissionReload((value) => value + 1)}
                                        >
                                            Retry
                                        </Button>
                                    </Flex>
                                ) : (
                                    <div className="w-full sm:w-72">
                                        <Select
                                            value={selectedSubmission}
                                            onValueChange={setSelectedSubmission}
                                            clearable={false}
                                            options={[
                                                { value: "current", label: "Current submission" },
                                                ...submissions.map((item) => ({
                                                    value: submissionKey(item),
                                                    label: item.kind === "original" ? "Original" : `Version ${item.version}`,
                                                })),
                                            ]}
                                            additionalClassName="w-full"
                                        />
                                        {submissions.length === 0 && (
                                            <Text size="xs" color="neutral-400" className="mt-1 block">
                                                No previous submissions
                                            </Text>
                                        )}
                                    </div>
                                )}
                            </Flex>
                        </div>
                    )}
                    <Section title="License Request">
                        <Field label="Summary" value={viewSummary} />
                        <Field label="Eval License Product" value={viewProduct || "—"} />
                        {isGtc && !historyView && ticket.eccn && (
                            <Field label="Eval Product ECCN" value={ticket.eccn.eccn || "N/A"} />
                        )}

                        {productInfoKeys.map((k, i) => {
                            const field = renderDynamicField(k, i, 0);

                            if (k.includes("Operating System")) {
                                return (
                                    <React.Fragment key={k}>
                                        {field}
                                        <DurationField
                                            days={Number.isNaN(durationDays) ? 0 : durationDays}
                                            editable={isBuApprovalUser && !historyView}
                                            isSaving={isSavingDuration}
                                            onSave={handleSaveDuration}
                                        />
                                    </React.Fragment>
                                );
                            }

                            if (k.includes("Host ID")) {
                                return (
                                    <React.Fragment key={k}>
                                        {field}
                                        <Field label="License Quantity" value={licenseSpecs.quantity} />
                                        <Field label="License Type" value={displayedLicenseType} />
                                        <Field label="License Use" value={licenseSpecs.use} />
                                    </React.Fragment>
                                );
                            }

                            return field;
                        })}
                    </Section>

                    {/* ── Additional Details (Acknowledgements + Business) ─────── */}
                    {(acknowledgmentKeys.length > 0 || businessKeys.length > 0) && (
                        <Section title="Acknowledgements">
                            {acknowledgmentKeys.map((k, i) => {
                                // Skip standalone [6] heading key if present in formData to avoid duplicate rendering with "Yes"
                                if (k.match(/^\[6\]\s*/)) {
                                    return null;
                                }

                                const is6a = k.startsWith("[6a]");
                                let headingNode = null;
                                let headingText = "";

                                if (formDesign?.layout?.[0]?.content) {
                                    const content = formDesign.layout[0].content;
                                    for (let j = 0; j < content.length; j++) {
                                        const item = content[j];
                                        const extractText = (node: any): string => {
                                            if (!node) return "";
                                            if (node.type === "text") return node.text || "";
                                            if (Array.isArray(node.content)) {
                                                return node.content.map(extractText).join("");
                                            }
                                            return "";
                                        };
                                        const text = extractText(item).trim();
                                        if (text) {
                                            let isSection6Heading = false;
                                            for (let m = j + 1; m < content.length; m++) {
                                                const nextItem = content[m];
                                                if (nextItem.type === "extension" && nextItem.attrs?.parameters?.id) {
                                                    const nextQId = nextItem.attrs.parameters.id.toString();
                                                    const nextQ = formDesign.questions?.[nextQId];
                                                    if (nextQ && nextQ.label === "6a") {
                                                        isSection6Heading = true;
                                                    }
                                                    break;
                                                } else if (extractText(nextItem).trim()) {
                                                    break;
                                                }
                                            }
                                            if (isSection6Heading) {
                                                headingText = text;
                                                break;
                                            }
                                        }
                                    }
                                }

                                // Fallback: extract parent heading dynamically from key [6a] if formDesign layout isn't loaded
                                if (!headingText) {
                                    const key6a = acknowledgmentKeys.find(key => key.startsWith("[6a]"));
                                    if (key6a) {
                                        const rawLabel = key6a.replace(/^\[[^\]]+\]\s*/, "").trim();
                                        const firstDotIdx = rawLabel.indexOf(".");
                                        if (firstDotIdx > 0) {
                                            headingText = rawLabel.slice(0, firstDotIdx).trim();
                                        }
                                    }
                                }

                                if (is6a && headingText) {
                                    headingNode = (
                                        <div key="section-6-heading" className="w-full mt-2 mb-2 pl-12">
                                            <Text size="xs" weight="semibold" color="neutral-500" className="mr-1">[6]</Text>
                                            <Text size="sm" color="neutral-600" className="leading-snug">{headingText}</Text>
                                        </div>
                                    );
                                }

                                const isSection6Child = k.match(/^\[6[a-e]\]/);

                                return (
                                    <React.Fragment key={k}>
                                        {headingNode}
                                        <div className={isSection6Child ? "ml-12" : ""}>
                                            {renderDynamicField(k, i, 0, headingText)}
                                        </div>
                                    </React.Fragment>
                                );
                            })}

                            {businessKeys.length > 0 && (
                                <>
                                    <Text size="sm" weight="bold" className="uppercase tracking-wide mt-6 mb-2">
                                        Business & Technical Details
                                    </Text>
                                    {businessKeys.map((k, i) => renderDynamicField(k, i, businessOffset))}
                                </>
                            )}
                        </Section>
                    )}

                    {sortedKeys.length === 0 && intakeChecked && !hasIntake && (
                        <Text color="neutral-400" className="italic text-center py-8">
                            No additional form data available for this request.
                        </Text>
                    )}

                    {/* ── Evaluation Agreement Comment / Acceptance ── */}
                    {agreementComment && (
                        <div className="mt-8 pt-6 border-t border-border">
                            <Text size="sm" weight="bold" className="uppercase tracking-wide mb-3 block">
                                Agreement Acceptance Comment
                            </Text>
                            <div className="bg-neutral-50 dark:bg-neutral-900/50 border border-border rounded-xl p-4 text-sm text-neutral-600 dark:text-neutral-400">
                                {renderAgreementComment(agreementComment.content)}
                            </div>
                        </div>
                    )}
                    </>)}

                </CardContent>
            </Card>

            <div className={!intakeChecked || hasIntake ? "mt-6" : undefined}>
                <EvalIntakePanel ticketKey={ticket.id} canAmend={canRework} onAvailability={handleIntakeAvailability} />
            </div>

            {/* Software Evaluation Agreement Modal */}
            <EvaluationAgreementModal
                isOpen={isAgreementModalOpen}
                onClose={() => setIsAgreementModalOpen(false)}
                onAccept={isReworkEditing ? () => {
                    setAgreementChecked(true);
                    setIsAgreementModalOpen(false);
                } : undefined}
                version={agreementModalVersion}
            />
        </>
    );
}
