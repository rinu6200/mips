import { NextRequest, NextResponse } from 'next/server';

/**
 * Catch-all handler for /api/jira/attachments/*
 *
 * WHY THIS EXISTS
 * ---------------
 * Next.js `rewrites()` with the `fallback` strategy still routes the full
 * HTTP response body through the Next.js / Amplify SSR compute layer (a Node.js
 * process). On AWS Amplify the underlying Lambda-based compute has a hard limit
 * of ~10 MB on response payloads, which means any file download larger than
 * ~10 MB silently fails.
 *
 * By registering a real Next.js API route here we take priority over the generic
 * `fallback` rewrite entry in next.config.ts (Next.js evaluates real API routes
 * before falling back to rewrites).
 *
 * GET  → 302 redirect to FastAPI backend so the browser fetches the binary
 *         file directly, bypassing the Amplify compute size ceiling.
 * POST → forward the JSON body directly to FastAPI (used by multipart upload
 *         initiate / presigned-url / complete endpoints). These payloads are
 *         tiny JSON, so proxying through Next.js is fine.
 *
 * SECURITY NOTE
 * -------------
 * The FastAPI backend's session-cookie validation still happens because the
 * browser forwards cookies on the redirect.  For the S3 download endpoint
 * (/api/jira/attachments/s3/download) the backend generates a fresh presigned
 * URL and issues its own 307 redirect, so double-redirect is expected and safe.
 */

function buildTargetUrl(req: NextRequest, nestedPath: string): string {
    const backendUrl =
        process.env.NEXT_PUBLIC_API_URL || 'https://api.dev.starling.mips.com';
    const searchParams = new URLSearchParams(req.nextUrl.search);
    // Security (S5): Ensure session token is NEVER sent in query parameters
    searchParams.delete('user_session');
    const search = searchParams.toString();
    const searchStr = search ? `?${search}` : '';
    return `${backendUrl}/api/jira/attachments/${nestedPath}${searchStr}`;
}

const HOP_BY_HOP_HEADERS = [
    'host',
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
];

function prepareForwardHeaders(req: NextRequest): Headers {
    const headers = new Headers(req.headers);
    // Strip standard hop-by-hop headers per RFC 7230 / RFC 2616
    for (const h of HOP_BY_HOP_HEADERS) {
        headers.delete(h);
    }

    // Security (S5): Forward session token exclusively via Cookie header.
    // Backward compatibility: If an old caller passed ?user_session= in query params,
    // read it and promote it to the Cookie header so it is never sent in URLs.
    const sessionCookie = req.cookies.get('user_session');
    const legacyQueryToken = req.nextUrl.searchParams.get('user_session');
    const effectiveToken = sessionCookie?.value || legacyQueryToken;
    if (effectiveToken) {
        const existingCookie = headers.get('cookie') || '';
        if (!existingCookie.includes('user_session=')) {
            const combined = existingCookie
                ? `${existingCookie}; user_session=${effectiveToken}`
                : `user_session=${effectiveToken}`;
            headers.set('cookie', combined);
        }
    }
    return headers;
}

function prepareTicketAuthHeaders(req: NextRequest): Headers {
    const authHeaders = new Headers();
    const rawCookie = req.headers.get('cookie') || '';
    const sessionCookie = req.cookies.get('user_session');
    const legacyQueryToken = req.nextUrl.searchParams.get('user_session');
    const effectiveToken = sessionCookie?.value || legacyQueryToken;

    if (effectiveToken && !rawCookie.includes('user_session=')) {
        authHeaders.set('cookie', rawCookie ? `${rawCookie}; user_session=${effectiveToken}` : `user_session=${effectiveToken}`);
    } else if (rawCookie) {
        authHeaders.set('cookie', rawCookie);
    }

    const authorization = req.headers.get('authorization');
    if (authorization) {
        authHeaders.set('authorization', authorization);
    }
    return authHeaders;
}

