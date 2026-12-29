import type {
    Answers,
    AnswerValue,
    FormBlock,
    JiraFormCheck,
    JiraFormCondition,
    JiraFormField,
    JiraFormSection,
    JiraQuestionnaire,
    RepeatEntry,
    RichSpan,
    ValidationIssue,
} from "@/types/evaluation";
import { COUNTRY_OPTIONS, countryName } from "@/utils/evaluation/countries";

// Keep in sync with Starling-Backend/features/jira/services/evaluation/jira_form_engine.py.
// The backend re-evaluates every condition and answer at submission; these rules drive live
// feedback, progress and the review screen.

export const JIRA_TEXT_MAX = 255;
export const JIRA_TEXTAREA_MAX = 5000;

// Short-text "Country" questions of both forms, answered with the ISO country picker (the backend
// sends Jira the country name). The keys are distinct across the two forms.
const COUNTRY_QUESTION_KEYS = new Set([
    "s1.q1avi", "s1.q2avi", "s2.q3f", "s2.q9f", "s2.q10f", "s2.q11g", "s2.q12g", "s2.q15f", "s2.q16f",
]);
export const isCountryField = (field: JiraFormField) => COUNTRY_QUESTION_KEYS.has(field.key) && field.type === "text";

/** ISO alpha-2 code for a code or country name, or null when unknown. */
export function resolveCountryCode(value: string): string | null {
    const t = value.trim();
    if (!t) return null;
    const upper = t.toUpperCase();
    const folded = t.toLowerCase();
    return COUNTRY_OPTIONS.find((o) => o.value === upper || o.label.toLowerCase() === folded)?.value ?? null;
}

const CHOICE_TYPES = new Set(["radio", "dropdown", "checkbox", "multiselect"]);
const MULTI_TYPES = new Set(["checkbox", "multiselect"]);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const URL_RE = /^https?:\/\/\S+$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Strict calendar validation for YYYY-MM-DD strings (rejects impossible dates such as 2026-02-30). */
export function isValidIsoDate(value: string): boolean {
    if (!DATE_RE.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
        parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() === month - 1 &&
        parsed.getUTCDate() === day
    );
}

export const isChoiceField = (field: JiraFormField) => CHOICE_TYPES.has(field.type);
export const isMultiField = (field: JiraFormField) => MULTI_TYPES.has(field.type);

const text = (value: AnswerValue) => (typeof value === "string" ? value.trim() : "");

function selected(value: AnswerValue): string[] {
    if (Array.isArray(value)) return (value as unknown[]).filter((v): v is string => typeof v === "string" && !!v);
    return typeof value === "string" && value ? [value] : [];
}

export function isEmptyAnswer(field: JiraFormField, value: AnswerValue): boolean {
    return isChoiceField(field) ? selected(value).length === 0 : !text(value);
}

const NUMBER_RE = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

