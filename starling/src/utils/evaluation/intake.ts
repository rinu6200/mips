import type {
    CustomerInfo,
    EvaluationDraft,
    EvaluationIntake,
    Geolocation,
    IntakePath,
    JiraQuestionnaire,
    Organization,
    QuestionnaireTemplate,
    RequestDetails,
    ValidationIssue,
} from "@/types/evaluation";
import { determineQuestionnaire, RoutingDecision, US_PERSON_QUESTION } from "./routing";
import { TEXT_MAX, TEXTAREA_MAX, validateAnswers, visibleAnswers } from "./questionnaireEngine";
import { isValidIsoDate, validateJiraAnswers, visibleJiraAnswers } from "./jiraFormEngine";

// Keep in sync with Starling-Backend/features/jira/services/evaluation/intake_validation.py.

export const OPERATING_SYSTEMS = ["Linux", "Windows"];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const COUNTRY_RE = /^[A-Z]{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyOrganization = (): Organization => ({
    legalName: "",
    legalNameLocal: "",
    street: "",
    city: "",
    state: "",
    postalCode: "",
    country: "",
    website: "",
    registrationNumber: "",
});

export const emptyCustomer = (): CustomerInfo => ({
    requestor: { firstName: "", lastName: "", email: "", phone: "", jobTitle: "" },
    receivesAndUses: "",
    requestingOrg: emptyOrganization(),
    receivingOrgSameAsRequesting: true,
    receivingOrg: emptyOrganization(),
    endUserSameAs: "",
    endUser: emptyOrganization(),
    tradeComplianceContact: { name: "", title: "", phone: "", email: "" },
});

export const emptyRequest = (): RequestDetails => ({
    productId: "",
    summary: "",
    licenseType: "",
    durationDays: "30",
    operatingSystem: "",
    hostId: "",
    licenseStartDate: "",
    comments: "",
});

export const emptyDraft = (): EvaluationDraft => ({
    step: 0,
    sectionId: "",
    request: emptyRequest(),
    customer: emptyCustomer(),
    usPersonAnswer: "",
    answers: {},
    secondaryDocument: null,
});

const t = (value?: string | null) => (value || "").trim();
const issue = (sectionId: string, questionId: string, message: string): ValidationIssue => ({ sectionId, questionId, message });

export function intakePath(customer: CustomerInfo): IntakePath | null {
    if (customer.receivesAndUses === "yes") return "online";
    if (customer.receivesAndUses === "no") return "secondary";
    return null;
}

export function resolvedOrganizations(customer: CustomerInfo) {
    const requesting = customer.requestingOrg;
    const receiving = customer.receivingOrgSameAsRequesting ? requesting : customer.receivingOrg;
    const endUser = customer.endUserSameAs === "requesting"
        ? requesting
        : customer.endUserSameAs === "receiving"
            ? receiving
            : customer.endUser;
    return { requesting, receiving, endUser };
}

export function validateRequest(request: RequestDetails, licenseType: string): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (!request.productId) issues.push(issue("request", "productId", "Select an Eval License Product."));
    if (!t(request.summary)) issues.push(issue("request", "summary", "Summary is required."));
    else if (request.summary.length > 255) issues.push(issue("request", "summary", "Summary can't exceed 255 characters."));
    if (!t(licenseType)) issues.push(issue("request", "licenseType", "License Type is required."));
    const duration = Number(request.durationDays);
    if (!t(request.durationDays) || Number.isNaN(duration) || duration <= 0) {
        issues.push(issue("request", "durationDays", "License Duration must be greater than zero."));
    }
    if (!OPERATING_SYSTEMS.includes(request.operatingSystem)) issues.push(issue("request", "operatingSystem", "Select an operating system."));
    if (!t(request.hostId)) issues.push(issue("request", "hostId", "Host ID is required."));
    else if (request.hostId.length > TEXT_MAX) issues.push(issue("request", "hostId", "Host ID can't exceed 255 characters."));
    if (!t(request.licenseStartDate)) issues.push(issue("request", "licenseStartDate", "License start date is required."));
    else if (!isValidIsoDate(request.licenseStartDate)) issues.push(issue("request", "licenseStartDate", "Enter a valid license start date."));
    if (request.comments.length > TEXTAREA_MAX) issues.push(issue("request", "comments", `Comments can't exceed ${TEXTAREA_MAX} characters.`));
    return issues;
}

