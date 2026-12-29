import React from "react";
import { render, screen } from "@testing-library/react";
import type { Answers, JiraQuestionnaire } from "@/types/evaluation";
import { buildJiraIntake, emptyDraft } from "@/utils/evaluation/intake";
import usPersonFixture from "@/utils/evaluation/__tests__/fixtures/jira-us-person-groups.json";
import epciFixture from "@/utils/evaluation/__tests__/fixtures/jira-full-epci-groups.json";
import { IntakeSummary } from "@/components/tickets/evaluation/review/IntakeSummary";

// Normalized by Starling-Backend jira_forms.normalize_form from the live UAT forms.
const usPerson = usPersonFixture as unknown as JiraQuestionnaire;
const epci = epciFixture as unknown as JiraQuestionnaire;

function renderReview(schema: JiraQuestionnaire, answers: Answers) {
    const draft = { ...emptyDraft(), answers };
    draft.customer.receivesAndUses = "yes";
    const route = { templateId: schema.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" as const };
    const intake = buildJiraIntake(draft, { status: "success", countryCode: "DE" }, route, schema, "Product");
    return render(<IntakeSummary intake={intake} template={null} jiraSchema={schema} />);
}

const before = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const text = (value: string) => screen.getByText((_, el) => !!el && el.tagName === "P" && el.textContent?.replace(/\s+/g, " ").trim() === value);

describe("Review & Submit – Jira Form content", () => {
    it("shows Jira headings and Normal text in form order above their questions", () => {
        renderReview(epci, { "s2.q1": "Chips", "s2.q2": "Evaluation" });
        const first = screen.getByRole("heading", { name: "1. General Nature of Your Company’s Business" });
        const second = screen.getByRole("heading", { name: "2. Specific End-use of GF MIPS Items" });
        const q1 = screen.getByText("Chips");
        const q2 = screen.getByText("Evaluation");
        expect(before(first, q1) && before(q1, second) && before(second, q2)).toBe(true);
        const purchaser = text("3. The company/organization who is the purchaser of the Subject Item from GF MIPS is");
        expect(before(q2, purchaser)).toBe(true);
        // Jira rich text keeps its formatting.
        expect(purchaser.querySelector("em strong, strong em")?.textContent).toBe("purchaser ");
    });

    it("shows the group title once, not again as a Jira heading", () => {
        renderReview(usPerson, { "s1.q1": "2" });
        expect(screen.getAllByText("Company & Preparer")).toHaveLength(1);
        expect(text("Parent company, controlling entity and preparer information.")).toBeInTheDocument();
    });

    it("hides the Normal text and questions of hidden conditional sections", () => {
        const { unmount } = renderReview(usPerson, { "s1.q1": "1", "s1.q1ai": "Parent One" });
        expect(text("1a. Parent company(s)/organization(s)")).toBeInTheDocument();
        expect(screen.getByText("Parent company #1")).toBeInTheDocument();
        unmount();

        renderReview(usPerson, { "s1.q1": "2", "s1.q1ai": "Parent One" });
        expect(screen.queryByText(/1a\. Parent company/)).not.toBeInTheDocument();
        expect(screen.queryByText("Parent company #1")).not.toBeInTheDocument();
        expect(screen.queryByText("Parent One")).not.toBeInTheDocument();
    });
});