function sanitizeResponseHeaders(headers: Headers): Headers {
    const sanitized = new Headers(headers);
    sanitized.delete('content-encoding');
    sanitized.delete('content-length');
    sanitized.delete('transfer-encoding');
    return sanitized;
}

function createNoStoreRedirect(url: string | URL, status: 301 | 302 | 307 | 308): NextResponse {
    const res = NextResponse.redirect(url, status);
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
}

function isValidPathSegments(segments: string[]): boolean {
    if (!Array.isArray(segments) || segments.length === 0) return false;
    return segments.every(
        (seg) => Boolean(seg) && seg !== '.' && seg !== '..' && !seg.includes('/') && !seg.includes('\\')
    );
}

async function resolvePathSegments(params: Promise<{ path: string[] }>) {
    const { path } = await params;
    return path || [];
}

function handleBackendRedirect(
    req: NextRequest,
    backendRes: Response
): NextResponse | null {
    if (backendRes.status >= 300 && backendRes.status < 400) {
        const location = backendRes.headers.get('location');
        if (location) {
            try {
                const parsedLoc = new URL(location, req.nextUrl.origin);
                if (parsedLoc.pathname === '/login') {
                    const safeLoginUrl = new URL(`${parsedLoc.pathname}${parsedLoc.search}`, req.nextUrl.origin);
                    return createNoStoreRedirect(safeLoginUrl, backendRes.status as 301 | 302 | 307 | 308);
                }
            } catch {
                // Fall through to raw location
            }
            return createNoStoreRedirect(location, backendRes.status as 301 | 302 | 307 | 308);
        }
    }
    return null;
}

// ─── GET ─────────────────────────────────────────────────────────────────────
// Handles attachment downloads securely without hitting AWS Amplify 10MB limits
// or leaking permanent session tokens in URL query strings.
// 1. S3 downloads: FastAPI returns a 307 redirect to S3 presigned URL (zero bytes in Next.js).
// 2. Jira attachments: Next.js requests a 60-second single-use HMAC download ticket from
//    FastAPI, then 302-redirects the browser directly to FastAPI with that ticket.
export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const pathSegments = await resolvePathSegments(params);
    if (!isValidPathSegments(pathSegments)) {
        return NextResponse.json({ error: 'Invalid attachment path' }, { status: 400 });
    }
    const nestedPath = pathSegments.join('/');
    const backendUrl =
        process.env.NEXT_PUBLIC_API_URL || 'https://api.dev.starling.mips.com';
    const headers = prepareForwardHeaders(req);

    // 1. S3 Downloads (/api/jira/attachments/s3/download):
    // FastAPI issues a 307 redirect directly to Amazon S3 without leaking session tokens in URLs.
    if (nestedPath.startsWith('s3/download')) {
        const targetUrl = buildTargetUrl(req, nestedPath);
        const backendRes = await fetch(targetUrl, {
            method: 'GET',
            headers,
            redirect: 'manual',
        });

        const redirectRes = handleBackendRedirect(req, backendRes);
        if (redirectRes) return redirectRes;

        return new NextResponse(backendRes.body, {
            status: backendRes.status,
            headers: sanitizeResponseHeaders(backendRes.headers),
        });
    }

    // 2. Standard Jira attachments (/api/jira/attachments/{attachmentId}):
    // Option 2 (Short-Lived Signed Download Ticket):
    // Request a 60-second single-use download ticket from FastAPI using only auth headers.
    // Redirect the browser directly to FastAPI (302, private no-store) using the single-use ticket.
    if (pathSegments.length === 1) {
        try {
            const attachmentId = pathSegments[0];
            const ticketKey = req.nextUrl.searchParams.get('ticketKey');
            const ticketQuery = ticketKey ? `?ticketKey=${encodeURIComponent(ticketKey)}` : '';
            const ticketUrl = `${backendUrl}/api/jira/attachments/${encodeURIComponent(attachmentId)}/ticket${ticketQuery}`;
            const ticketRes = await fetch(ticketUrl, {
                method: 'POST',
                headers: prepareTicketAuthHeaders(req),
            });

            if (ticketRes.ok) {
                const { ticket } = await ticketRes.json();
                if (ticket) {
                    const searchParams = new URLSearchParams(req.nextUrl.search);
                    searchParams.delete('user_session');
                    searchParams.set('ticket', ticket);
                    const queryStr = searchParams.toString() ? `?${searchParams.toString()}` : '';
                    const directFastApiUrl = `${backendUrl}/api/jira/attachments/${encodeURIComponent(attachmentId)}${queryStr}`;
                    return createNoStoreRedirect(directFastApiUrl, 302);
                }
            } else if ([400, 401, 403, 404].includes(ticketRes.status)) {
                return new NextResponse(ticketRes.body, {
                    status: ticketRes.status,
                    headers: sanitizeResponseHeaders(ticketRes.headers),
                });
            }
        } catch (ticketErr) {
            console.warn('[attachments-proxy] Failed to obtain download ticket, falling back to direct stream:', ticketErr);
        }
    }

    // Fallback: If ticket endpoint is temporarily unavailable (5xx/network), stream directly without buffering
    const targetUrl = buildTargetUrl(req, nestedPath);
    const backendRes = await fetch(targetUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
    });

    const redirectRes = handleBackendRedirect(req, backendRes);
    if (redirectRes) return redirectRes;

    return new NextResponse(backendRes.body, {
        status: backendRes.status,
        headers: sanitizeResponseHeaders(backendRes.headers),
    });
}

