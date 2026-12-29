import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { AnswerValue, Answers, EvaluationIntake, JiraQuestionnaire } from "@/types/evaluation";
import { JiraOnlineQuestionnaire } from "@/components/tickets/evaluation/steps/QuestionnaireStep";
import { JiraFieldControl } from "@/components/tickets/evaluation/questionnaire/JiraFormRenderer";
import { IntakeSummary } from "@/components/tickets/evaluation/review/IntakeSummary";
import { emptyDraft } from "@/utils/evaluation/intake";
import { COUNTRY_OPTIONS } from "@/utils/evaluation/countries";
import usPersonFixture from "@/utils/evaluation/__tests__/fixtures/jira-us-person-groups.json";
import epciFixture from "@/utils/evaluation/__tests__/fixtures/jira-full-epci-groups.json";

// Trimmed from the live UAT forms, normalized by Starling-Backend jira_forms.normalize_form.
const usPerson = usPersonFixture as unknown as JiraQuestionnaire;
const epci = epciFixture as unknown as JiraQuestionnaire;
const fieldOf = (schema: JiraQuestionnaire, key: string) => Object.values(schema.fields).find((f) => f.key === key)!;

function Harness({ schema = usPerson, initial = {}, group = "s1", errors = {} }: {
    schema?: JiraQuestionnaire;
    initial?: Answers;
    group?: string;
    errors?: Record<string, string>;
}) {
    const [answers, setAnswers] = React.useState<Answers>(initial);
    const [groupId, setGroupId] = React.useState(group);
    return (
        <JiraOnlineQuestionnaire
            schema={schema}
            loading={false}
            error={null}
            route={{ templateId: schema.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" }}
            usPersonAnswer=""
            onUsPersonAnswer={() => undefined}
            answers={answers}
            onAnswer={(key: string, value: AnswerValue) => setAnswers((a) => ({ ...a, [key]: value }))}
            groupId={groupId}
            onGroupChange={setGroupId}
            errorFor={(id) => errors[id]}
        />
    );
}

const entry = (title: string) => screen.getByRole("group", { name: title });
const legalName = (title: string) => within(entry(title)).getByLabelText(/Legal name/i) as HTMLInputElement;

describe("Jira repeatable groups", () => {
    it("starts with one parent company and adds independent, removable groups", () => {
        render(<Harness initial={{ "s1.q1": "1" }} />);
        expect(entry("Parent company #1")).toBeInTheDocument();
        expect(screen.queryByRole("group", { name: "Parent company #2" })).toBeNull();
        expect(within(entry("Parent company #1")).queryByRole("button", { name: /Remove/ })).toBeNull();

        fireEvent.change(legalName("Parent company #1"), { target: { value: "Parent One" } });
        fireEvent.click(screen.getByRole("button", { name: "Add another parent company" }));
        fireEvent.change(legalName("Parent company #2"), { target: { value: "Parent Two" } });
        fireEvent.click(screen.getByRole("button", { name: "Add another parent company" }));
        fireEvent.change(legalName("Parent company #3"), { target: { value: "Parent Three" } });
        expect([1, 2, 3].map((n) => legalName(`Parent company #${n}`).value)).toEqual(["Parent One", "Parent Two", "Parent Three"]);

        // Every group keeps the Jira field set, without mounting 249 country options while closed.
        const group2 = entry("Parent company #2");
        ["Street address", "City", "State / province", "ZIP / postal code", "Country", "Website"].forEach((label) =>
            expect(within(group2).getByText(label)).toBeInTheDocument());
        expect(within(group2).getByRole("combobox", { name: /Country/i })).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("listbox")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Remove Parent company #2" }));
        expect(screen.queryByRole("group", { name: "Parent company #3" })).toBeNull();
        expect([1, 2].map((n) => legalName(`Parent company #${n}`).value)).toEqual(["Parent One", "Parent Three"]);
    });

    it("keeps group values when navigating between sections", () => {
        render(<Harness initial={{ "s1.q1": "1" }} />);
        fireEvent.click(screen.getByRole("button", { name: "Add another parent company" }));
        fireEvent.change(legalName("Parent company #2"), { target: { value: "Parent Two" } });
        fireEvent.click(screen.getByRole("button", { name: "Next section" }));
        expect(screen.queryByRole("group", { name: "Parent company #2" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Previous section" }));
        expect(legalName("Parent company #2").value).toBe("Parent Two");
    });

    it("hides the parent company group while question 1 is No", () => {
        render(<Harness initial={{ "s1.q1": "2" }} />);
        expect(screen.queryByRole("button", { name: "Add another parent company" })).toBeNull();
    });

    it.each([
        ["U.S. Person question 12", usPerson, "s2.q12a"],
        ["Full EPCI consignee question", epci, "s2.q11a"],
    ])("repeats the consignee group of the %s", (_name, schema, firstKey) => {
        render(<Harness schema={schema} group="s2" />);
        expect(within(entry("Consignee #1")).getByText("Legal Name")).toBeInTheDocument();
        expect(entry("Consignee #1").querySelector(`[data-question-id="${firstKey}"]`)).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Add another consignee" }));
        fireEvent.click(screen.getByRole("button", { name: "Add another consignee" }));
        const labels = (title: string) => within(entry(title)).getAllByText(/^(Legal Name|Role|Street Address|City|State \/ province|ZIP \/ postal code|Country)$/).map((n) => n.textContent);
        expect(labels("Consignee #3")).toEqual(labels("Consignee #1"));
        fireEvent.change(legalName("Consignee #3"), { target: { value: "Gamma" } });
        expect(legalName("Consignee #2").value).toBe("");
    });

    it("shows validation errors on the entry they belong to", () => {
        render(<Harness group="s2" initial={{ "repeat:s2.q12": [{}] }} errors={{ "repeat:s2.q12.0.s2.q12a": "Consignee #2 legal name is required." }} />);
        expect(within(entry("Consignee #2")).getByRole("alert")).toHaveTextContent("Consignee #2 legal name is required.");
        expect(within(entry("Consignee #1")).queryByRole("alert")).toBeNull();
    });

    it("never renders the overflow question Atlas fills itself", () => {
        const schema = JSON.parse(JSON.stringify(usPerson)) as JiraQuestionnaire;
        const sectionId = fieldOf(schema, "s2.q12a").sectionId!;
        schema.fields["900"] = { ...fieldOf(schema, "s2.q12a"), id: "900", key: "s2.q12h", type: "textarea", jiraType: "tl", label: "Additional consignees", required: false };
        schema.sections.find((s) => s.id === sectionId)!.fieldIds.push("900");
        schema.sections.find((s) => s.id === sectionId)!.elements.push({ type: "field", fieldId: "900" });
        render(<Harness schema={schema} group="s2" />);
        expect(document.querySelector('[data-question-id="s2.q12h"]')).toBeNull();
        expect(entry("Consignee #1")).toBeInTheDocument();
    });
});

describe("Jira country picker", () => {
    function Country({ initial = "" }: { initial?: string }) {
        const [value, setValue] = React.useState<AnswerValue>(initial);
        return (
            <>
                <JiraFieldControl field={fieldOf(usPerson, "s2.q12g")} value={value} onChange={setValue} />
                <output data-testid="value">{String(value)}</output>
            </>
        );
    }

    it("searches the full list by country name and stores the ISO code", () => {
        render(<Country />);
        fireEvent.click(screen.getByRole("combobox", { name: /Country/i }));
        expect(screen.getAllByRole("option")).toHaveLength(COUNTRY_OPTIONS.length);
        fireEvent.change(screen.getByPlaceholderText("Search options..."), { target: { value: "germ" } });
        expect(screen.queryByRole("option", { name: "France" })).toBeNull();
        fireEvent.click(screen.getByRole("option", { name: "Germany" }));
        expect(screen.getByTestId("value")).toHaveTextContent("DE");
    });

    it("restores saved names or codes and highlights restricted countries", () => {
        render(<Country initial="China" />);
        expect((document.querySelector("select") as HTMLSelectElement).value).toBe("CN");
        expect(screen.getByText(/subject to additional U.S. export restrictions/)).toBeInTheDocument();
    });
});

describe("Review of repeatable groups", () => {
    const intake = (answers: Answers): EvaluationIntake => {
        const draft = emptyDraft();
        return {
            path: "online",
            customer: draft.customer,
            license: { ...draft.request, productLabel: "Product" },
            geolocation: { status: "success", countryCode: "US" },
            usPersonAnswer: "yes",
            questionnaireId: "us_person_v0_0",
            questionnaireSource: "jira_forms",
            questionnaireVersion: usPerson.updated,
            questionnaireSnapshot: usPerson,
            answers,
            secondaryDocument: null,
        };
    };

    it("lists every parent company and consignee, including stored snapshots with country names", () => {
        render(<IntakeSummary template={null} intake={intake({
            "s1.q1": "1",
            "s1.q1ai": "Parent One",
            "repeat:s1.q1a": [{ "s1.q1ai": "Parent Two", "s1.q1avi": "Japan" }],
            "s2.q12a": "Alpha",
            "repeat:s2.q12": [{ "s2.q12a": "Beta", "s2.q12g": "DE" }, { "s2.q12a": "Gamma", "s2.q12g": "FR" }],
        })} />);
        ["Parent company #1", "Parent company #2", "Consignee #1", "Consignee #2", "Consignee #3"].forEach((t) => expect(screen.getByText(t)).toBeInTheDocument());
        ["Parent One", "Parent Two", "Japan", "Alpha", "Beta", "Germany", "Gamma", "France"].forEach((v) => expect(screen.getByText(v)).toBeInTheDocument());
    });

    it("renders historical snapshots without group answers as before", () => {
        render(<IntakeSummary template={null} intake={intake({ "s2.q12a": "Alpha" })} />);
        expect(screen.getByText("Consignee #1")).toBeInTheDocument();
        expect(screen.queryByText("Consignee #2")).toBeNull();
    });
});