const toNumber = (value: AnswerValue) => {
    const t = text(value);
    if (!NUMBER_RE.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
};

function ordered(field: JiraFormField, value: AnswerValue): number | string | null {
    if (field.type === "number") return toNumber(value);
    const t = text(value);
    return isValidIsoDate(t) ? t : null;
}

function checkMatches(check: JiraFormCheck, field: JiraFormField, value: AnswerValue): boolean {
    const kind = check.type;
    const values = check.values || [];
    if (kind === "EMPTY") return isEmptyAnswer(field, value);
    if (kind === "NOT_EMPTY") return !isEmptyAnswer(field, value);
    if (isChoiceField(field)) {
        const chosen = new Set(selected(value));
        const wanted = new Set(values);
        const overlap = values.some((v) => chosen.has(v));
        const same = chosen.size === wanted.size && [...chosen].every((v) => wanted.has(v));
        switch (kind) {
            case "SOME_OF": return overlap;
            case "ALL_OF": return wanted.size > 0 && values.every((v) => chosen.has(v));
            case "NONE_OF": return !overlap;
            case "EQUAL_TO": return same;
            case "DOES_NOT_EQUAL": return !same;
            default: return false;
        }
    }
    if (field.type === "number" || field.type === "date") {
        const current = ordered(field, value);
        const bounds = values.map((v) => ordered(field, v));
        if (kind === "DOES_NOT_EQUAL") return current === null || !bounds.length || current !== bounds[0];
        if (current === null || !bounds.length || bounds[0] === null) return false;
        const first = bounds[0];
        switch (kind) {
            case "EQUAL_TO": return current === first;
            case "GREATER_THAN": return current > first;
            case "GREATER_THAN_OR_EQUAL_TO": return current >= first;
            case "LESS_THAN": return current < first;
            case "LESS_THAN_OR_EQUAL_TO": return current <= first;
            case "BETWEEN": return bounds.length > 1 && bounds[1] !== null && first <= current && current <= (bounds[1] as typeof first);
            default: return false;
        }
    }
    const current = text(value).toLowerCase();
    const target = (values[0] || "").trim().toLowerCase();
    switch (kind) {
        case "EQUAL_TO": return current === target;
        case "DOES_NOT_EQUAL": return current !== target;
        case "CONTAINS": return !!target && current.includes(target);
        case "DOES_NOT_CONTAIN": return !target || !current.includes(target);
        default: return false;
    }
}

function satisfied(condition: JiraFormCondition, schema: JiraQuestionnaire, answers: Answers, visible: Set<string>): boolean {
    if (!condition.supported) return false;
    const checkOk = (check: JiraFormCheck) => {
        const field = schema.fields[check.fieldId];
        if (!field) return false;
        // A hidden question's stale answer must never reveal follow-ups.
        return checkMatches(check, field, visible.has(field.id) ? answers[field.key] : undefined);
    };
    const groups = condition.groups.map((g) => (g.operator === "AND" ? g.checks.every(checkOk) : g.checks.some(checkOk)));
    return condition.operator === "AND" ? groups.every(Boolean) : groups.some(Boolean);
}

/** Sections in document order whose show/hide conditions currently allow them. */
export function visibleSections(schema: JiraQuestionnaire, answers: Answers): JiraFormSection[] {
    const visibleFields = new Set<string>();
    const result: JiraFormSection[] = [];
    for (const section of schema.sections) {
        const applicable = section.conditionIds.map((id) => schema.conditions[id]).filter(Boolean);
        const shows = applicable.filter((c) => c.effect === "show");
        const hides = applicable.filter((c) => c.effect === "hide");
        let shown = !shows.length || shows.some((c) => satisfied(c, schema, answers, visibleFields));
        if (shown && hides.length) shown = !hides.some((c) => satisfied(c, schema, answers, visibleFields));
        if (shown) {
            section.fieldIds.forEach((id) => visibleFields.add(id));
            result.push(section);
        }
    }
    return result;
}

export function visibleFieldIds(schema: JiraQuestionnaire, answers: Answers): Set<string> {
    return new Set(visibleSections(schema, answers).flatMap((s) => s.fieldIds));
}

export const displayNumber = (field: JiraFormField) => (field.number ? `${field.number}.` : "");

function shortLabel(label: string, limit = 90) {
    const clean = label.split(/\s+/).join(" ");
    return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
}

/** Short problem description, or null when the answer is acceptable. */
export function jiraValueIssue(field: JiraFormField, value: AnswerValue): string | null {
    const rules = field.validation || {};
    if (field.type === "unsupported") {
        if (field.required) return `can't be answered in Atlas Portal (unsupported Jira field type '${field.jiraType}'). Contact Atlas Portal support`;
        return value === undefined || value === "" || (Array.isArray(value) && !value.length) ? null : "can't be answered in Atlas Portal";
    }
    if (isChoiceField(field)) {
        if (value !== undefined && value !== null && typeof value !== "string" && !Array.isArray(value)) return "has an invalid answer";
        if (Array.isArray(value) && !isMultiField(field)) return "has an invalid answer";
        const chosen = selected(value);
        if (!chosen.length) {
            if (field.required && !field.choices.length) return "has no answer options configured in Jira. Contact Atlas Portal support";
            return field.required ? "is required" : null;
        }
        const allowed = new Set(field.choices.map((c) => c.id));
        if (!chosen.every((c) => allowed.has(c))) return "has an invalid selection";
        if (!isMultiField(field) && chosen.length > 1) return "accepts only one selection";
        if (rules.minSelections && chosen.length < rules.minSelections) return `requires at least ${rules.minSelections} selections`;
        if (rules.maxSelections && chosen.length > rules.maxSelections) return `allows at most ${rules.maxSelections} selections`;
        if (rules.requiredChoice && !chosen.includes(String(rules.requiredChoice))) {
            const label = field.choices.find((c) => c.id === String(rules.requiredChoice))?.label || "the required option";
            return `must include "${label}"`;
        }
        return null;
    }
    if (value !== undefined && value !== null && typeof value !== "string") return "has an invalid answer";
    const t = text(value);
    if (!t) return field.required ? "is required" : null;
    if (isCountryField(field)) return resolveCountryCode(t) ? null : "must be a valid country";
    const maxLength = rules.maxLength || (field.type === "textarea" ? JIRA_TEXTAREA_MAX : JIRA_TEXT_MAX);
    if (t.length > maxLength) return `exceeds ${maxLength} characters`;
    if (rules.minLength && t.length < rules.minLength) return `requires at least ${rules.minLength} characters`;
    const words = t.split(/\s+/).length;
    if (rules.minWords && words < rules.minWords) return `requires at least ${rules.minWords} words`;
    if (rules.maxWords && words > rules.maxWords) return `allows at most ${rules.maxWords} words`;
    if (field.type === "email" && !EMAIL_RE.test(t)) return "must be a valid email address";
    if (field.type === "url" && !URL_RE.test(t)) return "must be a valid web address (https://…)";
    if (field.type === "number") {
        const n = toNumber(t);
        if (n === null) return "must be a number";
        if (rules.wholeNumber && !Number.isInteger(n)) return "must be a whole number";
        if (rules.min !== undefined && n < Number(rules.min)) return `must be at least ${rules.min}`;
        if (rules.max !== undefined && n > Number(rules.max)) return `must be at most ${rules.max}`;
    }
    if (field.type === "date") {
        if (!isValidIsoDate(t)) return "must be a valid date";
        if (rules.minDate && t < String(rules.minDate).slice(0, 10)) return `must be on or after ${String(rules.minDate).slice(0, 10)}`;
        if (rules.maxDate && t > String(rules.maxDate).slice(0, 10)) return `must be on or before ${String(rules.maxDate).slice(0, 10)}`;
    }
    if (rules.pattern) {
        try {
            if (!new RegExp(`^(?:${rules.pattern})$`).test(t)) return rules.patternMessage || "is not in the expected format";
        } catch {
            // Patterns JavaScript cannot compile are enforced by the backend only.
        }
    }
    return null;
}

function groupOf(schema: JiraQuestionnaire) {
    const map = new Map<string, { id: string; title: string }>();
    for (const group of schema.groups) group.sectionIds.forEach((sid) => map.set(sid, { id: group.id, title: group.title }));
    return map;
}

// ─── Repeatable groups ───────────────────────────────────────────────────────
// Jira Forms has no repeating questions: each template defines one set of questions per group.
// Entry #1 is answered in those questions; further entries are kept under `repeat:<key>` and
// written to the group's optional overflow question (e.g. "Additional consignees") as text.

interface RepeatableGroupConfig {
    key: string;
    itemLabel: string;
    pluralLabel: string;
    fieldKeys: string[];
    overflowKey: string;
}

const REPEATABLE_GROUPS: Record<string, RepeatableGroupConfig[]> = {
    us_person_v0_0: [
        {
            key: "s1.q1a",
            itemLabel: "Parent company",
            pluralLabel: "parent companies",
            fieldKeys: ["s1.q1ai", "s1.q1aii", "s1.q1aiii", "s1.q1aiv", "s1.q1av", "s1.q1avi", "s1.q1avii"],
            overflowKey: "s1.q1aviii",
        },
        {
            key: "s2.q12",
            itemLabel: "Consignee",
            pluralLabel: "consignees",
            fieldKeys: ["s2.q12a", "s2.q12b", "s2.q12c", "s2.q12d", "s2.q12e", "s2.q12f", "s2.q12g"],
            overflowKey: "s2.q12h",
        },
    ],
    full_epci_v4_0: [
        {
            key: "s2.q11",
            itemLabel: "Consignee",
            pluralLabel: "consignees",
            // "s2.qde" is the State / province key as defined in the Jira template.
            fieldKeys: ["s2.q11a", "s2.q11b", "s2.q11c", "s2.q11d", "s2.qde", "s2.q11f", "s2.q11g"],
            overflowKey: "s2.q11h",
        },
    ],
};

export const REPEAT_PREFIX = "repeat:";
/** Entry #1 plus additional entries. */
export const MAX_GROUP_ENTRIES = 50;
const REPEATABLE_TYPES = new Set(["text", "textarea", "email", "url", "number", "date"]);

export interface RepeatableGroup {
    key: string;
    /** Answer key holding entries #2…n. */
    answerKey: string;
    itemLabel: string;
    pluralLabel: string;
    sectionId: string;
    fields: JiraFormField[];
    /** Optional Jira question that receives entries #2…n, or null when the form has none. */
    overflowField: JiraFormField | null;
}

/** Groups of this questionnaire whose questions all exist, in one section, with supported types. */
export function repeatableGroups(schema: JiraQuestionnaire): RepeatableGroup[] {
    const byKey = new Map(Object.values(schema.fields).map((f) => [f.key, f]));
    const groups: RepeatableGroup[] = [];
    for (const config of REPEATABLE_GROUPS[schema.templateId] || []) {
        const fields = config.fieldKeys.map((k) => byKey.get(k));
        if (fields.some((f) => !f || !f.sectionId || !REPEATABLE_TYPES.has(f.type))) continue;
        const resolved = fields as JiraFormField[];
        const sectionId = resolved[0].sectionId as string;
        if (resolved.some((f) => f.sectionId !== sectionId)) continue;
        const overflow = byKey.get(config.overflowKey);
        groups.push({
            key: config.key,
            answerKey: `${REPEAT_PREFIX}${config.key}`,
            itemLabel: config.itemLabel,
            pluralLabel: config.pluralLabel,
            sectionId,
            fields: resolved,
            overflowField: overflow && overflow.sectionId === sectionId && (overflow.type === "textarea" || overflow.type === "text") ? overflow : null,
        });
    }
    return groups;
}

/** Field ids Atlas fills itself (never shown, validated or answered directly). */
export function overflowFieldIds(schema: JiraQuestionnaire): Set<string> {
    return new Set(repeatableGroups(schema).flatMap((g) => (g.overflowField ? [g.overflowField.id] : [])));
}

export const entryTitle = (group: Pick<RepeatableGroup, "itemLabel">, number: number) => `${group.itemLabel} #${number}`;

/** Validation/error id of a field in additional entry `index` (0 = entry #2). */
export const repeatFieldId = (group: Pick<RepeatableGroup, "answerKey">, index: number, fieldKey: string) => `${group.answerKey}.${index}.${fieldKey}`;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Entries #2…n as editable strings; malformed items become empty entries. */
export function repeatEntries(group: RepeatableGroup, answers: Answers): RepeatEntry[] {
    const value = answers[group.answerKey];
    if (!Array.isArray(value)) return [];
    return (value as unknown[]).map((entry) => {
        const record = isRecord(entry) ? entry : {};
        return Object.fromEntries(group.fields.map((f) => [f.key, typeof record[f.key] === "string" ? (record[f.key] as string) : ""]));
    });
}

function entryValue(field: JiraFormField, value: AnswerValue): string {
    const t = text(value);
    if (!t) return "—";
    if (isCountryField(field)) {
        const code = resolveCountryCode(t);
        return code ? countryName(code) : t;
    }
    return t;
}

/** Text written to the overflow question; the backend builds the submitted copy the same way. */
export function overflowText(group: RepeatableGroup, entries: RepeatEntry[]): string {
    return entries
        .map((entry, i) => [entryTitle(group, i + 2), ...group.fields.map((f) => `${f.label}: ${entryValue(f, entry[f.key])}`)].join("\n"))
        .join("\n\n");
}

function groupIssues(group: RepeatableGroup, answers: Answers, nav: { id: string; title: string }): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const add = (questionId: string, message: string) => issues.push({ sectionId: nav.id, questionId, message: `${nav.title}: ${message}.` });
    const value = answers[group.answerKey];
    if (value === undefined) return issues;
    if (!Array.isArray(value)) {
        add(group.answerKey, `the ${group.pluralLabel} have an invalid answer`);
        return issues;
    }
    if (value.length + 1 > MAX_GROUP_ENTRIES) add(group.answerKey, `at most ${MAX_GROUP_ENTRIES} ${group.pluralLabel} can be entered`);
    (value as unknown[]).forEach((entry, i) => {
        if (!isRecord(entry)) {
            add(`${group.answerKey}.${i}`, `"${entryTitle(group, i + 2)}" has an invalid answer`);
            return;
        }
        for (const field of group.fields) {
            const problem = jiraValueIssue(field, entry[field.key] as AnswerValue);
            if (problem) add(repeatFieldId(group, i, field.key), `"${entryTitle(group, i + 2)} – ${shortLabel(field.label)}" ${problem}`);
        }
    });
    if (group.overflowField && !issues.length) {
        const limit = group.overflowField.validation.maxLength || (group.overflowField.type === "textarea" ? JIRA_TEXTAREA_MAX : JIRA_TEXT_MAX);
        const length = overflowText(group, repeatEntries(group, answers)).length;
        if (length > limit) {
            add(group.answerKey, `the additional ${group.pluralLabel} need ${length} characters, but the Jira form holds ${limit}. Shorten the entries or contact Atlas Portal support`);
        }
    }
    return issues;
}

