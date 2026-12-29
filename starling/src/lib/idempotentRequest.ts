import { http } from "@/lib/http";

export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/** Retry schedule after a gateway timeout: about 80s in total before giving up. */
export const IDEMPOTENT_RETRY_DELAYS_MS = [5_000, 10_000, 15_000, 20_000, 30_000];

export const SUBMISSION_TIMEOUT_MESSAGE =
    "Submitting is taking longer than expected and your request may already have been saved. Check My Tickets, or submit again in a minute — it will not create a duplicate.";

export function newIdempotencyKey(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The proxy/CDN gave up (non-JSON 5xx, or 502/503/504), or the backend reports the first
 * call with this key is still running: the create may well succeed, so ask again.
 */
async function shouldRetry(response: Response): Promise<boolean> {
    if (typeof response?.clone !== "function") return false;
    if (response.status === 409) {
        const body = await response.clone().json().catch(() => null);
        return body?.code === "submission_in_progress";
    }
    if (response.status < 500) return false;
    if ([502, 503, 504].includes(response.status)) return true;
    return (await response.clone().json().catch(() => null)) === null;
}

/**
 * Send a create request with an Idempotency-Key and repeat it with the same key while the
 * outcome is unknown. The backend returns the first result for a repeated key, so a timeout
 * in front of a slow create can never produce a duplicate ticket.
 */
export async function sendIdempotent(
    method: "post" | "put",
    url: string,
    body: object,
    idempotencyKey: string,
    delaysMs: number[] = IDEMPOTENT_RETRY_DELAYS_MS,
): Promise<Response> {
    const init = { headers: { [IDEMPOTENCY_HEADER]: idempotencyKey } };
    let response = await http[method](url, body, init);
    for (const delay of delaysMs) {
        if (!(await shouldRetry(response))) break;
        await wait(delay);
        response = await http[method](url, body, init);
    }
    return response;
}
