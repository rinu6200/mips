import { useMutation, useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { API_ENDPOINTS } from '@/config/api';
import { RUM_ACTION_EVENTS } from '@/config/constants';
import { trackDatadogAction } from '@/lib/datadog';
import { http } from '@/lib/http';
import { isFinalStatus } from '@/components/tropos/troposStatus';
import type { TroposRequest, TroposSubmitInput } from '@/components/tropos/types';

/** How often a running request is checked (requirements: 15 seconds). */
const POLL_INTERVAL_MS = 15 * 1000;

const TROPOS_KEY = ['tropos', 'requests'];
const requestKey = (sessionId: string) => [...TROPOS_KEY, sessionId];

/** `errorId` is Nova's `error_id` when the failure came from Nova. */
export class TroposApiError extends Error {
    constructor(
        readonly status: number,
        readonly errorId: string,
        message: string,
    ) {
        super(message);
        this.name = 'TroposApiError';
    }
}

async function parse<T>(res: Response): Promise<T> {
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        throw new TroposApiError(
            res.status,
            String(data?.error_id ?? '').toLowerCase(),
            data?.message ?? `Request failed (${res.status})`,
        );
    }
    return data as T;
}

/** A 4xx won't succeed on a second try; anything else gets one retry. */
const retry = (failureCount: number, error: Error) =>
    failureCount < 1 && !(error instanceof TroposApiError && error.status < 500);

/** Unknown ID, or one the backend refuses because it isn't a valid ID. */
const isNotFound = (error: Error | null) =>
    error instanceof TroposApiError && (error.status === 404 || error.status === 422);

/** One request, re-checked until it reaches a final status. Pauses while the tab is hidden. */
export function useTroposRequest(sessionId: string) {
    const query = useQuery<TroposRequest>({
        queryKey: requestKey(sessionId),
        queryFn: async () => parse<TroposRequest>(await http.get(API_ENDPOINTS.TROPOS_REQUEST(sessionId))),
        staleTime: 0,
        refetchOnWindowFocus: true,
        retry,
        refetchInterval: ({ state }: Query<TroposRequest>) =>
            isNotFound(state.error) || (state.data && isFinalStatus(state.data.status)) ? false : POLL_INTERVAL_MS,
    });

    return {
        request: query.data ?? null,
        isLoading: query.isPending,
        notFound: isNotFound(query.error),
        hasError: query.isError,
        lastCheckedAt: query.dataUpdatedAt ? new Date(query.dataUpdatedAt) : null,
        refresh: query.refetch,
    };
}

/**
 * The user's requests, newest first. Nova returns the whole list without paging
 * parameters, so the page is cut here. Re-checked while any request is running.
 */
export function useTroposRequests(page: number, pageSize: number) {
    const query = useQuery<TroposRequest[]>({
        queryKey: TROPOS_KEY,
        queryFn: async () => {
            const data = await parse<{ invocations: TroposRequest[] }>(await http.get(API_ENDPOINTS.TROPOS_REQUESTS));
            return [...data.invocations].sort((a, b) => b.created_at.localeCompare(a.created_at));
        },
        staleTime: 0,
        refetchOnWindowFocus: true,
        retry,
        refetchInterval: ({ state }: Query<TroposRequest[]>) =>
            state.data?.some((item) => !isFinalStatus(item.status)) ? POLL_INTERVAL_MS : false,
    });

    const all = query.data ?? [];
    const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
    const start = (Math.min(page, totalPages) - 1) * pageSize;

    return {
        items: all.slice(start, start + pageSize),
        totalItems: all.length,
        totalPages,
        isLoading: query.isPending,
        hasData: query.data !== undefined,
        hasError: query.isError,
        refresh: query.refetch,
    };
}

export function useSubmitTroposRequest() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (input: TroposSubmitInput) => {
            const res = await http.post(API_ENDPOINTS.TROPOS_REQUESTS, input);
            return (await parse<{ session_id: string }>(res)).session_id;
        },
        onSuccess: (sessionId, input) => {
            // Never send the prompt: it is the user's own text.
            trackDatadogAction(RUM_ACTION_EVENTS.TROPOS_REQUEST_SUBMITTED, { sessionId, mode: input.mode });
            void queryClient.invalidateQueries({ queryKey: TROPOS_KEY, exact: true });
        },
    });
}

export function useCancelTroposRequest(sessionId: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => parse<unknown>(await http.post(API_ENDPOINTS.TROPOS_REQUEST_CANCEL(sessionId))),
        onSuccess: () => trackDatadogAction(RUM_ACTION_EVENTS.TROPOS_REQUEST_CANCELLED, { sessionId }),
        // Also after a failure: the request may have finished in the meantime.
        onSettled: () => queryClient.invalidateQueries({ queryKey: TROPOS_KEY }),
    });
}

/** Gets a fresh link on every call, because the pre-signed URL expires, then starts the download. */
export function useDownloadTroposArtifact(sessionId: string) {
    return useMutation({
        mutationFn: async () => {
            const res = await http.get(API_ENDPOINTS.TROPOS_REQUEST_ARTIFACT(sessionId));
            const { artifact_url: url } = await parse<{ artifact_url: string }>(res);
            if (!url?.startsWith('https://')) throw new Error('No download link returned');
            const link = document.createElement('a');
            link.href = url;
            link.rel = 'noopener noreferrer';
            document.body.appendChild(link);
            link.click();
            link.remove();
        },
        onSuccess: () => trackDatadogAction(RUM_ACTION_EVENTS.TROPOS_ARTIFACT_DOWNLOADED, { sessionId }),
    });
}
