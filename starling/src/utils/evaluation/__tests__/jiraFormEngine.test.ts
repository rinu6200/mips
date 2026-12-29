import type { Answers, JiraQuestionnaire } from "@/types/evaluation";
import {
    formatJiraAnswer,
    isCountryField,
    jiraGroupProgress,
    jiraReviewGroups,
    jiraValueIssue,
    overflowFieldIds,
    overflowText,
    repeatableGroups,
    spansText,
    validateJiraAnswers,
    visibleFieldIds,
    visibleJiraAnswers,
} from "../jiraFormEngine";
import { buildJiraIntake, emptyDraft } from "../intake";
import { COUNTRY_OPTIONS } from "../countries";
import epciFixture from "./fixtures/jira-full-epci-v4-0.json";
import usPersonGroupsFixture from "./fixtures/jira-us-person-groups.json";
import epciGroupsFixture from "./fixtures/jira-full-epci-groups.json";

// Normalized by Starling-Backend jira_forms.normalize_form from the real UAT Full EPCI v4.0 form.
const epci = epciFixture as unknown as JiraQuestionnaire;
const byKey = (key: string) => Object.values(epci.fields).find((f) => f.key === key)!;

const base = {
    "s1.q1": "2", "s1.q2": "2", "s1.q8": "2",
    "s2.q1": "Business", "s2.q3a": "Acme", "s2.q3b": "1 Main St", "s2.q3c": "Austin",
    "s2.q4": ["1"], "s2.q5": "Program", "s2.q6": "2", "s2.q7": "2", "s2.q8": "System",
};
// The UAT "Country" dropdown (s2.q3f) has no options configured yet.
const issuesWithoutCountry = (answers: Record<string, string | string[]>) =>
    validateJiraAnswers(epci, answers).filter((i) => i.questionId !== "s2.q3f");

describe("Jira questionnaire conditions", () => {
    it("shows 8a only while 8 is Yes", () => {
        const q8a = byKey("s1.q8a").id;
        expect(visibleFieldIds(epci, { ...base, "s1.q8": "1" }).has(q8a)).toBe(true);
        expect(visibleFieldIds(epci, { ...base, "s1.q8": "2" }).has(q8a)).toBe(false);
    });

    it("drops the stale 8a answer after changing Yes to No", () => {
        const answers = { ...base, "s1.q8": "1", "s1.q8a": "Details" };
        expect(visibleJiraAnswers(epci, answers)["s1.q8a"]).toBe("Details");
        expect(visibleJiraAnswers(epci, { ...answers, "s1.q8": "2" })).not.toHaveProperty("s1.q8a");
    });

    it("keeps Jira numbering regardless of hidden questions", () => {
        expect([byKey("s1.q8").number, byKey("s1.q8a").number, byKey("s2.q8").number]).toEqual(["8", "8a", "8"]);
        const hidden = issuesWithoutCountry({ ...base, "s1.q8": "2", "s2.q8": "" });
        expect(hidden[0].message).toContain('"8. ');
    });
});

