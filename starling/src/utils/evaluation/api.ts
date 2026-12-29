import { http } from "@/lib/http";
import { newIdempotencyKey, sendIdempotent } from "@/lib/idempotentRequest";
import type {
    EvaluationDraft,
    EvaluationIntake,
    Geolocation,
    IntakeVersion,
    JiraFormState,
    JiraQuestionnaire,
    QuestionnaireId,
    QuestionnaireMode,
    QuestionnaireTemplate,
    SecondaryDocument,
    ValidationIssue,
} from "@/types/evaluation";
import type { RoutingDecision } from "./routing";

export class EvaluationApiError extends Error {
    constructor(message: string, readonly status: number, readonly issues: ValidationIssue[] = [], readonly code?: string) {
        super(message);
    }
}

export const NO_RESPONSE_BODY = "no_response_body";

async function parse<T>(response: Response, fallback: string): Promise<T> {
    const body = await response.json().catch(() => null);
    if (!body && response.status >= 500) {
        // Proxy/gateway failure (e.g. timeout): the backend may still have finished the request.
        throw new EvaluationApiError(fallback, response.status, [], NO_RESPONSE_BODY);
    }
    if (!response.ok || body?.success === false) {
        const detail = typeof body?.detail === "string" ? body.detail : undefined;
        throw new EvaluationApiError(body?.error || detail || fallback, response.status, Array.isArray(body?.issues) ? body.issues : [], typeof body?.code === "string" ? body.code : undefined);
    }
    return (body ?? {}) as T;
}

const templateCache = new Map<QuestionnaireId, Promise<QuestionnaireTemplate>>();

export function fetchQuestionnaire(id: QuestionnaireId): Promise<QuestionnaireTemplate> {
    let pending = templateCache.get(id);
    if (!pending) {
        pending = http
            .get(`/api/jira/eval-request/questionnaires/${id}`)
            .then((res) => parse<QuestionnaireTemplate>(res, "Failed to load the questionnaire"));
        pending.catch(() => templateCache.delete(id));
        templateCache.set(id, pending);
    }
    return pending;
}

export async function lookupGeolocation(): Promise<Geolocation> {
    try {
        const res = await fetch("/api/ip", { cache: "no-store" });
        const data = res.ok ? await res.json() : {};
        if (data?.countryCode) {
            return {
                status: "success",
                countryCode: String(data.countryCode).toUpperCase(),
                country: data.country || "",
                location: data.location || "",
                checkedAt: new Date().toISOString(),
            };
        }
    } catch {
        // fall through to failed
    }
    return { status: "failed", checkedAt: new Date().toISOString() };
}

export async function loadDraft(draftKey: string): Promise<{ draft: EvaluationDraft | null; updatedAt: string | null }> {
    const res = await http.get(`/api/jira/eval-request/drafts/${encodeURIComponent(draftKey)}`);
    return parse(res, "Failed to load your saved request");
}

export async function saveDraft(draftKey: string, draft: EvaluationDraft, signal?: AbortSignal): Promise<string> {
    const res = await http.put(`/api/jira/eval-request/drafts/${encodeURIComponent(draftKey)}`, { draft }, ...(signal ? [{ signal }] : []));
    const body = await parse<{ updatedAt: string }>(res, "Failed to save your request");
    return body.updatedAt;
}

export async function deleteDraft(draftKey: string): Promise<void> {
    await http.delete(`/api/jira/eval-request/drafts/${encodeURIComponent(draftKey)}`);
}

export async function uploadSecondaryDocument(draftKey: string, file: File): Promise<SecondaryDocument> {
    const form = new FormData();
    form.append("file", file);
    const res = await http.post(`/api/jira/eval-request/drafts/${encodeURIComponent(draftKey)}/document`, form);
    const body = await parse<{ document: SecondaryDocument }>(res, "Failed to upload the questionnaire");
    return body.document;
}

export async function draftDocumentUrl(objectKey: string): Promise<string> {
    const res = await http.get(`/api/jira/eval-request/draft-document?objectKey=${encodeURIComponent(objectKey)}`);
    return (await parse<{ url: string }>(res, "Failed to open the document")).url;
}

export async function deleteDraftDocument(objectKey: string): Promise<void> {
    await http.delete(`/api/jira/eval-request/draft-document?objectKey=${encodeURIComponent(objectKey)}`);
}

export async function secondaryTemplateUrl(): Promise<string> {
    const res = await http.get("/api/jira/eval-request/secondary-template");
    return (await parse<{ url: string }>(res, "The questionnaire template is not available")).url;
}

export async function fetchTicketIntake(ticketKey: string): Promise<IntakeVersion[] | null> {
    const res = await http.get(`/api/jira/tickets/${encodeURIComponent(ticketKey)}/eval-intake`);
    if (res.status === 404) return null;
    const body = await parse<{ versions: IntakeVersion[] }>(res, "Failed to load the evaluation details");
    return body.versions;
}

export interface ResubmitPayload {
    summary: string;
    evalProductId: string;
    licenseType: string;
    evalDuration: number;
    intake: EvaluationIntake;
    /** Idempotency key: a repeated resubmit returns the stored resubmission instead of adding another. */
    submissionId?: string;
}

export async function resubmitIntake(ticketKey: string, payload: ResubmitPayload): Promise<{ jiraForm?: JiraFormState | null; duplicateSubmission?: boolean }> {
    const url = `/api/jira/tickets/${encodeURIComponent(ticketKey)}/eval-intake`;
    const res = await sendIdempotent("put", url, payload, payload.submissionId || newIdempotencyKey());
    return parse<{ jiraForm?: JiraFormState | null; duplicateSubmission?: boolean }>(res, "Failed to resubmit the evaluation request");
}

/** Which questionnaire source the backend enforces (EVAL_JIRA_QUESTIONNAIRE feature flag). */
export async function fetchQuestionnaireMode(): Promise<QuestionnaireMode> {
    const res = await http.get("/api/jira/eval-request/questionnaire-mode");
    return (await parse<{ mode: QuestionnaireMode }>(res, "The questionnaire configuration could not be loaded")).mode;
}

export interface JiraQuestionnaireResolution extends RoutingDecision {
    geolocation: Geolocation;
    questionnaire: JiraQuestionnaire | null;
}

/**
 * The backend verifies the IP country itself and applies the routing rules; the client
 * only provides the organization country and U.S.-person answer and never picks a form.
 */
export async function resolveJiraQuestionnaire(organizationCountry: string, usPersonAnswer: string, includeQuestionnaire = true): Promise<JiraQuestionnaireResolution> {
    const res = await http.post("/api/jira/eval-request/jira-questionnaire", { organizationCountry, usPersonAnswer: usPersonAnswer || null, includeQuestionnaire });
    return parse<JiraQuestionnaireResolution>(res, "The questionnaire could not be loaded");
}

export async function retryJiraForm(ticketKey: string): Promise<JiraFormState> {
    const res = await http.post(`/api/jira/tickets/${encodeURIComponent(ticketKey)}/eval-intake/jira-form`, {});
    return (await parse<{ jiraForm: JiraFormState }>(res, "The Jira form could not be saved")).jiraForm;
}

/** Use the existing ticket S3 download route for documents already attached to a ticket. */
export function ticketDocumentUrl(objectKey: string) {
    return `/api/jira/attachments/s3/download?objectKey=${encodeURIComponent(objectKey)}`;
}
