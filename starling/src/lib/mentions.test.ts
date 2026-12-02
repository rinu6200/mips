import { parseMentionsFromHTML, getUniqueUserIds } from '@/lib/mentions';

describe('Mention Utilities', () => {
    describe('parseMentionsFromHTML', () => {
        it('should extract mentions from HTML content', () => {
            const html = `
                <p>
                    Hey <span data-mention="john" data-user-id="user-123">@john</span>
                    and <span data-mention="sarah" data-user-id="user-456">@sarah</span>,
                    please review this.
                </p>
            `;

            const mentions = parseMentionsFromHTML(html);

            expect(mentions).toHaveLength(2);
            expect(mentions[0]).toEqual({ username: 'john', userId: 'user-123' });
            expect(mentions[1]).toEqual({ username: 'sarah', userId: 'user-456' });
        });

        it('should handle HTML with no mentions', () => {
            const html = '<p>This is a normal comment without any mentions.</p>';
            const mentions = parseMentionsFromHTML(html);

            expect(mentions).toHaveLength(0);
        });

        it('should handle malformed HTML gracefully', () => {
            const html = '<p>Incomplete mention <span data-mention="john">';
            const mentions = parseMentionsFromHTML(html);

            expect(Array.isArray(mentions)).toBe(true);
        });

        it('should extract multiple mentions of the same user', () => {
            const html = `
                <p>
                    <span data-mention="john" data-user-id="user-123">@john</span>
                    please and
                    <span data-mention="john" data-user-id="user-123">@john</span>
                    confirm.
                </p>
            `;

            const mentions = parseMentionsFromHTML(html);

            expect(mentions).toHaveLength(2);
        });
    });

    describe('getUniqueUserIds', () => {
        it('should return unique user IDs', () => {
            const html = `
                <p>
                    <span data-mention="john" data-user-id="user-123">@john</span>
                    and <span data-mention="john" data-user-id="user-123">@john</span>
                    and <span data-mention="sarah" data-user-id="user-456">@sarah</span>
                </p>
            `;

            const userIds = getUniqueUserIds(html);

            expect(userIds).toHaveLength(2);
            expect(userIds).toContain('user-123');
            expect(userIds).toContain('user-456');
        });

        it('should return empty array when no mentions exist', () => {
            const html = '<p>No mentions here</p>';
            const userIds = getUniqueUserIds(html);

            expect(userIds).toEqual([]);
        });
    });
});
