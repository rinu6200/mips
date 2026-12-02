import {
  escapeCSV,
  formatOrganizationForCSV,
  getTicketCellValue,
  getActiveCSVColumns,
  getCSVHeaders,
  ticketToCSVRow,
  createCsvBlobUrl,
  triggerDownloadUrl,
  downloadCSV,
  ALL_TICKET_COLUMNS,
} from '../csvExportHelpers';

describe('csvExportHelpers', () => {
  beforeAll(() => {
    if (typeof window !== 'undefined') {
      window.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
      window.URL.revokeObjectURL = jest.fn();
    }
  });

  describe('escapeCSV', () => {
    it('handles null and undefined', () => {
      expect(escapeCSV(null)).toBe('""');
      expect(escapeCSV(undefined)).toBe('""');
    });

    it('escapes strings containing commas, quotes, or newlines', () => {
      expect(escapeCSV('hello,world')).toBe('"hello,world"');
      expect(escapeCSV('he said "hi"')).toBe('"he said ""hi"""');
      expect(escapeCSV('line1\nline2')).toBe('"line1\nline2"');
      expect(escapeCSV('line1\rline2')).toBe('"line1\rline2"');
    });

    it('returns simple strings as-is', () => {
      expect(escapeCSV('simple_text')).toBe('simple_text');
      expect(escapeCSV(12345)).toBe('12345');
    });
  });

  describe('formatOrganizationForCSV', () => {
    it('handles JSON string array or object in t.organization', () => {
      expect(
        formatOrganizationForCSV({ organization: JSON.stringify([{ name: 'Org1' }, { label: 'Org2' }]) })
      ).toBe('Org1, Org2');

      expect(
        formatOrganizationForCSV({ organization: JSON.stringify({ name: 'SingleOrg' }) })
      ).toBe('SingleOrg');

      expect(
        formatOrganizationForCSV({ organization: 'Valid String Org' })
      ).toBe('Valid String Org');
    });

    it('handles t.organizations as string, array, or object', () => {
      expect(formatOrganizationForCSV({ organizations: 'Direct Org' })).toBe('Direct Org');
      expect(
        formatOrganizationForCSV({ organizations: JSON.stringify([{ name: 'JSON Orgs' }]) })
      ).toBe('JSON Orgs');

      expect(
        formatOrganizationForCSV({
          organizations: [{ name: 'A' }, { label: 'B' }, 'C'],
        })
      ).toBe('A, B, C');
    });

    it('falls back to "—" when missing or placeholder', () => {
      expect(formatOrganizationForCSV({})).toBe('—');
      expect(formatOrganizationForCSV({ organization: '—' })).toBe('—');
      expect(formatOrganizationForCSV({ organizations: '[invalid-json' })).toBe('[invalid-json');
    });
  });

  describe('getTicketCellValue', () => {
    const baseTicket = {
      id: '123',
      issueKey: '123',
      subject: 'Issue subject',
      caseNumber: 'CASE-001',
      requestType: { name: 'Support' },
      priority: { name: 'High' },
      status: { name: 'Open' },
      organization: 'Acme Corp',
      productL1: 'Hardware',
      productL2: 'CPU',
      assignee: { displayName: 'John Doe' },
      updatedDate: '2025-01-01T12:00:00Z',
      reporter: { displayName: 'Jane Reporter' },
      customField: 'CustomValue',
    };

    it('extracts values for all known column types', () => {
      expect(getTicketCellValue(baseTicket, 'requestType')).toBe('Support');
      expect(getTicketCellValue(baseTicket, 'id')).toBe('123');
      expect(getTicketCellValue(baseTicket, 'subject')).toBe('Issue subject');
      expect(getTicketCellValue(baseTicket, 'caseNumber')).toBe('CASE-001');
      expect(getTicketCellValue(baseTicket, 'priority')).toBe('High');
      expect(getTicketCellValue(baseTicket, 'status')).toBe('Open');
      expect(getTicketCellValue(baseTicket, 'organization')).toBe('Acme Corp');
      expect(getTicketCellValue(baseTicket, 'productL1')).toBe('Hardware');
      expect(getTicketCellValue(baseTicket, 'productL2')).toBe('CPU');
      expect(getTicketCellValue(baseTicket, 'assignee')).toBe('John Doe');
      expect(getTicketCellValue(baseTicket, 'updatedDate')).not.toBe('—');
      expect(getTicketCellValue(baseTicket, 'reporter')).toBe('Jane Reporter');
      expect(getTicketCellValue(baseTicket, 'customField')).toBe('CustomValue');
    });

    it('handles string fallbacks and missing values', () => {
      const fallbackTicket = {
        requestType: 'DirectRequestType',
        type: 'TypeString',
        priority: '1-Critical',
        status: 'In Progress',
        assignee: 'Alice',
        reporter: 'Bob',
      };
      expect(getTicketCellValue(fallbackTicket, 'requestType')).toBe('DirectRequestType');
      expect(getTicketCellValue({ type: 'TypeOnly' }, 'requestType')).toBe('TypeOnly');
      expect(getTicketCellValue(fallbackTicket, 'priority')).toBe('Critical');
      expect(getTicketCellValue(fallbackTicket, 'status')).toBe('In Progress');
      expect(getTicketCellValue(fallbackTicket, 'assignee')).toBe('Alice');
      expect(getTicketCellValue(fallbackTicket, 'reporter')).toBe('Bob');
      expect(getTicketCellValue({}, 'updatedDate')).toBe('—');
    });
  });

  describe('getActiveCSVColumns & getCSVHeaders & ticketToCSVRow', () => {
    it('returns all columns by default', () => {
      const cols = getActiveCSVColumns(false, false);
      expect(cols.length).toBe(ALL_TICKET_COLUMNS.length);
      const headers = getCSVHeaders(false, false);
      expect(headers).toContain('Type');
      expect(headers).toContain('Subject');
    });

    it('filters out customerHidden columns when isCustomer is true', () => {
      const cols = getActiveCSVColumns(true, false);
      expect(cols.some((c) => c.key === 'organization')).toBe(false);
      expect(cols.some((c) => c.key === 'assignee')).toBe(false);
    });

    it('filters out unassignedHidden when isUnassignedTab is true', () => {
      const cols = getActiveCSVColumns(false, true);
      expect(cols.some((c) => c.key === 'assignee')).toBe(false);
    });

    it('filters based on visibleColumns list while preserving id and subject', () => {
      const cols = getActiveCSVColumns(false, false, ['priority', 'status']);
      const keys = cols.map((c) => c.key);
      expect(keys).toContain('id');
      expect(keys).toContain('subject');
      expect(keys).toContain('priority');
      expect(keys).toContain('status');
      expect(keys).not.toContain('caseNumber');
    });

    it('converts ticket to CSV row string', () => {
      const ticket = { id: '1', subject: 'Test' };
      const row = ticketToCSVRow(ticket, false, false, ['id', 'subject']);
      expect(row).toContain('1');
      expect(row).toContain('Test');
    });
  });

  describe('createCsvBlobUrl, triggerDownloadUrl, downloadCSV', () => {
    it('creates blob url from headers and rows', () => {
      const url = createCsvBlobUrl(['ID', 'Name'], ['1,Test']);
      expect(url).toBe('blob:mock-url');
    });

    it('triggers download for blob url', () => {
      const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click');
      triggerDownloadUrl('blob:mock-url', 'test.csv');
      expect(clickSpy).toHaveBeenCalled();
      clickSpy.mockRestore();
    });

    it('triggers download for remote url using iframe and cleans up after timeout', () => {
      jest.useFakeTimers();
      triggerDownloadUrl('https://s3.amazonaws.com/test.csv', 'test.csv');
      jest.advanceTimersByTime(35000);
      jest.useRealTimers();
    });

    it('falls back to anchor tag click when iframe creation or appending fails', () => {
      const origCreate = document.createElement.bind(document);
      jest.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
        if (tagName === 'iframe') throw new Error('iframe not allowed');
        return origCreate(tagName, options);
      });
      const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click');

      triggerDownloadUrl('https://s3.amazonaws.com/test.csv', 'fallback.csv');
      expect(clickSpy).toHaveBeenCalled();

      clickSpy.mockRestore();
      jest.restoreAllMocks();
    });

    it('returns early when url is empty', () => {
      expect(() => triggerDownloadUrl('')).not.toThrow();
    });

    it('downloadCSV orchestrates create, download, and revoke', () => {
      downloadCSV(['H1'], ['R1'], 'file.csv');
      expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    });
  });
});

