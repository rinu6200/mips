import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { RequestDetailsStep } from "@/components/tickets/evaluation/steps/RequestDetailsStep";
import { CustomerStep } from "@/components/tickets/evaluation/steps/CustomerStep";
import { emptyDraft, validateJiraQuestionnaire } from "@/utils/evaluation/intake";
import type { JiraQuestionnaire } from "@/types/evaluation";
import epciFixture from "@/utils/evaluation/__tests__/fixtures/jira-full-epci-v4-0.json";
import usPersonFixture from "@/utils/evaluation/__tests__/fixtures/jira-us-person-groups.json";

const epci = epciFixture as unknown as JiraQuestionnaire;
const usPerson = usPersonFixture as unknown as JiraQuestionnaire;

describe("Stage 5 – RequestDetailsStep, CustomerStep, and validateJiraQuestionnaire", () => {
    it("RequestDetailsStep filters Windows for restricted OS products and triggers callbacks", () => {
        const onChange = jest.fn();
        const onHostIdHelp = jest.fn();
        const draft = emptyDraft();

        render(
            <RequestDetailsStep
                request={{ ...draft.request, productId: "p1", summary: "Eval summary" }}
                onChange={onChange}
                productOptions={[{ value: "p1", label: "ASIP Programmer for VPU_Orin" }]}
                licenseSpecs={{ duration: "30 days", quantity: "1", type: "Node-Locked", use: "Evaluation" } as any}
                licenseType="Node-Locked"
                licenseTypeEditable={false}
                licenseTypeOptions={[]}
                durationEditable={false}
                restrictedOs={true}
                errorFor={(f) => (f === "hostId" ? "Host ID is required." : undefined)}
                onHostIdHelp={onHostIdHelp}
            />
        );

        expect(screen.getByText("Host ID is required.")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "How to find Host ID" }));
        expect(onHostIdHelp).toHaveBeenCalledTimes(1);

        // Operating system dropdown excludes Windows when restrictedOs=true
        fireEvent.click(screen.getByRole("combobox", { name: /Operating System/i }));
        expect(screen.queryByRole("option", { name: "Windows" })).toBeNull();
        fireEvent.click(screen.getByRole("option", { name: "Linux" }));
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ operatingSystem: "Linux" }));
    });

    it("CustomerStep reveals secondary-customer notice and end-user fields based on selections", () => {
        const onChange = jest.fn();
        const draft = emptyDraft();
        draft.customer.receivesAndUses = "no";
        draft.customer.receivingOrgSameAsRequesting = false;
        draft.customer.endUserSameAs = "other";

        render(
            <CustomerStep
                customer={draft.customer}
                onChange={onChange}
                errorFor={() => undefined}
            />
        );

        expect(screen.getByText(/The receiving organization will complete its own GTC questionnaire/i)).toBeInTheDocument();
        expect(screen.getAllByLabelText(/Legal name \(in English\)/i)).toHaveLength(3);
    });

    it("validateJiraQuestionnaire enforces geolocation, U.S. Person routing answer, conditional visibility, and repeatable groups", () => {
        const draft = emptyDraft();
        draft.customer.receivesAndUses = "yes";

        // Failed geolocation blocks submission
        const geoIssues = validateJiraQuestionnaire(
            draft,
            { status: "failed", error: "Location blocked" },
            null,
            null
        );
        expect(geoIssues.some((i) => i.questionId === "geolocation")).toBe(true);

        // Missing U.S. Person answer when route requires it
        const usIssues = validateJiraQuestionnaire(
            draft,
            { status: "success", countryCode: "US" },
            { templateId: null, requiresUsPersonAnswer: true, reason: "us_person" },
            null
        );
        expect(usIssues.some((i) => i.questionId === "usPersonAnswer")).toBe(true);

        // Hidden conditional answer s1.q8a does NOT fail validation when s1.q8 is "2" (No)
        const hiddenSkipped = validateJiraQuestionnaire(
            { ...draft, answers: { "s1.q8": "2", "s1.q8a": "" } },
            { status: "success", countryCode: "DE" },
            { templateId: epci.templateId, requiresUsPersonAnswer: false, reason: "outside_united_states" },
            epci
        );
        expect(hiddenSkipped.some((i) => i.questionId === "s1.q8a")).toBe(false);

        // Repeatable group entry #2 requires fields on that specific entry
        const groupIssues = validateJiraQuestionnaire(
            { ...draft, answers: { "s1.q1": "1", "repeat:s2.q12": [{ "s2.q12a": "" }] } },
            { status: "success", countryCode: "US" },
            { templateId: usPerson.templateId, requiresUsPersonAnswer: false, reason: "us_person" },
            usPerson
        );
        expect(groupIssues.some((i) => i.questionId.startsWith("repeat:s2.q12.0."))).toBe(true);
    });
});
