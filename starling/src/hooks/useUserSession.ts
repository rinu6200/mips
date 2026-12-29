import { useState, useEffect, useCallback, useMemo } from "react";
import { useMsal } from "@azure/msal-react";
import API_BASE_URL from "@/config/api";
import { BACKEND_USER_SESSION_KEY, LOGIN_SESSION_GUARD_KEY } from "@/config/constants";

export interface SessionUser {
    name: string;
    username: string;
    email: string;
    initials: string;
    profileImage: string | null;
    accountId?: string;
    role?: string;
    groups: string[];
    company?: string;
    title?: string;
    accountType?: string;
    jiraAccountId?: string;
    isImpersonating?: boolean;
    impersonatedUserId?: string | null;
    // New field: email of impersonated user (when impersonating)
    impersonatedUserEmail?: string | null;
    canViewTrainingVideos?: boolean;
    canAccessTropos?: boolean;
}

// Module-level cache variables to persist session data across hook unmounts/re-mounts
let cachedBackendUser: any = null;
let cachedSessionToken: string | null = null;
let isFetchCompleted = false;
let activeFetchPromise: Promise<any> | null = null;
const subscribers = new Set<() => void>();

if (typeof window !== "undefined") {
    try {
        const storedUser = sessionStorage.getItem(BACKEND_USER_SESSION_KEY);
        if (storedUser) {
            cachedBackendUser = JSON.parse(storedUser);
        }
    } catch (e) {
        // ignore storage errors
    }
}

function notifySubscribers() {
    subscribers.forEach((cb) => cb());
}

export function clearSessionCache() {
    cachedBackendUser = null;
    cachedSessionToken = null;
    isFetchCompleted = false;
    activeFetchPromise = null;
    if (typeof window !== "undefined") {
        try {
            sessionStorage.removeItem(BACKEND_USER_SESSION_KEY);
            sessionStorage.removeItem(LOGIN_SESSION_GUARD_KEY)
            Object.keys(sessionStorage)
                .filter(k => k.startsWith("att_log:"))
                .forEach(k => sessionStorage.removeItem(k));
        } catch (e) { }
    }
    notifySubscribers();
}

export async function refreshSession() {
    activeFetchPromise = (async () => {
        try {
            const res = await fetch(`${ API_BASE_URL }/api/auth/session`, { credentials: "include" });
            if (res.ok) {
                const data = await res.json();
                cachedBackendUser = data;
                if (data.sessionToken) {
                    cachedSessionToken = data.sessionToken;
                }
                if (typeof window !== "undefined") {
                    try {
                        sessionStorage.setItem(BACKEND_USER_SESSION_KEY, JSON.stringify(data));
                    } catch (e) { }
                }
            } else {
                clearSessionCache();
            }
        } catch (e) {
            console.error("Failed to refresh backend session:", e);
        } finally {
            isFetchCompleted = true;
            activeFetchPromise = null;
            notifySubscribers();
        }
    })();

    await activeFetchPromise;
}

