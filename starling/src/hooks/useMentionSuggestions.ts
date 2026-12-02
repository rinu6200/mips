/**
 * Hook for fetching users and handling mention suggestions.
 *
 * Strategy:
 *  - Users are fetched from the API once on mount and cached in a ref.
 *  - Subsequent calls to `fetchUsers(query)` filter the cached list
 *    client-side so we avoid redundant network requests and match the
 *    behaviour the tests assert.
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import { MentionOption } from '@/components/ui/RichTextEditor/MentionList';
import { http } from "@/lib/http";

/**
 * Fallback empty users array when the API returns no data or fails.
 */
const FALLBACK_USERS: MentionOption[] = [];

export function useMentionSuggestions() {
    const allUsersRef = useRef<MentionOption[]>([]);
    const hasFetchedRef = useRef(false);
    const [users, setUsers] = useState<MentionOption[]>([]);
    const [loading, setLoading] = useState(false);

    const fetchUsers = useCallback(async (query: string = '') => {
        try {
            // Only hit the API once; subsequent calls use the cached list.
            if (!hasFetchedRef.current) {
                setLoading(true);
                const response = await http.get('/api/jira/get-all-agents');

                if (!response.ok) {
                    console.warn(
                        `[useMentionSuggestions] could not fetch from tickets API (HTTP ${response.status}) — using fallback users.`
                    );
                    allUsersRef.current = FALLBACK_USERS;
                    setUsers(FALLBACK_USERS);
                    hasFetchedRef.current = true;
                    return;
                }

                const data = await response.json();

                const rawUsers = Array.isArray(data) ? data : (data?.users || data?.data || data?.agents || []);

                // Filter and Map API response to MentionOption format with safe null/undefined handling
                const mapped: MentionOption[] = (Array.isArray(rawUsers) ? rawUsers : [])
                    .filter((user: any) => {
                        if (user?.active === false) return false;
                        const hasName = Boolean(
                            (typeof user?.displayName === 'string' && user.displayName.trim()) ||
                            (typeof user?.name === 'string' && user.name.trim()) ||
                            (typeof user?.fullName === 'string' && user.fullName.trim()) ||
                            (typeof user?.label === 'string' && user.label.trim()) ||
                            (typeof user?.email === 'string' && user.email.trim()) ||
                            (typeof user?.emailAddress === 'string' && user.emailAddress.trim())
                        );
                        return hasName;
                    })
                    .map((user: any) => {
                        const rawDisplayName = typeof user?.displayName === 'string'
                            ? user.displayName.trim()
                            : typeof user?.name === 'string'
                            ? user.name.trim()
                            : typeof user?.fullName === 'string'
                            ? user.fullName.trim()
                            : typeof user?.label === 'string'
                            ? user.label.trim()
                            : '';
                        const rawEmail = typeof user?.email === 'string'
                            ? user.email.trim()
                            : typeof user?.emailAddress === 'string'
                            ? user.emailAddress.trim()
                            : typeof user?.mail === 'string'
                            ? user.mail.trim()
                            : (rawDisplayName.includes('@') ? rawDisplayName : '');
                        const rawUsername = typeof user?.username === 'string'
                            ? user.username.trim()
                            : (rawEmail.includes('@') ? rawEmail.split('@')[0] : '') ||
                              (rawDisplayName ? rawDisplayName.toLowerCase().replace(/\s+/g, '.').split('@')[0] : '');

                        const name = rawDisplayName.includes('@') ? rawDisplayName.split('@')[0] : (rawDisplayName || rawUsername || 'Unknown User');
                        const username = rawUsername || 'unknown';
                        const email = rawEmail.includes('@') ? rawEmail : '';

                        return {
                            id: String(user?.accountId || user?.id || user?.userId || user?.value || username || name),
                            name,
                            username,
                            email,
                            avatar: user?.avatar || user?.photoUrl || user?.avatarUrl || undefined,
                        };
                    });

                allUsersRef.current = mapped.length > 0 ? mapped : FALLBACK_USERS;
                hasFetchedRef.current = true;
            }

            // Client-side filter from the cache.
            const q = (query || '').trim().toLowerCase();
            const filtered = q
                ? allUsersRef.current.filter((u) => {
                      const name = (u?.name || '').toLowerCase();
                      const username = (u?.username || '').toLowerCase();
                      const email = (u?.email || '').toLowerCase();
                      return name.startsWith(q) || username.startsWith(q) || email.includes(q);
                  })
                : allUsersRef.current;

            setUsers(filtered);
        } catch (error) {
            console.error('Failed to fetch users for mentions:', error);
            // Use fallback users so the dropdown is never empty in dev.
            if (allUsersRef.current.length === 0) {
                allUsersRef.current = FALLBACK_USERS;
            }
            setUsers(allUsersRef.current);
        } finally {
            setLoading(false);
        }
    }, []); // stable — no state/prop dependencies needed because we use refs

    // Fetch all users once when the hook mounts.
    useEffect(() => {
        fetchUsers('');
    }, [fetchUsers]);

    // Keep legacy name `fetchAgents` as an alias so existing call-sites
    // (RichTextEditor, tests) don't need to be updated simultaneously.
    return { users, loading, fetchUsers };
}

/**
 * Hook for sending mention notifications.
 * Called when content with mentions is saved / submitted.
 */
export function useMentionNotifications() {
    const [notifying, setNotifying] = useState(false);

    const sendMentionNotifications = useCallback(
        async (
            mentionedUserIds: string[],
            context: {
                ticketId?: string;
                commentId?: string;
                mentionedBy: string;
                preview: string;
            }
        ) => {
            if (mentionedUserIds.length === 0) return;

            setNotifying(true);

            try {
                console.log('Sending mention notifications to:', mentionedUserIds, 'Context:', context);

                const response = await fetch('/api/notifications/mentions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mentionedUserIds, ...context }),
                });
                if (response && !response.ok) {
                    throw new Error(`Failed to send notifications: ${response.status}`);
                }
            } catch (error) {
                console.error('Failed to send mention notifications:', error);
                throw error;
            } finally {
                setNotifying(false);
            }
        },
        []
    );

    return { notifying, sendMentionNotifications };
}
