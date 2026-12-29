import type { EvaluationDraft, Geolocation, QuestionnaireTemplate } from "@/types/evaluation";
import { determineQuestionnaire, FULL_TEMPLATE_ID, US_PERSON_TEMPLATE_ID } from "../routing";
import { sectionProgress, validateAnswers, visibleAnswers, visibleStructure } from "../questionnaireEngine";
import { buildIntake, emptyDraft, validateCustomer, validateQuestionnaire } from "../intake";

const template: QuestionnaireTemplate = {
    id: "full_epci_v4_0",
    version: "4.0",
    title: "Full",
    shortTitle: "Full v4.0",
    optionSets: { countries: [{ value: "CN", label: "China" }, { value: "RU", label: "Russia" }] },
    sections: [
        {
            id: "certs",
            title: "Certifications",
            questions: [
                { id: "certA", type: "certification", label: "Cert A" },
                { id: "certAExplain", type: "textarea", label: "Explain", showIf: { question: "certA", equals: "does_not_certify" } },
                { id: "involvement", type: "multi_choice", label: "Involvement", showIf: { question: "certA", equals: "does_not_certify" }, options: [{ value: "meu", label: "MEU" }, { value: "mieu", label: "MIEU" }] },
                { id: "meuCountries", type: "multi_choice", label: "Countries", optionSet: "countries", showIf: { question: "involvement", includes: "meu" } },
            ],
        },
        {
            id: "parties",
            title: "Parties",
            questions: [{ id: "consignees", type: "party_list", label: "Consignees", includeRole: true }],
        },
        {
            id: "space",
            title: "Space",
            showIf: { question: "endUse", includes: "space" },
            questions: [{ id: "launch", type: "yes_no", label: "Launch?" }],
        },
    ],
};

const party = { legalName: "Acme", street: "1 Main", city: "Austin", country: "US", role: "Integrator" };

describe("questionnaire routing", () => {
    it.each([
        ["US", "US", "yes", US_PERSON_TEMPLATE_ID],
        ["US", "US", "no", FULL_TEMPLATE_ID],
        ["US", "US", "", null],
        ["DE", "US", "yes", FULL_TEMPLATE_ID],
        ["US", "", "yes", null],
    ])("org %s, ip %s, answer %s -> %s", (org, ip, answer, expected) => {
        expect(determineQuestionnaire(org, ip, answer).templateId).toBe(expected);
    });
});

describe("questionnaire engine", () => {
    it("treats an unanswered certification as missing, not as a default", () => {
        expect(validateAnswers(template, { consignees: [party] }).map((i) => i.questionId)).toEqual(["certA"]);
    });

    it("reveals nested follow-ups only while their parent branch is open", () => {
        const answers = { certA: "does_not_certify", involvement: ["meu"], consignees: [party] };
        expect(validateAnswers(template, answers).map((i) => i.questionId)).toEqual(["certAExplain", "meuCountries"]);

        const closed = { ...answers, certA: "certify", certAExplain: "stale", meuCountries: ["CN"] };
        expect(validateAnswers(template, closed)).toEqual([]);
        expect(visibleAnswers(template, closed)).toEqual({ certA: "certify", consignees: [party] });
    });

    it("requires a role on every consignee", () => {
        const issues = validateAnswers(template, { certA: "certify", consignees: [party, { ...party, role: "" }] });
        expect(issues.map((i) => i.questionId)).toEqual(["consignees"]);
    });

    it("hides conditional sections and reports per-section progress", () => {
        expect(visibleStructure(template, {}).map((s) => s.section.id)).toEqual(["certs", "parties"]);
        expect(sectionProgress(template, { certA: "certify" })).toEqual([
            { id: "certs", title: "Certifications", answered: 1, total: 1, complete: true },
            { id: "parties", title: "Parties", answered: 0, total: 1, complete: false },
        ]);
    });
});

const org = {
    legalName: "Acme", legalNameLocal: "", street: "1 Main", city: "Austin", state: "TX", postalCode: "78701",
    country: "US", website: "https://acme.example", registrationNumber: "R1",
};

function completeDraft(): EvaluationDraft {
    const draft = emptyDraft();
    draft.customer = {
        ...draft.customer,
        requestor: { firstName: "Ada", lastName: "Lee", email: "ada@acme.example", phone: "+1 512 555 0100", jobTitle: "" },
        receivesAndUses: "no",
        requestingOrg: org,
        receivingOrgSameAsRequesting: false,
        receivingOrg: { ...org, legalName: "Install Site GmbH", country: "DE" },
        endUserSameAs: "receiving",
        tradeComplianceContact: { name: "Tom", title: "TC", phone: "+1 512 555 0101", email: "tc@acme.example" },
    };
    return draft;
}

const geo: Geolocation = { status: "success", countryCode: "US", location: "Austin" };

describe("intake rules", () => {
    it("requires the Trade Compliance contact", () => {
        const draft = completeDraft();
        draft.customer.tradeComplianceContact = { name: "", title: "", phone: "", email: "" };
        expect(validateCustomer(draft.customer).map((i) => i.questionId)).toEqual([
            "tradeComplianceContact.name", "tradeComplianceContact.title", "tradeComplianceContact.phone", "tradeComplianceContact.email",
        ]);
    });

    it("does not ask for an organization type", () => {
        const draft = completeDraft();
        expect(draft.customer).not.toHaveProperty("organizationType");
        expect(validateCustomer(draft.customer)).toEqual([]);
    });

    it("blocks submission when geolocation failed and asks for the secondary PDF", () => {
        const issues = validateQuestionnaire(completeDraft(), { status: "failed" }, null);
        expect(issues.map((i) => i.questionId)).toEqual(["geolocation", "secondaryDocument"]);
    });

    it("never sends proxy answers for a secondary customer", () => {
        const draft = completeDraft();
        draft.answers = { certA: "certify" };
        draft.usPersonAnswer = "yes";
        draft.secondaryDocument = { objectKey: "eval-request-drafts/x/y/form.pdf", fileName: "form.pdf", size: 10, uploadedAt: "" };
        const intake = buildIntake(draft, geo, template, "ARC nSIM");
        expect(intake).toMatchObject({ path: "secondary", answers: {}, questionnaireId: null, usPersonAnswer: null });
        expect(intake.secondaryDocument?.fileName).toBe("form.pdf");
    });

    it("asks the U.S.-person question only when both locations are the United States", () => {
        const draft = completeDraft();
        draft.customer.receivesAndUses = "yes";
        expect(validateQuestionnaire(draft, geo, null).map((i) => i.questionId)).toEqual(["usPersonAnswer"]);
        expect(validateQuestionnaire(draft, { ...geo, countryCode: "IN" }, null).map((i) => i.questionId)).toEqual(["questionnaireId"]);
    });
});
