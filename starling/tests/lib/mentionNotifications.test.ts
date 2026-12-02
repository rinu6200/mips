import { sendMentionNotifications, sendMentionsFromHTML } from '@/lib/mentionNotifications';
import { getUniqueUserIds } from '@/lib/mentions';

jest.mock('@/lib/mentions', () => ({
  parseMentionsFromHTML: jest.fn(),
  getUniqueUserIds: jest.fn(),
}));

describe('mentionNotifications', () => {
  const origFetch = global.fetch;

  afterEach(() => {
    global.fetch = origFetch;
    jest.clearAllMocks();
  });

  it('returns early when no mentions found in HTML', async () => {
    (getUniqueUserIds as jest.Mock).mockReturnValue([]);
    const res = await sendMentionsFromHTML({
      htmlContent: '<p>Hello world</p>',
      mentionedBy: 'u-1',
      contextType: 'comment',
      contextId: 'c-1',
      contextTitle: 'Title',
      contextUrl: '/tickets/1',
    });
    expect(res).toEqual({
      success: true,
      sentTo: [],
      failed: [],
      message: 'No mentions found',
    });
  });

  it('sends notifications when mentions are present and handles HTTP error', async () => {
    (getUniqueUserIds as jest.Mock).mockReturnValue(['u-2', 'u-3']);
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, sentTo: ['u-2', 'u-3'], failed: [], message: 'Sent' }),
    }) as any;

    const okRes = await sendMentionsFromHTML({
      htmlContent: '<p>Hi @Bob</p>',
      mentionedBy: 'u-1',
      contextType: 'comment',
      contextId: 'c-1',
      contextTitle: 'Title',
      contextUrl: '/tickets/1',
    });
    expect(okRes.success).toBe(true);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      statusText: 'Internal Server Error',
    }) as any;

    await expect(
      sendMentionNotifications({
        mentionedUserIds: ['u-2'],
        mentionedBy: 'u-1',
        contextType: 'ticket',
        contextId: 't-1',
        contextTitle: 'T-1',
        preview: 'Hi',
        htmlContent: '<p>Hi</p>',
        contextUrl: '/tickets/t-1',
      })
    ).rejects.toThrow('Failed to send mentions: Internal Server Error');
  });
});

