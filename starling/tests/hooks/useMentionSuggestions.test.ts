import { renderHook, act } from '@testing-library/react';
import { useMentionSuggestions, useMentionNotifications } from '@/hooks/useMentionSuggestions';
import { http } from '@/lib/http';

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
  },
}));

describe('useMentionSuggestions', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('fetches users on mount, handles query filtering, and handles network failure', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => [
        { accountId: 'u-1', displayName: 'Alice Wonder', emailAddress: 'alice@example.com', avatarUrl: 'http://avatar.png' },
        { id: 'u-2', fullName: 'Bob Builder', mail: 'bob@example.com' },
        { userId: 'u-3', name: 'charlie@domain.com' },
        { label: 'Dave', username: 'davey' },
        { active: false, name: 'Inactive User' },
        { noNameProp: true },
      ],
    });

    const { result } = renderHook(() => useMentionSuggestions());

    await act(async () => {
      // wait for mount fetch to finish
    });

    expect(result.current.users.length).toBe(4);

    // Filter by query
    await act(async () => {
      await result.current.fetchUsers('ali');
    });
    expect(result.current.users.length).toBe(1);
    expect(result.current.users[0].name).toBe('Alice Wonder');

    // Filter by empty query resets
    await act(async () => {
      await result.current.fetchUsers('');
    });
    expect(result.current.users.length).toBe(4);
  });

  it('handles response not ok and exception in fetchUsers', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 500,
    });

    const { result } = renderHook(() => useMentionSuggestions());
    await act(async () => {});
    expect(result.current.users).toEqual([]);

    // Now test exception catch block
    (http.get as jest.Mock).mockRejectedValueOnce(new Error('Network error'));
    const { result: errResult } = renderHook(() => useMentionSuggestions());
    await act(async () => {});
    expect(errResult.current.users).toEqual([]);
  });

  it('handles empty mapped array fallback', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ data: [] }),
    });

    const { result } = renderHook(() => useMentionSuggestions());
    await act(async () => {});
    expect(result.current.users).toEqual([]);
  });
});

describe('useMentionNotifications', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns early when mentionedUserIds is empty', async () => {
    global.fetch = jest.fn();
    const { result } = renderHook(() => useMentionNotifications());

    await act(async () => {
      await result.current.sendMentionNotifications([], {
        mentionedBy: 'User 1',
        preview: 'hello',
      });
    });

    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.current.notifying).toBe(false);
  });

  it('sends mention notifications successfully', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    const { result } = renderHook(() => useMentionNotifications());

    await act(async () => {
      await result.current.sendMentionNotifications(['u-1', 'u-2'], {
        ticketId: 'T-100',
        commentId: 'C-200',
        mentionedBy: 'User 1',
        preview: 'hello @Alice',
      });
    });

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/notifications/mentions',
      expect.objectContaining({
        method: 'POST',
      })
    );
    expect(result.current.notifying).toBe(false);
  });

  it('throws when response is not ok', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });

    const { result } = renderHook(() => useMentionNotifications());

    await expect(
      act(async () => {
        await result.current.sendMentionNotifications(['u-1'], {
          mentionedBy: 'User 1',
          preview: 'hello',
        });
      })
    ).rejects.toThrow('Failed to send notifications: 500');

    expect(result.current.notifying).toBe(false);
  });
});