export function validateJiraAnswers(schema: JiraQuestionnaire, answers: Answers): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (schema.errors.length) {
        issues.push({ sectionId: "questionnaire", questionId: "questionnaireId", message: "The questionnaire is not configured correctly in Jira and can't be submitted. Contact Atlas Portal support." });
    }
    const groups = groupOf(schema);
    const repeatable = repeatableGroups(schema);
    const skipped = overflowFieldIds(schema);
    for (const section of visibleSections(schema, answers)) {
        const group = groups.get(section.id) || { id: "questionnaire", title: schema.name };
        for (const fid of section.fieldIds) {
            if (skipped.has(fid)) continue;
            const field = schema.fields[fid];
            const problem = jiraValueIssue(field, answers[field.key]);
            if (problem) {
                const label = [displayNumber(field), shortLabel(field.label)].filter(Boolean).join(" ");
                issues.push({ sectionId: group.id, questionId: field.key, message: `${group.title}: "${label}" ${problem}.` });
            }
        }
        for (const rg of repeatable.filter((g) => g.sectionId === section.id)) issues.push(...groupIssues(rg, answers, group));
    }
    return issues;
}

export interface JiraGroupProgress {
    id: string;
    title: string;
    answered: number;
    total: number;
    complete: boolean;
}

/** Progress per navigation group; only visible questions count, optional ones only once answered. */
export function jiraGroupProgress(schema: JiraQuestionnaire, answers: Answers): JiraGroupProgress[] {
    const visible = new Set(visibleSections(schema, answers).map((s) => s.id));
    const repeatable = repeatableGroups(schema);
    const skipped = overflowFieldIds(schema);
    return schema.groups
        .map((group) => {
            const sectionIds = group.sectionIds.filter((sid) => visible.has(sid));
            const items: [JiraFormField, AnswerValue][] = sectionIds
                .flatMap((sid) => schema.sections.find((s) => s.id === sid)?.fieldIds || [])
                .filter((fid) => !skipped.has(fid))
                .map((fid) => [schema.fields[fid], answers[schema.fields[fid].key]]);
            for (const rg of repeatable.filter((g) => sectionIds.includes(g.sectionId))) {
                for (const entry of repeatEntries(rg, answers)) rg.fields.forEach((f) => items.push([f, entry[f.key]]));
            }
            const counted = items.filter(([f, v]) => f.required || !isEmptyAnswer(f, v));
            const answered = counted.filter(([f, v]) => !jiraValueIssue(f, v) && !isEmptyAnswer(f, v)).length;
            const complete = items.every(([f, v]) => !jiraValueIssue(f, v));
            return { id: group.id, title: group.title, answered, total: counted.length, complete, hasVisible: items.length > 0 };
        })
        .filter((g) => g.hasVisible)
        .map(({ hasVisible: _hasVisible, ...g }) => g);
}

