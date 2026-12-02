import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { Answers, QuestionnaireTemplate } from "@/types/evaluation";
import { OnlineQuestionnaire } from "@/components/tickets/evaluation/steps/QuestionnaireStep";
import { FULL_TEMPLATE_ID } from "@/utils/evaluation/routing";

const template: QuestionnaireTemplate = {
    id: FULL_TEMPLATE_ID,
    version: "4.0",
    title: "GF Combined EPCI and Attestation Questionnaire",
    shortTitle: "Full v4.0",
    sections: [
        {
            id: "certs",
            title: "End-Use Processes",
            questions: [
                { id: "certA", type: "certification", label: "Advanced-node certification" },
                { id: "certAExplain", type: "textarea", label: "Please explain why the signatory company does not certify.", showIf: { question: "certA", equals: "does_not_certify" } },
            ],
        },
        { id: "ownership", title: "Ownership & Control", questions: [{ id: "branches", type: "text", label: "Which branches will use the items?" }] },
    ],
};

function Harness() {
    const [answers, setAnswers] = useState<Answers>({});
    const [sectionId, setSectionId] = useState("");
    return (
        <OnlineQuestionnaire
            template={template}
            templateError={null}
            route={{ templateId: FULL_TEMPLATE_ID, requiresUsPersonAnswer: false, reason: "outside_united_states" }}
            usPersonAnswer=""
            onUsPersonAnswer={() => undefined}
            answers={answers}
            onAnswer={(id, value) => setAnswers((a) => ({ ...a, [id]: value }))}
            sectionId={sectionId}
            onSectionChange={setSectionId}
            errorFor={() => undefined}
        />
    );
}

describe("OnlineQuestionnaire", () => {
    it("shows the explanation only after 'does not certify' and tracks section progress", () => {
        render(<Harness />);

        expect(screen.queryByText(/Please explain why/)).not.toBeInTheDocument();
        expect(screen.getAllByText("1 waiting for information")).toHaveLength(2);

        fireEvent.click(screen.getByLabelText("Signatory company does not certify"));
        expect(screen.getByText(/Please explain why/)).toBeInTheDocument();
        expect(screen.getAllByText("1 waiting for information")).toHaveLength(2);

        fireEvent.click(screen.getByLabelText("Signatory company certifies"));
        expect(screen.queryByText(/Please explain why/)).not.toBeInTheDocument();
        expect(screen.getByText("Complete")).toBeInTheDocument();
    });

    it("shows only the selected section's questions", () => {
        render(<Harness />);
        expect(screen.queryByText("Which branches will use the items?")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: /Ownership & Control/ }));
        expect(screen.getByText("Which branches will use the items?")).toBeInTheDocument();
        expect(screen.queryByText("Advanced-node certification")).not.toBeInTheDocument();
    });
});
