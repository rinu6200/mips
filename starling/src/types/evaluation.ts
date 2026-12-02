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

export type AnswerValue = string | string[] | boolean | Party | Party[] | undefined;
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
    organizationType: string;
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
}

export interface IntakeVersion {
    version: number;
    kind: "original" | "resubmitted";
    submittedAt: string;
    submittedBy: string;
    intake: EvaluationIntake & { schemaVersion?: number };
}