const ORG_REQUIRED: [keyof Organization, string][] = [
    ["legalName", "legal name"],
    ["street", "street address"],
    ["city", "city"],
    ["country", "country"],
    ["website", "website"],
    ["registrationNumber", "business registration number"],
];

function checkOrg(org: Organization, label: string, field: string): ValidationIssue[] {
    const issues = ORG_REQUIRED
        .filter(([key]) => !t(org[key]))
        .map(([key, name]) => issue("customer", `${field}.${key}`, `${label}: ${name} is required.`));
    if (t(org.country) && !COUNTRY_RE.test(org.country)) issues.push(issue("customer", `${field}.country`, `${label}: select a valid country.`));
    (Object.keys(org) as (keyof Organization)[]).forEach((key) => {
        if (t(org[key]).length > TEXT_MAX) issues.push(issue("customer", `${field}.${key}`, `${label}: ${key} exceeds ${TEXT_MAX} characters.`));
    });
    return issues;
}

function checkContact(contact: Record<string, string>, label: string, field: string, keys: [string, string][]): ValidationIssue[] {
    const issues = keys
        .filter(([key]) => !t(contact[key]))
        .map(([key, name]) => issue("customer", `${field}.${key}`, `${label}: ${name} is required.`));
    if (t(contact.email) && !EMAIL_RE.test(t(contact.email))) issues.push(issue("customer", `${field}.email`, `${label}: enter a valid email address.`));
    if (t(contact.phone) && t(contact.phone).replace(/\D/g, "").length < 7) issues.push(issue("customer", `${field}.phone`, `${label}: enter a valid phone number.`));
    return issues;
}

export function validateCustomer(customer: CustomerInfo): ValidationIssue[] {
    const issues = checkContact({ ...customer.requestor }, "Requestor", "requestor", [
        ["firstName", "first name"], ["lastName", "last name"], ["email", "email"], ["phone", "phone number"],
    ]);
    if (!customer.receivesAndUses) {
        issues.push(issue("customer", "receivesAndUses", "State whether your organization will receive and actually use or incorporate the items."));
    }
    if (!customer.endUserSameAs) issues.push(issue("customer", "endUserSameAs", "Identify the ultimate end user."));
    issues.push(...checkOrg(customer.requestingOrg, "Requesting organization", "requestingOrg"));
    if (customer.receivesAndUses === "no" && customer.receivingOrgSameAsRequesting) {
        issues.push(issue("customer", "receivingOrgSameAsRequesting", "The receiving organization must be the organization that will receive and use the items."));
    }
    if (!customer.receivingOrgSameAsRequesting) issues.push(...checkOrg(customer.receivingOrg, "Receiving organization", "receivingOrg"));
    if (customer.endUserSameAs === "other") issues.push(...checkOrg(customer.endUser, "Ultimate end user", "endUser"));
    issues.push(...checkContact({ ...customer.tradeComplianceContact }, "Trade Compliance contact", "tradeComplianceContact", [
        ["name", "name"], ["title", "title"], ["phone", "phone number"], ["email", "email"],
    ]));
    return issues;
}

