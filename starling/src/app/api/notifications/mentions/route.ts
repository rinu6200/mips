/**
 * POST /api/notifications/mentions
 *
 * Receives a mention notification payload from the client and forwards it to
 * the backend email service.  In development (no backend configured) the
 * payload is logged and a success response is returned so the UI works end-to-
 * end without a running backend.
 */
import { NextRequest, NextResponse } from 'next/server';

export interface MentionNotificationPayload {
    mentionedUserIds: string[];
    mentionedBy: string;
    contextType: 'ticket' | 'comment' | 'evaluation';
    contextId: string;
    contextTitle: string;
    preview: string;
    htmlContent: string;
    contextUrl: string;
}

export async function POST(request: NextRequest) {
    try {
        const payload: MentionNotificationPayload = await request.json();

        // Basic validation
        if (
            !payload.mentionedUserIds ||
            !Array.isArray(payload.mentionedUserIds) ||
            payload.mentionedUserIds.length === 0
        ) {
            return NextResponse.json(
                { error: 'mentionedUserIds must be a non-empty array' },
                { status: 400 }
            );
        }

        // ── Forward to backend ──────────────────────────────────────────────
        // The Python FastAPI backend handles actual email delivery.
        // If the env var is not set we fall back to a no-op success so the
        // frontend works during local development.
        const backendUrl = process.env.BACKEND_API_URL;

        if (backendUrl) {
            const backendResponse = await fetch(
                `${backendUrl}/api/notifications/mentions`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                }
            );

            if (!backendResponse.ok) {
                const errorText = await backendResponse.text();
                console.error(
                    '[mentions] backend error:',
                    backendResponse.status,
                    errorText
                );
                return NextResponse.json(
                    {
                        success: false,
                        sentTo: [],
                        failed: payload.mentionedUserIds,
                        message: `Backend returned ${backendResponse.status}`,
                    },
                    { status: 502 }
                );
            }

            const result = await backendResponse.json();
            return NextResponse.json(result);
        }

        // ── Development fallback ────────────────────────────────────────────
        // console.log('[mentions] notification payload (dev mode):', {
        //     to: payload.mentionedUserIds,
        //     by: payload.mentionedBy,
        //     context: `${payload.contextType}/${payload.contextId}`,
        //     title: payload.contextTitle,
        //     preview: payload.preview?.slice(0, 120),
        // });

        return NextResponse.json({
            success: true,
            sentTo: payload.mentionedUserIds,
            failed: [],
            message: `Notification logged for ${payload.mentionedUserIds.length} user(s) (dev mode)`,
        });
    } catch (error) {
        console.error('[mentions] unexpected error:', error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500 }
        );
    }
}
