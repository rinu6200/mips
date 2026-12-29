import {
  adfToText,
  formatPriorityLabel,
  isBlockNode,
  getInlineMark,
  getAlignmentMark,
  mapJiraActivitiesToActivityItems,
  getDaysInCurrentStatus,
  mapJiraTicketToTicketData,
  htmlToAdf,
  groupSiblingsIntoBlocks,
} from '../jiraAdapter';

describe('jiraAdapter utils', () => {
  describe('adfToText', () => {
    it('handles empty or string inputs', () => {
      expect(adfToText(null)).toBe('');
      expect(adfToText('')).toBe('');
      expect(adfToText('Hello plain text')).toBe('Hello plain text');
    });

    it('handles text nodes', () => {
      expect(adfToText({ type: 'text', text: 'Hello text node' })).toBe('Hello text node');
    });

    it('handles inlineCard nodes extracting ticket key', () => {
      expect(adfToText({ type: 'inlineCard', attrs: { url: 'https://jira.com/browse/STAR-123' } })).toBe('STAR-123');
      expect(adfToText({ type: 'inlineCard', attrs: { url: 'https://example.com/no-browse' } })).toBe('https://example.com/no-browse');
    });

    it('recursively processes content arrays', () => {
      const adf = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Paragraph 1' }] },
          { type: 'paragraph', content: [{ type: 'text', text: ' Paragraph 2' }] },
        ],
      };
      expect(adfToText(adf)).toBe('Paragraph 1 Paragraph 2');
    });
  });

  describe('formatPriorityLabel', () => {
    it('returns Medium for empty inputs', () => {
      expect(formatPriorityLabel(null)).toBe('Medium');
      expect(formatPriorityLabel('')).toBe('Medium');
      expect(formatPriorityLabel({})).toBe('Medium');
    });

    it('maps numeric IDs to priority names', () => {
      expect(formatPriorityLabel('1')).toBe('Critical');
      expect(formatPriorityLabel('2')).toBe('High');
      expect(formatPriorityLabel('3')).toBe('Medium');
      expect(formatPriorityLabel('4')).toBe('Low');
      expect(formatPriorityLabel('6')).toBe('Critical');
      expect(formatPriorityLabel('8')).toBe('Medium');
      expect(formatPriorityLabel('99')).toBe('99');
    });

    it('normalizes string labels', () => {
      expect(formatPriorityLabel('urgent')).toBe('Critical');
      expect(formatPriorityLabel('Highest')).toBe('Critical');
      expect(formatPriorityLabel('High')).toBe('High');
      expect(formatPriorityLabel('Normal')).toBe('Medium');
      expect(formatPriorityLabel('Low')).toBe('Low');
      expect(formatPriorityLabel('CustomLabel')).toBe('Customlabel');
    });
  });

  describe('isBlockNode', () => {
    it('returns false for non-element nodes', () => {
      const textNode = document.createTextNode('sample');
      expect(isBlockNode(textNode)).toBe(false);
    });

    it('returns true for standard block tags', () => {
      const p = document.createElement('p');
      const div = document.createElement('div');
      const h1 = document.createElement('h1');
      const img = document.createElement('img');
      expect(isBlockNode(p)).toBe(true);
      expect(isBlockNode(div)).toBe(true);
      expect(isBlockNode(h1)).toBe(true);
      expect(isBlockNode(img)).toBe(true);
    });

    it('returns false for span unless it contains a block element', () => {
      const span = document.createElement('span');
      expect(isBlockNode(span)).toBe(false);

      const spanWithImg = document.createElement('span');
      spanWithImg.appendChild(document.createElement('img'));
      expect(isBlockNode(spanWithImg)).toBe(true);
    });
  });

  describe('getInlineMark', () => {
    it('returns null for non-element nodes or plain spans', () => {
      const text = document.createTextNode('hi');
      expect(getInlineMark(text)).toBeNull();
      const span = document.createElement('span');
      expect(getInlineMark(span)).toBeNull();
    });

    it('returns correct mark type for styling elements', () => {
      expect(getInlineMark(document.createElement('b'))).toEqual({ type: 'strong' });
      expect(getInlineMark(document.createElement('strong'))).toEqual({ type: 'strong' });
      expect(getInlineMark(document.createElement('i'))).toEqual({ type: 'em' });
      expect(getInlineMark(document.createElement('em'))).toEqual({ type: 'em' });
      expect(getInlineMark(document.createElement('u'))).toEqual({ type: 'underline' });
      expect(getInlineMark(document.createElement('s'))).toEqual({ type: 'strike' });
      expect(getInlineMark(document.createElement('code'))).toEqual({ type: 'code' });

      const link = document.createElement('a');
      link.setAttribute('href', 'https://example.com');
      expect(getInlineMark(link)).toEqual({
        type: 'link',
        attrs: { href: 'https://example.com' },
      });
    });
  });

  describe('getAlignmentMark', () => {
    it('returns alignment mark when text-align is defined', () => {
      const div = document.createElement('div');
      div.style.textAlign = 'center';
      expect(getAlignmentMark(div)).toEqual({
        type: 'alignment',
        attrs: { align: 'center' },
      });
    });

    it('returns null when text-align is not present', () => {
      const div = document.createElement('div');
      expect(getAlignmentMark(div)).toBeNull();
    });
  });

  describe('mapJiraActivitiesToActivityItems', () => {
    it('returns empty array when no activities are provided', () => {
      expect(mapJiraActivitiesToActivityItems(null)).toEqual([]);
      expect(mapJiraActivitiesToActivityItems({})).toEqual([]);
    });

    it('maps status, assignee, and attachment changes', () => {
      const raw = [
        {
          id: 'act-1',
          author: { displayName: 'John Doe' },
          created: '2025-01-01T12:00:00.000Z',
          items: [
            { field: 'status', fromString: 'Open', toString: 'In Progress' },
            { field: 'assignee', fromString: 'none', toString: 'Bob' },
            { field: 'attachment', fromString: '', toString: 'log.txt (10 KB)' },
            { field: 'summary', fromString: 'Old', toString: 'New' },
          ],
        },
      ];

      const res = mapJiraActivitiesToActivityItems(raw);
      expect(res.length).toBe(1);
      expect(res[0].user.name).toBe('John Doe');
      expect(res[0].description).toContain('changed status from Open to In Progress');
      expect(res[0].description).toContain('assigned ticket to Bob');
      expect(res[0].description).toContain('added attachment: log.txt');
      expect(res[0].description).toContain('updated summary from Old to New');
    });
  });

  describe('getDaysInCurrentStatus', () => {
    it('calculates days from status change in changelog', () => {
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
      const changelog = {
        histories: [
          {
            created: twoDaysAgo,
            items: [{ field: 'status' }],
          },
        ],
      };

      const days = getDaysInCurrentStatus(changelog);
      expect(days).toBe(2);
    });

    it('falls back to createdAt if status never changed', () => {
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
      const days = getDaysInCurrentStatus({ histories: [] }, threeDaysAgo);
      expect(days).toBe(3);
    });

    it('returns null if dates are missing or invalid', () => {
      expect(getDaysInCurrentStatus(null)).toBeNull();
      expect(getDaysInCurrentStatus({}, 'invalid-date')).toBeNull();
    });
  });

  describe('mapJiraTicketToTicketData', () => {
    it('maps complete raw Jira issue object into TicketData format', () => {
      const rawTicket = {
        id: '1001',
        key: 'TICK-1001',
        summary: 'Peripheral bus error',
        status: { name: 'In Progress' },
        priority: 'Urgent',
        created: '2025-01-01T10:00:00.000Z',
        updated: '2025-01-02T10:00:00.000Z',
        assignee: { displayName: 'Matt Johnson' },
        reporter: { displayName: 'John Davis', emailAddress: 'john@acme.com' },
        organizations: [{ name: 'Acme Electronics' }],
        labels: ['Bug', 'Hardware'],
        attachments: [
          { id: '101', filename: 'error.log (5 MB)', created: '2025-01-01T10:00:00.000Z' },
        ],
        properties: {
          s3_attachments: [
            { id: 's3-1', name: 'large_dump.bin', url: 'https://s3.amazonaws.com/bucket/large_dump.bin' },
          ],
        },
        comments: [
          {
            id: 'c1',
            author: { displayName: 'John Davis' },
            created: '2025-01-01T10:30:00.000Z',
            body: 'First comment text',
          },
        ],
      };

      const ticketData = mapJiraTicketToTicketData(rawTicket);
      expect(ticketData.id).toBe('TICK-1001');
      expect(ticketData.title).toBe('Peripheral bus error');
      expect(ticketData.organization).toBe('Acme Electronics');
      expect(ticketData.priority).toBe('Critical');
      expect(ticketData.status).toBe('In Progress');
      expect(ticketData.assignee.name).toBe('Matt Johnson');
      expect(ticketData.requester).toBe('John Davis');
      expect(ticketData.attachments?.length).toBe(2);
      expect(ticketData.attachments?.[0].name).toBe('error.log');
      expect(ticketData.messages.length).toBe(1);
      expect(ticketData.messages[0].content).toBe('First comment text');
    });
  });

  describe('htmlToAdf', () => {
    it('converts basic paragraphs and formatting to ADF blocks', () => {
      const p = document.createElement('p');
      p.innerHTML = 'Hello <strong>bold</strong> <em>italic</em>';
      const blocks = htmlToAdf(p);
      expect(blocks.length).toBe(1);
      expect(blocks[0].type).toBe('paragraph');
      expect(blocks[0].content.length).toBeGreaterThan(0);
    });

    it('converts unordered and ordered lists to ADF blocks', () => {
      const ul = document.createElement('ul');
      ul.innerHTML = '<li>Item 1</li><li>Item 2</li>';
      const blocks = htmlToAdf(ul);
      expect(blocks.length).toBe(1);
      expect(blocks[0].type).toBe('bulletList');
      expect(blocks[0].content.length).toBe(2);
    });

    it('converts headings and blockquotes to ADF blocks', () => {
      const h2 = document.createElement('h2');
      h2.textContent = 'Subheading';
      const blocks = htmlToAdf(h2);
      expect(blocks[0].type).toBe('heading');
      expect(blocks[0].attrs.level).toBe(2);
    });
  });

  describe('groupSiblingsIntoBlocks', () => {
    it('groups inline sibling nodes into paragraphs', () => {
      const parent = document.createElement('div');
      parent.appendChild(document.createTextNode('Inline text'));
      const p = document.createElement('p');
      p.textContent = 'Block paragraph';
      parent.appendChild(p);

      const groups = groupSiblingsIntoBlocks(parent.childNodes);
      expect(groups.length).toBe(2);
      expect(groups[0].type).toBe('paragraph');
      expect(groups[1].type).toBe('paragraph');
    });
  });
});