/** Issues for the questionnaire step (geolocation, routing, answers or the secondary PDF). */
export function validateQuestionnaire(
    draft: EvaluationDraft,
    geolocation: Geolocation,
    template: QuestionnaireTemplate | null,
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (geolocation.status !== "success" || !geolocation.countryCode) {
        issues.push(issue("questionnaire", "geolocation", "IP geolocation must succeed before the request can be submitted. Retry the lookup or contact Atlas Portal support if it keeps failing."));
    }
    const path = intakePath(draft.customer);
    if (path === "secondary") {
        if (!draft.secondaryDocument?.objectKey) {
            issues.push(issue("questionnaire", "secondaryDocument", "Upload the completed questionnaire PDF from the receiving organization."));
        }
        return issues;
    }
    if (path !== "online") return issues;
    const route = determineQuestionnaire(draft.customer.requestingOrg.country, geolocation.countryCode, draft.usPersonAnswer);
    if (route.requiresUsPersonAnswer && !draft.usPersonAnswer) {
        issues.push(issue("questionnaire", "usPersonAnswer", `Answer: ${US_PERSON_QUESTION}`));
    }
    if (route.templateId && template?.id === route.templateId) {
        issues.push(...validateAnswers(template, draft.answers));
    } else if (route.templateId) {
        issues.push(issue("questionnaire", "questionnaireId", "The questionnaire is still loading."));
    }
    return issues;
}

export function buildIntake(
    draft: EvaluationDraft,
    geolocation: Geolocation,
    template: QuestionnaireTemplate | null,
    productLabel: string,
): EvaluationIntake {
    const path = intakePath(draft.customer) || "online";
    const route = determineQuestionnaire(draft.customer.requestingOrg.country, geolocation.countryCode, draft.usPersonAnswer);
    const online = path === "online";
    return {
        path,
        customer: draft.customer,
        license: {
            ...draft.request,
            hostId: t(draft.request.hostId),
            comments: t(draft.request.comments),
            productLabel,
        },
        geolocation,
        usPersonAnswer: online && route.requiresUsPersonAnswer && draft.usPersonAnswer ? draft.usPersonAnswer : null,
        questionnaireId: online ? route.templateId : null,
        answers: online && template ? visibleAnswers(template, draft.answers) : {},
        secondaryDocument: online ? null : draft.secondaryDocument,
    };
}

/** Jira-questionnaire mode: the route and geolocation come from the backend (server-verified). */
export function validateJiraQuestionnaire(
    draft: EvaluationDraft,
    geolocation: Geolocation,
    route: RoutingDecision | null,
    schema: JiraQuestionnaire | null,
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (geolocation.status !== "success" || !geolocation.countryCode) {
        issues.push(issue("questionnaire", "geolocation", geolocation.error || "Your location must be verified before the request can be submitted. Retry, or contact Atlas Portal support if it keeps failing."));
    }
    const path = intakePath(draft.customer);
    if (path === "secondary") {
        if (!draft.secondaryDocument?.objectKey) {
            issues.push(issue("questionnaire", "secondaryDocument", "Upload the completed questionnaire PDF from the receiving organization."));
        }
        return issues;
    }
    if (path !== "online" || !route) return issues;
    if (route.requiresUsPersonAnswer && !draft.usPersonAnswer) {
        issues.push(issue("questionnaire", "usPersonAnswer", `Answer: ${US_PERSON_QUESTION}`));
    }
    if (route.templateId && schema?.templateId === route.templateId) {
        issues.push(...validateJiraAnswers(schema, draft.answers));
    } else if (route.templateId) {
        issues.push(issue("questionnaire", "questionnaireId", "The questionnaire is still loading."));
    }
    return issues;
}

export function buildJiraIntake(
    draft: EvaluationDraft,
    geolocation: Geolocation,
    route: RoutingDecision | null,
    schema: JiraQuestionnaire | null,
    productLabel: string,
): EvaluationIntake {
    const path = intakePath(draft.customer) || "online";
    const online = path === "online";
    const active = online && schema && route?.templateId === schema.templateId ? schema : null;
    return {
        path,
        customer: draft.customer,
        license: {
            ...draft.request,
            hostId: t(draft.request.hostId),
            comments: t(draft.request.comments),
            productLabel,
        },
        geolocation,
        usPersonAnswer: online && route?.requiresUsPersonAnswer && draft.usPersonAnswer ? draft.usPersonAnswer : null,
        questionnaireId: online ? route?.templateId || null : null,
        questionnaireSource: online ? "jira_forms" : null,
        questionnaireVersion: active ? active.updated : null,
        answers: active ? visibleJiraAnswers(active, draft.answers) : {},
        secondaryDocument: online ? null : draft.secondaryDocument,
    };
}
