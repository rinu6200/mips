import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { AnswerValue, Answers, JiraQuestionnaire } from "@/types/evaluation";
import { JiraOnlineQuestionnaire } from "@/components/tickets/evaluation/steps/QuestionnaireStep";
import epciFixture from "@/utils/evaluation/__tests__/fixtures/jira-full-epci-v4-0.json";

const epci = epciFixture as unknown as JiraQuestionnaire;
const route = { templateId: epci.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" as const };

function Harness({ schema = epci, initial = {}, group = "s1" }: { schema?: JiraQuestionnaire; initial?: Answers; group?: string }) {
    const [answers, setAnswers] = React.useState<Answers>(initial);
    const [groupId, setGroupId] = React.useState(group);
    return (
        <JiraOnlineQuestionnaire
            schema={schema}
            loading={false}
            error={null}
            route={route}
            usPersonAnswer=""
            onUsPersonAnswer={() => undefined}
            answers={answers}
            onAnswer={(key: string, value: AnswerValue) => setAnswers((a) => ({ ...a, [key]: value }))}
            groupId={groupId}
            onGroupChange={setGroupId}
            errorFor={() => undefined}
        />
    );
}

const question = (key: string) => document.querySelector(`[data-question-id="${key}"]`) as HTMLElement | null;

describe("JiraOnlineQuestionnaire", () => {
    it("renders sections, headings, instructions and Jira numbering", () => {
        render(<Harness />);
        const nav = screen.getByRole("navigation", { name: "Questionnaire sections" });
        expect(within(nav).getByText("Section I – Restricted Activities")).toBeInTheDocument();
        expect(within(nav).getByText("Section II – Business & End Use")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Section I – Restricted Activities" })).toBeInTheDocument();
        expect(screen.getByText(/Indicate whether your company is engaged/)).toBeInTheDocument();
        expect(within(question("s1.q8")!).getByText("8.")).toBeInTheDocument();
        expect(within(question("s1.q8")!).getAllByRole("radio")).toHaveLength(2);
    });

    it("reveals 8a on Yes and hides it again on No without renumbering", () => {
        render(<Harness />);
        expect(question("s1.q8a")).toBeNull();
        fireEvent.click(within(question("s1.q8")!).getByLabelText("Yes"));
        expect(within(question("s1.q8a")!).getByText("8a.")).toBeInTheDocument();
        expect(within(question("s1.q8a")!).getByText("(optional)")).toBeInTheDocument();
        fireEvent.click(within(question("s1.q8")!).getByLabelText("No"));
        expect(question("s1.q8a")).toBeNull();
        expect(within(question("s1.q8")!).getByText("8.")).toBeInTheDocument();
    });

    it("renders two-column layouts, checkboxes, text fields and ordered instructions", () => {
        render(<Harness group="s2" />);
        expect(screen.getAllByTestId("jira-columns")).toHaveLength(3);
        expect(within(question("s2.q4")!).getAllByRole("checkbox")).toHaveLength(4);
        expect(within(question("s2.q1")!).getByRole("textbox")).toBeInTheDocument();
        expect(within(question("s2.q3a")!).getByRole("textbox")).toBeInTheDocument();
        expect(screen.getByText(/The company\/organization who is the purchaser/).closest("ol")).toHaveAttribute("start", "3");
        expect(screen.getByText(/600 series ECCNs are in the/)).toBeInTheDocument();
    });

    it("renders dropdown options from Jira and explains a dropdown without options", () => {
        const { unmount } = render(<Harness group="s2" />);
        expect(within(question("s2.q3f")!).getByText(/no answer options configured in Jira/)).toBeInTheDocument();
        unmount();

        const schema = JSON.parse(JSON.stringify(epci)) as JiraQuestionnaire;
        const country = Object.values(schema.fields).find((f) => f.key === "s2.q3f")!;
        country.choices = [{ id: "1", label: "Germany", other: false }, { id: "2", label: "India", other: false }];
        render(<Harness schema={schema} group="s2" />);
        expect(within(question("s2.q3f")!).queryByText(/no answer options/)).toBeNull();
    });

    it("renders date fields and flags unsupported field types", () => {
        const schema = JSON.parse(JSON.stringify(epci)) as JiraQuestionnaire;
        const q5 = Object.values(schema.fields).find((f) => f.key === "s2.q5")!;
        q5.type = "date";
        const q8 = Object.values(schema.fields).find((f) => f.key === "s2.q8")!;
        q8.type = "unsupported";
        q8.jiraType = "at";
        render(<Harness schema={schema} group="s2" />);
        expect(within(question("s2.q5")!).getByRole("textbox", { name: /5\./ })).toHaveAttribute("placeholder", "Select date...");
        expect(within(question("s2.q8")!).getByText(/This question type \(at\) can't be answered/)).toBeInTheDocument();
    });
});
