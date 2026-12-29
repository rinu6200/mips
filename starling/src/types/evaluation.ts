// APINTAKE-49 evaluation request intake. Mirrors the backend contract in
// Starling-Backend/features/jira/services/evaluation.

export type QuestionType =
    | "text"
    | "textarea"
    | "email"
    | "phone"
    | "date"
    | "number"
    | "yes_no"
    | "certification"
    | "acknowledgement"
    | "single_choice"
    | "multi_choice"
    | "confirm"
    | "party"
    | "party_list";

export interface QuestionOption {
    value: string;
    label: string;
}

export type Condition =
    | { question: string; equals: string }
    | { question: string; includes: string }
    | { all: Condition[] }
    | { any: Condition[] };

export interface QuestionDefinition {
    id: string;
    type: QuestionType;
    label: string;
    help?: string;
    options?: QuestionOption[];
    optionSet?: string;
    showIf?: Condition;
    includeRole?: boolean;
    includeWebsite?: boolean;
    itemLabel?: string;
}

export interface SectionDefinition {
    id: string;
    title: string;
    description?: string;
    showIf?: Condition;
    questions: QuestionDefinition[];
}

export interface QuestionnaireTemplate {
    id: QuestionnaireId;
    version: string;
    title: string;
    shortTitle: string;
    sourceDocument?: string;
    intro?: string;
    optionSets?: Record<string, QuestionOption[]>;
    sections: SectionDefinition[];
}

export type QuestionnaireId = "us_person_v0_0" | "full_epci_v4_0";

export interface Party {
    legalName: string;
    street: string;
    city: string;
    state?: string;
    postalCode?: string;
    country: string;
    role?: string;
    website?: string;
}

/** An additional entry of a repeatable Jira question group (Consignee #2, …): field key → answer. */
export type RepeatEntry = Record<string, string>;

export type AnswerValue = string | string[] | boolean | Party | Party[] | RepeatEntry[] | undefined;
export type Answers = Record<string, AnswerValue>;

export interface Organization {
    legalName: string;
    legalNameLocal: string;
    street: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    website: string;
    registrationNumber: string;
}

export interface Requestor {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    jobTitle: string;
}

export interface TradeComplianceContact {
    name: string;
    title: string;
    phone: string;
    email: string;
}

export type YesNo = "yes" | "no" | "";
export type EndUserSameAs = "requesting" | "receiving" | "other" | "";

export interface CustomerInfo {
    requestor: Requestor;
    receivesAndUses: YesNo;
    requestingOrg: Organization;
    receivingOrgSameAsRequesting: boolean;
    receivingOrg: Organization;
    endUserSameAs: EndUserSameAs;
    endUser: Organization;
    tradeComplianceContact: TradeComplianceContact;
}

export interface RequestDetails {
    productId: string;
    summary: string;
    licenseType: string;
    durationDays: string;
    operatingSystem: string;
    hostId: string;
    licenseStartDate: string;
    comments: string;
}

export interface Geolocation {
    status: "idle" | "loading" | "success" | "failed";
    countryCode?: string;
    country?: string;
    location?: string;
    checkedAt?: string;
    /** "server" when verified by the backend; "dev_override" only in local development. */
    source?: "server" | "dev_override";
    /** Shown when the backend could not verify the location. */
    error?: string;
}

export interface SecondaryDocument {
    objectKey: string;
    fileName: string;
    size: number;
    uploadedAt: string;
}

export type IntakePath = "online" | "secondary";

export interface ValidationIssue {
    sectionId: string;
    questionId: string;
    message: string;
}

export type WizardStep = 0 | 1 | 2 | 3;

export interface EvaluationDraft {
    step: WizardStep;
    sectionId: string;
    request: RequestDetails;
    customer: CustomerInfo;
    usPersonAnswer: YesNo;
    answers: Answers;
    secondaryDocument: SecondaryDocument | null;
    /** Idempotency key for the create call; kept with the draft so a retried submit cannot create a second ticket. */
    submissionId?: string;
}

/** Payload sent to the backend as `intake`. */
export interface EvaluationIntake {
    path: IntakePath;
    customer: CustomerInfo;
    license: RequestDetails & { productLabel: string };
    geolocation: Geolocation;
    usPersonAnswer: "yes" | "no" | null;
    questionnaireId: QuestionnaireId | null;
    answers: Answers;
    secondaryDocument: SecondaryDocument | null;
    /** "jira_forms" when answered against a Jira Form (EVAL_JIRA_QUESTIONNAIRE). */
    questionnaireSource?: "jira_forms" | "json" | null;
    /** The Jira Form's `updated` timestamp the answers were given against. */
    questionnaireVersion?: string | null;
    /** Stored by the backend: the exact questionnaire the requestor answered. */
    questionnaireSnapshot?: JiraQuestionnaire;
    clientGeolocation?: Geolocation;
}

