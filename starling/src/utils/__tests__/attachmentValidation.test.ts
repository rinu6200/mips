import { findAttachmentActivity, isAttachmentEnclosedOrCreation } from '../attachmentValidation';
import { TicketData, TicketAttachment } from '@/components/tickets/types';
import { JiraLocalActivityLogType } from '@/types/ticket';

describe('attachmentValidation utils', () => {
  describe('findAttachmentActivity', () => {
    it('returns null if activities array is empty or null', () => {
      expect(findAttachmentActivity('file.txt', [])).toBeNull();
      expect(findAttachmentActivity('file.txt', null as any)).toBeNull();
    });

    it('finds FILE_UPLOAD activity matching filename or summary', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'FILE_UPLOAD',
          username: 'john.doe',
          email: 'john@example.com',
          timestamp: '2025-01-01T10:00:00Z',
          metadata: {
            field: 'file',
            filename: 'test-log.txt',
            summary: 'Uploaded test-log.txt file',
          },
        } as any,
      ];

      const res = findAttachmentActivity('test-log.txt', activities);
      expect(res).toEqual({
        uploadedBy: 'john.doe',
        uploadedByEmail: 'john@example.com',
        timestamp: '2025-01-01T10:00:00Z',
      });
    });

    it('finds activity via changes array', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'UPDATE_TICKET',
          username: 'alice',
          email: 'alice@example.com',
          timestamp: '2025-01-02T10:00:00Z',
          metadata: {
            changes: [
              { field: 'attachment', from: '', to: 'attachment-doc.pdf' },
            ],
          },
        } as any,
      ];

      const res = findAttachmentActivity('attachment-doc.pdf', activities);
      expect(res).toEqual({
        uploadedBy: 'alice',
        uploadedByEmail: 'alice@example.com',
        timestamp: '2025-01-02T10:00:00Z',
      });
    });

    it('finds activity via metadata summary array/string', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'COMMENT_TICKET',
          username: 'bob',
          email: 'bob@example.com',
          timestamp: '2025-01-03T10:00:00Z',
          metadata: [
            {
              summary: ['Attached report.csv to comment'],
            },
          ],
        } as any,
      ];

      const res = findAttachmentActivity('report.csv', activities);
      expect(res).toEqual({
        uploadedBy: 'bob',
        uploadedByEmail: 'bob@example.com',
        timestamp: '2025-01-03T10:00:00Z',
      });
    });

    it('returns null when no activity matches', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'SOME_ACTION',
          metadata: null,
        } as any,
      ];
      expect(findAttachmentActivity('other.png', activities)).toBeNull();
    });
  });

  describe('isAttachmentEnclosedOrCreation', () => {
    const baseTicket: TicketData = {
      id: '100',
      key: '100',
      title: 'Ticket 100',
      description: 'Some normal description',
      status: 'Open',
      priority: 'Low',
      assignee: { name: 'Agent', initials: 'A' },
      requester: 'User',
      timeline: { createdAt: 'now' },
      insights: {},
      messages: [],
    };

    const att: TicketAttachment = {
      id: 'att-555',
      name: 'screenshot.png',
      url: 'https://example.com/att-555',
    };

    it('returns false if uploaded via Attachments tab (source === attachments_tab or missing)', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'FILE_UPLOAD',
          metadata: {
            field: 'file',
            filename: 'screenshot.png',
            source: 'attachments_tab',
          },
        } as any,
      ];

      expect(isAttachmentEnclosedOrCreation(att, baseTicket, activities)).toBe(false);
    });

    it('returns true if uploaded during ticket creation (CREATED_TICKET with change or summary)', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'CREATE_TICKET',
          metadata: {
            changes: [{ field: 'attachment', from: null, to: 'screenshot.png' }],
          },
        } as any,
      ];

      expect(isAttachmentEnclosedOrCreation(att, baseTicket, activities)).toBe(true);
    });

    it('returns true if summary matches on creation action', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'EVAL_REQUEST_CREATED',
          metadata: {
            summary: 'Added screenshot.png during eval creation',
          },
        } as any,
      ];

      expect(isAttachmentEnclosedOrCreation(att, baseTicket, activities)).toBe(true);
    });

    it('returns true if embedded in ticket description', () => {
      const ticketWithDesc: TicketData = {
        ...baseTicket,
        description: 'Here is an inline image: <img src="/attachments/att-555" />',
      };

      expect(isAttachmentEnclosedOrCreation(att, ticketWithDesc, [])).toBe(true);

      const ticketWithAlt: TicketData = {
        ...baseTicket,
        description: '<img alt="screenshot.png" />',
      };
      expect(isAttachmentEnclosedOrCreation(att, ticketWithAlt, [])).toBe(true);

      const ticketWithS3: TicketData = {
        ...baseTicket,
        description: '[[s3_attachment|screenshot.png|https://s3]]',
      };
      expect(isAttachmentEnclosedOrCreation(att, ticketWithS3, [])).toBe(true);
    });

    it('returns false if not uploaded on creation and not in description', () => {
      expect(isAttachmentEnclosedOrCreation(att, baseTicket, [])).toBe(false);
    });

    it('returns false for non-matching FILE_UPLOAD and creation activity metadata', () => {
      const activities: JiraLocalActivityLogType[] = [
        {
          action: 'FILE_UPLOAD',
          metadata: { field: 'other', filename: 'different.png', summary: 'unrelated' },
        } as any,
        {
          action: 'CREATED_TICKET',
          metadata: { summary: 'Created without this file' },
        } as any,
      ];
      expect(isAttachmentEnclosedOrCreation(att, baseTicket, activities)).toBe(false);
    });
  });
});

