import { getWebsiteValidationError } from "@/utils/validation";
import { normalizePhone, validatePhoneNumber } from "@/components/tickets/PhoneNumberInput";

export const LEGACY_COMPANY_ADDRESS_LABEL = "Company/Institution Address";

export const COMPANY_ADDRESS_LABELS = [
    LEGACY_COMPANY_ADDRESS_LABEL,
    "Company/Institution Street Address",
    "Company/Institution City",
    "Company/Institution State",
    "Company/Institution Zip Code",
    "Company/Institution Country",
];

export function normalizeQuestionLabel(question: any) {
    return (question?.label || question?.description || "")
        .replace(/[\*:\s]+$/g, "")
        .trim();
}

export function isLegacyCompanyAddressQuestion(question: any) {
    return normalizeQuestionLabel(question) === LEGACY_COMPANY_ADDRESS_LABEL;
}

export function isWebsiteQuestion(question: any) {
    const text = `${question?.label || ""} ${question?.description || ""}`.toLowerCase();
    return text.includes("website") && !text.includes("phone");
}

export function getCharacterLimitForQuestion(question: any) {
    const label = normalizeQuestionLabel(question);
    if (
        label === "Full Legal Name for Company/Institution"
        || COMPANY_ADDRESS_LABELS.includes(label)
        || isWebsiteQuestion(question)
        || label === "Host ID"
    ) {
        return 255;
    }
    return null;
}

export function isRestrictedOsProduct(label: string) {
    return label.startsWith("ASIP Programmer for VPU_Orin")
        || label.startsWith("ASIP Programmer for VPU_Thor")
        || label.startsWith("ARC nSIM")
        || label.startsWith("nSIM Free");
}

export function plainTextFromHtml(value: string) {
    if (!value) return "";
    if (typeof document === "undefined") return value.replace(/<[^>]+>/g, " ").trim();
    const element = document.createElement("div");
    element.innerHTML = value;
    return (element.textContent || element.innerText || "").trim();
}

export function isEvalAnswerEmpty(value: any) {
    if (value === undefined || value === null) return true;
    if (typeof value !== "string") return false;
    if (!value || value.trim() === "" || value.trim() === "<p></p>") return true;
    return plainTextFromHtml(value) === "";
}

export function getQuestionValidation(question: any, value: any, isSubmitting = false) {
    const label = normalizeQuestionLabel(question);
    const textValue = typeof value === "string" ? value : "";

    if (label === "Company/Institution Phone Number") {
        return validatePhoneNumber(textValue);
    }

    if (isWebsiteQuestion(question)) {
        const websiteError = getWebsiteValidationError(textValue, { isTyping: !isSubmitting });
        if (websiteError) {
            return { hasError: true, message: websiteError };
        }
        return { hasError: false, message: undefined };
    }

    const companyTextFields = [
        "Full Legal Name for Company/Institution",
        ...COMPANY_ADDRESS_LABELS,
    ];
    if (companyTextFields.includes(label) && textValue.length > 0 && /^\s/.test(textValue)) {
        return {
            hasError: true,
            message: `${label} cannot start with spaces.`,
        };
    }

    if (label === "Host ID" && textValue.length > 255) {
        return {
            hasError: true,
            message: "Host ID can't exceed 255 characters.",
        };
    }

    const maxLength = getCharacterLimitForQuestion(question);
    if (maxLength && textValue.length > maxLength) {
        return {
            hasError: true,
            message: `${label} can't exceed ${maxLength} characters.`,
        };
    }

    return { hasError: false, message: undefined };
}

export function mandatoryFieldLabel(question: any) {
    let displayLabel = question?.description || question?.label || "This field";
    if (displayLabel.includes(".") && displayLabel.length > 60) {
        const firstSentence = displayLabel.split(".")[0].trim();
        if (firstSentence.length > 20) displayLabel = firstSentence;
    }
    if (displayLabel.length > 70) displayLabel = `${displayLabel.substring(0, 67)}...`;
    return question?.label && question.label.length < 5 ? `[${question.label}] ${displayLabel}` : displayLabel;
}

export function toFormAnswer(question: any, value: string) {
    if (question?.type === "choice" || question?.type === "cs" || question?.type === "cd") {
        const choice = (question.choices || []).find((c: any) => c.label === value || String(c.id) === value);
        return choice ? { choices: [String(choice.id)] } : null;
    }
    if (question?.type === "date" || question?.type === "da") return { date: value };
    if (question?.type === "rt" || question?.type === "paragraph") {
        return {
            adf: {
                type: "doc",
                version: 1,
                content: [{ type: "paragraph", content: [{ type: "text", text: plainTextFromHtml(value) }] }],
            },
        };
    }
    const fieldLabel = normalizeQuestionLabel(question);
    return {
        text: fieldLabel === "Company/Institution Phone Number" && typeof value === "string"
            ? normalizePhone(value)
            : value,
    };
}
