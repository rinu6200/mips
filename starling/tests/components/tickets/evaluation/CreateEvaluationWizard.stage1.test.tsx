import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { EvaluationDraft } from "@/types/evaluation";
import CreateEvaluationWizard from "@/components/tickets/evaluation/CreateEvaluationWizard";
import { emptyDraft } from "@/utils/evaluation/intake";
import * as evalApi from "@/utils/evaluation/api";
import { http } from "@/lib/http";
import usPersonFixture from "@/utils/evaluation/__tests__/fixtures/jira-us-person-v0-0.json";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockShowToast = jest.fn();
const mockAddComment = jest.fn().mockResolvedValue({ success: true });
const mockFetchTransitions = jest.fn().mockResolvedValue([]);
const mockDoTransition = jest.fn().mockResolvedValue(true);

const mockFetchEvalEligibility = jest.fn().mockResolvedValue({ canCreateEval: true });
const mockFetchJiraConfig = jest.fn().mockResolvedValue({ service_desk_id: "1", eval_request_type_id: "10" });
const mockFetchEvalProductOptions = jest.fn().mockResolvedValue([{ value: "prod-1", label: "Standard Product" }]);
const mockFetchAccountType = jest.fn().mockResolvedValue({ accountId: "acc-1" });
const mockFetchOrganizationList = jest.fn().mockResolvedValue(["42"]);

const stableRouter = { push: mockPush, replace: mockReplace };
const stableToast = { showToast: mockShowToast };
const stableSession = {
    user: { username: "alice@example.com", email: "alice@example.com", name: "Alice Smith", title: "Engineer" },
    loading: false,
};
const stableTicketOptions = {
    fetchOrganizationList: mockFetchOrganizationList,
    fetchAccountType: mockFetchAccountType,
    fetchEvalProductOptions: mockFetchEvalProductOptions,
    fetchJiraConfig: mockFetchJiraConfig,
    fetchEvalEligibility: mockFetchEvalEligibility,
};
const stableTicketService = {
    addComment: mockAddComment,
    fetchTransitions: mockFetchTransitions,
    doTransition: mockDoTransition,
};

jest.mock("next/navigation", () => ({
    useRouter: () => stableRouter,
}));

jest.mock("@/components/ui/Toast/Toast", () => ({
    useToast: () => stableToast,
}));

jest.mock("@/hooks/useUserSession", () => ({
    useUserSession: () => stableSession,
}));

jest.mock("@/hooks/useTicketOptions", () => ({
    useTicketOptions: () => stableTicketOptions,
}));

jest.mock("@/hooks/useTicketService", () => ({
    useTicketService: () => stableTicketService,
}));

jest.mock("@/lib/http", () => ({
    http: {
        get: jest.fn(),
        post: jest.fn(),
        put: jest.fn(),
        delete: jest.fn(),
    },
}));

jest.mock("@/lib/datadog", () => ({
    trackDatadogAction: jest.fn(),
    trackDatadogError: jest.fn(),
}));

jest.mock("@/utils/evaluation/intake", () => {
    const actual = jest.requireActual("@/utils/evaluation/intake");
    return {
        ...actual,
        validateRequest: jest.fn(() => []),
        validateCustomer: jest.fn(() => []),
        validateJiraQuestionnaire: jest.fn(() => []),
        validateQuestionnaire: jest.fn(() => []),
    };
});

jest.mock("@/utils/evaluation/api", () => {
    const actual = jest.requireActual("@/utils/evaluation/api");
    return {
        ...actual,
        loadDraft: jest.fn(),
        saveDraft: jest.fn(),
        deleteDraft: jest.fn(),
        fetchQuestionnaireMode: jest.fn(),
        resolveJiraQuestionnaire: jest.fn(),
    };
});

jest.mock("@/components/layout/SectionHeader", () => ({
    SectionHeader: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
        <header>
            <h1>{title}</h1>
            {actions}
        </header>
    ),
}));

jest.mock("@/components/tickets/evaluation/StepIndicator", () => ({
    StepIndicator: ({ onSelect }: { onSelect: (i: number) => void }) => (
        <div>
            <button type="button" onClick={() => onSelect(0)}>Jump Request</button>
            <button type="button" onClick={() => onSelect(1)}>Jump Customer</button>
            <button type="button" onClick={() => onSelect(3)}>Jump Review</button>
        </div>
    ),
}));