/** Answers to visible questions only, so hidden branches are never submitted. */
export function visibleJiraAnswers(schema: JiraQuestionnaire, answers: Answers): Answers {
    const kept: Answers = {};
    const skipped = overflowFieldIds(schema);
    const sections = visibleSections(schema, answers);
    for (const section of sections) {
        for (const fid of section.fieldIds) {
            const field = schema.fields[fid];
            const value = answers[field.key];
            if (field.type === "unsupported" || skipped.has(fid) || isEmptyAnswer(field, value)) continue;
            if (isMultiField(field)) {
                const chosen = new Set(selected(value));
                kept[field.key] = field.choices.map((c) => c.id).filter((id) => chosen.has(id));
            } else if (isChoiceField(field)) {
                kept[field.key] = selected(value)[0];
            } else {
                kept[field.key] = text(value);
            }
        }
    }
    const shown = new Set(sections.map((s) => s.id));
    for (const group of repeatableGroups(schema)) {
        const entries = repeatEntries(group, answers);
        if (!shown.has(group.sectionId) || !entries.length) continue;
        kept[group.answerKey] = entries.map((entry) =>
            Object.fromEntries(group.fields.map((f) => [f.key, text(entry[f.key])]).filter(([, v]) => v)));
    }
    return kept;
}

