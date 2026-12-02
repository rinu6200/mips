"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTicketOptions } from "@/hooks/useTicketOptions";
import { useUserSession } from "@/hooks/useUserSession";
import { useTicketService } from "@/hooks/useTicketService";
import { Loader2, HelpCircle, Copy, Check, Plus, X } from "lucide-react";
import { SectionHeader } from "../layout/SectionHeader";
import {
    Button,
    Input,
    Select,
    MultiSelect,
    DatePicker,
    Form,
    Title,
    Label,
    Logo,
    Modal,
    Tooltip
} from "../ui";
import { useToast } from "../ui/Toast/Toast";
import { RichTextEditor, Attachment } from "../ui/RichTextEditor/RichTextEditor";
import { useUploadManager } from "@/context/UploadContext";
import { groupSiblingsIntoBlocks } from "@/utils/jiraAdapter";
import { trackDatadogAction } from "@/lib/datadog";
import { RUM_ACTION_EVENTS } from "@/config/constants";
import { http } from "@/lib/http";

export default function CreateGFEvalTicketClient() {
    const router = useRouter();
    const { startUploadJob } = useUploadManager();
    const {
        fetchAccountType,
        fetchJiraConfig,
        fetchFieldOptions,
        fetchGFEvalProductOptions,
        fetchEvalFormDesign
    } = useTicketOptions();

    const { user, loading: isSessionLoading } = useUserSession();
    const { createGFEvalRequest, loading: isSubmitting } = useTicketService();
    const { showToast } = useToast();

    // Authorization & Loading States
    const [isAuthorized, setIsAuthorized] = useState(false);
    const [isCheckingAuth, setIsCheckingAuth] = useState(true);
    const [isDataFetching, setIsDataFetching] = useState(true);

    // Dynamic Jira Config
    const [serviceDeskId, setServiceDeskId] = useState<string>("");
    const [requestTypeId, setRequestTypeId] = useState<string>("");

    // Core Jira Custom Fields
    const [summary, setSummary] = useState<string>("");
    const [selectedGfProducts, setSelectedGfProducts] = useState<string[]>([]);
    const [gfProductOptions, setGfProductOptions] = useState<{ value: string; label: string }[]>([]);
    const [licenseType, setLicenseType] = useState<string>("");
    const [licenseTypeOptions, setLicenseTypeOptions] = useState<{ value: string; label: string }[]>([]);
    const [duration, setDuration] = useState<string>("30");

    const [customerName, setCustomerName] = useState<string>("");
    const [customerEmail, setCustomerEmail] = useState<string>("");
    const [siteId, setSiteId] = useState<string>("");
    const [isSiteIdLoading, setIsSiteIdLoading] = useState<boolean>(false);
    const [siteIdFetched, setSiteIdFetched] = useState<boolean>(false);
    const [userExists, setUserExists] = useState<boolean | null>(null);

    const [hostIdInput, setHostIdInput] = useState<string>("");
    const [hostIds, setHostIds] = useState<string[]>([]);

    const handleAddHostId = () => {
        if (!hostIdInput.trim()) return;
        const newItems = hostIdInput
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0);
        if (newItems.length > 0) {
            setHostIds((prev) => [...prev, ...newItems]);
            setHostIdInput("");
        }
    };

    const handleRemoveHostId = (index: number) => {
        setHostIds((prev) => prev.filter((_, i) => i !== index));
    };

    const combinedHostId = useMemo(() => {
        return hostIds.join(", ");
    }, [hostIds]);
    const [d365Opportunity, setD365Opportunity] = useState<string>("");
    const [description, setDescription] = useState<string>("");
    const [richAttachments, setRichAttachments] = useState<Attachment[]>([]);

    const descCharCount = useMemo(() => {
        if (!description) return 0;
        return description.replace(/<[^>]*>/g, '').length;
    }, [description]);
    const isDescOverLimit = descCharCount > 5000;

    // Dynamic JSM ProForma Form Fields (resolved dynamically from Jira)
    const [formDesign, setFormDesign] = useState<any>(null);
    const [dynamicAnswers, setDynamicAnswers] = useState<Record<string, any>>({});

    // Modal state for Host ID guide
    const [isHostIdModalOpen, setIsHostIdModalOpen] = useState(false);
    const [activeTab, setActiveTab] = useState<"methodA" | "methodB" | "methodC">("methodA");
    const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

    // Initial Auth & Options Check
    useEffect(() => {
        if (isSessionLoading) return;

        const initForm = async () => {
            try {
                if (!user?.username) {
                    router.replace("/unauthorized");
                    return;
                }

                const accountInfo = await fetchAccountType(user.username);
                const userCat = (accountInfo?.userCategory || accountInfo?.accountType || "").toLowerCase();
                const isAgent = ["internal", "staff", "agent", "atlassian"].includes(userCat);

                if (!isAgent) {
                    router.replace("/unauthorized");
                    return;
                }
                setIsAuthorized(true);

                const config = await fetchJiraConfig();
                const sdId = config?.service_desk_id || "100";
                const reqId = config?.gf_eval_request_type_id || "";

                setServiceDeskId(sdId);
                setRequestTypeId(reqId);

                const ltField = config?.custom_fields?.license_type;

                const [prodOpts, ltOpts, design] = await Promise.all([
                    fetchGFEvalProductOptions(reqId).catch(() => []),
                    ltField ? fetchFieldOptions(reqId, ltField).catch(() => []) : Promise.resolve([]),
                    fetchEvalFormDesign(reqId).catch(() => null)
                ]);

                if (prodOpts && prodOpts.length > 0) {
                    setGfProductOptions(prodOpts);
                }
                if (ltOpts && ltOpts.length > 0) {
                    setLicenseTypeOptions(ltOpts);
                }

                if (design && design.questions) {
                    setFormDesign(design);

                    // Initialize dynamic form answers
                    const initialAnswers: Record<string, any> = {};
                    Object.keys(design.questions).forEach((qId) => {
                        const q = design.questions[qId];
                        initialAnswers[qId] = q.type === "cd" ? [] : "";
                    });
                    setDynamicAnswers(initialAnswers);
                }

            } catch (err) {
                console.error("Error initializing GF Eval Request form:", err);
            } finally {
                setIsCheckingAuth(false);
                setIsDataFetching(false);
            }
        };

        initForm();
    }, [isSessionLoading, user, fetchAccountType, fetchJiraConfig, fetchGFEvalProductOptions, fetchFieldOptions, fetchEvalFormDesign, router]);

    // Handle Customer Email Change -> Async Site ID & User existence verification
    useEffect(() => {
        const trimmedEmail = customerEmail.trim();
        if (!trimmedEmail || !trimmedEmail.includes("@") || trimmedEmail.length < 5) {
            setSiteId("");
            setIsSiteIdLoading(false);
            setSiteIdFetched(false);
            setUserExists(null);
            return;
        }

        setIsSiteIdLoading(true);
        setSiteIdFetched(false);

        const timer = setTimeout(() => {
            http.get(`/api/jira/user/site-ids?email=${encodeURIComponent(trimmedEmail)}`)
                .then((res) => (res.ok ? res.json() : null))
                .then((data) => {
                    if (data?.success) {
                        const exists = data.user_exists ?? true;
                        setUserExists(exists);
                        if (exists && Array.isArray(data.site_ids) && data.site_ids.length > 0) {
                            setSiteId(data.site_ids.map((s: any) => s.toString().trim()).filter(Boolean).join(", "));
                        } else {
                            setSiteId("");
                        }
                    } else {
                        setUserExists(null);
                        setSiteId("");
                    }
                })
                .catch(() => {
                    setUserExists(null);
                    setSiteId("");
                })
                .finally(() => {
                    setIsSiteIdLoading(false);
                    setSiteIdFetched(true);
                });
        }, 400);

        return () => clearTimeout(timer);
    }, [customerEmail]);

    // Sync core form fields into dynamicAnswers for ProForma form submission
    useEffect(() => {
        if (!formDesign || !formDesign.questions) return;
        setDynamicAnswers((prev) => {
            const next = { ...prev };
            let changed = false;
            Object.keys(formDesign.questions).forEach((qId) => {
                const label = (formDesign.questions[qId].label || "").toLowerCase();
                let newVal: any = undefined;

                if (label.includes("summary")) {
                    newVal = summary;
                } else if (label.includes("gf eval product") || (label.includes("product") && !label.includes("hierarchy"))) {
                    newVal = selectedGfProducts;
                } else if (label.includes("license type")) {
                    newVal = licenseType;
                } else if (label.includes("duration")) {
                    newVal = duration;
                } else if (label.includes("customer name")) {
                    newVal = customerName;
                } else if (label.includes("customer email")) {
                    newVal = customerEmail;
                } else if (label.includes("host id")) {
                    newVal = combinedHostId;
                } else if (label.includes("d365")) {
                    newVal = d365Opportunity;
                } else if (label.includes("site id")) {
                    newVal = siteId;
                }

                if (newVal !== undefined && JSON.stringify(next[qId]) !== JSON.stringify(newVal)) {
                    next[qId] = newVal;
                    changed = true;
                }
            });
            return changed ? next : prev;
        });
    }, [formDesign, summary, selectedGfProducts, licenseType, duration, customerName, customerEmail, combinedHostId, d365Opportunity, siteId]);


    const handleCopyCommand = (command: string) => {

        navigator.clipboard.writeText(command);
        setCopiedCommand(command);
        setTimeout(() => setCopiedCommand(null), 2000);
    };

    // Sort ProForma Form question IDs according to layout design
    const sortedFormQIds = useMemo(() => {
        if (!formDesign || !formDesign.questions) return [];

        const getLayoutIds = (design: any): string[] => {
            if (!design || !design.layout || !design.layout[0] || !design.layout[0].content) return [];
            return design.layout[0].content
                .filter((item: any) => item.type === "extension" && item.attrs?.parameters?.id)
                .map((item: any) => item.attrs.parameters.id.toString());
        };

        const layoutIds = getLayoutIds(formDesign);
        const allIds = Object.keys(formDesign.questions);

        return allIds.sort((aId, bId) => {
            const idxA = layoutIds.indexOf(aId);
            const idxB = layoutIds.indexOf(bId);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return 0;
        });
    }, [formDesign]);

    // Find License Start Date question ID in ProForma Form
    const licenseStartDateQId = useMemo(() => {
        if (!formDesign || !formDesign.questions) return null;
        return Object.keys(formDesign.questions).find((qId) => {
            const label = (formDesign.questions[qId].label || "").toLowerCase();
            return label.includes("license start date") || label.includes("start date");
        });
    }, [formDesign]);

    // Render ProForma Form Question
    const renderProFormaField = (qId: string) => {
        if (!formDesign || !formDesign.questions) return null;
        const q = formDesign.questions[qId];
        if (!q) return null;

        const rawLabel = (q.label || q.description || `Question ${qId}`).trim();
        const lower = rawLabel.toLowerCase();

        // Skip questions that duplicate the core Jira custom fields rendered above
        if (
            lower.includes("summary") ||
            lower.includes("gf eval product") ||
            lower.includes("license type") ||
            lower.includes("duration") ||
            lower.includes("start date") ||
            lower.includes("customer name") ||
            lower.includes("customer email") ||
            lower.includes("site id") ||
            lower.includes("host id") ||
            lower.includes("d365") ||
            lower.includes("description")
        ) {
            return null;
        }

        const isRequired = q.validation?.required === true || q.required === true;
        const value = dynamicAnswers[qId] !== undefined ? dynamicAnswers[qId] : "";

        const handleChange = (val: any) => {
            setDynamicAnswers((prev) => ({ ...prev, [qId]: val }));
        };

        // Date field (e.g., License Start Date)
        if (q.type === "da" || q.type === "date") {
            let dateObj: Date | undefined = undefined;
            if (value && typeof value === "string") {
                const parts = value.split("-");
                if (parts.length === 3) {
                    dateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                }
            }

            return (
                <div key={qId} className="w-full lg:w-1/2 flex flex-col gap-2">
                    <Label required={isRequired}>{rawLabel}</Label>
                    <DatePicker
                        value={dateObj}
                        onChange={(date) => {
                            /* istanbul ignore else */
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

        // Single Choice / Select / Radio
        if (q.type === "cs" || q.type === "choice") {
            const options = (q.choices || []).map((c: any) => ({ value: c.label || c.id, label: c.label }));
            return (
                <div key={qId} className="w-full lg:w-1/2 flex flex-col gap-2">
                    <Label required={isRequired}>{rawLabel}</Label>
                    <Select
                        placeholder={`Select ${rawLabel}`}
                        value={value}
                        onValueChange={handleChange}
                        options={options}
                        additionalClassName="w-full"
                    />
                </div>
            );
        }

        // Multi Choice
        if (q.type === "cd") {
            const options = (q.choices || []).map((c: any) => ({ value: c.label || c.id, label: c.label }));
            const multiValue = Array.isArray(value) ? value : (value ? [value] : []);
            return (
                <div key={qId} className="w-full lg:w-1/2 flex flex-col gap-2">
                    <Label required={isRequired}>{rawLabel}</Label>
                    <MultiSelect
                        placeholder={`Select ${rawLabel}`}
                        value={multiValue}
                        onChange={handleChange}
                        options={options}
                    />
                </div>
            );
        }

        // Rich Text / Paragraph
        if (q.type === "rt" || q.type === "tl" || q.type === "paragraph") {
            return (
                <div key={qId} className="w-full flex flex-col gap-2">
                    <Label required={isRequired}>{rawLabel}</Label>
                    <RichTextEditor
                        value={value}
                        onChange={handleChange}
                        placeholder={`Enter ${rawLabel}...`}
                        hideAttachments={true}
                    />
                </div>
            );
        }

        // Default Input
        return (
            <div key={qId} className="w-full lg:w-1/2 flex flex-col gap-2">
                <Label required={isRequired}>{rawLabel}</Label>
                <Input
                    placeholder={`Enter ${rawLabel}`}
                    value={value}
                    onChange={(e) => handleChange(e.target.value)}
                />
            </div>
        );
    };

    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();

        if (isSiteIdLoading) {
            showToast("Checking Site ID for Customer Email, please wait...", "info");
            return;
        }

        if (userExists === false) {
            showToast("This user does not exist in the system. Please check if you typed the email correctly. You may need to ask the user to sign-up on Atlas Portal before you can continue with this request.", "error");
            return;
        }

        const missingFields: string[] = [];

        // Flush any unadded input into hostIds list on submit
        let currentHostIds = [...hostIds];
        if (hostIdInput.trim()) {
            const extra = hostIdInput.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
            currentHostIds = [...currentHostIds, ...extra];
            setHostIds(currentHostIds);
            setHostIdInput("");
        }
        const finalHostIdString = currentHostIds.join(", ");

        // Validate Core Custom Fields (D365 Opportunity is optional)
        if (!summary.trim()) missingFields.push("Summary");
        if (selectedGfProducts.length === 0) missingFields.push("GF Eval Product");
        if (!licenseType.trim()) missingFields.push("License Type");
        if (!duration.trim() || isNaN(Number(duration)) || Number(duration) <= 0) missingFields.push("License Duration");
        if (!customerName.trim()) missingFields.push("Customer Name");
        if (!customerEmail.trim()) missingFields.push("Customer Email");
        if (currentHostIds.length === 0) missingFields.push("Host ID");

        // Validate Extra ProForma Form Fields (e.g. License Start Date if required)
        if (formDesign && formDesign.questions) {
            sortedFormQIds.forEach((qId) => {
                const q = formDesign.questions[qId];
                const rawLabel = (q.label || q.description || `Question ${qId}`).trim();
                const lower = rawLabel.toLowerCase();
                const isCore = (
                    lower.includes("summary") ||
                    lower.includes("gf eval product") ||
                    lower.includes("license type") ||
                    lower.includes("duration") ||
                    lower.includes("customer name") ||
                    lower.includes("customer email") ||
                    lower.includes("site id") ||
                    lower.includes("host id") ||
                    lower.includes("d365") ||
                    lower.includes("description")
                );

                if (!isCore) {
                    const isRequired = q.validation?.required === true || q.required === true;
                    if (isRequired) {
                        const val = dynamicAnswers[qId];
                        if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
                            missingFields.push(rawLabel);
                        }
                    }
                }
            });
        }

        if (missingFields.length > 0) {
            showToast(`Please fill in mandatory fields: ${missingFields.join(", ")}`, "error");
            return;
        }

        if (summary.trim().length > 255) {
            showToast("Summary can't exceed 255 characters", "error");
            return;
        }

        if (customerName.trim().length > 255) {
            showToast("Customer Name can't exceed 255 characters", "error");
            return;
        }

        if (customerEmail.trim().length > 255) {
            showToast("Customer Email can't exceed 255 characters", "error");
            return;
        }

        if (d365Opportunity.trim().length > 255) {
            showToast("D365 Opportunity can't exceed 255 characters", "error");
            return;
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (customerEmail.trim() && !emailRegex.test(customerEmail.trim())) {
            showToast("Please enter a valid Customer Email address", "error");
            return;
        }

        if (isDescOverLimit) {
            showToast("Description exceeds maximum limit of 5,000 characters", "error");
            return;
        }

        // Format ProForma Form answers payload
        const answers: Record<string, any> = {};
        if (formDesign && formDesign.questions) {
            sortedFormQIds.forEach((qId) => {
                const q = formDesign.questions[qId];
                const val = dynamicAnswers[qId];
                if (val === undefined || val === null || val === "") return;

                if (q.type === "choice" || q.type === "cs" || q.type === "cd") {
                    if (Array.isArray(val)) {
                        const choiceIds = val.map((v) => {
                            const choice = (q.choices || []).find((c: any) => c.label === v || c.id === v);
                            return choice ? choice.id.toString() : v;
                        });
                        answers[qId] = { choices: choiceIds };
                    } else {
                        const choice = (q.choices || []).find((c: any) => c.label === val || c.id === val);
                        if (choice) {
                            answers[qId] = { choices: [choice.id.toString()] };
                        }
                    }
                } else if (q.type === "date" || q.type === "da") {
                    answers[qId] = { date: val };
                } else if (q.type === "rt" || q.type === "paragraph") {
                    let cleanText = val;
                    if (typeof window !== "undefined") {
                        const tempDiv = document.createElement("div");
                        tempDiv.innerHTML = val;
                        cleanText = tempDiv.textContent || tempDiv.innerText || val;
                    }
                    answers[qId] = {
                        adf: {
                            type: "doc",
                            version: 1,
                            content: [
                                {
                                    type: "paragraph",
                                    content: [{ type: "text", text: cleanText }]
                                }
                            ]
                        }
                    };
                } else {
                    answers[qId] = { text: String(val) };
                }
            });
        }

        // Extract base64/blob inline images from description HTML and convert to inlineFiles
        let processedDescriptionHTML = description.trim();
        const inlineFiles: File[] = [];
        const usedInlineNames = new Set<string>();

        if (typeof window !== "undefined" && (description.includes("data:image") || description.includes("blob:") || description.includes("/api/jira/attachments/"))) {
            const parser = new DOMParser();
            const doc = parser.parseFromString(description, "text/html");
            const imgs = doc.querySelectorAll("img");

            for (let i = 0; i < imgs.length; i++) {
                const img = imgs[i];
                const src = img.getAttribute("src");
                if (src && (src.startsWith("data:image") || src.startsWith("blob:") || src.startsWith("/api/jira/attachments/"))) {
                    try {
                        let mime = "image/png";
                        let fileName = `inline-${Date.now()}-${i}`;
                        let file: File;
                        const altName = img.getAttribute("alt");
                        const genericNames = ["image.png", "image.jpg", "image.jpeg", "image.gif", "image.webp", "image.svg"];
                        const isGeneric = !altName || genericNames.includes(altName.toLowerCase());

                        const getUniqueName = (desiredName: string, defaultName: string) => {
                            if (desiredName && desiredName.includes(".") && !desiredName.startsWith("/") && !isGeneric) {
                                let candidate = desiredName;
                                let count = 1;
                                while (usedInlineNames.has(candidate.toLowerCase())) {
                                    const lastDot = desiredName.lastIndexOf(".");
                                    const name = lastDot !== -1 ? desiredName.slice(0, lastDot) : desiredName;
                                    const ext = lastDot !== -1 ? desiredName.slice(lastDot) : "";
                                    candidate = `${name}-${count}${ext}`;
                                    count++;
                                }
                                usedInlineNames.add(candidate.toLowerCase());
                                return candidate;
                            }
                            usedInlineNames.add(defaultName.toLowerCase());
                            return defaultName;
                        };

                        if (src.startsWith("data:image")) {
                            mime = src.match(/:(.*?);/)?.[1] || "image/png";
                            const extension = mime.split("/")[1] || "png";
                            fileName = getUniqueName(altName || "", `${fileName}.${extension}`);
                            const res = await fetch(src);
                            const ab = await res.arrayBuffer();
                            file = new File([ab], fileName, { type: mime });
                        } else {
                            const fetchOpts: RequestInit = src.startsWith("/api/jira/attachments/")
                                ? { credentials: "include" }
                                : {};
                            const res = await fetch(src, fetchOpts);
                            const blob = await res.blob();
                            mime = blob.type || "image/png";
                            const extension = mime.split("/")[1] || "png";
                            fileName = getUniqueName(altName || "", altName?.startsWith("inline-") ? altName : `inline-${Date.now()}-${i}.${extension}`);
                            file = new File([blob], fileName, { type: mime });
                        }

                        inlineFiles.push(file);
                        img.setAttribute("src", fileName);
                        img.setAttribute("alt", fileName);
                    } catch (e) {
                        console.error("Failed to convert inline image to File:", e);
                    }
                }
            }
            processedDescriptionHTML = doc.body.innerHTML;
        }

        // Convert processed HTML to ADF document (identical to Support & Eval ticket flows in useCreateTicketWithAttachments)
        let adfDescription: any = processedDescriptionHTML;
        if (typeof window !== 'undefined' && processedDescriptionHTML) {
            const parser = new DOMParser();
            const doc = parser.parseFromString(processedDescriptionHTML, 'text/html');

            const inlineImages = Array.from(doc.querySelectorAll('img'));
            const tempAttachmentMap: Record<string, string> = {};
            inlineImages.forEach(img => {
                const src = img.getAttribute('src') || '';
                const alt = img.getAttribute('alt') || '';
                if (src.startsWith('data:image/') || src.startsWith('blob:')) {
                    tempAttachmentMap[src] = alt;
                    if (alt) tempAttachmentMap[alt] = alt;
                } else {
                    const cleanName = (src.split('/').pop() || src).split('?')[0];
                    tempAttachmentMap[src] = cleanName;
                    if (alt) tempAttachmentMap[alt] = cleanName;
                }
            });

            const blocks = groupSiblingsIntoBlocks(doc.body.childNodes, tempAttachmentMap);
            if (blocks.length > 0) {
                adfDescription = { version: 1, type: "doc", content: blocks };
            }
        }

        const payload = {
            serviceDeskId,
            requestTypeId,
            summary: summary.trim(),
            gfEvalProducts: selectedGfProducts,
            hostId: finalHostIdString,
            licenseType: licenseType.trim(),
            duration: Number(duration),
            siteId: siteId.trim(),
            customerName: customerName.trim(),
            customerEmail: customerEmail.trim(),
            d365Opportunity: d365Opportunity.trim(),
            description: adfDescription,
            form: Object.keys(answers).length > 0 ? {
                answers,
                formId: formDesign?._resolvedFormId || undefined
            } : undefined
        };

        const result = await createGFEvalRequest(payload);
        if (result && result.success !== false) {
            const issueKey = result.data?.issueKey || result.issue_key || result.key;

            // Deduplicate attachedFiles by filename to prevent uploading inserted/inline images twice
            const inlineNames = new Set(inlineFiles.map((f) => f.name.toLowerCase()));
            const attachedFiles = richAttachments
                .map((att) => att.file)
                .filter((file): file is File => !!file && !inlineNames.has(file.name.toLowerCase()));

            // Start background upload job for attached files and inline description images
            if (issueKey && (attachedFiles.length > 0 || inlineFiles.length > 0)) {
                startUploadJob(issueKey, attachedFiles, processedDescriptionHTML, inlineFiles);
            }

            showToast(
                <span>
                    GF-initiated Evaluation Request created successfully: {issueKey ? (
                        <a href={`/tickets/${issueKey}`} className="underline font-bold hover:text-blue-200 transition-colors">
                            {issueKey}
                        </a>
                    ) : ""}
                </span>,
                "success"
            );
            trackDatadogAction(RUM_ACTION_EVENTS.GF_EVAL_TICKET_CREATED, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: issueKey
            });
            trackDatadogAction(RUM_ACTION_EVENTS.GF_EVAL_TICKET_STATE, {
                page: window.location.pathname,
                feature: "tickets",
                ticket_key: issueKey,
                ticket_status: "New",
                ticket_priority: "Medium",
                ticket_updated_duration: 0
            });
            router.push("/tickets");
        } else {
            showToast(result?.error || "Failed to create GF-initiated Evaluation Request", "error");
        }
    };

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
                onClick={() => handleSubmit()}
                disabled={isSubmitting || isSiteIdLoading || userExists === false}
                className="px-3 sm:px-4 flex-1 sm:flex-none"
            >
                {isSubmitting ? (
                    <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Creating...
                    </>
                ) : isSiteIdLoading ? (
                    <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Verifying Site ID...
                    </>
                ) : (
                    "Create Request"
                )}
            </Button>
        </>
    );

    if (isSessionLoading || isCheckingAuth || isDataFetching) {
        return (
            <div className="flex h-screen items-center justify-center bg-neutral-10">
                <Loader2 className="h-8 w-8 animate-spin text-brand-primary" />
            </div>
        );
    }

    if (!isAuthorized) {
        return null;
    }

    return (
        <div className="min-h-[100dvh] bg-neutral-10 pb-32">
            <div className="max-w-[1400px] mx-auto py-5 px-4 md:px-8">

                <SectionHeader
                    title="Create GF-initiated Eval Request"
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

                <Form layout="vertical" className="max-w-[1240px] mx-auto" onSubmit={handleSubmit}>

                    <Title level={3} className="mb-8 font-normal text-text-body">
                        Welcome! You can raise a request for a GF-initiated evaluation license using the options provided below.
                    </Title>

                    <div className="flex flex-col gap-6 w-full">

                        {/* SECTION 1: CORE REQUEST TYPE CUSTOM FIELDS */}

                        {/* Summary */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex justify-between items-center">
                                <Label required>Summary</Label>
                                <span className={`text-xs ${summary.length > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                    {summary.length}/255
                                </span>
                            </div>
                            <Input
                                placeholder="Brief summary of your GF-initiated evaluation request"
                                value={summary}
                                onChange={(e) => setSummary(e.target.value)}
                                error={summary.length > 255 ? "Summary can't exceed 255 characters." : undefined}
                            />
                        </div>

                        {/* GF Eval Product */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <Label required>GF-initiated Eval Product</Label>
                            <MultiSelect
                                placeholder="Select GF-initiated Eval Product(s)"
                                value={selectedGfProducts}
                                onChange={setSelectedGfProducts}
                                options={gfProductOptions}
                            />
                        </div>

                        {/* License Type */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <Label required>License Type</Label>
                            <Select
                                placeholder="Select License Type"
                                value={licenseType}
                                onValueChange={setLicenseType}
                                options={licenseTypeOptions.length > 0 ? licenseTypeOptions : [
                                    { value: "Evaluation", label: "Evaluation" },
                                    { value: "Trial", label: "Trial" }
                                ]}
                                additionalClassName="w-full"
                            />
                        </div>

                        {/* Duration */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <Label required>License Duration (Days)</Label>
                            <Input
                                type="number"
                                min="1"
                                placeholder="Enter license duration in days"
                                value={duration}
                                onChange={(e) => setDuration(e.target.value)}
                                error={duration && (isNaN(Number(duration)) || Number(duration) <= 0) ? "License Duration must be a positive number greater than 0." : undefined}
                            />
                        </div>

                        {/* License Start Date */}
                        {licenseStartDateQId && (
                            <div className="w-full lg:w-1/2 flex flex-col gap-2">
                                <Label required={formDesign?.questions?.[licenseStartDateQId]?.validation?.required === true}>
                                    {formDesign?.questions?.[licenseStartDateQId]?.label || "License Start Date"}
                                </Label>
                                <DatePicker
                                    value={
                                        dynamicAnswers[licenseStartDateQId] && typeof dynamicAnswers[licenseStartDateQId] === "string"
                                            ? (() => {
                                                const parts = dynamicAnswers[licenseStartDateQId].split("-");
                                                return parts.length === 3 ? new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)) : undefined;
                                            })()
                                            : undefined
                                    }
                                    onChange={(date) => {
                                        /* istanbul ignore else */
                                        if (date) {
                                            const year = date.getFullYear();
                                            const month = String(date.getMonth() + 1).padStart(2, "0");
                                            const day = String(date.getDate()).padStart(2, "0");
                                            setDynamicAnswers((prev) => ({ ...prev, [licenseStartDateQId]: `${year}-${month}-${day}` }));
                                        } else {
                                            setDynamicAnswers((prev) => ({ ...prev, [licenseStartDateQId]: "" }));
                                        }
                                    }}
                                />
                            </div>
                        )}

                        {/* Host ID with Help Tooltip & Multi-Add */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex items-center gap-1.5">
                                <Label required>Host ID</Label>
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
                            <div className="flex gap-2 items-center">
                                <Input
                                    placeholder="Enter Host ID and click Add"
                                    value={hostIdInput}
                                    onChange={(e) => setHostIdInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            handleAddHostId();
                                        }
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleAddHostId}
                                    className="shrink-0 flex items-center gap-1 h-[42px] px-4"
                                >
                                    <Plus className="w-4 h-4" /> Add
                                </Button>
                            </div>
                            {hostIds.length > 0 && (
                                <div className="flex flex-wrap gap-2 mt-1">
                                    {hostIds.map((id, index) => (
                                        <span
                                            key={index}
                                            className="inline-flex items-center gap-1.5 px-3 py-1 bg-brand-primary/10 text-brand-primary dark:bg-brand-primary/20 dark:text-brand-primary rounded-full text-xs font-medium border border-brand-primary/20"
                                        >
                                            {id}
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveHostId(index)}
                                                className="hover:text-red-500 transition-colors focus:outline-none"
                                                aria-label={`Remove Host ID ${id}`}
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Customer Name */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex justify-between items-center">
                                <Label required>Customer Name</Label>
                                <span className={`text-xs ${customerName.length > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                    {customerName.length}/255
                                </span>
                            </div>
                            <Input
                                placeholder="Enter Customer Name"
                                value={customerName}
                                onChange={(e) => setCustomerName(e.target.value)}
                                error={customerName.length > 255 ? "Customer Name can't exceed 255 characters." : undefined}
                            />
                        </div>

                        {/* Customer Email */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex justify-between items-center">
                                <Label required>Customer Email</Label>
                                <span className={`text-xs ${customerEmail.length > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                    {customerEmail.length}/255
                                </span>
                            </div>
                            <Input
                                type="email"
                                placeholder="Enter Customer Email"
                                value={customerEmail}
                                onChange={(e) => setCustomerEmail(e.target.value)}
                                error={
                                    customerEmail.length > 255
                                        ? "Customer Email can't exceed 255 characters."
                                        : userExists === false
                                            ? "User does not exist in the system."
                                            : undefined
                                }
                            />
                            {userExists === false && (
                                <div className="mt-1 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg text-xs text-red-700 dark:text-red-300 leading-relaxed font-medium">
                                    This user does not exist in the system. Please check if you typed the email correctly. You may need to ask the user to sign-up on Atlas Portal before you can continue with this request.
                                </div>
                            )}
                        </div>

                        {/* Site ID (Non-editable / Auto-populated with async confirmation) */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                                <Label>Site ID</Label>
                                {isSiteIdLoading && (
                                    <span className="flex items-center text-xs text-neutral-500 gap-1">
                                        <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-primary" />
                                        Checking Site ID...
                                    </span>
                                )}
                            </div>
                            <Input
                                placeholder={
                                    isSiteIdLoading
                                        ? "Checking Site ID for customer email..."
                                        : userExists === false
                                            ? "User does not exist in system"
                                            : (siteIdFetched
                                                ? (siteId ? "Site ID" : "No Site ID found for this email. A temporary Site ID will be created.")
                                                : "Site ID (auto-populated from Customer Email)")
                                }
                                value={userExists === false ? "" : siteId}
                                disabled
                                readOnly
                            />
                        </div>

                        {/* D365 Opportunity */}
                        <div className="w-full lg:w-1/2 flex flex-col gap-2">
                            <div className="flex justify-between items-center">
                                <Label>D365 Opportunity</Label>
                                <span className={`text-xs ${d365Opportunity.length > 255 ? "text-red-500 font-medium" : "text-neutral-500 dark:text-neutral-400"}`}>
                                    {d365Opportunity.length}/255
                                </span>
                            </div>
                            <Input
                                placeholder="Enter D365 Opportunity ID / Name"
                                value={d365Opportunity}
                                onChange={(e) => setD365Opportunity(e.target.value)}
                                error={d365Opportunity.length > 255 ? "D365 Opportunity can't exceed 255 characters." : undefined}
                            />
                        </div>

                        {/* SECTION 2: DYNAMIC JSM PROFORMA FORM FIELDS */}
                        {sortedFormQIds && sortedFormQIds.length > 0 && (
                            <>
                                {sortedFormQIds.map((qId) => renderProFormaField(qId))}
                            </>
                        )}

                        {/* SECTION 3: DESCRIPTION */}
                        <div className="w-full flex flex-col gap-2">
                            <Label>Description</Label>
                            <RichTextEditor
                                value={description}
                                onChange={setDescription}
                                attachments={richAttachments}
                                onAttachmentsChange={setRichAttachments}
                                placeholder="Enter additional evaluation details..."
                            />
                            <div className="flex justify-end items-center mt-1">
                                <span className={`text-xs ${isDescOverLimit ? "text-red-500 font-medium" : "text-neutral-400 dark:text-neutral-500"}`}>
                                    {descCharCount.toLocaleString()} / 5,000 characters
                                </span>
                            </div>
                        </div>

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
                    <div className="flex border-b border-border gap-2">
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
            </Modal>
        </div>
    );
}
