import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EvalIntakePanel } from "@/components/tickets/evaluation/EvalIntakePanel";
import * as evalApi from "@/utils/evaluation/api";
import { buildJiraIntake, emptyDraft } from "@/utils/evaluation/intake";
import type { IntakeVersion, JiraQuestionnaire } from "@/types/evaluation";
import usPersonFixture from "@/utils/evaluation/__tests__/fixtures/jira-us-person-groups.json";

jest.mock("@/utils/evaluation/api", () => {
    const actual = jest.requireActual("@/utils/evaluation/api");
    return {
        ...actual,
        fetchTicketIntake: jest.fn(),
        fetchQuestionnaire: jest.fn(),
        retryJiraForm: jest.fn(),
    };
});

const usPerson = usPersonFixture as unknown as JiraQuestionnaire;

function makeVersion(version: number, kind: "original" | "resubmitted", jiraStatus?: "submitted" | "failed"): IntakeVersion {
    const draft = emptyDraft();
    draft.customer.receivesAndUses = "yes";
    draft.answers = { "s1.q1": "2", "s2.q12a": `Consignee v${version}` };
    const route = { templateId: usPerson.templateId, requiresUsPersonAnswer: false, reason: "us_person" as const };
    const intake = buildJiraIntake(draft, { status: "success", countryCode: "US" }, route, usPerson, "Product");
    intake.questionnaireSnapshot = usPerson;
    return {
        version,
        kind,
        submittedAt: `2026-12-1${version}T10:00:00Z`,
        submittedBy: "alice@example.com",
        intake,
        ...(jiraStatus
            ? {
                  jiraForm: {
                      status: jiraStatus,
                      formName: usPerson.name,
                      error: jiraStatus === "failed" ? "Jira timeout" : undefined,
                  },
              }
            : {}),
    };
}

describe("EvalIntakePanel", () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it("renders nothing and notifies availability=false when ticket has no intake", async () => {
        const onAvailability = jest.fn();
        (evalApi.fetchTicketIntake as jest.Mock).mockResolvedValue([]);

        const { container } = render(
            <EvalIntakePanel ticketKey="ATL-1" canAmend={false} onAvailability={onAvailability} />
        );

        await waitFor(() => expect(onAvailability).toHaveBeenCalledWith(false));
        expect(container.firstChild).toBeNull();
    });

    it("renders latest version from snapshot, switches between versions, and retries failed Jira form persistence", async () => {
        const onAvailability = jest.fn();
        (evalApi.fetchTicketIntake as jest.Mock).mockResolvedValue([
            makeVersion(1, "original", "submitted"),
            makeVersion(2, "resubmitted", "failed"),
        ]);
        (evalApi.retryJiraForm as jest.Mock).mockResolvedValue({
            status: "submitted",
            formName: usPerson.name,
            submittedAt: "2026-12-16T12:00:00Z",
        });

        render(<EvalIntakePanel ticketKey="ATL-2" canAmend={true} onAvailability={onAvailability} />);

        await screen.findByText("Consignee v2");
        expect(onAvailability).toHaveBeenCalledWith(true, { jiraForms: true });
        expect(screen.getByText("Consignee v2")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: /Amend & resubmit/i })).toHaveAttribute("href", "/tickets/new?type=eval&amend=ATL-2");

        // Retry failed Jira form persistence on latest version
        const retryBtn = screen.getByRole("button", { name: /Retry saving to Jira/i });
        fireEvent.click(retryBtn);
        await waitFor(() => expect(evalApi.retryJiraForm).toHaveBeenCalledWith("ATL-2"));
        await waitFor(() => expect(screen.queryByRole("button", { name: /Retry saving to Jira/i })).not.toBeInTheDocument());

        // Switch to Original submission via Select combobox
        fireEvent.click(screen.getByRole("combobox"));
        fireEvent.click(screen.getByRole("option", { name: /Original submission/i }));
        expect(screen.getByText("Consignee v1")).toBeInTheDocument();
    });
});