describe("Jira questionnaire validation", () => {
    it("requires visible required fields and accepts empty optional ones", () => {
        expect(issuesWithoutCountry(base)).toEqual([]);
        expect(issuesWithoutCountry({ ...base, "s2.q5": "" }).map((i) => i.questionId)).toEqual(["s2.q5"]);
        expect(byKey("s2.q2").required).toBe(false);
    });

    it("does not require hidden required fields", () => {
        const schema = JSON.parse(JSON.stringify(epci)) as JiraQuestionnaire;
        schema.fields[byKey("s1.q8a").id].required = true;
        expect(validateJiraAnswers(schema, base).filter((i) => i.questionId === "s1.q8a")).toEqual([]);
        expect(validateJiraAnswers(schema, { ...base, "s1.q8": "1" }).map((i) => i.questionId)).toContain("s1.q8a");
    });

    it("rejects options Jira does not define", () => {
        expect(issuesWithoutCountry({ ...base, "s1.q1": "9" }).map((i) => i.questionId)).toEqual(["s1.q1"]);
        expect(issuesWithoutCountry({ ...base, "s2.q4": ["1", "99"] })[0].message).toContain("invalid selection");
    });

    it("accepts only plain decimal numbers, like the backend", () => {
        const field = { ...byKey("s2.q5"), type: "number" as const, validation: { min: 0, max: 10 } };
        ["Infinity", "0x10", "1_000", "nan"].forEach((v) => expect(jiraValueIssue(field, v)).toBe("must be a number"));
        expect(jiraValueIssue(field, "5.5")).toBeNull();
    });

    it("flags a required dropdown without options as a configuration problem", () => {
        const issue = validateJiraAnswers(epci, base).find((i) => i.questionId === "s2.q3f");
        expect(issue?.message).toContain("no answer options configured in Jira");
    });

    it("validates and formats the country picker once s2.q3f is short text", () => {
        const schema = JSON.parse(JSON.stringify(epci)) as JiraQuestionnaire;
        const field = Object.values(schema.fields).find((f) => f.key === "s2.q3f")!;
        Object.assign(field, { type: "text", jiraType: "ts", choices: [] });
        expect(jiraValueIssue(field, "DE")).toBeNull();
        expect(jiraValueIssue(field, "germany")).toBeNull();
        expect(jiraValueIssue(field, "Atlantis")).toBe("must be a valid country");
        expect(jiraValueIssue(field, "")).toBe("is required");
        expect(formatJiraAnswer(field, "DE")).toBe("Germany");
        expect(formatJiraAnswer(field, "Germany")).toBe("Germany");
        expect(jiraValueIssue({ ...field, key: "s2.q5" }, "Atlantis")).toBeNull();
    });
});