// ─── POST ────────────────────────────────────────────────────────────────────
// Forward JSON/form payloads to FastAPI (multipart initiate, presigned-url,
// complete, and comment endpoints).
export async function POST(
    req: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const pathSegments = await resolvePathSegments(params);
    if (!isValidPathSegments(pathSegments)) {
        return NextResponse.json({ error: 'Invalid attachment path' }, { status: 400 });
    }
    const targetUrl = buildTargetUrl(req, pathSegments.join('/'));
    const headers = prepareForwardHeaders(req);

    const body = await req.arrayBuffer();
    const backendRes = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: body.byteLength > 0 ? body : undefined,
    });

    const resBody = await backendRes.arrayBuffer();
    return new NextResponse(resBody, {
        status: backendRes.status,
        headers: sanitizeResponseHeaders(backendRes.headers),
    });
}

// ─── PATCH ───────────────────────────────────────────────────────────────────
// Forward PATCH requests to FastAPI (attachment log-event update endpoint)
export async function PATCH(
    req: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const pathSegments = await resolvePathSegments(params);
    if (!isValidPathSegments(pathSegments)) {
        return NextResponse.json({ error: 'Invalid attachment path' }, { status: 400 });
    }
    const targetUrl = buildTargetUrl(req, pathSegments.join('/'));
    const headers = prepareForwardHeaders(req);

    const body = await req.arrayBuffer();
    const backendRes = await fetch(targetUrl, {
        method: 'PATCH',
        headers,
        body: body.byteLength > 0 ? body : undefined,
    });

    const resBody = await backendRes.arrayBuffer();
    return new NextResponse(resBody, {
        status: backendRes.status,
        headers: sanitizeResponseHeaders(backendRes.headers),
    });
}

// ─── DELETE ──────────────────────────────────────────────────────────────────
// Forward DELETE requests to FastAPI (attachment delete endpoint)
export async function DELETE(
    req: NextRequest,
    { params }: { params: Promise<{ path: string[] }> }
) {
    const pathSegments = await resolvePathSegments(params);
    if (!isValidPathSegments(pathSegments)) {
        return NextResponse.json({ error: 'Invalid attachment path' }, { status: 400 });
    }
    const targetUrl = buildTargetUrl(req, pathSegments.join('/'));
    const headers = prepareForwardHeaders(req);

    const backendRes = await fetch(targetUrl, {
        method: 'DELETE',
        headers,
    });

    const resBody = await backendRes.arrayBuffer();
    return new NextResponse(resBody, {
        status: backendRes.status,
        headers: sanitizeResponseHeaders(backendRes.headers),
    });
}