export function formatJiraAnswer(field: JiraFormField, value: AnswerValue): string {
    if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) return "—";
    if (isChoiceField(field)) {
        const labels = new Map(field.choices.map((c) => [c.id, c.label]));
        return selected(value).map((v) => labels.get(v) || v).join("; ");
    }
    if (isCountryField(field) && typeof value === "string") {
        const code = resolveCountryCode(value);
        return code ? countryName(code) : value;
    }
    return typeof value === "string" ? value : "";
}

export type JiraReviewRow =
    | { kind: "heading"; level: number; content: RichSpan[] }
    | { kind: "text"; content: RichSpan[] }
    | { kind: "entry"; title: string }
    | { kind: "field"; key: string; field: JiraFormField; value: AnswerValue };

export interface JiraReviewGroup {
    id: string;
    title: string;
    rows: JiraReviewRow[];
}

export const spansText = (spans: RichSpan[]) => spans.map((s) => s.text).join("").split(/\s+/).filter(Boolean).join(" ");

/**
 * Visible questions with their Jira Form headings and Normal text, in form order, per navigation group.
 * Only visible sections are walked, so content of hidden conditional sections never appears. Required
 * questions are listed even when empty; groups without questions are omitted, and a heading that
 * repeats the group title is not listed twice. Mirrors answered_content() in jira_form_engine.py.
 */