jest.mock("@/components/tickets/evaluation/steps/RequestDetailsStep", () => ({
    RequestDetailsStep: ({ request, onChange }: { request: EvaluationDraft["request"]; onChange: (next: EvaluationDraft["request"]) => void }) => (
        <>
            <span data-testid="request-product-id">{request.productId}</span>
            <button
                type="button"
                onClick={() => onChange({ ...request, summary: "Updated summary for autosave" })}
            >
                Mutate Request
            </button>
        </>
    ),
}));

jest.mock("@/components/tickets/evaluation/steps/CustomerStep", () => ({
    CustomerStep: ({ customer, onChange }: { customer: EvaluationDraft["customer"]; onChange: (next: EvaluationDraft["customer"]) => void }) => (
        <button
            type="button"
            onClick={() =>
                onChange({
                    ...customer,
                    requestingOrg: { ...customer.requestingOrg, country: "Germany" },
                })
            }
        >
            Change Country To Germany
        </button>
    ),
}));

jest.mock("@/components/tickets/evaluation/review/IntakeSummary", () => ({
    IntakeSummary: () => <div data-testid="intake-summary" />,
}));

jest.mock("@/components/tickets/EvaluationAgreementModal", () => ({
    EvaluationAgreementModal: ({ isOpen, onAccept }: { isOpen: boolean; onAccept: () => void }) =>
        isOpen ? (
            <button type="button" onClick={onAccept}>
                Accept Agreement
            </button>
        ) : null,
}));

jest.mock("@/components/tickets/HostIdHelpModal", () => ({
    HostIdHelpModal: () => null,
}));

function buildStep3Draft(): EvaluationDraft {
    const base = emptyDraft();
    return {
        ...base,
        step: 3,
        request: { ...base.request, summary: "Eval req", productId: "prod-1", hostId: "001122334455", operatingSystem: "Linux" },
        customer: {
            ...base.customer,
            receivesAndUses: "yes",
            requestingOrg: { ...base.customer.requestingOrg, legalName: "Acme Corp", country: "United States" },
        },
        usPersonAnswer: "yes",
    };
}

async function flushMicrotasks(rounds = 8) {
    await act(async () => {
        for (let i = 0; i < rounds; i++) {
            await Promise.resolve();
        }
    });
}

