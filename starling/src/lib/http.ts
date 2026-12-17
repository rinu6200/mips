import { clearSessionCache } from "@/hooks/useUserSession";
import { COMPLETE_REGISTRATION_PATH, REGISTRATION_INCOMPLETE_CODE, navigateTo } from "@/lib/registrationGate";

type Body = object | FormData | null | undefined;

function handleUnauthorized(): void {
    if (typeof window === "undefined") return;
    clearSessionCache();
    const authPaths = ["/login", "/auth/callback", "/login/callback"];
    const onAuthPage = authPaths.some((p) => window.location.pathname.startsWith(p));
    if (!onAuthPage) {
        const pathname = window.location.pathname;
        const safePath = pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/";
        const returnUrl = encodeURIComponent(safePath + window.location.search);
        window.location.href = `/login?returnUrl=${returnUrl}`;
    }
}

/** Other 403s (permissions, admin-only, ...) are left to the caller; only a pending registration redirects. */
async function isRegistrationIncomplete(res: Response): Promise<boolean> {
    try {
        if (!res.headers?.get("content-type")?.includes("application/json")) return false;
        const body = await res.clone().json();
        return body?.code === REGISTRATION_INCOMPLETE_CODE;
    } catch {
        return false;
    }
}

function redirectToCompleteRegistration(): void {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith(COMPLETE_REGISTRATION_PATH)) return;
    const returnUrl = encodeURIComponent(window.location.pathname + window.location.search);
    navigateTo(`${COMPLETE_REGISTRATION_PATH}?returnUrl=${returnUrl}`);
}

export async function httpRequest(url: string, init?: RequestInit): Promise<Response> {
    const res = await fetch(url, { credentials: "include", ...init });

    if (res.status === 401) {
        handleUnauthorized();
    } else if (res.status === 403 && (await isRegistrationIncomplete(res))) {
        redirectToCompleteRegistration();
    }

    return res;
}

function buildInit(body?: Body, extra?: RequestInit): RequestInit {
    if (!body) return extra ?? {};
    if (body instanceof FormData) return { body, ...extra };

    const headers = new Headers(extra?.headers);
    headers.set("Content-Type", "application/json");

    return { ...extra, headers, body: JSON.stringify(body) };
}

export const http = {
    get: (url: string, init?: RequestInit) =>
        httpRequest(url, { method: "GET", ...init }),

    post: (url: string, body?: Body, init?: RequestInit) =>
        httpRequest(url, { method: "POST", ...buildInit(body, init) }),

    patch: (url: string, body?: Body, init?: RequestInit) =>
        httpRequest(url, { method: "PATCH", ...buildInit(body, init) }),

    put: (url: string, body?: Body, init?: RequestInit) =>
        httpRequest(url, { method: "PUT", ...buildInit(body, init) }),

    delete: (url: string, body?: Body, init?: RequestInit) =>
        httpRequest(url, { method: "DELETE", ...buildInit(body, init) }),
};