export function jiraReviewGroups(schema: JiraQuestionnaire, answers: Answers): JiraReviewGroup[] {
    const skipped = overflowFieldIds(schema);
    const groups = repeatableGroups(schema);
    const groupOfField = new Map(groups.flatMap((g) => g.fields.map((f) => [f.id, g] as const)));
    const seen = new Map<string, number>();

    const walk = (blocks: FormBlock[], rows: JiraReviewRow[]) => {
        const pushField = (field: JiraFormField, value: AnswerValue, key: string) => {
            if (field.required || !isEmptyAnswer(field, value)) rows.push({ kind: "field", key, field, value });
        };
        for (const block of blocks) {
            switch (block.type) {
                case "field": {
                    const field = schema.fields[block.fieldId];
                    if (!field || skipped.has(field.id)) break;
                    const group = groupOfField.get(field.id);
                    if (group && !seen.get(group.key)) rows.push({ kind: "entry", title: entryTitle(group, 1) });
                    pushField(field, answers[field.key], field.key);
                    if (!group) break;
                    const count = (seen.get(group.key) || 0) + 1;
                    seen.set(group.key, count);
                    if (count !== group.fields.length) break;
                    repeatEntries(group, answers).forEach((entry, i) => {
                        rows.push({ kind: "entry", title: entryTitle(group, i + 2) });
                        group.fields.forEach((f) => pushField(f, entry[f.key], repeatFieldId(group, i, f.key)));
                    });
                    break;
                }
                case "heading":
                    if (spansText(block.content)) rows.push({ kind: "heading", level: block.level, content: block.content });
                    break;
                case "paragraph":
                    if (spansText(block.content)) rows.push({ kind: "text", content: block.content });
                    break;
                case "list":
                    block.items.forEach((item, i) => {
                        const marker = block.ordered ? `${(block.start || 1) + i}. ` : "• ";
                        const lead = item.find((b) => b.type === "paragraph" && spansText(b.content));
                        if (lead && lead.type === "paragraph") rows.push({ kind: "text", content: [{ text: marker }, ...lead.content] });
                        walk(item.filter((b) => b !== lead), rows);
                    });
                    break;
                case "columns":
                    block.columns.forEach((c) => walk(c.content, rows));
                    break;
                case "table":
                    block.rows.forEach((row) => row.forEach((cell) => walk(cell.content, rows)));
                    break;
                case "panel":
                case "quote":
                    walk(block.content, rows);
                    break;
                case "code":
                case "unsupported":
                    if (block.text.trim()) rows.push({ kind: "text", content: [{ text: block.text }] });
                    break;
            }
        }
    };

    const visible = new Map(visibleSections(schema, answers).map((s) => [s.id, s]));
    const result: JiraReviewGroup[] = [];
    for (const group of schema.groups) {
        const walked: JiraReviewRow[] = [];
        group.sectionIds.forEach((sid) => {
            const section = visible.get(sid);
            if (section) walk(section.elements, walked);
        });
        // An entry title whose questions are all hidden or empty has nothing under it.
        const rows = walked.filter((row, i) => row.kind !== "entry" || walked[i + 1]?.kind === "field");
        if (!rows.some((r) => r.kind === "field")) continue;
        const title = spansText([{ text: group.title }]).toLowerCase();
        const duplicate = rows.findIndex((r) => r.kind === "heading" && spansText(r.content).toLowerCase() === title);
        if (duplicate >= 0) rows.splice(duplicate, 1);
        result.push({ id: group.id, title: group.title, rows });
    }
    return result;
}