describe("CreateEvaluationWizard – Stage 1 submit and autosave guards", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        (http.get as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ version: "May 29, 2026" }) });
        (http.post as jest.Mock).mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ success: true, data: { issueKey: "EVAL-100" } }),
        });
        (evalApi.fetchQuestionnaireMode as jest.Mock).mockResolvedValue("jira");
        (evalApi.deleteDraft as jest.Mock).mockResolvedValue(undefined);
        (evalApi.loadDraft as jest.Mock).mockResolvedValue({ draft: buildStep3Draft(), updatedAt: null });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it("pre-selects the product chosen on the access-request page even when the load effect runs twice", async () => {
        (evalApi.loadDraft as jest.Mock).mockResolvedValue({ draft: null, updatedAt: null });
        (evalApi.resolveJiraQuestionnaire as jest.Mock).mockResolvedValue(usPersonFixture);
        sessionStorage.setItem("pendingEvalProduct", "Standard Product");
        sessionStorage.setItem("pendingEvalSummary", "Evaluate the product");

        render(<React.StrictMode><CreateEvaluationWizard /></React.StrictMode>);
        await flushMicrotasks();

        expect(screen.getByTestId("request-product-id").textContent).toBe("prod-1");
        expect(sessionStorage.getItem("pendingEvalProduct")).toBeNull();
        expect(sessionStorage.getItem("pendingEvalSummary")).toBeNull();
    });

    it("disables submission while Jira questionnaire resolution is debouncing or in flight", async () => {
        let resolveFirst!: (v: unknown) => void;
        let resolveSecond!: (v: unknown) => void;
        (evalApi.resolveJiraQuestionnaire as jest.Mock)
            .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
            .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

        render(<CreateEvaluationWizard />);
        await flushMicrotasks();

        const submitBtn = screen.getByRole("button", { name: "Submit request" });
        // Disabled immediately at t=0ms before the 300ms debounce timer fires
        expect(submitBtn).toBeDisabled();

        await act(async () => {
            jest.advanceTimersByTime(300);
        });
        expect(evalApi.resolveJiraQuestionnaire).toHaveBeenCalledTimes(1);
        expect(submitBtn).toBeDisabled();

        await act(async () => {
            resolveFirst({
                geolocation: { countryCode: "US", countryName: "United States", checkedAt: "2026-12-16T00:00:00Z" },
                templateId: usPersonFixture.templateId,
                requiresUsPersonAnswer: false,
                reason: "us_person",
                questionnaire: usPersonFixture,
            });
            await Promise.resolve();
        });

        expect(submitBtn).toBeEnabled();

        // Changing organization country puts resolution back into its 300ms debounce -> must immediately re-disable Submit
        fireEvent.click(screen.getByRole("button", { name: "Jump Customer" }));
        fireEvent.click(screen.getByRole("button", { name: "Change Country To Germany" }));
        fireEvent.click(screen.getByRole("button", { name: "Jump Review" }));

        const submitAgain = screen.getByRole("button", { name: "Submit request" });
        expect(submitAgain).toBeDisabled();

        await act(async () => {
            jest.advanceTimersByTime(300);
        });
        expect(evalApi.resolveJiraQuestionnaire).toHaveBeenCalledTimes(2);
        expect(submitAgain).toBeDisabled();

        await act(async () => {
            resolveSecond({
                geolocation: { countryCode: "DE", countryName: "Germany", checkedAt: "2026-12-16T00:00:01Z" },
                templateId: usPersonFixture.templateId,
                requiresUsPersonAnswer: false,
                reason: "outside_united_states",
                questionnaire: usPersonFixture,
            });
            await Promise.resolve();
        });

        expect(submitAgain).toBeEnabled();
    });

    it("aborts in-flight autosave on submit and suppresses post-submit autosaves", async () => {
        (evalApi.resolveJiraQuestionnaire as jest.Mock).mockResolvedValue({
            geolocation: { countryCode: "US", countryName: "United States", checkedAt: "2026-12-16T00:00:00Z" },
            templateId: usPersonFixture.templateId,
            requiresUsPersonAnswer: false,
            reason: "us_person",
            questionnaire: usPersonFixture,
        });

        let capturedSignal: AbortSignal | undefined;
        let resolveLateSave!: (updatedAt: string) => void;
        (evalApi.saveDraft as jest.Mock).mockImplementation((_key: string, _draft: EvaluationDraft, signal?: AbortSignal) => {
            capturedSignal = signal;
            return new Promise<string>((resolve) => {
                resolveLateSave = resolve;
            });
        });

        render(<CreateEvaluationWizard />);
        await flushMicrotasks();

        const submitBtn = screen.getByRole("button", { name: "Submit request" });
        await act(async () => {
            jest.advanceTimersByTime(300);
            await Promise.resolve();
        });
        expect(submitBtn).toBeEnabled();

        // Mutate request details so the 2s autosave fires and remains in-flight
        fireEvent.click(screen.getByRole("button", { name: "Jump Request" }));
        fireEvent.click(screen.getByRole("button", { name: "Mutate Request" }));
        fireEvent.click(screen.getByRole("button", { name: "Jump Review" }));

        await act(async () => {
            jest.advanceTimersByTime(2000);
        });

        expect(evalApi.saveDraft).toHaveBeenCalledTimes(1);
        expect(capturedSignal).toBeDefined();
        expect(capturedSignal!.aborted).toBe(false);

        // Accept agreement & submit while saveDraft is still pending
        fireEvent.click(screen.getByRole("checkbox"));
        fireEvent.click(screen.getByRole("button", { name: "Accept Agreement" }));

        fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
        await flushMicrotasks();

        expect(capturedSignal!.aborted).toBe(true);
        expect(http.post).toHaveBeenCalledWith("/api/jira/eval-request", expect.any(Object), expect.anything());
        expect(mockPush).toHaveBeenCalledWith("/tickets");

        // Even if the in-flight promise settles later without throwing AbortError, no error/save resurrects it
        await act(async () => {
            resolveLateSave("2026-12-16T00:00:05Z");
            await Promise.resolve();
        });

        // Advancing past another autosave cycle must NOT schedule any post-submit saveDraft
        await act(async () => {
            jest.advanceTimersByTime(5000);
        });
        expect(evalApi.saveDraft).toHaveBeenCalledTimes(1);
    });

    const gatewayFailure = (status: number) => {
        const make = (): unknown => ({ ok: false, status, json: async () => { throw new SyntaxError("Unexpected token <"); }, clone: make });
        return make();
    };
    const success = (body: unknown) => {
        const make = (): unknown => ({ ok: true, status: 200, json: async () => body, clone: make });
        return make();
    };
    const mockQuestionnaire = () => {
        (evalApi.resolveJiraQuestionnaire as jest.Mock).mockResolvedValue({
            geolocation: { countryCode: "US", countryName: "United States", checkedAt: "2026-12-16T00:00:00Z" },
            templateId: usPersonFixture.templateId,
            requiresUsPersonAnswer: false,
            reason: "us_person",
            questionnaire: usPersonFixture,
        });
        (evalApi.saveDraft as jest.Mock).mockResolvedValue("2026-12-21T08:00:00Z");
    };
    const acceptAgreement = async () => {
        await flushMicrotasks();
        await act(async () => {
            jest.advanceTimersByTime(300);
            await Promise.resolve();
        });
        fireEvent.click(screen.getByRole("checkbox"));
        fireEvent.click(screen.getByRole("button", { name: "Accept Agreement" }));
    };
    const advance = async (ms: number) => {
        await act(async () => {
            await jest.advanceTimersByTimeAsync(ms);
        });
    };

    it("repeats a timed-out submit automatically with the same key and gets the created ticket", async () => {
        mockQuestionnaire();
        (http.post as jest.Mock)
            .mockResolvedValueOnce(gatewayFailure(500))
            .mockResolvedValueOnce(success({ success: true, duplicateSubmission: true, agreementCommentPosted: true, data: { issueKey: "UN-8082" } }));

        render(<CreateEvaluationWizard />);
        await acceptAgreement();
        fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
        await advance(5000);

        const calls = (http.post as jest.Mock).mock.calls.filter(([url]) => url === "/api/jira/eval-request");
        expect(calls).toHaveLength(2);
        const firstId = calls[0][1].submissionId;
        expect(firstId).toEqual(expect.any(String));
        expect(calls[1][1].submissionId).toBe(firstId);
        expect(calls[1][2]).toEqual({ headers: { "Idempotency-Key": firstId } });
        expect(calls[0][1].agreementTimeZone).toEqual(expect.any(String));
        // The backend wrote the agreement comment.
        expect(mockAddComment).not.toHaveBeenCalled();
        expect(mockPush).toHaveBeenCalledWith("/tickets");
    });

    it("keeps the submissionId with the draft when automatic retries run out", async () => {
        mockQuestionnaire();
        (http.post as jest.Mock).mockResolvedValue(gatewayFailure(504));

        render(<CreateEvaluationWizard />);
        await acceptAgreement();
        fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
        await advance(80_000);

        expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining("will not create a duplicate"), "error");
        expect(mockPush).not.toHaveBeenCalled();
        const firstId = (http.post as jest.Mock).mock.calls[0][1].submissionId;

        // Saved with the draft so a later submit (even after a reload) asks for the same ticket.
        await advance(2000);
        expect(evalApi.saveDraft).toHaveBeenLastCalledWith("new", expect.objectContaining({ submissionId: firstId }), expect.anything());

        (http.post as jest.Mock).mockReset().mockResolvedValue(success({ success: true, duplicateSubmission: true, data: { issueKey: "UN-8082" } }));
        fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
        await flushMicrotasks();

        expect((http.post as jest.Mock).mock.calls[0][1].submissionId).toBe(firstId);
        expect(mockPush).toHaveBeenCalledWith("/tickets");
    });

    it("repeats a timed-out amend resubmit automatically with the same key", async () => {
        mockQuestionnaire();
        (http.put as jest.Mock)
            .mockResolvedValueOnce(gatewayFailure(504))
            .mockResolvedValueOnce(success({ success: true, duplicateSubmission: true }));

        render(<CreateEvaluationWizard amendTicketKey="UN-8082" />);
        await acceptAgreement();
        fireEvent.click(screen.getByRole("button", { name: "Resubmit for review" }));
        await advance(5000);

        const [first, second] = (http.put as jest.Mock).mock.calls;
        expect(first[1].submissionId).toEqual(expect.any(String));
        expect(second[1].submissionId).toBe(first[1].submissionId);
        expect(mockPush).toHaveBeenCalledWith("/tickets/UN-8082");
    });
});
