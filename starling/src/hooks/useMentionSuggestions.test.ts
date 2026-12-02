import { renderHook, act, waitFor } from '@testing-library/react';
import {
    useMentionSuggestions,
    useMentionNotifications,
} from '@/hooks/useMentionSuggestions';

// Mock the API config
jest.mock('@/config/api', () => ({
    __esModule: true,
    default: '',
}));

describe('useMentionSuggestions Hook', () => {
    beforeEach(() => {
        // Reset fetch mock before each test
        global.fetch = jest.fn();
    });

    it('should initialize with empty users', () => {
        const { result } = renderHook(() => useMentionSuggestions());

        expect(result.current.users).toEqual([]);
        expect(result.current.loading).toBe(true);
    });

    it('should fetch all users when query is empty', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                displayName: 'John Smith',
                email: 'john@mips.com',
            },
            {
                id: 'user-2',
                displayName: 'Sarah Johnson',
                email: 'sarah@mips.com',
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch on mount
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(2);
        expect(result.current.users[0]).toEqual({
            id: 'user-1',
            name: 'John Smith',
            username: 'john',
            email: 'john@mips.com',
            avatar: undefined,
        });
    });

    it('should filter users by name', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                displayName: 'John Smith',
                email: 'john@mips.com',
            },
            {
                id: 'user-2',
                displayName: 'Sarah Johnson',
                email: 'sarah@mips.com',
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        act(() => {
            result.current.fetchUsers('John');
        });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(1);
        expect(result.current.users[0].name).toBe('John Smith');
    });

    it('should filter users by username', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                displayName: 'John Smith',
                email: 'john@mips.com',
            },
            {
                id: 'user-2',
                displayName: 'Sarah Johnson',
                email: 'sarah@mips.com',
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        act(() => {
            result.current.fetchUsers('joh');
        });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(1);
        expect(result.current.users[0].username).toBe('john');
    });

    it('should filter users by email', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                displayName: 'John Smith',
                email: 'john@mips.com',
            },
            {
                id: 'user-2',
                displayName: 'Sarah Johnson',
                email: 'sarah@mips.com',
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        act(() => {
            result.current.fetchUsers('mips');
        });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(2);
        expect(result.current.users.every(user => user.email.includes('mips'))).toBe(true);
    });

    it('should return empty array when no matches found', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                displayName: 'John Smith',
                email: 'john@mips.com',
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        act(() => {
            result.current.fetchUsers('nonexistentuser');
        });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toEqual([]);
    });

    it('should handle fetch errors gracefully', async () => {
        (global.fetch as jest.Mock).mockRejectedValueOnce(
            new Error('Network error')
        );

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch to fail
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        // On network error we safely fall back to an empty list.
        expect(result.current.users).toHaveLength(0);
        expect(result.current.users).toEqual([]);
    });

    it('should handle API error responses', async () => {
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: false,
            status: 500,
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch to fail
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(0);
        expect(result.current.users).toEqual([]);
    });

    it('should handle malformed API response', async () => {
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: null }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        // null users maps to an empty list.
        expect(result.current.users).toHaveLength(0);
        expect(result.current.users).toEqual([]);
    });

    it('should map user data correctly with fallback fields', async () => {
        const mockUsers = [
            {
                id: 'user-1',
                name: 'John Smith', // Using 'name' instead of 'displayName'
                mail: 'john@mips.com', // Using 'mail' instead of 'email'
                username: 'johnsmith', // Explicit username
            },
            {
                id: 'user-2',
                fullName: 'Sarah Johnson', // Using 'fullName'
                email: 'sarah@mips.com',
                // No username, should fallback to name
            },
        ];

        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ users: mockUsers }),
        });

        const { result } = renderHook(() => useMentionSuggestions());

        // Wait for initial fetch
        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.users).toHaveLength(2);
        expect(result.current.users[0]).toEqual({
            id: 'user-1',
            name: 'John Smith',
            username: 'johnsmith',
            email: 'john@mips.com',
            avatar: undefined,
        });
        expect(result.current.users[1]).toEqual({
            id: 'user-2',
            name: 'Sarah Johnson',
            username: 'sarah',
            email: 'sarah@mips.com',
            avatar: undefined,
        });
    });
});

describe('useMentionNotifications Hook', () => {
    it('should initialize with notifying as false', () => {
        const { result } = renderHook(() => useMentionNotifications());

        expect(result.current.notifying).toBe(false);
    });

    it('should send mention notifications', async () => {
        const { result } = renderHook(() => useMentionNotifications());

        const context = {
            ticketId: 'ticket-123',
            mentionedBy: 'user-1',
            preview: 'Please review this',
        };

        act(() => {
            result.current.sendMentionNotifications(['user-2', 'user-3'], context);
        });

        expect(result.current.notifying).toBe(true);

        await waitFor(() => {
            expect(result.current.notifying).toBe(false);
        });
    });

    it('should handle notification errors', async () => {
        const { result } = renderHook(() => useMentionNotifications());

        const context = {
            ticketId: 'ticket-123',
            mentionedBy: 'user-1',
            preview: 'Please review this',
        };

        // Mock fetch error
        const originalFetch = global.fetch;
        global.fetch = jest.fn().mockRejectedValueOnce(
            new Error('Failed to send notifications')
        );

        const promise = act(async () => {
            try {
                await result.current.sendMentionNotifications(
                    ['user-2'],
                    context
                );
            } catch (error) {
                expect(error).toBeDefined();
            }
        });

        await promise;

        expect(result.current.notifying).toBe(false);

        global.fetch = originalFetch;
    });
});