export function useUserSession() {
    const { accounts } = useMsal();
    const [backendUser, setBackendUser] = useState<{
        displayName?: string;
        email?: string;
        picture?: string;
        accountId?: string;
        account_id?: string;
        groups?: string[];
        companyName?: string;
        company?: string;
        jobTitle?: string;
        title?: string;
        accountType?: string;
        isImpersonating?: boolean;
        impersonatedUserId?: string | null;
        canViewTrainingVideos?: boolean;
        canAccessTropos?: boolean;
    } | null>(cachedBackendUser);
    const [sessionToken, setSessionToken] = useState<string | null>(cachedSessionToken);
    const [loading, setLoading] = useState(!isFetchCompleted);

    // Sync state when other instances of the hook update the global cache
    useEffect(() => {
        const handleUpdate = () => {
            console.log('Session update received: backendUser', cachedBackendUser?.username, 'loading', !isFetchCompleted);
            setBackendUser(cachedBackendUser);
            setSessionToken(cachedSessionToken);
            setLoading(!isFetchCompleted);
        };
        subscribers.add(handleUpdate);
        return () => {
            subscribers.delete(handleUpdate);
        };
    }, []);

    const fetchBackendSession = useCallback(async () => {
        if (isFetchCompleted) {
            setLoading(false);
            return;
        }

        if (activeFetchPromise) {
            try {
                await activeFetchPromise;
            } catch (e) {
                // error is already handled and logged in activeFetchPromise
            }
            return;
        }

        activeFetchPromise = (async () => {
            try {
                const res = await fetch(`${ API_BASE_URL }/api/auth/session`, { credentials: "include" });
                if (res.ok) {
                    const data = await res.json();
                    cachedBackendUser = data;
                    if (data.sessionToken) {
                        cachedSessionToken = data.sessionToken;
                    }
                    if (typeof window !== "undefined") {
                        try {
                            sessionStorage.setItem(BACKEND_USER_SESSION_KEY, JSON.stringify(data));
                        } catch (e) { }
                    }
                } else {
                    clearSessionCache();
                }
            } catch (e) {
                console.error("Failed to fetch backend session:", e);
            } finally {
                isFetchCompleted = true;
                activeFetchPromise = null;
                notifySubscribers();
            }
        })();

        await activeFetchPromise;
    }, []);

    useEffect(() => {
        console.log('Fetching backend session on mount');
        fetchBackendSession();
    }, [fetchBackendSession]);

    const user = useMemo((): SessionUser | null => {
        console.log('Computing session user, backendUser exists?', !!backendUser);
        // Cookie/CIAM session is the portal identity. A leftover PPA MSAL
        // account must not override groups or the dashboard goes restricted.
        if (backendUser) {
            const isImpersonating = Boolean(backendUser.isImpersonating);
            const name = backendUser.displayName || (backendUser.email || "").split("@")[0] || "User";
            const username = backendUser.email || "user@example.com";

            const nameParts = name.trim().split(/\s+/);
            const initials = nameParts.length >= 2
                ? `${ nameParts[0][0] }${ nameParts[nameParts.length - 1][0] }`.toUpperCase()
                : name.substring(0, 2).toUpperCase();

            return {
                name,
                username,
                email: username,
                initials,
                profileImage: backendUser.picture || null,
                accountId: backendUser.accountId || backendUser.account_id || undefined,
                groups: backendUser.groups || [],
                company: backendUser.companyName || backendUser.company || undefined,
                title: backendUser.jobTitle || backendUser.title || undefined,
                accountType: backendUser.accountType || undefined,
                jiraAccountId: backendUser.accountId || undefined,
                isImpersonating,
                impersonatedUserId: backendUser.impersonatedUserId || null,
                impersonatedUserEmail: isImpersonating ? backendUser.email || null : null,
                canViewTrainingVideos: Boolean(backendUser.canViewTrainingVideos),
                canAccessTropos: Boolean(backendUser.canAccessTropos),
            };
        }

        if (accounts.length > 0) {
            const msalUser = accounts[0];
            const name = msalUser.name || msalUser.username.split("@")[0] || "User";
            const username = msalUser.username;

            const nameParts = name.trim().split(/\s+/);
            const initials = nameParts.length >= 2
                ? `${ nameParts[0][0] }${ nameParts[nameParts.length - 1][0] }`.toUpperCase()
                : name.substring(0, 2).toUpperCase();

            return {
                name,
                username,
                email: username,
                initials,
                profileImage: (msalUser as any).idTokenClaims?.picture || null,
                accountId: (msalUser as any).idTokenClaims?.oid || (msalUser as any).idTokenClaims?.sub || undefined,
                groups: (msalUser as any).idTokenClaims?.groups || [],
                company: (msalUser as any).idTokenClaims?.companyName || (msalUser as any).idTokenClaims?.company || undefined,
                title: (msalUser as any).idTokenClaims?.jobTitle || (msalUser as any).idTokenClaims?.title || undefined,
                accountType: undefined,
                jiraAccountId: undefined,
                isImpersonating: false,
                impersonatedUserId: null,
                impersonatedUserEmail: null,
            };
        }

        return null;
    }, [accounts, backendUser]);

    return { user, loading, sessionToken, hasBackendSession: !!backendUser };
}