describe("Jira questionnaire progress, formatting and intake", () => {
    it("reports progress per questionnaire section", () => {
        const progress = jiraGroupProgress(epci, base);
        expect(progress.map((p) => p.id)).toEqual(["s1", "s2"]);
        expect(progress[0]).toMatchObject({ title: "Section I – Restricted Activities", complete: true });
        expect(progress[1].complete).toBe(false);
    });

    it("formats choice answers with Jira labels", () => {
        expect(formatJiraAnswer(byKey("s2.q4"), ["1", "4"])).toBe("Commercial; Space");
        expect(formatJiraAnswer(byKey("s2.q5"), "")).toBe("—");
    });

    it("submits only visible answers with the questionnaire version", () => {
        const draft = { ...emptyDraft(), answers: { ...base, "s1.q8a": "stale" } };
        draft.customer.receivesAndUses = "yes";
        const route = { templateId: epci.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" as const };
        const intake = buildJiraIntake(draft, { status: "success", countryCode: "DE" }, route, epci, "Product");
        expect(intake).toMatchObject({ questionnaireSource: "jira_forms", questionnaireVersion: epci.updated, questionnaireId: epci.templateId });
        expect(intake.answers).not.toHaveProperty("s1.q8a");
    });
});

// Trimmed from the live UAT forms (Company & Preparer and Business & End Use), normalized by the backend.
const usPerson = usPersonGroupsFixture as unknown as JiraQuestionnaire;
const epciLive = epciGroupsFixture as unknown as JiraQuestionnaire;
const fieldOf = (schema: JiraQuestionnaire, key: string) => Object.values(schema.fields).find((f) => f.key === key)!;
const groupOf = (schema: JiraQuestionnaire, key: string) => repeatableGroups(schema).find((g) => g.key === key)!;
const repeatIssues = (schema: JiraQuestionnaire, answers: Answers) =>
    validateJiraAnswers(schema, answers).filter((i) => i.questionId.startsWith("repeat:"));
const withOverflow = (schema: JiraQuestionnaire, key: string, sectionOf: string, maxLength?: number) => {
    const copy = JSON.parse(JSON.stringify(schema)) as JiraQuestionnaire;
    const sectionId = fieldOf(copy, sectionOf).sectionId!;
    copy.fields["900"] = { ...fieldOf(copy, sectionOf), id: "900", key, type: "textarea", jiraType: "tl", label: "Additional", required: false, validation: maxLength ? { maxLength } : {}, sectionId };
    copy.sections.find((s) => s.id === sectionId)!.fieldIds.push("900");
    return copy;
};
const consignee = (name: string, country = "DE") => ({
    "s2.q12a": name, "s2.q12b": "Distributor", "s2.q12c": "1 Main St", "s2.q12d": "Berlin", "s2.q12e": "", "s2.q12f": "10115", "s2.q12g": country,
});

describe("Jira country questions", () => {
    const countryKeys = {
        us: ["s1.q1avi", "s1.q2avi", "s2.q3f", "s2.q10f", "s2.q12g", "s2.q16f"],
        epci: ["s2.q3f", "s2.q9f", "s2.q11g", "s2.q15f"],
    };

    it("uses the picker for every Country question of both forms and nothing else", () => {
        const flagged = (schema: JiraQuestionnaire) => Object.values(schema.fields).filter(isCountryField).map((f) => f.key).sort();
        expect(flagged(usPerson)).toEqual([...countryKeys.us].sort());
        expect(flagged(epciLive)).toEqual([...countryKeys.epci].sort());
        [...countryKeys.us.map((k) => fieldOf(usPerson, k)), ...countryKeys.epci.map((k) => fieldOf(epciLive, k))]
            .forEach((f) => expect(f.label).toBe("Country"));
    });

    it("offers the complete ISO country list by name", () => {
        expect(COUNTRY_OPTIONS.length).toBeGreaterThanOrEqual(249);
        expect(COUNTRY_OPTIONS.find((o) => o.value === "DE")?.label).toBe("Germany");
        expect(COUNTRY_OPTIONS.every((o) => o.label && o.label !== o.value)).toBe(true);
    });

    it("validates, submits and formats country answers including group entries", () => {
        const field = fieldOf(usPerson, "s2.q12g");
        expect(jiraValueIssue(field, "Atlantis")).toBe("must be a valid country");
        const answers = { "s2.q12g": "FR", "repeat:s2.q12": [consignee("Beta", "Atlantis")] };
        expect(repeatIssues(usPerson, answers).map((i) => i.questionId)).toEqual(["repeat:s2.q12.0.s2.q12g"]);
        expect(visibleJiraAnswers(usPerson, answers)["s2.q12g"]).toBe("FR");
        expect(formatJiraAnswer(field, "FR")).toBe("France");
    });
});

describe("Jira repeatable groups", () => {
    it("resolves the parent company and consignee groups of both forms", () => {
        expect(repeatableGroups(usPerson).map((g) => [g.key, g.itemLabel, g.fields.length])).toEqual([
            ["s1.q1a", "Parent company", 7],
            ["s2.q12", "Consignee", 7],
        ]);
        const epciConsignee = groupOf(epciLive, "s2.q11");
        expect(epciConsignee.fields.map((f) => f.key)).toContain("s2.qde");
        expect(epciConsignee.overflowField).toBeNull();
    });

    it("ignores a group whose questions are missing (e.g. historical snapshots)", () => {
        const copy = JSON.parse(JSON.stringify(usPerson)) as JiraQuestionnaire;
        delete copy.fields[fieldOf(copy, "s2.q12a").id];
        expect(repeatableGroups(copy).map((g) => g.key)).toEqual(["s1.q1a"]);
        expect(repeatableGroups(epci)).toEqual([]);
    });

    it("validates every additional entry independently and keeps optional fields optional", () => {
        const complete = consignee("Beta");
        const missingName = { ...consignee("Gamma"), "s2.q12a": " " };
        const issues = repeatIssues(usPerson, { "repeat:s2.q12": [complete, missingName] });
        expect(issues).toEqual([expect.objectContaining({ sectionId: "s2", questionId: "repeat:s2.q12.1.s2.q12a" })]);
        expect(issues[0].message).toContain('"Consignee #3 – Legal Name" is required');
        expect(validateJiraAnswers(usPerson, { "repeat:s2.q12": [complete] }).map((i) => i.questionId)).toContain("s2.q12a");
    });

    it("rejects malformed group answers", () => {
        expect(repeatIssues(usPerson, { "repeat:s2.q12": "Beta" as unknown as string })[0].message).toContain("invalid answer");
        expect(repeatIssues(usPerson, { "repeat:s2.q12": ["x"] as unknown as string[] })[0].questionId).toBe("repeat:s2.q12.0");
    });

    it("submits every visible entry and drops removed or hidden ones", () => {
        const parent = { "s1.q1ai": " Parent Two ", "s1.q1avi": "JP", "s1.q1avii": "https://two.example" };
        const answers: Answers = { "s1.q1": "1", "repeat:s1.q1a": [parent, { "s1.q1ai": "Parent Three" }], "repeat:s2.q12": [consignee("Beta")] };
        const kept = visibleJiraAnswers(usPerson, answers);
        expect(kept["repeat:s1.q1a"]).toEqual([{ "s1.q1ai": "Parent Two", "s1.q1avi": "JP", "s1.q1avii": "https://two.example" }, { "s1.q1ai": "Parent Three" }]);
        expect(kept["repeat:s2.q12"]).toHaveLength(1);
        expect(visibleJiraAnswers(usPerson, { ...answers, "repeat:s1.q1a": [parent] })["repeat:s1.q1a"]).toHaveLength(1);
        const hidden = { ...answers, "s1.q1": "2" };
        expect(visibleJiraAnswers(usPerson, hidden)).not.toHaveProperty("repeat:s1.q1a");
        expect(repeatIssues(usPerson, { ...hidden, "repeat:s1.q1a": [{}] })).toEqual([]);
    });

    it("counts additional entries in progress", () => {
        const before = jiraGroupProgress(usPerson, { "s1.q1": "1" }).find((p) => p.id === "s1")!;
        const after = jiraGroupProgress(usPerson, { "s1.q1": "1", "repeat:s1.q1a": [{ "s1.q1ai": "Two" }] }).find((p) => p.id === "s1")!;
        expect(after.total - before.total).toBe(6);
        expect(after.answered - before.answered).toBe(1);
    });

    it("serializes additional entries for the overflow question and enforces its size", () => {
        const schema = withOverflow(usPerson, "s2.q12h", "s2.q12a", 200);
        const group = groupOf(schema, "s2.q12");
        expect(group.overflowField?.key).toBe("s2.q12h");
        expect(overflowFieldIds(schema).has("900")).toBe(true);
        expect(overflowText(group, [consignee("Beta")])).toBe(
            "Consignee #2\nLegal Name: Beta\nRole: Distributor\nStreet Address: 1 Main St\nCity: Berlin\nState / province: —\nZIP / postal code: 10115\nCountry: Germany",
        );
        expect(repeatIssues(schema, { "repeat:s2.q12": [consignee("Beta")] })).toEqual([]);
        expect(repeatIssues(schema, { "repeat:s2.q12": [consignee("Beta"), consignee("Gamma")] })[0].message).toContain("the Jira form holds 200");
        expect(validateJiraAnswers(schema, {}).map((i) => i.questionId)).not.toContain("s2.q12h");
    });

    it("includes all entries in the intake", () => {
        const draft = { ...emptyDraft(), answers: { "repeat:s2.q11": [{ "s2.q11a": "Beta", "s2.q11g": "IN" }] } as Answers };
        draft.customer.receivesAndUses = "yes";
        const route = { templateId: epciLive.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" as const };
        const intake = buildJiraIntake(draft, { status: "success", countryCode: "DE" }, route, epciLive, "Product");
        expect(intake.answers["repeat:s2.q11"]).toEqual([{ "s2.q11a": "Beta", "s2.q11g": "IN" }]);
    });
});

describe("Jira questionnaire review content", () => {
    const flat = (schema: JiraQuestionnaire, answers: Answers) =>
        jiraReviewGroups(schema, answers).map((g) => ({
            title: g.title,
            rows: g.rows.map((r) => r.kind === "field" ? `${r.kind}:${r.key}` : r.kind === "entry" ? `entry:${r.title}` : `${r.kind}:${spansText(r.content)}`),
        }));
    const norm = (s: string) => s.split(/\s+/).join(" ");

    it("keeps Jira headings and Normal text before their questions, in form order", () => {
        const [company, business] = flat(usPerson, { "s1.q1": "1", "s1.q1ai": "Parent One", "s2.q1": "Chips", "s2.q12a": "Alpha" });
        expect(company.title).toBe("Company & Preparer");
        // The heading that repeats the group title is shown once (as the group title).
        expect(company.rows.slice(0, 5)).toEqual([
            "text:Parent company, controlling entity and preparer information.",
            `field:${fieldOf(usPerson, "s1.q1").key}`,
            "text:1a. Parent company(s)/organization(s)",
            "entry:Parent company #1",
            "field:s1.q1ai",
        ]);
        expect(business.title).toBe("Section I – Business & End Use");
        expect(business.rows[0]).toBe("text:General nature of your business and the specific end use of the GF MIPS items.");
        expect(business.rows.filter((r) => r === "heading:Section I – Business & End Use")).toEqual([]);
        const consignees = business.rows.findIndex((r) => norm(r).startsWith("text:12. Complete list of the legal entity names"));
        expect(business.rows[consignees + 1]).toBe("entry:Consignee #1");
    });

    it("keeps Jira headings that do not repeat the group title, and ordered instruction numbers", () => {
        const [business] = flat(epciLive, { "s2.q1": "Chips", "s2.q2": "Evaluation" });
        expect(business.rows.slice(0, 2)).toEqual(["heading:1. General Nature of Your Company’s Business", "field:s2.q1"]);
        expect(business.rows).toContain("heading:2. Specific End-use of GF MIPS Items");
        expect(business.rows.filter((r) => r.startsWith("heading:Section II"))).toEqual([]);
        expect(business.rows.indexOf("heading:2. Specific End-use of GF MIPS Items")).toBeLessThan(business.rows.indexOf("field:s2.q2"));
    });

    it("leaves out the headings, text and questions of hidden conditional sections", () => {
        const shown = flat(usPerson, { "s1.q1": "1" })[0].rows;
        const hidden = flat(usPerson, { "s1.q1": "2", "s1.q1ai": "stale" })[0].rows;
        expect(shown).toContain("text:1a. Parent company(s)/organization(s)");
        expect(hidden).not.toContain("text:1a. Parent company(s)/organization(s)");
        expect(hidden.some((r) => r.startsWith("entry:Parent company"))).toBe(false);
        expect(hidden).not.toContain("field:s1.q1ai");
        expect(new Set(hidden).size).toBe(hidden.length);
    });

    it("lists every repeatable entry after entry #1", () => {
        const answers = { ...consignee("Alpha"), "repeat:s2.q12": [consignee("Beta")] } as Answers;
        const business = flat(usPerson, answers)[1].rows;
        const start = business.indexOf("entry:Consignee #1");
        expect(business.slice(start, start + 3)).toEqual(["entry:Consignee #1", "field:s2.q12a", "field:s2.q12b"]);
        const second = business.indexOf("entry:Consignee #2");
        expect(second).toBeGreaterThan(start);
        expect(business.slice(second + 1, second + 3)).toEqual(["field:repeat:s2.q12.0.s2.q12a", "field:repeat:s2.q12.0.s2.q12b"]);
    });
});
