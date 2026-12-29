import type {
    Answers,
    AnswerValue,
    Condition,
    Party,
    QuestionDefinition,
    QuestionnaireTemplate,
    QuestionOption,
    SectionDefinition,
    ValidationIssue,
} from "@/types/evaluation";
import { isValidIsoDate } from "./jiraFormEngine";

// Keep in sync with Starling-Backend/features/jira/services/evaluation/questionnaire_engine.py.
// The backend re-validates every submission; these rules drive live feedback and progress.

export const TEXT_MAX = 255;
export const TEXTAREA_MAX = 5000;

const FIXED_OPTIONS: Partial<Record<QuestionDefinition["type"], QuestionOption[]>> = {
    yes_no: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
    ],
    certification: [
        { value: "certify", label: "Signatory company certifies" },
        { value: "does_not_certify", label: "Signatory company does not certify" },
    ],
    acknowledgement: [
        { value: "agree", label: "Signatory company acknowledges and agrees" },
        { value: "does_not_agree", label: "Signatory company does not acknowledge and agree" },
    ],
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;

export function questionOptions(template: QuestionnaireTemplate, question: QuestionDefinition): QuestionOption[] {
    return FIXED_OPTIONS[question.type]
        || question.options
        || (question.optionSet ? template.optionSets?.[question.optionSet] : undefined)
        || [];
}

function matches(condition: Condition, answers: Answers, visible: Set<string>): boolean {
    if ("all" in condition) return condition.all.every((c) => matches(c, answers, visible));
    if ("any" in condition) return condition.any.some((c) => matches(c, answers, visible));
    // A hidden question's stale answer must never reveal follow-ups.
    if (!visible.has(condition.question)) return false;
    const value = answers[condition.question];
    if ("equals" in condition) return value === condition.equals;
    return Array.isArray(value) && (value as unknown[]).includes(condition.includes);
}

export interface VisibleSection {
    section: SectionDefinition;
    questions: QuestionDefinition[];
}

export function visibleStructure(template: QuestionnaireTemplate, answers: Answers): VisibleSection[] {
    const visible = new Set<string>();
    const result: VisibleSection[] = [];
    for (const section of template.sections) {
        if (section.showIf && !matches(section.showIf, answers, visible)) continue;
        const questions: QuestionDefinition[] = [];
        for (const question of section.questions) {
            if (question.showIf && !matches(question.showIf, answers, visible)) continue;
            visible.add(question.id);
            questions.push(question);
        }
        result.push({ section, questions });
    }
    return result;
}

const text = (value: AnswerValue) => (typeof value === "string" ? value.trim() : "");

function partyIssue(party: unknown, question: QuestionDefinition): string | null {
    if (!party || typeof party !== "object" || Array.isArray(party)) return "is required";
    const p = party as Party;
    if (![p.legalName, p.street, p.city, p.country].every((v) => typeof v === "string" && v.trim())) {
        return "requires legal name, street address, city and country";
    }
    if (!COUNTRY_RE.test(p.country.trim())) return "has an invalid country";
    if (question.includeRole && !(p.role || "").trim()) return "requires a role for every entry";
    const tooLong = [p.legalName, p.street, p.city, p.state, p.postalCode, p.country, p.role, p.website]
        .some((v) => (v || "").trim().length > TEXT_MAX);
    return tooLong ? `exceeds ${TEXT_MAX} characters` : null;
}

/** Short problem description, or null when the answer is complete. */
export function valueIssue(template: QuestionnaireTemplate, question: QuestionDefinition, value: AnswerValue): string | null {
    switch (question.type) {
        case "text":
        case "textarea":
        case "email":
        case "phone":
        case "date":
        case "number": {
            const t = text(value);
            if (!t) return "is required";
            const limit = question.type === "textarea" ? TEXTAREA_MAX : TEXT_MAX;
            if (t.length > limit) return `exceeds ${limit} characters`;
            if (question.type === "email" && !EMAIL_RE.test(t)) return "must be a valid email address";
            if (question.type === "phone" && t.replace(/\D/g, "").length < 7) return "must be a valid phone number";
            if (question.type === "date" && !isValidIsoDate(t)) return "must be a valid date";
            if (question.type === "number") {
                const n = Number(t);
                if (Number.isNaN(n)) return "must be a number";
                if (n < 0) return "must be zero or greater";
            }
            return null;
        }
        case "yes_no":
        case "certification":
        case "acknowledgement":
        case "single_choice":
            return questionOptions(template, question).some((o) => o.value === value) ? null : "is required";
        case "multi_choice": {
            if (!Array.isArray(value) || value.length === 0) return "requires at least one selection";
            const allowed = new Set(questionOptions(template, question).map((o) => o.value));
            return (value as string[]).every((v) => allowed.has(v)) ? null : "has an invalid selection";
        }
        case "confirm":
            return value === true ? null : "must be confirmed";
        case "party":
            return partyIssue(value, question);
        case "party_list": {
            if (!Array.isArray(value) || value.length === 0) return "requires at least one entry";
            for (const item of value as unknown[]) {
                const issue = partyIssue(item, question);
                if (issue) return issue;
            }
            return null;
        }
        default:
            return "has an unsupported question type";
    }
}

export function shortLabel(label: string, limit = 90) {
    const clean = label.split(/\s+/).join(" ");
    return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
}

export function validateAnswers(template: QuestionnaireTemplate, answers: Answers): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const { section, questions } of visibleStructure(template, answers)) {
        for (const question of questions) {
            const issue = valueIssue(template, question, answers[question.id]);
            if (issue) {
                issues.push({
                    sectionId: section.id,
                    questionId: question.id,
                    message: `${section.title}: "${shortLabel(question.label)}" ${issue}.`,
                });
            }
        }
    }
    return issues;
}

export interface SectionProgress {
    id: string;
    title: string;
    answered: number;
    total: number;
    complete: boolean;
}

export function sectionProgress(template: QuestionnaireTemplate, answers: Answers): SectionProgress[] {
    return visibleStructure(template, answers).map(({ section, questions }) => {
        const answered = questions.filter((q) => !valueIssue(template, q, answers[q.id])).length;
        return { id: section.id, title: section.title, answered, total: questions.length, complete: answered === questions.length };
    });
}

/** Drop answers to hidden questions so stale branches are never submitted. */
export function visibleAnswers(template: QuestionnaireTemplate, answers: Answers): Answers {
    const kept: Answers = {};
    for (const { questions } of visibleStructure(template, answers)) {
        for (const q of questions) {
            if (answers[q.id] !== undefined) kept[q.id] = answers[q.id];
        }
    }
    return kept;
}

export function formatAnswer(template: QuestionnaireTemplate, question: QuestionDefinition, value: AnswerValue): string {
    if (value === undefined || value === null || value === "") return "—";
    if (question.type === "confirm") return value === true ? "Confirmed" : "—";
    const options = questionOptions(template, question);
    const label = (v: string) => options.find((o) => o.value === v)?.label || v;
    if (Array.isArray(value)) {
        if (question.type === "multi_choice") return (value as string[]).map(label).join("; ");
        return `${value.length} entr${value.length === 1 ? "y" : "ies"}`;
    }
    if (typeof value === "string") return options.length ? label(value) : value;
    return "";
}