export interface JiraFormState {
    status: "submitted" | "failed" | "pending";
    formName?: string;
    submittedAt?: string;
    attemptedAt?: string;
    failedStep?: string;
    error?: string;
    questions?: string[];
    answerCount?: number;
    verified?: boolean;
    attempts?: number;
    /** Repeatable-group entries (e.g. "Consignee #2") the Jira form has no question to hold. */
    groupEntriesNotInForm?: string[];
}

export interface IntakeVersion {
    version: number;
    kind: "original" | "resubmitted";
    submittedAt: string;
    submittedBy: string;
    intake: EvaluationIntake & { schemaVersion?: number };
    jiraForm?: JiraFormState | null;
}

// ─── Jira Forms questionnaires (normalized by the backend) ───────────────────

export type QuestionnaireMode = "json" | "jira";

export interface RichSpan {
    text: string;
    marks?: string[];
    href?: string;
}

export type FormBlock =
    | { type: "field"; fieldId: string }
    | { type: "paragraph"; content: RichSpan[] }
    | { type: "heading"; level: number; content: RichSpan[] }
    | { type: "list"; ordered: boolean; start?: number; items: FormBlock[][] }
    | { type: "divider" }
    | { type: "columns"; columns: { width: number | null; content: FormBlock[] }[] }
    | { type: "table"; rows: { header: boolean; content: FormBlock[] }[][] }
    | { type: "panel"; panelType: string; content: FormBlock[] }
    | { type: "quote"; content: FormBlock[] }
    | { type: "code"; text: string }
    | { type: "unsupported"; adfType: string; text: string };

export type JiraFieldType =
    | "text"
    | "textarea"
    | "email"
    | "url"
    | "number"
    | "date"
    | "radio"
    | "dropdown"
    | "checkbox"
    | "multiselect"
    | "unsupported";

export interface JiraFieldValidation {
    minLength?: number;
    maxLength?: number;
    minWords?: number;
    maxWords?: number;
    min?: number;
    max?: number;
    wholeNumber?: boolean;
    minDate?: string;
    maxDate?: string;
    minSelections?: number;
    maxSelections?: number;
    requiredChoice?: string;
    pattern?: string;
    patternMessage?: string;
}

export interface JiraFormField {
    id: string;
    /** Stable answer key: the Jira field key (e.g. "s1.q8a") or "jira:<id>" when missing. */
    key: string;
    keySource: "questionKey" | "jiraId";
    jiraType: string;
    type: JiraFieldType;
    /** Display number exactly as defined in Jira ("8a"); null for unnumbered sub-fields. */
    number: string | null;
    label: string;
    help: string;
    note: string;
    required: boolean;
    choices: { id: string; label: string; other: boolean }[];
    validation: JiraFieldValidation;
    sectionId: string | null;
}

export interface JiraFormCheck {
    fieldId: string;
    fieldKey?: string;
    type: string;
    values: string[];
}

export interface JiraFormCondition {
    id: string;
    effect: "show" | "hide";
    sectionIds: string[];
    operator: "AND" | "OR";
    groups: { operator: "AND" | "OR"; checks: JiraFormCheck[] }[];
    supported: boolean;
}

export interface JiraFormSection {
    id: string;
    name: string;
    elements: FormBlock[];
    fieldIds: string[];
    conditionIds: string[];
    conditional: boolean;
    groupId: string | null;
}

export interface JiraFormGroup {
    id: string;
    prefix: string | null;
    title: string;
    sectionIds: string[];
}

export interface JiraFormNotice {
    code: string;
    message: string;
    ref?: string;
}

export interface JiraQuestionnaire {
    schemaVersion: number;
    source: "jira_forms";
    templateId: QuestionnaireId;
    formId: string;
    name: string;
    updated: string;
    intro: FormBlock[];
    sections: JiraFormSection[];
    groups: JiraFormGroup[];
    fields: Record<string, JiraFormField>;
    conditions: Record<string, JiraFormCondition>;
    warnings: JiraFormNotice[];
    errors: JiraFormNotice[];
}
