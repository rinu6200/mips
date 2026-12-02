import {
    isImageAttachment,
    classifyAttachment,
    isInlineAttachment
} from '@/utils/attachmentValidation';
import { TicketAttachment, TicketData } from '@/components/tickets/types';

describe('Attachment Classification and Inline Filtering', () => {
    describe('isImageAttachment', () => {
        it('identifies image attachments by extension or mimeType', () => {
            expect(isImageAttachment({ name: 'screenshot.png' })).toBe(true);
            expect(isImageAttachment({ name: 'photo.JPG' })).toBe(true);
            expect(isImageAttachment({ name: 'diagram.webp' })).toBe(true);
            expect(isImageAttachment({ name: 'vector.svg' })).toBe(true);
            expect(isImageAttachment({ name: 'camera.heic' })).toBe(true);
            expect(isImageAttachment({ name: 'file.bin', mimeType: 'image/png' })).toBe(true);
        });

        it('identifies non-image attachments as false', () => {
            expect(isImageAttachment({ name: 'document.pdf' })).toBe(false);
            expect(isImageAttachment({ name: 'archive.zip' })).toBe(false);
            expect(isImageAttachment({ name: 'spreadsheet.xlsx' })).toBe(false);
            expect(isImageAttachment({ name: 'debug.log' })).toBe(false);
            expect(isImageAttachment({ name: 'data.json' })).toBe(false);
            expect(isImageAttachment({ name: 'notes.txt', mimeType: 'text/plain' })).toBe(false);
        });
    });

    describe('classifyAttachment', () => {
        const sampleTicket: Partial<TicketData> = {
            id: 'MIPS-100',
            description: '<p>Here is an embedded diagram: <img src="/api/jira/attachments/101" data-attachment-id="101" alt="diagram.png" /></p>',
            messages: [
                {
                    id: 'comment-1',
                    author: { name: 'Alice', initials: 'A', backgroundColor: '#333' },
                    timestamp: '2026-11-10',
                    content: '<p>Please see this inline screenshot: <img src="/api/jira/attachments/102" data-attachment-id="102" alt="pasted.png" /></p>',
                    attachments: [
                        { id: '103', name: 'deliberate-comment-file.png', url: '/api/jira/attachments/103', createdAt: '2026-11-10' }
                    ]
                },
                {
                    id: 'comment-2',
                    author: { name: 'Support Agent', initials: 'SA', backgroundColor: '#555' },
                    isInternal: true,
                    timestamp: '2026-11-10',
                    content: '<p>Internal note screenshot: <img data-attachment-id="104" alt="internal-diag.png" /></p>',
                    attachments: []
                }
            ]
        };

        it('classifies non-image files as deliberate files (not inline)', () => {
            const pdfAttachment: TicketAttachment = {
                id: '201',
                name: 'specification.pdf',
                url: '/api/jira/attachments/201',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(pdfAttachment, sampleTicket);
            expect(result.isInline).toBe(false);
        });

        it('classifies image uploaded deliberately via Attachments tab as deliberate files', () => {
            const standaloneImage: TicketAttachment = {
                id: '202',
                name: 'manual-upload.png',
                url: '/api/jira/attachments/202',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(standaloneImage, sampleTicket);
            expect(result.isInline).toBe(false);
        });

        it('classifies inline-prefixed images as inline', () => {
            const inlinePrefixImage: TicketAttachment = {
                id: '203',
                name: 'inline-173123456-0.png',
                url: '/api/jira/attachments/203',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(inlinePrefixImage, sampleTicket);
            expect(result.isInline).toBe(true);
        });

        it('does not misclassify standalone user files starting with inline- (e.g. inline-report.png) as inline', () => {
            const standaloneInlineNamedImage: TicketAttachment = {
                id: '204',
                name: 'inline-report.png',
                url: '/api/jira/attachments/204',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(standaloneInlineNamedImage, sampleTicket);
            expect(result.isInline).toBe(false);
        });

        it('identifies inline image embedded in ticket description', () => {
            const descImage: TicketAttachment = {
                id: '101',
                name: 'diagram.png',
                url: '/api/jira/attachments/101',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(descImage, sampleTicket);
            expect(result.isInline).toBe(true);
            expect(result.location).toBe('description');
        });

        it('identifies inline image embedded in public replies/comments', () => {
            const commentImage: TicketAttachment = {
                id: '102',
                name: 'pasted.png',
                url: '/api/jira/attachments/102',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(commentImage, sampleTicket);
            expect(result.isInline).toBe(true);
            expect(result.location).toBe('comment');
        });

        it('identifies inline image embedded in internal comments', () => {
            const internalImage: TicketAttachment = {
                id: '104',
                name: 'internal-diag.png',
                url: '/api/jira/attachments/104',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(internalImage, sampleTicket);
            expect(result.isInline).toBe(true);
            expect(result.location).toBe('comment');
        });

        it('classifies deliberate comment file attachment as deliberate (not inline)', () => {
            const deliberateCommentImage: TicketAttachment = {
                id: '103',
                name: 'deliberate-comment-file.png',
                url: '/api/jira/attachments/103',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(deliberateCommentImage, sampleTicket);
            expect(result.isInline).toBe(false);
        });

        it('identifies image embedded in both description and comments', () => {
            const sharedTicket: Partial<TicketData> = {
                ...sampleTicket,
                description: '<p><img data-attachment-id="301" alt="shared.png" /></p>',
                messages: [
                    {
                        id: 'c1',
                        author: { name: 'Bob', initials: 'B', backgroundColor: '#222' },
                        timestamp: '2026-11-10',
                        content: '<p><img data-attachment-id="301" alt="shared.png" /></p>'
                    }
                ]
            };
            const sharedImage: TicketAttachment = {
                id: '301',
                name: 'shared.png',
                url: '/api/jira/attachments/301',
                createdAt: '2026-11-10'
            };
            const result = classifyAttachment(sharedImage, sharedTicket);
            expect(result.isInline).toBe(true);
            expect(result.location).toBe('both');
        });

        it('does not misclassify an attachment whose ID is a prefix of another inline attachment ID', () => {
            const ticketWithLongerId: Partial<TicketData> = {
                description: '<p><img src="/api/jira/attachments/100123?filename=embedded.png" data-attachment-id="100123" alt="embedded.png" /></p>',
                messages: [
                    {
                        id: 'c-prefix',
                        author: { name: 'Alice', initials: 'A', backgroundColor: '#333' },
                        timestamp: '2026-11-26',
                        content: '<p><img src="/rest/api/3/attachment/content/100124" /></p>'
                    }
                ]
            };
            const shorterIdUpload: TicketAttachment = {
                id: '10012',
                name: 'chart.png',
                url: '/api/jira/attachments/10012',
                createdAt: '2026-11-26'
            };
            const exactDescMatch: TicketAttachment = {
                id: '100123',
                name: 'embedded.png',
                url: '/api/jira/attachments/100123',
                createdAt: '2026-11-26'
            };
            const exactCommentUrlMatch: TicketAttachment = {
                id: '100124',
                name: 'raw-url.png',
                url: '/api/jira/attachments/100124',
                createdAt: '2026-11-26'
            };

            expect(classifyAttachment(shorterIdUpload, ticketWithLongerId).isInline).toBe(false);
            expect(classifyAttachment(exactDescMatch, ticketWithLongerId)).toEqual({ isInline: true, location: 'description' });
            expect(classifyAttachment(exactCommentUrlMatch, ticketWithLongerId)).toEqual({ isInline: true, location: 'comment' });
        });

        it('does not misclassify a deliberate upload that shares a filename with a different inline image', () => {
            const duplicateNameTicket: Partial<TicketData> = {
                description: '<p><img src="/api/jira/attachments/778?filename=image001.png" alt="image001.png" /></p>',
                messages: [
                    {
                        id: 'c-dup',
                        author: { name: 'Outlook User', initials: 'OU', backgroundColor: '#444' },
                        timestamp: '2026-11-26',
                        content: '<p><img src="/api/jira/attachments/777?filename=image001.png" data-attachment-id="777" alt="image001.png" /></p>'
                    }
                ]
            };
            const deliberateUpload: TicketAttachment = {
                id: '555',
                name: 'image001.png',
                url: '/api/jira/attachments/555',
                createdAt: '2026-11-26'
            };
            const inlineCommentImg: TicketAttachment = {
                id: '777',
                name: 'image001.png',
                url: '/api/jira/attachments/777',
                createdAt: '2026-11-26'
            };

            expect(classifyAttachment(deliberateUpload, duplicateNameTicket).isInline).toBe(false);
            expect(classifyAttachment(inlineCommentImg, duplicateNameTicket)).toEqual({ isInline: true, location: 'comment' });
        });

        it('falls back to filename matching only for legacy wiki markup or ID-less img tags (ignoring generic alt="image")', () => {
            const legacyTicket: Partial<TicketData> = {
                description: '<p>See !legacy-wiki.png|thumbnail! and <img src="cid:abc" alt="image" /></p>',
                messages: [
                    {
                        id: 'c-legacy',
                        author: { name: 'User', initials: 'U', backgroundColor: '#111' },
                        timestamp: '2026-11-26',
                        content: '<p><img src="blob:http://localhost/123" alt="legacy-no-id.png" /></p>'
                    }
                ]
            };

            expect(classifyAttachment(
                { id: '901', name: 'legacy-wiki.png', url: '/u1', createdAt: '2026-11-26' },
                legacyTicket
            )).toEqual({ isInline: true, location: 'description' });

            expect(classifyAttachment(
                { id: '902', name: 'legacy-no-id.png', url: '/u2', createdAt: '2026-11-26' },
                legacyTicket
            )).toEqual({ isInline: true, location: 'comment' });

            expect(classifyAttachment(
                { id: '903', name: 'image', mimeType: 'image/png', url: '/u3', createdAt: '2026-11-26' },
                legacyTicket
            ).isInline).toBe(false);
        });
    });

    describe('Attachment filtering views (All vs Files vs Inline Images)', () => {
        const sampleTicket: Partial<TicketData> = {
            description: '<p><img data-attachment-id="att-inline-desc" alt="desc-chart.png" /></p>',
            messages: [
                {
                    id: 'm1',
                    author: { name: 'User', initials: 'U', backgroundColor: '#111' },
                    timestamp: '2026-11-10',
                    content: '<p><img data-attachment-id="att-inline-comment" alt="error.png" /></p>'
                }
            ]
        };

        const attachmentsList: TicketAttachment[] = [
            { id: 'att-1', name: 'architecture-spec.pdf', url: '/url1', createdAt: '2026-11-10' },
            { id: 'att-2', name: 'dump.tar.gz', url: '/url2', createdAt: '2026-11-10' },
            { id: 'att-3', name: 'uploaded-photo.png', url: '/url3', createdAt: '2026-11-10' },
            { id: 'att-inline-desc', name: 'desc-chart.png', url: '/url4', createdAt: '2026-11-10' },
            { id: 'att-inline-comment', name: 'error.png', url: '/url5', createdAt: '2026-11-10' },
            { id: 'att-inline-editor', name: 'inline-1731234-1.png', url: '/url6', createdAt: '2026-11-10' }
        ];

        it('shows all attachments in All view', () => {
            const allView = attachmentsList;
            expect(allView).toHaveLength(6);
        });

        it('shows only deliberate files and documents in Files / Direct Attachments view', () => {
            const filesView = attachmentsList.filter(att => !isInlineAttachment(att, sampleTicket));
            expect(filesView).toHaveLength(3);
            expect(filesView.map(a => a.id)).toEqual(['att-1', 'att-2', 'att-3']);
        });

        it('shows only inline images in Inline Images view', () => {
            const inlineView = attachmentsList.filter(att => isInlineAttachment(att, sampleTicket));
            expect(inlineView).toHaveLength(3);
            expect(inlineView.map(a => a.id)).toEqual(['att-inline-desc', 'att-inline-comment', 'att-inline-editor']);
        });
    });
});
