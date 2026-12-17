"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";
import { useTicketService } from "@/hooks/useTicketService";
import { ChevronDown, Loader2, HelpCircle, Copy, Check } from "lucide-react";
import { SectionHeader } from "../layout/SectionHeader";
import {
    Button,
    Input,
    Select,
    Form,
    Title,
    Text,
    Label,
    Logo,
    Grid, Flex,
    Modal,
    Tooltip,
    Checkbox
} from "../ui";
import { Breadcrumb, BreadcrumbItem, BreadcrumbSeparator } from "../ui/Breadcrumb/Breadcrumb";
import { DatePicker } from "../ui/DatePicker/DatePicker";
import { RadioGroup } from "../ui/Radio/Radio";
import { useToast } from "../ui/Toast/Toast";
import { RichTextEditor } from "../ui/RichTextEditor/RichTextEditor";
import { trackDatadogAction, trackDatadogError } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import {
    getJiraLicenseTypeValue,
    getLicenseSpecs,
    getLicenseTypeOptionsForProduct,
    isSpecialMetaWareEvalProduct,
} from "@/utils/licenseUtils";
import { EvaluationAgreementModal } from "./EvaluationAgreementModal";
import { PhoneNumberInput } from "./PhoneNumberInput";
import { http } from "@/lib/http";
import {
    getCharacterLimitForQuestion,
    getQuestionValidation,
    isLegacyCompanyAddressQuestion,
    isRestrictedOsProduct,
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

export default function CreateEvalTicketClient() {
    const router = useRouter();
    const { fetchOrganizationList, fetchAccountType, fetchAllOrganizations, fetchEvalProductOptions, fetchJiraConfig, fetchEvalFormDesign, fetchEvalEligibility } = useTicketOptions();
    const { user, loading: isSessionLoading } = useUserSession();
    const { createEvalRequest, addComment, loading: isSubmitting, error: createEvalError } = useTicketService();
    const { showToast } = useToast();

    const [isEligibilityChecked, setIsEligibilityChecked] = useState(false);
    const [isEligible, setIsEligible] = useState(false);

    const [orgName, setOrgName] = useState("");
    const [accountType, setAccountType] = useState<string>("external");
    const [orgId, setOrgId] = useState<string>("");
    const [jiraAccountId, setJiraAccountId] = useState<string>("");
    const [isDataFetching, setIsDataFetching] = useState(false);

    // Form fields
    const [product, setProduct] = useState("");
    const [summary, setSummary] = useState("");
    const [licenseType, setLicenseType] = useState("");
    const [productOptions, setProductOptions] = useState<{ value: string; label: string }[]>([]);
    const [serviceDeskId, setServiceDeskId] = useState<string>("");
    const [requestTypeId, setRequestTypeId] = useState<string>("");
    const [formDesign, setFormDesign] = useState<any>(null);
    const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, any>>({});

    const [isHostIdModalOpen, setIsHostIdModalOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<"methodA" | "methodB" | "methodC">("methodA");
    const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

    // Agreement States
    const [agreementChecked, setAgreementChecked] = useState(false);
    const [hasOpenedAgreement, setHasOpenedAgreement] = useState(false);
    const [agreementTimestamp, setAgreementTimestamp] = useState<string>("");
    const [isAgreementModalOpen, setIsAgreementModalOpen] = useState(false);
    const [agreementVersion, setAgreementVersion] = useState<string>("May 29, 2026");

    useEffect(() => {
        http.get("/api/jira/evaluation-agreement")
            .then((res) => {
                if (!res.ok) throw new Error("Failed to load agreement version");
                return res.json();
            })
            .then((data) => {
                if (data && data.version) {
                    setAgreementVersion(data.version);
                }
            })
            .catch((err) => console.error("Failed to load latest agreement version:", err));
    }, []);

    useEffect(() => {
        if (isSessionLoading) return;

        fetchEvalEligibility()
            .then((eligibility) => {
                if (!eligibility?.canCreateEval) {
                    showToast("You are not authorized to create an Eval License Request", "error");
                    router.replace("/tickets");
                    return;
                }
                setIsEligible(true);
            })
            .catch(() => {
                showToast("Could not verify Eval License Request access", "error");
                router.replace("/tickets");
            })
            .finally(() => {
                setIsEligibilityChecked(true);
            });
    }, [isSessionLoading, fetchEvalEligibility, router, showToast]);

    const openAgreementModal = () => {
        setHasOpenedAgreement(true);
        if (!agreementTimestamp) {
            setAgreementTimestamp(formatAgreementTimestamp(new Date()));
        }
        setIsAgreementModalOpen(true);
    };

    const handleOpenAgreement = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        openAgreementModal();
    };

    const handleAcceptAgreement = () => {
        setHasOpenedAgreement(true);
        setAgreementChecked(true);
        /* istanbul ignore next -- agreementTimestamp is always initialized when opening the modal */
        if (!agreementTimestamp) {
            setAgreementTimestamp(formatAgreementTimestamp(new Date()));
        }
        setIsAgreementModalOpen(false);
    };

    const handleCopyCommand = (command: string) => {
        navigator.clipboard.writeText(command);
        setCopiedCommand(command);
        setTimeout(() => setCopiedCommand(null), 2000);
    };

    const selectedProductLabel = React.useMemo(() => {
        return productOptions.find(opt => opt.value === product)?.label || product;
    }, [product, productOptions]);

    const defaultLicenseType = React.useMemo(() => {
        return getJiraLicenseTypeValue(selectedProductLabel);
    }, [selectedProductLabel]);

    const isLicenseTypeEditable = React.useMemo(() => {
        return isSpecialMetaWareEvalProduct(selectedProductLabel);
    }, [selectedProductLabel]);

    const licenseTypeOptions = React.useMemo(() => {
        return getLicenseTypeOptionsForProduct(selectedProductLabel).map((value) => ({ value, label: value }));
    }, [selectedProductLabel]);

    const previousProductRef = useRef("");

    useEffect(() => {
        if (!selectedProductLabel) {
            setLicenseType("");
            previousProductRef.current = "";
            return;
        }

        if (previousProductRef.current !== selectedProductLabel) {
            setLicenseType(defaultLicenseType);
            previousProductRef.current = selectedProductLabel;
        }
    }, [defaultLicenseType, selectedProductLabel]);

    const licenseSpecs = React.useMemo(() => {
        return getLicenseSpecs(selectedProductLabel);
    }, [selectedProductLabel]);

    const [durationDays, setDurationDays] = useState("30");
    const isBuApprovalUser = (process.env.NEXT_PUBLIC_BU_APPROVAL_USERS || "")
        .split(",")
        .map(u => u.trim().toLowerCase())
        .filter(Boolean)
        .includes((user?.username || "").toLowerCase());

    useEffect(() => {
        setDurationDays(String(parseInt(licenseSpecs.duration, 10) || 30));
    }, [licenseSpecs.duration]);

    const renderDurationSpec = () => (
        <div key="spec-duration" className={`flex flex-col gap-2 ${isBuApprovalUser ? "" : "opacity-60"}`}>
            <Label>License Duration</Label>
            <Input
                type={isBuApprovalUser ? "number" : "text"}
                min={1}
                value={isBuApprovalUser ? durationDays : licenseSpecs.duration}
                onChange={(e) => setDurationDays(e.target.value)}
                disabled={!isBuApprovalUser}
                className={!isBuApprovalUser ? "bg-neutral-50 cursor-not-allowed" : undefined}
            />
        </div>
    );

    const renderOtherSpecs = () => (
        <>
            <div key="spec-quantity" className="flex flex-col gap-2 opacity-60">
                <Label>License Quantity</Label>
                <Input value={licenseSpecs.quantity} disabled className="bg-neutral-50 cursor-not-allowed" />
            </div>
            <div key="spec-type" className="flex flex-col gap-2">
                <Label>License Type</Label>
                {isLicenseTypeEditable ? (
                    <Select
                        placeholder="Select License Type"
                        value={licenseType || defaultLicenseType}
                        onValueChange={setLicenseType}
                        options={licenseTypeOptions}
                        additionalClassName="w-full"
                    />
                ) : (
                    <Input
                        value={licenseSpecs.type}
                        disabled
                        className="bg-neutral-50 cursor-not-allowed"
                    />
                )}
            </div>
            <div key="spec-use" className="flex flex-col gap-2 opacity-60">
                <Label>License Use</Label>
                <Input value={licenseSpecs.use} disabled className="bg-neutral-50 cursor-not-allowed" />
            </div>
        </>
    );



    const { sortedQIds, splitIdx } = React.useMemo(() => {
        if (!formDesign) return { sortedQIds: [], splitIdx: 0 };

        const getLayoutIds = (design: any): string[] => {
            if (!design || !design.layout || !design.layout[0] || !design.layout[0].content) return [];
            return design.layout[0].content
                .filter((item: any) => item.type === "extension" && item.attrs?.parameters?.id)
                .map((item: any) => item.attrs.parameters.id.toString());
        };

        const layoutIds = getLayoutIds(formDesign);
        const allIds = Object.keys(formDesign.questions || {});

        const sorted = allIds.sort((aId, bId) => {
            const idxA = layoutIds.indexOf(aId);
            const idxB = layoutIds.indexOf(bId);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return 0;
        });

        // Split logic: using layout order (7 is typically the start of business details)
        const technicalIdx = sorted.findIndex(id => formDesign.questions[id].label === "7");
        const split = technicalIdx !== -1 ? technicalIdx : Math.ceil(sorted.length / 2);

        return { sortedQIds: sorted, splitIdx: split };
    }, [formDesign]);

    useEffect(() => {
        // Use startsWith() so that products remain recognised after name suffixes are appended
        // (e.g. "ASIP Programmer for VPU_Orin (G133-0)", "ARC nSIM Free (xxxx-0)").
        if (isRestrictedOsProduct(selectedProductLabel)) {
            const osQId = Object.keys(formDesign?.questions || {}).find(
                id => formDesign.questions[id].label === "Operating System"
            );
            if (osQId && dynamicAnswers[osQId] === "Windows") {
                setDynamicAnswers(prev => ({ ...prev, [osQId]: "" }));
            }
        }
    }, [selectedProductLabel, formDesign, dynamicAnswers]);

    useEffect(() => {
        if (!isSessionLoading && user?.username) {
            const loadOrgData = async () => {
                setIsDataFetching(true);
                try {
                    // Fetch Jira config first
                    const config = await fetchJiraConfig();
                    let evalReqId = "";
                    if (config) {
                        if (config.service_desk_id) setServiceDeskId(config.service_desk_id);
                        if (config.eval_request_type_id) {
                            evalReqId = config.eval_request_type_id;
                            setRequestTypeId(evalReqId);
                        }
                    }

                    const [globalOrgs, type, productOpts, design] = await Promise.all([
                        fetchAllOrganizations(),
                        fetchAccountType(user.username),
                        evalReqId ? fetchEvalProductOptions(evalReqId) : Promise.resolve([]),
                        evalReqId ? fetchEvalFormDesign(evalReqId) : Promise.resolve(null)
                    ]);

                    if (productOpts && productOpts.length > 0) {
                        setProductOptions(productOpts);
                    }

                    try {
                        const pendingProduct = sessionStorage.getItem("pendingEvalProduct");
                        const pendingSummary = sessionStorage.getItem("pendingEvalSummary");
                        sessionStorage.removeItem("pendingEvalProduct");
                        sessionStorage.removeItem("pendingEvalSummary");

                        if (pendingSummary) {
                            setSummary(pendingSummary.slice(0, 255));
                        }
                        if (pendingProduct && productOpts && productOpts.length > 0) {
                            const matchedOption = productOpts.find(
                                (opt) => opt.label === pendingProduct
                            );
                            if (matchedOption) {
                                setProduct(matchedOption.value);
                            }
                        }
                    } catch {
                    }

                    if (design) {
                        setFormDesign(design);
                        // Initialize dynamicAnswers
                        const initialAnswers: Record<string, any> = {};
                        Object.keys(design.questions || {}).forEach(qId => {
                            initialAnswers[qId] = "";
                        });

                        const ipQId = Object.keys(design.questions || {}).find(id => {
                            const q = design.questions[id];
                            return (q.label || q.description || "").toLowerCase().includes("ip geolocation");
                        });
                        if (ipQId) {
                            try {
                                const ipRes = await fetch("/api/ip");
                                if (ipRes.ok) {
                                    const { location } = await ipRes.json();
                                    if (location) {
                                        initialAnswers[ipQId] = location;
                                    }
                                }
                            } catch { }
                        }

                        setDynamicAnswers(initialAnswers);
                    }

                    if (type.userCategory) setAccountType(type.userCategory);

                    // Resolve accountId — use the one from account-type response
                    const resolvedAccountId = type.accountId || "";
                    if (resolvedAccountId) setJiraAccountId(resolvedAccountId);

                    // Fetch the logged-in user's org IDs using the same method as the support request
                    const identifier = resolvedAccountId || user.username;
                    const orgIds = await fetchOrganizationList(identifier);

                    if (orgIds && orgIds.length > 0) {
                        const firstOrgId = orgIds[0].toString();
                        setOrgId(firstOrgId);

                        // Resolve the org name from the global org list by matching the ID
                        const matchedOrg = (globalOrgs || []).find(
                            (o: { value: string; label: string }) => o.value === firstOrgId
                        );
                        setOrgName(matchedOrg?.label || "");
                    }
                } catch (err) {
                    console.error("Error fetching organization data:", err);
                } finally {
                    setIsDataFetching(false);
                }
            };
            loadOrgData();
        }
    }, [isSessionLoading, user, fetchAllOrganizations, fetchAccountType, fetchOrganizationList, fetchEvalProductOptions, fetchEvalFormDesign, fetchJiraConfig]);

    const handleCreateEvalTicket = async () => {
        const missingFields: string[] = [];

        // Helper to check if RichTextEditor content is actually empty
        const isRichTextEmpty = (html: string) => {
            if (!html || html.trim() === "" || html.trim() === "<p></p>") return true;
            const tmp = document.createElement("DIV");
            tmp.innerHTML = html;
            const text = (tmp.textContent || tmp.innerText || "").trim();
            return text === "";
        };

        const selectedLicenseType = (licenseType || defaultLicenseType || "").trim();

        if (!product) missingFields.push("Eval License Product");
        if (!summary.trim()) {
            missingFields.push("Summary");
        } else if (summary.length > 255) {
            missingFields.push("Summary (can't exceed 255 characters)");
        }
        if (!selectedLicenseType) missingFields.push("License Type");
        if (!agreementChecked) missingFields.push("Software Evaluation Agreement (You must check the agreement checkbox)");

        // Validate dynamic fields (following UI order)
        const questions = formDesign?.questions || {};

        const durationNumber = Number(durationDays);
        if (!durationDays.trim() || isNaN(durationNumber) || durationNumber <= 0) {
            missingFields.push("License Duration");
        }

        sortedQIds.forEach(qId => {
            const q = questions[qId];
            if (isLegacyCompanyAddressQuestion(q)) return;
            const answer = dynamicAnswers[qId];

            // Extract a concise, meaningful label from description or label
            let displayLabel = q.description || q.label || `Field ${qId}`;
            if (displayLabel.includes(".") && displayLabel.length > 60) {
                // If it's a long sentence, try to take the first part before the first period if it's substantial
                const firstSentence = displayLabel.split(".")[0].trim();
                if (firstSentence.length > 20) {
                    displayLabel = firstSentence;
                }
            }
            // Truncate if still too long
            if (displayLabel.length > 70) {
                displayLabel = displayLabel.substring(0, 67) + "...";
            }

            const validationLabel = q.label && q.label.length < 5 ? `[${q.label}] ${displayLabel}` : displayLabel;

            const isRequired = q.validation?.rq || q.required || q.label === "Operating System";
            const isEmpty = !answer ||
                (typeof answer === "string" && (answer.trim() === "" || isRichTextEmpty(answer)));
            const validation = getQuestionValidation(q, answer, true);

            if (isRequired && isEmpty) {
                missingFields.push(
                    typeof answer === "string" && answer.length > 0 && validation.hasError
                        ? (validation.message || validationLabel)
                        : validationLabel
                );
            } else if (!isEmpty) {
                if (validation.hasError) {
                    missingFields.push(validation.message || `${validationLabel} is invalid.`);
                }
            }
        });

        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }


        // Format answers for Jira
        const answers: Record<string, any> = {};
        Object.keys(questions).forEach(qId => {
            const q = questions[qId];
            if (isLegacyCompanyAddressQuestion(q)) return;
            const val = dynamicAnswers[qId];

            if (val === undefined || val === null || val === "") return;
            const formatted = toFormAnswer(q, typeof val === "string" ? val : String(val));
            if (formatted) answers[qId] = formatted;
        });

        const evalData = {
            serviceDeskId: serviceDeskId,
            requestTypeId: requestTypeId,
            requestFieldValues: {
                summary: summary,
                eval_product: { id: product },
                eval_duration: durationNumber,
                ...(orgId ? { organizations: [parseInt(orgId.toString(), 10)] } : {})
            },
            licenseType: selectedLicenseType,
            form: {
                answers
            },
            ...(jiraAccountId ? { raiseOnBehalfOf: jiraAccountId } : {}),
            agreementVersion: agreementVersion
        };

        const result = await createEvalRequest(evalData);
        if (result && result.success !== false) {
            // JSM API returns issueKey in data.issueKey, standard Jira might use key or issue_key
            const issueKey = result.data?.issueKey || result.issue_key || result.key || result.ticket?.key;

            if (issueKey) {
                const userEmail = user?.email || user?.username || "";

                // Prefer the ticket's own created time (from Jira) so the comment
                // matches the audit log exactly; fall back to the timestamp
                // captured when the user accepted the agreement if it's unavailable.
                let commentTimestamp = agreementTimestamp;
                if (result.ticketCreatedAt) {
                    const normalizedIso = result.ticketCreatedAt.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
                    const ticketCreatedDate = new Date(normalizedIso);
                    if (!isNaN(ticketCreatedDate.getTime())) {
                        commentTimestamp = formatAgreementTimestamp(ticketCreatedDate);
                    }
                }

                const commentText = `${userEmail} accepted the Software Evaluation Agreement on ${commentTimestamp} (Agreement Version: ${agreementVersion})`;
                try {
                    await addComment(issueKey, commentText, undefined, true);
                } catch (commentErr) {
                    console.error("Failed to submit agreement acceptance comment:", commentErr);
                }
            }

            trackDatadogAction(RUM_ACTION_EVENTS.EVAL_TICKET_CREATED, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_product: product,
                ticket_summary: summary,
                ticket_key: issueKey,
            })
            trackDatadogAction(RUM_ACTION_EVENTS.EVAL_TICKET_STATE, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: issueKey,
                ticket_status: "New",
                ticket_priority: "Medium",
                ticket_updated_duration: 0
            })
            showToast(
                <span>
                    Evaluation request created successfully: {issueKey ? (
                        <a href={`/tickets/${issueKey}`} className="underline font-bold hover:text-blue-200 transition-colors">
                            {issueKey}
                        </a>
                    ) : ""}
                </span>,
                "success"
            );
            router.push("/tickets");
        } else {
            showToast(result?.message || createEvalError || "We're experiencing technical difficulties. Please try again in a few minutes.", "error");
            trackDatadogError(createEvalError, {
                page: window.location.pathname,
                feature: "tickets",
                action: "eval_ticket_failed",
                ticket_product: product,
                ticket_summary: summary,
            })
        }
    };

    const renderDynamicField = (qId: string) => {
        const q = formDesign.questions[qId];
        const value = dynamicAnswers[qId];
        // Explicit requirement check for UI asterisk (sync with validation logic)
        const isRequired = q.validation?.rq || q.required || q.label === "Operating System";

        // Improve label logic: Prefer description if label is a number or short code
        let displayLabel = q.description || q.label;
        // If they are different, show the label as a prefix (like [1] or [4a])
        if (q.label && q.description && q.label !== q.description) {
            displayLabel = `[${q.label}] ${q.description}`;
        }

        const handleChange = (val: any) => {
            setDynamicAnswers(prev => ({ ...prev, [qId]: val }));
        };

        const label = normalizeQuestionLabel(q);
        const characterLimit = getCharacterLimitForQuestion(q);
        const valueLength = typeof value === "string" ? value.length : 0;
        const questionValidation = getQuestionValidation(q, value);

        if (q.type === "cs" || q.type === "choice") {
            const options = (q.choices || []).map((c: any) => ({ value: c.label, label: c.label }));
            const firstCsId = sortedQIds.find(id => {
                const item = formDesign.questions[id];
                return item && (item.type === "cs" || item.type === "choice");
            });
            const isFirstCs = qId === firstCsId;

            return (
                <>
                    {isFirstCs && (
                        <div className="mb-6 p-4 bg-white dark:bg-neutral-50 border border-border rounded-xl shadow-sm w-full lg:w-1/2">
                            <Checkbox
                                id="eval-agreement-checkbox"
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
                                            Software Evaluation Agreement
                                        </button>
                                        .
                                    </span>
                                }
                            />
                        </div>
                    )}
                    <div key={qId} className="flex flex-col gap-2 pt-2">
                        <Label required={isRequired}>
                            {displayLabel}
                        </Label>
                        <RadioGroup
                            options={options}
                            value={value}
                            onChange={handleChange}
                            direction="horizontal"
                        />
                    </div>
                </>
            );
        }

        if (q.type === "cd") {
            let options = (q.choices || []).map((c: any) => ({ value: c.label, label: c.label }));

            // Restricted product check for Operating System.
            // Use startsWith() so that products remain recognised after name suffixes are appended
            // (e.g. "ASIP Programmer for VPU_Orin (G133-0)", "ARC nSIM Free (xxxx-0)").
            if (q.label === "Operating System" && isRestrictedOsProduct(selectedProductLabel)) {
                options = options.filter((opt: { label: string }) => opt.label !== "Windows");
            }

            return (
                <div key={qId} className="flex flex-col gap-2">
                    <Label required={isRequired}>{displayLabel}</Label>
                    <Select additionalClassName="w-full" placeholder={`Select ${displayLabel}`} value={value} onValueChange={handleChange} options={options} />
                </div>
            );
        }

        if (q.type === "da" || q.type === "date") {
            let dateObj = undefined;
            if (value && typeof value === 'string') {
                // Parse the YYYY-MM-DD string into a local date to avoid timezone shifts
                const parts = value.split('-');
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
                                // Extract local date components to avoid toISOString() converting to UTC and shifting the day
                                const year = date.getFullYear();
                                const month = String(date.getMonth() + 1).padStart(2, '0');
                                const day = String(date.getDate()).padStart(2, '0');
                                handleChange(`${year}-${month}-${day}`);
                            /* istanbul ignore next */
                            } else {
                                /* istanbul ignore next */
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
                        value={value}
                        onChange={handleChange}
                        placeholder={`Enter ${displayLabel}...`}
                        hideAttachments={true}
                    />
                </div>
            );
        }

        // Host ID — custom label row with Tooltip + HelpCircle icon
        if (label === "Host ID") {
            const hostValueLength = typeof value === "string" ? value.length : 0;
            const hostError = hostValueLength > 255 ? "Host ID can't exceed 255 characters." : undefined;

            return (
                <div key={qId} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                            <Label required={isRequired}>{displayLabel}</Label>
                            <Tooltip content="Click to learn how to find your Host ID">
                                <button
                                    type="button"
                                    onClick={() => setIsHostIdModalOpen(true)}
                                    className="text-neutral-400 hover:text-brand-primary transition-colors focus:outline-none p-0.5 rounded hover:bg-neutral-50 dark:hover:bg-neutral-100 flex items-center justify-center"
                                    aria-label="How to find Host ID"
                                >
                                    <HelpCircle className="w-5 h-5" />
                                </button>
                            </Tooltip>
                        </div>
                        <span className={`text-xs ${hostValueLength > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                            {hostValueLength}/255
                        </span>
                    </div>
                    <Input
                        placeholder={`Enter ${displayLabel}`}
                        value={value || ""}
                        onChange={(e) => handleChange(e.target.value)}
                        error={hostError}
                    />
                </div>
            );
        }

        if (label === "Company/Institution Phone Number") {
            return (
                <PhoneNumberInput
                    label={displayLabel}
                    required={isRequired}
                    value={typeof value === "string" ? value : ""}
                    onChange={handleChange}
                    error={questionValidation.hasError ? questionValidation.message : undefined}
                />
            );
        }

        if (label.toLowerCase().includes("ip geolocation")) {
            return (
                <div key={qId} className="flex flex-col gap-2 opacity-60">
                    <Label>{displayLabel}</Label>
                    <Input
                        type="text"
                        value={value || ""}
                        disabled
                        className="bg-neutral-50 cursor-not-allowed"
                        onChange={() => { }}
                    />
                </div>
            );
        }

        const inputType = "text";

        return (
            <div key={qId} className="flex flex-col gap-2">
                {characterLimit ? (
                    <div className="flex justify-between items-center gap-2">
                        <Label required={isRequired}>{displayLabel}</Label>
                        <span className={`text-xs ${valueLength > characterLimit ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                            {valueLength}/{characterLimit}
                        </span>
                    </div>
                ) : (
                    <Label required={isRequired}>{displayLabel}</Label>
                )}
                <Input
                    type={inputType}
                    placeholder={`Enter ${displayLabel}`}
                    value={value || ""}
                    onChange={(e) => handleChange(e.target.value)}
                    error={questionValidation.hasError ? questionValidation.message : (characterLimit && valueLength > characterLimit ? `${displayLabel} can't exceed ${characterLimit} characters.` : undefined)}
                />
            </div>
        );
    };

    // ── isTextarea: true for rich-text / paragraph / textarea types ───
    // Dead/unreferenced helper:
    // const isTextareaField = (qId: string): boolean => {
    //     if (!formDesign?.questions[qId]) return false;
    //     const type = formDesign.questions[qId].type;
    //     return type === "rt" || type === "tl" || type === "paragraph";
    // };

    // ── renderSingleColumnFields: renders fields in a single column in sequential order ───
    const renderSingleColumnFields = (qIds: string[]) => {
        const elements: React.ReactNode[] = [];
        const renderedQIds = new Set<string>();

        const renderFieldWithWrapper = (qId: string) => {
            const q = formDesign.questions[qId];
            if (!q || isLegacyCompanyAddressQuestion(q)) return [];
            const label = q.label;

            const isFullWidth = ["rt", "tl", "paragraph", "cs", "choice"].includes(q.type);
            const baseWidthClass = isFullWidth ? "w-full" : "w-full lg:w-1/2";

            const isSection6Child = ["6a", "6b", "6c", "6d", "6e"].includes(label);
            const wrapperClass = isSection6Child ? `${baseWidthClass} ml-6` : baseWidthClass;

            const fragments: React.ReactNode[] = [];
            fragments.push(
                <div key={qId} className={wrapperClass}>
                    {renderDynamicField(qId)}
                </div>
            );

            if (label === "Operating System") {
                fragments.push(
                    <div key="spec-duration-container" className="w-full lg:w-1/2">
                        {renderDurationSpec()}
                    </div>
                );
            }

            if (label === "Host ID") {
                fragments.push(
                    <div key="spec-other-container" className="w-full lg:w-1/2 flex flex-col gap-4">
                        {renderOtherSpecs()}
                    </div>
                );
            }
            return fragments;
        };

        if (formDesign?.layout?.[0]?.content) {
            formDesign.layout[0].content.forEach((item: any, index: number) => {
                if (item.type === "extension" && item.attrs?.parameters?.id) {
                    const qId = item.attrs.parameters.id.toString();
                    if (formDesign.questions[qId] && !renderedQIds.has(qId)) {
                        elements.push(...renderFieldWithWrapper(qId));
                        renderedQIds.add(qId);
                    }
                } else {
                    const extractText = (node: any): string => {
                        if (!node) return "";
                        if (node.type === "text") return node.text || "";
                        if (Array.isArray(node.content)) {
                            return node.content.map(extractText).join("");
                        }
                        return "";
                    };

                    const textContent = extractText(item);
                    if (textContent.trim()) {
                        let isSection6Heading = false;
                        for (let i = index + 1; i < formDesign.layout[0].content.length; i++) {
                            const nextItem = formDesign.layout[0].content[i];
                            if (nextItem.type === "extension" && nextItem.attrs?.parameters?.id) {
                                const nextQId = nextItem.attrs.parameters.id.toString();
                                const nextQ = formDesign.questions[nextQId];
                                if (nextQ && nextQ.label === "6a") {
                                    isSection6Heading = true;
                                }
                                break;
                            } else if (extractText(nextItem).trim()) {
                                // If there is another text block before the 6a extension, this isn't the direct heading
                                break;
                            }
                        }

                        if (isSection6Heading) {
                            elements.push(
                                <div key={`layout-node-${index}`} className="w-full mt-2">
                                    <div className="block text-sm font-medium text-neutral-500">
                                        [6] {textContent}
                                    </div>
                                </div>
                            );
                        } else {
                            elements.push(
                                <div key={`layout-node-${index}`} className="w-full mt-2">
                                    <div className="font-semibold text-base leading-6 text-neutral-800 dark:text-neutral-200">
                                        {textContent}
                                    </div>
                                </div>
                            );
                        }
                    }
                }
            });
        }

        qIds.forEach(qId => {
            if (!renderedQIds.has(qId)) {
                elements.push(...renderFieldWithWrapper(qId));
                renderedQIds.add(qId);
            }
        });

        return elements;
    };

    if (isSessionLoading || isDataFetching) {
        return (
            <div className="flex h-screen items-center justify-center bg-neutral-10">
                <Loader2 className="h-8 w-8 animate-spin text-brand-primary" />
            </div>
        );
    }

    const actionsContent = (
        <>
            <Button
                variant="ghost"
                onClick={() => router.push('/tickets')}
                disabled={isSubmitting}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                Cancel
            </Button>
            <Button
                variant="primary"
                onClick={handleCreateEvalTicket}
                disabled={isSubmitting}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                {isSubmitting ? (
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

    if (!isEligibilityChecked || !isEligible) {
        return (
            <div className="min-h-[100dvh] bg-neutral-10 flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-neutral-500" />
            </div>
        );
    }

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">

                <SectionHeader
                    title="Create Eval Request"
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
                        Welcome! You can raise a request for an evaluation license for ASIP Programmer or MetaWare products using the options provided.
                    </Title>

                    <div className="flex flex-col gap-6 w-full">
                        {/* Static fields: Eval License Product + Summary */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <Label required>Eval License Product</Label>
                            <Select
                                placeholder="Select a product"
                                value={product}
                                onValueChange={setProduct}
                                options={productOptions}
                                additionalClassName="w-full"
                            />
                        </div>

                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex justify-between items-center">
                                <Label required>Summary</Label>
                                <span className={`text-xs ${summary.length > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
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

                        {/* All dynamic fields rendered sequentially in 1 column */}
                        {formDesign && renderSingleColumnFields(sortedQIds)}

                    </div>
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

            {/* Host ID Help Modal */}
            <Modal
                isOpen={isHostIdModalOpen}
                onClose={() => setIsHostIdModalOpen(false)}
                title="Determining a Valid Host ID of Your License Server"
                maxWidth="max-w-2xl"
            >
                <div className="p-6 space-y-6">
                    {/* General Info Card */}
                    <div className="bg-neutral-50 dark:bg-neutral-900/50 border border-border rounded-2xl p-4 space-y-2.5 text-sm">
                        <p className="font-semibold text-neutral-700 dark:text-neutral-400">
                            Log in to the computer that you want to use as a license server. This may be a Linux or a Windows computer.
                        </p>
                        <p className="text-xs text-neutral-500 leading-relaxed">
                            <strong>Note:</strong> In most organizations, the license server will be different from the compute server on which you will run your software products, as the software product can check out licenses from the license server via the network. Using your compute server as your license server is supported though.
                        </p>
                    </div>

                    {/* Method Tabs */}
                    <div className="flex border-b border-border  gap-2">
                        {(["methodA", "methodB", "methodC"] as const).map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                className={`flex-1 py-3 text-center text-sm font-semibold border-b-2 transition-all ${activeTab === tab
                                    ? "border-brand-primary text-brand-primary font-bold"
                                    : "border-transparent text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
                                    }`}
                                onClick={() => setActiveTab(tab)}
                            >
                                {tab === "methodA" && "Method A (Physical)"}
                                {tab === "methodB" && "Method B (MIPS Pkg)"}
                                {tab === "methodC" && "Method C (Cloud VM)"}
                            </button>
                        ))}
                    </div>

                    {/* Content area */}
                    <div className="min-h-[300px]">
                        {activeTab === "methodA" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div>
                                    <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                        Method A - For a physical computer
                                    </h4>
                                    <p className="text-sm text-neutral-500">
                                        Retrieve the Host ID using standard built-in operating system tools.
                                    </p>
                                </div>

                                <div className="space-y-4">
                                    {/* Linux */}
                                    <div className="space-y-2 border border-border p-4 rounded-xl">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                                Linux
                                            </span>
                                        </div>
                                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                            Run the <code>ifconfig</code> command in a Linux shell:
                                        </p>
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <code className="text-neutral-700 dark:text-neutral-400">/sbin/ifconfig -a | grep -i ether</code>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("/sbin/ifconfig -a | grep -i ether")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                title="Copy command"
                                            >
                                                {copiedCommand === "/sbin/ifconfig -a | grep -i ether" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                            <div className="text-neutral-400 select-none">Example output:</div>
                                            <div>PROMPT&gt; /sbin/ifconfig -a | grep -i ether</div>
                                            <div className="text-neutral-800 dark:text-neutral-400 font-semibold">ether AB:CD:EF:01:23:45  txqueuelen 1000  (Ethernet)</div>
                                        </div>
                                        <p className="text-xs text-neutral-500">
                                            Use the listed ethernet MAC address without colons as your host ID: <strong className="font-mono text-neutral-800 dark:text-neutral-500">ABCDEF012345</strong>.
                                        </p>
                                    </div>

                                    {/* Windows */}
                                    <div className="space-y-2 border border-border p-4 rounded-xl">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                                Windows
                                            </span>
                                        </div>
                                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                            Run the <code>ipconfig</code> command in a Windows Command Prompt:
                                        </p>
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                            <code className="text-neutral-700 dark:text-neutral-400">ipconfig/all</code>
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCommand("ipconfig/all")}
                                                className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                title="Copy command"
                                            >
                                                {copiedCommand === "ipconfig/all" ? (
                                                    <Check className="w-4 h-4 text-green-500" />
                                                ) : (
                                                    <Copy className="w-4 h-4" />
                                                )}
                                            </button>
                                        </div>
                                        <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                            <div className="text-neutral-400 select-none">Example output snippet:</div>
                                            <div>PROMPT&gt; ipconfig/all</div>
                                            <div>...</div>
                                            <div>Ethernet adapter Ethernet xyz</div>
                                            <div className="text-neutral-800 dark:text-neutral-400 font-semibold">   Physical address . . . . . . . . . : AB-CD-EF-01-23-45</div>
                                            <div>...</div>
                                        </div>
                                        <p className="text-xs text-neutral-500">
                                            Look for the adapter of an ethernet chip on the motherboard. Use the listed ethernet MAC address without dashes as your host ID: <strong className="font-mono text-neutral-800 dark:text-neutral-500">ABCDEF012345</strong>.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === "methodB" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div>
                                    <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                        Method B - For a physical computer or non-cloud virtual machine
                                    </h4>
                                    <div className="mt-2 text-xs text-brand-primary bg-brand-primary/5 px-3 py-2 rounded-lg border border-brand-primary/10">
                                        <strong>Requirement:</strong> Requires downloading the MIPS license management package from the MIPS Atlas Portal.
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                                        In a terminal window (Linux shell or Windows Command Prompt), navigate to the folder containing the MIPS license management package, and run:
                                    </p>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                        <code className="text-neutral-700 dark:text-neutral-400">lmhostid</code>
                                        <button
                                            type="button"
                                            onClick={() => handleCopyCommand("lmhostid")}
                                            className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                            title="Copy command"
                                        >
                                            {copiedCommand === "lmhostid" ? (
                                                <Check className="w-4 h-4 text-green-500" />
                                            ) : (
                                                <Copy className="w-4 h-4" />
                                            )}
                                        </button>
                                    </div>
                                    <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 font-mono text-xs text-neutral-400">
                                        <div className="text-neutral-400 select-none">Example output:</div>
                                        <div>PROMPT&gt; lmhostid</div>
                                        <div>lmhostid - Copyright (c) 1989-2024 Flexera. All Rights Reserved.</div>
                                        <div className="text-neutral-800 dark:text-neutral-400 font-semibold">The FlexNet host ID of this machine is &quot;abcdef012345 abcdef567890&quot;</div>
                                        <div className="text-neutral-500 italic mt-1">Only use ONE from the list of hostids.</div>
                                    </div>
                                    <p className="text-xs text-neutral-500">
                                        You can use any of the listed host IDs, such as <strong className="font-mono text-neutral-800 dark:text-neutral-500">abcdef567890</strong> in the example above, provided that it corresponds to a physical device (e.g. the motherboard ethernet chip).
                                    </p>
                                </div>
                            </div>
                        )}

                        {activeTab === "methodC" && (
                            <div className="space-y-5 animate-in fade-in duration-200">
                                <div>
                                    <h4 className="text-base font-bold text-neutral-800 dark:text-neutral-400 mb-1">
                                        Method C - For a license server that is a cloud virtual machine
                                    </h4>
                                    <div className="mt-2 text-xs text-brand-primary bg-brand-primary/5 px-3 py-2 rounded-lg border border-brand-primary/10">
                                        <strong>Requirement:</strong> Requires downloading the MIPS license management package and running as an administrator.
                                    </div>
                                </div>

                                <div className="space-y-6">
                                    {/* Linux */}
                                    <div className="space-y-3 border border-border p-4 rounded-xl">
                                        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                            Linux (Shell)
                                        </span>
                                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                            Go to the package folder, start the FLEXnet Licensing Service, and run the <code>lmhost</code> command:
                                        </p>

                                        <div className="space-y-2">
                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <code className="text-neutral-700 dark:text-neutral-400">sudo install_fnp --cert</code>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("sudo install_fnp --cert")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "sudo install_fnp --cert" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>

                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <div>
                                                    <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Amazon AWS</div>
                                                    <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype AMZ -eip</code>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("lmhost -ptype AMZ -eip")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "lmhost -ptype AMZ -eip" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>

                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <div>
                                                    <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Other Clouds</div>
                                                    <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype VM -uuid</code>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("lmhost -ptype VM -uuid")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "lmhost -ptype VM -uuid" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                        <p className="text-xs text-neutral-500">
                                            Use the entire returned string (excluding quotes) as your host ID.
                                        </p>
                                    </div>

                                    {/* Windows */}
                                    <div className="space-y-3 border border-border p-4 rounded-xl">
                                        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider bg-neutral-20 dark:bg-neutral-100 px-2 py-0.5 rounded">
                                            Windows (PowerShell)
                                        </span>
                                        <p className="text-sm text-neutral-600 dark:text-neutral-400">
                                            Go to the package folder, start the FLEXnet Licensing Service, and run the <code>lmhost</code> command:
                                        </p>

                                        <div className="space-y-2">
                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <code className="text-neutral-700 dark:text-neutral-400">installanchorservice mipslmd all</code>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("installanchorservice mipslmd all")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "installanchorservice mipslmd all" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>

                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <div>
                                                    <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Amazon AWS</div>
                                                    <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype AMZ -eip</code>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("lmhost -ptype AMZ -eip")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "lmhost -ptype AMZ -eip" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>

                                            <div className="bg-neutral-50 dark:bg-neutral-50 border border-border rounded-xl p-3 flex items-center justify-between font-mono text-xs">
                                                <div>
                                                    <div className="text-[10px] text-neutral-400 uppercase mb-0.5">Other Clouds</div>
                                                    <code className="text-neutral-700 dark:text-neutral-400">lmhost -ptype VM -uuid</code>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyCommand("lmhost -ptype VM -uuid")}
                                                    className="p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-100 rounded-lg transition-colors text-neutral-400 hover:text-neutral-600 focus:outline-none"
                                                >
                                                    {copiedCommand === "lmhost -ptype VM -uuid" ? (
                                                        <Check className="w-4 h-4 text-green-500" />
                                                    ) : (
                                                        <Copy className="w-4 h-4" />
                                                    )}
                                                </button>
                                            </div>
                                        </div>
                                        <p className="text-xs text-neutral-500">
                                            Use the entire returned string (excluding quotes) as your host ID.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                {/* <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 flex justify-end bg-neutral-50 dark:bg-neutral-900/50">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setIsHostIdModalOpen(false)}
                        className="px-5 py-2 hover:bg-neutral-200/50 dark:hover:bg-neutral-800/50 text-neutral-700 dark:text-neutral-300 text-sm font-semibold rounded-xl transition-all"
                    >
                        Close
                    </Button>
                </div> */}
            </Modal>

            {/* Software Evaluation Agreement Modal */}
            <EvaluationAgreementModal
                isOpen={isAgreementModalOpen}
                onClose={() => setIsAgreementModalOpen(false)}
                onAccept={handleAcceptAgreement}
            />
        </div>
    );
}
