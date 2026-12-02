import { http } from "@/lib/http";
import type {
    EvaluationDraft,
    EvaluationIntake,
    Geolocation,
    IntakeVersion,
    QuestionnaireId,
    QuestionnaireTemplate,
    SecondaryDocument,
    ValidationIssue,
} from "@/types/evaluation";

export class EvaluationApiError extends Error {
    constructor(message: string, readonly status: number, readonly issues: ValidationIssue[] = []) {
        super(message);
    }
}

async function parse<T>(response: Response, fallback: string): Promise<T> {
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.success === false) {
        const detail = typeof body?.detail === "string" ? body.detail : undefined;
        throw new EvaluationApiError(body?.error || detail || fallback, response.status, Array.isArray(body?.issues) ? body.issues : []);
    }
    return body as T;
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

export async function saveDraft(draftKey: string, draft: EvaluationDraft): Promise<string> {
    const res = await http.put(`/api/jira/eval-request/drafts/${encodeURIComponent(draftKey)}`, { draft });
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
}

export async function resubmitIntake(ticketKey: string, payload: ResubmitPayload): Promise<void> {
    const res = await http.put(`/api/jira/tickets/${encodeURIComponent(ticketKey)}/eval-intake`, payload);
    await parse(res, "Failed to resubmit the evaluation request");
}

/** Use the existing ticket S3 download route for documents already attached to a ticket. */
export function ticketDocumentUrl(objectKey: string) {
    return `/api/jira/attachments/s3/download?objectKey=${encodeURIComponent(objectKey)}`;
}
