"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";
import { useTicketService } from "@/hooks/useTicketService";
import { Loader2 } from "lucide-react";
import { SectionHeader } from "../layout/SectionHeader";
import {
    Button,
    Input,
    Select,
    Form,
    Title,
    Label,
    Logo,
    Checkbox,
} from "../ui";
import { DatePicker } from "../ui/DatePicker/DatePicker";
import { useToast } from "../ui/Toast/Toast";
import { RichTextEditor } from "../ui/RichTextEditor/RichTextEditor";
import { trackDatadogAction, trackDatadogError } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { PhoneNumberInput } from "./PhoneNumberInput";
import { TrainingNDAModal } from "./TrainingNDAModal";
import { http } from "@/lib/http";
import { requesterTimeZone } from "@/lib/timeZone";
import {
    COMPANY_ADDRESS_LABELS,
    LEGACY_COMPANY_ADDRESS_LABEL,
    getCharacterLimitForQuestion,
    getQuestionValidation,
    isLegacyCompanyAddressQuestion,
    normalizeQuestionLabel,
    toFormAnswer,
} from "@/utils/evalFormUtils";

const formatAgreementTimestamp = (date: Date) =>
    date.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short",
    });

function computeExpirationDate(startDate: string): string {
    if (!startDate) return "";
    const [year, month, day] = startDate.split("-").map(Number);
    if (!year || !month || !day) return "";
    const expDate = new Date(Date.UTC(year + 7, month - 1, day));
    expDate.setUTCDate(expDate.getUTCDate() - 1);
    const y = expDate.getUTCFullYear();
    const m = String(expDate.getUTCMonth() + 1).padStart(2, "0");
    const d = String(expDate.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

export default function CreateTrainingTicketClient() {
    const router = useRouter();
    const {
        fetchAccountType,
        fetchOrganizationList,
        fetchTrainingProductOptions,
        fetchEvalFormDesign,
        fetchJiraConfig,
    } = useTicketOptions();
    const { user, loading: isSessionLoading } = useUserSession();
    const { createTrainingRequest, addComment, loading: isSubmitting, error: createError } = useTicketService();
    const { showToast } = useToast();

    const [isDataFetching, setIsDataFetching] = useState(false);
    const [serviceDeskId, setServiceDeskId] = useState<string>("");
    const [requestTypeId, setRequestTypeId] = useState<string>("");
    const [orgId, setOrgId] = useState<string>("");
    const [jiraAccountId, setJiraAccountId] = useState<string>("");

    // Form fields
    const [product, setProduct] = useState("");
    const [summary, setSummary] = useState("");
    const [productOptions, setProductOptions] = useState<{ value: string; label: string }[]>([]);
    const [isProductFromOptions, setIsProductFromOptions] = useState(false);
    const [formDesign, setFormDesign] = useState<any>(null);
    const [formLoadError, setFormLoadError] = useState<string | null>(null);
    const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, any>>({});

    // Agreement States
    const [agreementChecked, setAgreementChecked] = useState(false);
    const [agreementTimestamp, setAgreementTimestamp] = useState<string>("");
    const [isAgreementModalOpen, setIsAgreementModalOpen] = useState(false);
    const [agreementVersion, setAgreementVersion] = useState<string>("");

    useEffect(() => {
        http.get("/api/jira/training-nda-agreement")
            .then((res) => {
                if (!res.ok) throw new Error("Failed to load NDA agreement version");
                return res.json();
            })
            .then((data) => {
                if (data && data.version) {
                    setAgreementVersion(data.version);
                }
            })
            .catch((err) => console.error("Failed to load latest NDA agreement version:", err));
    }, []);

    const openAgreementModal = () => {
        setIsAgreementModalOpen(true);
    };

    const handleOpenAgreement = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openAgreementModal();
    };

    const handleAcceptAgreement = (acceptedVersion?: string) => {
        const passedVersion = typeof acceptedVersion === "string" ? acceptedVersion : "";
        const resolvedVersion = (passedVersion || agreementVersion || "").trim();
        if (!resolvedVersion) {
            showToast("Unable to verify the active Non-Disclosure Agreement version. Please try again.", "error");
            return;
        }
        setAgreementVersion(resolvedVersion);
        setAgreementChecked(true);
        setAgreementTimestamp(formatAgreementTimestamp(new Date()));
        setIsAgreementModalOpen(false);
    };

    const hasSplitAddressFields = useMemo(() => {
        const questions = formDesign?.questions || {};
        const splitLabels = new Set(
            COMPANY_ADDRESS_LABELS
                .filter((l) => l !== LEGACY_COMPANY_ADDRESS_LABEL)
                .map((l) => l.toLowerCase())
        );
        return Object.values(questions).some((q: any) =>
            splitLabels.has(normalizeQuestionLabel(q).toLowerCase())
        );
    }, [formDesign]);

    const shouldSkipLegacyAddress = useCallback(
        (q: any) => hasSplitAddressFields && isLegacyCompanyAddressQuestion(q),
        [hasSplitAddressFields]
    );

    const sortedQIds = useMemo(() => {
        if (!formDesign) return [];

        const getLayoutIds = (design: any): string[] => {
            if (!design || !design.layout || !design.layout[0] || !design.layout[0].content) return [];
            return design.layout[0].content
                .filter((item: any) => item.type === "extension" && item.attrs?.parameters?.id)
                .map((item: any) => item.attrs.parameters.id.toString());
        };

        const layoutIds = getLayoutIds(formDesign);
        const allIds = Object.keys(formDesign.questions || {});

        return allIds.sort((aId, bId) => {
            const idxA = layoutIds.indexOf(aId);
            const idxB = layoutIds.indexOf(bId);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return 0;
        });
    }, [formDesign]);

    useEffect(() => {
        if (isSessionLoading || !user?.username) return;

        const loadData = async () => {
            setIsDataFetching(true);
            setFormLoadError(null);
            try {
                const config = await fetchJiraConfig();
                const sdId = config?.service_desk_id || "";
                const trainingReqId = config?.training_request_type_id || "";
                const defaultProdName = config?.training_product_name || "ASIP Designer Training";

                setServiceDeskId(sdId);
                setRequestTypeId(trainingReqId);

                if (!sdId || !trainingReqId) {
                    setFormDesign(null);
                    setFormLoadError("On-Line Training Request is not configured for this environment.");
                    return;
                }

                const [type, productOpts, design] = await Promise.all([
                    fetchAccountType(user.username),
                    fetchTrainingProductOptions(trainingReqId),
                    fetchEvalFormDesign(trainingReqId),
                ]);

                // Product options from Jira Training Request Product field
                const hasFetchedOptions = Array.isArray(productOpts) && productOpts.length > 0;
                const finalOptions = hasFetchedOptions
                    ? productOpts
                    : [{ value: defaultProdName, label: defaultProdName }];
                setIsProductFromOptions(hasFetchedOptions);
                setProductOptions(finalOptions);
                // Auto-select only when a single product is available; otherwise let the user choose
                setProduct(finalOptions.length === 1 ? finalOptions[0].value : "");

                // Form design — require valid Jira ProForma design rather than submitting hardcoded IDs
                if (!design || !design.questions) {
                    setFormDesign(null);
                    setFormLoadError("Unable to load the On-Line Training Request form. Please try again later.");
                    return;
                }
                setFormDesign(design);

                const initialAnswers: Record<string, any> = {};
                Object.keys(design.questions || {}).forEach((qId) => {
                    initialAnswers[qId] = "";
                });
                setDynamicAnswers(initialAnswers);

                // Resolve accountId
                const resolvedAccountId = type?.accountId || "";
                if (resolvedAccountId) setJiraAccountId(resolvedAccountId);

                // Fetch organization
                const identifier = resolvedAccountId || user.username;
                const orgIds = await fetchOrganizationList(identifier);
                if (orgIds && orgIds.length > 0) {
                    setOrgId(orgIds[0].toString());
                }
            } catch (err) {
                console.error("Error loading training request data:", err);
                setFormDesign(null);
                setFormLoadError("Unable to load the On-Line Training Request form. Please try again later.");
            } finally {
                setIsDataFetching(false);
            }
        };

        loadData();
    }, [
        isSessionLoading,
        user?.username,
        fetchJiraConfig,
        fetchAccountType,
        fetchTrainingProductOptions,
        fetchEvalFormDesign,
        fetchOrganizationList,
    ]);

    const findQuestionIdByLabel = useCallback(
        (searchTerms: string[]): string => {
            const questions = formDesign?.questions || {};
            for (const term of searchTerms) {
                const lower = term.toLowerCase();
                for (const qId of Object.keys(questions)) {
                    const norm = normalizeQuestionLabel(questions[qId]).toLowerCase();
                    if (norm === lower || norm.includes(lower)) {
                        return qId;
                    }
                }
            }
            return "";
        },
        [formDesign]
    );

    const isFormValid = useCallback(() => {
        if (!serviceDeskId || !requestTypeId || !formDesign || formLoadError) {
            return false;
        }
        if (!product || !summary.trim() || summary.length > 255 || !agreementChecked || !agreementVersion) {
            return false;
        }

        const questions = formDesign?.questions || {};
        for (const qId of Object.keys(questions)) {
            const q = questions[qId];
            if (shouldSkipLegacyAddress(q)) continue;
            const isRequired = q.validation?.rq || q.required;
            if (isRequired) {
                const val = dynamicAnswers[qId];
                if (!val || (typeof val === "string" && !val.trim())) return false;
                if (getQuestionValidation(q, val, true).hasError) return false;
            }
        }
        return true;
    }, [serviceDeskId, requestTypeId, formDesign, formLoadError, product, summary, agreementChecked, agreementVersion, dynamicAnswers, shouldSkipLegacyAddress]);

    const handleSubmit = async () => {
        const missingFields: string[] = [];

        if (!product) missingFields.push("Training Request Product");
        if (!summary.trim()) {
            missingFields.push("Summary");
        } else if (summary.length > 255) {
            missingFields.push("Summary (can't exceed 255 characters)");
        }
        if (!agreementChecked || !agreementVersion) {
            missingFields.push("Non-Disclosure Agreement (You must check the agreement checkbox)");
        }

        const questions = formDesign?.questions || {};
        sortedQIds.forEach((qId) => {
            const q = questions[qId];
            if (shouldSkipLegacyAddress(q)) return;
            const answer = dynamicAnswers[qId];
            const displayLabel = q.description || q.label || `Field ${qId}`;
            const isRequired = q.validation?.rq || q.required;
            const isEmpty = !answer || (typeof answer === "string" && answer.trim() === "");
            const validation = getQuestionValidation(q, answer, true);

            if (isRequired && isEmpty) {
                missingFields.push(
                    typeof answer === "string" && answer.length > 0 && validation.hasError
                        ? validation.message || displayLabel
                        : displayLabel
                );
            } else if (!isEmpty && validation.hasError) {
                missingFields.push(validation.message || `${displayLabel} is invalid.`);
            }
        });

        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }

        // Format answers for Jira
        const answers: Record<string, any> = {};
        Object.keys(questions).forEach((qId) => {
            const q = questions[qId];
            if (shouldSkipLegacyAddress(q)) return;
            const val = dynamicAnswers[qId];
            if (val === undefined || val === null || val === "") return;
            const formatted = toFormAnswer(q, typeof val === "string" ? val : String(val));
            if (formatted) answers[qId] = formatted;
        });

        const trainingPayload = {
            serviceDeskId: serviceDeskId,
            requestTypeId: requestTypeId,
            requestFieldValues: {
                summary: summary,
                training_product: isProductFromOptions ? { id: product } : { value: product },
                ...(orgId ? { organizations: [parseInt(orgId.toString(), 10)] } : {}),
            },
            form: {
                answers,
            },
            ...(jiraAccountId ? { raiseOnBehalfOf: jiraAccountId } : {}),
            agreementVersion: agreementVersion,
            agreementTimeZone: requesterTimeZone(),
        };

        const result = await createTrainingRequest(trainingPayload);

        if (result && result.success !== false) {
            const issueKey = result.issueKey || result.data?.issueKey || result.issue_key || result.key || result.ticket?.key;

            // The backend writes the agreement comment; only an older backend leaves it to the browser.
            if (issueKey && !("agreementCommentPosted" in result)) {
                const userEmail = user?.email || user?.username || "";
                let commentTimestamp = agreementTimestamp;
                if (result.ticketCreatedAt) {
                    const normalizedIso = result.ticketCreatedAt.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
                    const ticketCreatedDate = new Date(normalizedIso);
                    if (!isNaN(ticketCreatedDate.getTime())) {
                        commentTimestamp = formatAgreementTimestamp(ticketCreatedDate);
                    }
                }

                const commentText = `${userEmail} accepted the Non-Disclosure Agreement on ${commentTimestamp} (Agreement Version: ${agreementVersion})`;
                try {
                    await addComment(issueKey, commentText, undefined, true);
                } catch (commentErr) {
                    console.error("Failed to submit agreement acceptance comment:", commentErr);
                }
            }

            trackDatadogAction(RUM_ACTION_EVENTS.TRAINING_TICKET_CREATED, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_product: product,
                ticket_summary: summary,
                ticket_key: issueKey,
            });
            trackDatadogAction(RUM_ACTION_EVENTS.TRAINING_TICKET_STATE, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: issueKey,
                ticket_status: "New",
                ticket_priority: "Medium",
                ticket_updated_duration: 0,
            });

            showToast(
                <span>
                    Online training request created successfully:{" "}
                    {issueKey ? (
                        <a href={`/tickets/${issueKey}`} className="underline font-bold hover:text-blue-200 transition-colors">
                            {issueKey}
                        </a>
                    ) : (
                        ""
                    )}
                </span>,
                "success"
            );
            router.push("/tickets");
        } else {
            const errorMessage =
                result?.error ||
                result?.message ||
                createError ||
                "We're experiencing technical difficulties. Please try again in a few minutes.";
            showToast(errorMessage, "error");
            trackDatadogError(errorMessage, {
                page: window.location.pathname,
                feature: "tickets",
                action: "training_ticket_failed",
                ticket_product: product,
                ticket_summary: summary,
            });
        }
    };

    const renderDynamicField = (qId: string) => {
        const q = formDesign.questions[qId];
        const value = dynamicAnswers[qId];
        const isRequired = q.validation?.rq || q.required;

        let displayLabel = q.description || q.label;
        if (q.label && q.description && q.label !== q.description) {
            displayLabel = `[${q.label}] ${q.description}`;
        }

        const handleChange = (val: any) => {
            setDynamicAnswers((prev) => {
                const next = { ...prev, [qId]: val };
                const labelNorm = normalizeQuestionLabel(q).toLowerCase();

                // Auto-sync Effective Date and Expiration Date (7 years minus 1 day).
                // Once Effective Date has been manually changed to differ from Start Date,
                // Expiration Date derives from Effective Date rather than Start Date.
                if (labelNorm.includes("start date")) {
                    const effQId = findQuestionIdByLabel(["effective date"]);
                    const expQId = findQuestionIdByLabel(["expiration date"]);
                    const effFollowsStart = !effQId || !prev[effQId] || prev[effQId] === prev[qId];
                    if (effQId && effFollowsStart) {
                        next[effQId] = val;
                    }
                    if (expQId && effFollowsStart) {
                        next[expQId] = val ? computeExpirationDate(val) : "";
                    }
                } else if (labelNorm === "effective date") {
                    const expQId = findQuestionIdByLabel(["expiration date"]);
                    if (expQId) {
                        next[expQId] = val ? computeExpirationDate(val) : "";
                    }
                }

                return next;
            });
        };

        const label = normalizeQuestionLabel(q);
        const characterLimit = getCharacterLimitForQuestion(q);
        const valueLength = typeof value === "string" ? value.length : 0;
        const questionValidation = getQuestionValidation(q, value);

        if (q.type === "da" || q.type === "date") {
            let dateObj = undefined;
            if (value && typeof value === "string") {
                const parts = value.split("-");
                if (parts.length === 3) {
                    dateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                }
            }

            return (
                <div key={qId} className="flex flex-col gap-1.5">
                    <Label required={isRequired}>{displayLabel}</Label>
                    <DatePicker
                        value={dateObj}
                        onChange={(date) => {
                            if (date) {
                                const year = date.getFullYear();
                                const month = String(date.getMonth() + 1).padStart(2, "0");
                                const day = String(date.getDate()).padStart(2, "0");
                                handleChange(`${year}-${month}-${day}`);
                            } else {
                                handleChange("");
                            }
                        }}
                    />
                </div>
            );
        }

        if (q.type === "rt" || q.type === "tl" || q.type === "paragraph") {
            return (
                <div key={qId} className="flex flex-col gap-2">
                    <Label required={isRequired}>{displayLabel}</Label>
                    <RichTextEditor
                        value={value || ""}
                        onChange={handleChange}
                        placeholder={`Enter ${displayLabel}...`}
                        hideAttachments={true}
                    />
                </div>
            );
        }

        if (label === "Company/Institution Phone Number") {
            return (
                <PhoneNumberInput
                    key={qId}
                    label={displayLabel}
                    required={isRequired}
                    value={typeof value === "string" ? value : ""}
                    onChange={handleChange}
                    error={questionValidation.hasError ? questionValidation.message : undefined}
                />
            );
        }

        return (
            <div key={qId} className="flex flex-col gap-2">
                {characterLimit ? (
                    <div className="flex justify-between items-center gap-2">
                        <Label required={isRequired}>{displayLabel}</Label>
                        <span
                            className={`text-xs ${valueLength > characterLimit
                                ? "text-red-500 font-medium"
                                : "text-neutral-500 dark:text-neutral-400"
                                }`}
                        >
                            {valueLength}/{characterLimit}
                        </span>
                    </div>
                ) : (
                    <Label required={isRequired}>{displayLabel}</Label>
                )}
                <Input
                    type="text"
                    placeholder={`Enter ${displayLabel}`}
                    value={value || ""}
                    onChange={(e) => handleChange(e.target.value)}
                    error={
                        questionValidation.hasError
                            ? questionValidation.message
                            : characterLimit && valueLength > characterLimit
                                ? `${displayLabel} can't exceed ${characterLimit} characters.`
                                : undefined
                    }
                />
            </div>
        );
    };

    const renderAgreementCheckbox = () => (
        <div key="training-agreement-section" className="mb-2 p-4 bg-white dark:bg-neutral-50 border border-border rounded-xl shadow-sm w-full lg:w-1/2">
            <Checkbox
                id="training-agreement-checkbox"
                checked={agreementChecked}
                onChange={(checked) => {
                    if (checked && !agreementChecked) {
                        openAgreementModal();
                        return;
                    }
                    setAgreementChecked(checked);
                }}
                label={
                    <span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
                        WE ACKNOWLEDGE AND AGREE to the terms of the{" "}
                        <button
                            type="button"
                            onClick={handleOpenAgreement}
                            className="underline text-brand-primary font-bold hover:text-brand-primary/80 transition-colors focus:outline-none"
                        >
                            Non-Disclosure Agreement
                        </button>
                        .
                    </span>
                }
            />
        </div>
    );

    const renderSingleColumnFields = (qIds: string[]) => {
        const elements: React.ReactNode[] = [];
        const renderedQIds = new Set<string>();
        let agreementRendered = false;

        const renderFieldWithWrapper = (qId: string) => {
            const q = formDesign.questions[qId];
            if (!q || shouldSkipLegacyAddress(q)) return [];

            const isComments = normalizeQuestionLabel(q).toLowerCase() === "comments";
            const fragments: React.ReactNode[] = [];

            if (isComments && !agreementRendered) {
                fragments.push(renderAgreementCheckbox());
                agreementRendered = true;
            }

            const isFullWidth = ["rt", "tl", "paragraph"].includes(q.type);
            const baseWidthClass = isFullWidth ? "w-full" : "w-full lg:w-1/2";

            fragments.push(
                <div key={qId} className={baseWidthClass}>
                    {renderDynamicField(qId)}
                </div>
            );

            return fragments;
        };

        if (formDesign?.layout?.[0]?.content) {
            formDesign.layout[0].content.forEach((item: any) => {
                if (item.type === "extension" && item.attrs?.parameters?.id) {
                    const qId = item.attrs.parameters.id.toString();
                    if (formDesign.questions[qId] && !renderedQIds.has(qId)) {
                        elements.push(...renderFieldWithWrapper(qId));
                        renderedQIds.add(qId);
                    }
                }
            });
        }

        qIds.forEach((qId) => {
            if (!renderedQIds.has(qId)) {
                elements.push(...renderFieldWithWrapper(qId));
                renderedQIds.add(qId);
            }
        });

        // Fallback: If no comments field was found, render agreement at the end
        if (!agreementRendered) {
            elements.push(renderAgreementCheckbox());
        }

        return elements;
    };

    const actionsContent = (
        <>
            <Button
                variant="ghost"
                onClick={() => router.push("/tickets")}
                disabled={isSubmitting}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                Cancel
            </Button>
            <Button
                variant="primary"
                onClick={handleSubmit}
                disabled={isSubmitting || !isFormValid()}
                className="px-4 sm:px-5 flex-1 sm:flex-none"
            >
                {isSubmitting ? (
                    <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Creating...
                    </>
                ) : (
                    "Create Request"
                )}
            </Button>
        </>
    );

    if (isSessionLoading || isDataFetching) {
        return (
            <div className="flex h-screen items-center justify-center bg-neutral-10">
                <Loader2 className="h-8 w-8 animate-spin text-brand-primary" />
            </div>
        );
    }

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">
                <SectionHeader
                    title="Create On-Line Training Request"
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

                <Form layout="vertical" className="max-w-[1240px] mx-auto">
                    <Title level={3} className="mb-8 font-normal text-text-body">
                        Welcome! You can raise a request for ASIP Designer Training access using the options provided.
                    </Title>

                    {formLoadError ? (
                        <div
                            role="alert"
                            className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm max-w-2xl"
                        >
                            {formLoadError}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-6 w-full">
                            {/* Training Request Product */}
                            <div className="w-full lg:w-1/2 flex flex-col gap-2">
                                <Label required>Training Request Product</Label>
                                <Select
                                    placeholder="Select a product"
                                    value={product}
                                    onValueChange={setProduct}
                                    options={productOptions}
                                    additionalClassName="w-full"
                                />
                            </div>

                            {/* Summary */}
                            <div className="w-full lg:w-1/2 flex flex-col gap-2">
                                <div className="flex justify-between items-center">
                                    <Label required>Summary</Label>
                                    <span
                                        className={`text-xs ${summary.length > 255
                                            ? "text-red-500 font-medium"
                                            : "text-neutral-500 dark:text-neutral-400"
                                            }`}
                                    >
                                        {summary.length}/255
                                    </span>
                                </div>
                                <Input
                                    placeholder="Brief summary of your request"
                                    value={summary}
                                    onChange={(e) => setSummary(e.target.value)}
                                    error={summary.length > 255 ? "Summary can't exceed 255 characters." : undefined}
                                />
                            </div>

                            {/* All dynamic ProForma fields rendered in single column */}
                            {formDesign && renderSingleColumnFields(sortedQIds)}
                        </div>
                    )}
                </Form>
            </div>

            {/* Mobile Fixed Bottom Action Bar */}
            {!isSessionLoading && !isDataFetching && (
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

            {/* Non-Disclosure Agreement Modal */}
            <TrainingNDAModal
                isOpen={isAgreementModalOpen}
                onClose={() => setIsAgreementModalOpen(false)}
                onAccept={handleAcceptAgreement}
                version={agreementVersion || undefined}
            />
        </div>
    );
}
