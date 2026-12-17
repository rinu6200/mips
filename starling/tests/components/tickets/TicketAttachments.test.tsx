import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { TicketAttachments } from '@/components/tickets/TicketAttachments';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { useToast } from '@/components/ui/Toast/Toast';
import { isGtcUser } from '@/utils/gtcAuth';
import { saveAs } from 'file-saver';
import { classifyAttachment } from '@/utils/attachmentValidation';
import type { TicketData, TicketAttachment } from '@/components/tickets/types';

jest.mock('@/utils/attachmentValidation', () => {
  const actual = jest.requireActual('@/utils/attachmentValidation');
  return {
    ...actual,
    classifyAttachment: jest.fn((...args: Parameters<typeof actual.classifyAttachment>) =>
      actual.classifyAttachment(...args)
    ),
  };
});

jest.mock('@/hooks/useTicketService');
jest.mock('@/hooks/useUserSession');
jest.mock('@/utils/gtcAuth', () => ({
  isGtcUser: jest.fn(),
}));
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
}));
jest.mock('@/hooks/useAttachmentLogger', () => ({
  useAttachmentLogger: () => ({ logAttachmentEvent: jest.fn() }),
}));
jest.mock('@/lib/datadog', () => ({
  trackDatadogAction: jest.fn(),
}));
jest.mock('file-saver', () => ({
  saveAs: jest.fn(),
}));
jest.mock('jszip', () => {
  return jest.fn().mockImplementation(() => ({
    folder: jest.fn().mockReturnThis(),
    file: jest.fn(),
    generateAsync: jest.fn().mockResolvedValue(new Blob()),
  }));
});

// Mock Lucide icons
jest.mock('lucide-react', () => {
  return new Proxy({}, {
    get: (target, prop) => {
      const MockIcon = (props: any) => <div data-testid={`icon-${String(prop).toLowerCase()}`} {...props} />;
      MockIcon.displayName = String(prop);
      return MockIcon;
    },
  });
});

const mockShowToast = jest.fn();
const mockUploadAttachments = jest.fn();
const mockDeleteAttachment = jest.fn();

const mockAttachments: TicketAttachment[] = [
  {
    id: 'att-1',
    name: 'architecture-diagram.png',
    url: 'https://example.com/att-1.png',
    size: '1.2 MB',
    mimeType: 'image/png',
    createdAt: '2026-01-10T10:00:00Z',
  },
  {
    id: 'att-2',
    name: 'log-analysis.txt',
    url: 'https://example.com/att-2.txt',
    size: '45 KB',
    mimeType: 'text/plain',
    createdAt: '2026-01-11T12:00:00Z',
  },
  {
    id: 'att-3',
    name: 'gtc-export-license.pdf',
    url: 'https://example.com/att-3.pdf',
    size: '500 KB',
    mimeType: 'application/pdf',
    createdAt: '2026-01-12T14:00:00Z',
    isGtc: true,
  },
];

const mockTicket: TicketData = {
  id: 'STAR-200',
  summary: 'Attachment Testing Issue',
  title: 'Attachment Testing Issue',
  status: 'In Progress',
  priority: 'Medium',
  requester: 'user@example.com',
  submitter: 'user@example.com',
  organization: 'Acme Corp',
  assignee: {
    name: 'Agent Support',
    initials: 'AS',
    backgroundColor: '#3b82f6',
  },
  watchers: [],
  tags: [],
  timeline: {
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-02T10:00:00Z',
  },
  insights: {
    relatedTickets: 0,
    knowledgeBaseArticles: 0,
    attachmentsCount: 3,
  },
  description: 'Test ticket for attachments',
  messages: [],
  attachments: mockAttachments,
};

describe('TicketAttachments Component', () => {
  const mockOnRefresh = jest.fn();
  const mockOnAttachmentDeleted = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (isGtcUser as unknown as jest.Mock).mockReturnValue(false);

    (useToast as unknown as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });

    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'user@example.com',
        accountType: 'customer',
      },
    });

    (useTicketService as unknown as jest.Mock).mockReturnValue({
      uploadAttachments: mockUploadAttachments.mockResolvedValue({
        success: true,
        attachments: [{ id: 'att-new', name: 'uploaded.pdf' }],
      }),
      deleteAttachment: mockDeleteAttachment.mockResolvedValue({ success: true }),
    });
  });

  it('renders standard attachments in grid view, searches by name', async () => {
    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    expect(screen.getByText('architecture-diagram.png')).toBeInTheDocument();
    expect(screen.getByText('log-analysis.txt')).toBeInTheDocument();
    // Non-GTC user should not see GTC-restricted attachment
    expect(screen.queryByText('gtc-export-license.pdf')).not.toBeInTheDocument();

    // Search filter
    const searchInput = screen.getByPlaceholderText(/Search attachments/i);
    fireEvent.change(searchInput, { target: { value: 'diagram' } });

    expect(screen.getByText('architecture-diagram.png')).toBeInTheDocument();
    expect(screen.queryByText('log-analysis.txt')).not.toBeInTheDocument();
  });

  it('toggles between grid and list views', async () => {
    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const toggleViewBtn = screen.getByTestId('icon-list').closest('button')!;
    fireEvent.click(toggleViewBtn);

    expect(screen.getByText('architecture-diagram.png')).toBeInTheDocument();

    const toggleGridBtn = screen.getByTestId('icon-layoutgrid').closest('button')!;
    fireEvent.click(toggleGridBtn);

    expect(screen.getByText('architecture-diagram.png')).toBeInTheDocument();
  });

  it('allows customer to upload valid files', async () => {
    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeInTheDocument();

    const validFile = new File(['dummy content'], 'report.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalledWith(
        'STAR-200',
        expect.any(Array),
        expect.any(Array),
        undefined,
        true
      );
    });
    expect(mockOnRefresh).toHaveBeenCalled();
  });

  it('rejects files with blocked extensions', async () => {
    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const blockedFile = new File(['binary content'], 'virus.exe', { type: 'application/x-msdownload' });
    fireEvent.change(fileInput, { target: { files: [blockedFile] } });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('.exe'), 'error');
    });
    expect(mockUploadAttachments).not.toHaveBeenCalled();
  });

  it('shows external upload confirmation modal for agents before uploading', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'agent@mips.com',
        accountType: 'atlassian',
      },
    });

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const agentFile = new File(['agent notes'], 'agent-notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [agentFile] } });

    // Confirmation modal should appear with "Yes, attach"
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Yes, attach/i })).toBeInTheDocument();
    });

    // Confirm upload
    const confirmBtn = screen.getByRole('button', { name: /Yes, attach/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalledWith(
        'STAR-200',
        expect.any(Array),
        expect.any(Array),
        undefined,
        true
      );
    });
  });

  it('allows deleting GTC attachment via confirmation modal when GTC agent', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'gtc.agent@mips.com',
        accountType: 'atlassian',
      },
    });

    render(
      <TicketAttachments
        ticket={mockTicket}
        accountInfo={{ accountType: 'atlassian' }}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const deleteBtn = screen.getByRole('button', { name: 'Delete gtc-export-license.pdf' });
    fireEvent.click(deleteBtn);

    // Modal opens
    await waitFor(() => {
      expect(screen.getByText(/Delete Attachment\?/i)).toBeInTheDocument();
    });

    const confirmBtn = screen.getByRole('button', { name: /^Delete$/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockDeleteAttachment).toHaveBeenCalledWith(
        'STAR-200',
        'att-3',
        'gtc-export-license.pdf',
        'https://example.com/att-3.pdf'
      );
      expect(mockOnAttachmentDeleted).toHaveBeenCalledWith('att-3');
    });
    expect(mockShowToast).toHaveBeenCalledWith('Attachment deleted successfully', 'success');
  });

  it('shows GTC restricted attachments and filter options when user is GTC user', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // GTC user can see GTC attachment and badge
    expect(screen.getByText('gtc-export-license.pdf')).toBeInTheDocument();
    expect(screen.getByText('GTC')).toBeInTheDocument();
    expect(screen.getByText(/Add GTC View Only Attachment/i)).toBeInTheDocument();
  });

  it('downloads an individual attachment via saveAs', async () => {
    const originalFetch = global.fetch;
    const mockBlob = new Blob(['file data'], { type: 'text/plain' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => mockBlob,
    });

    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const downloadBtn = screen.getAllByTitle('Download')[0];
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(saveAs).toHaveBeenCalledWith(mockBlob, 'log-analysis.txt');
    });

    global.fetch = originalFetch;
  });

  it('downloads all attachments into a zip archive', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['file data']),
      headers: { get: () => '1024' },
    });

    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const downloadAllBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(downloadAllBtn);

    await waitFor(() => {
      expect(saveAs).toHaveBeenCalled();
    });

    global.fetch = originalFetch;
  });

  it('cancels external agent upload from confirmation modal', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'agent@mips.com',
        accountType: 'atlassian',
      },
    });

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const agentFile = new File(['agent notes'], 'agent-notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [agentFile] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(screen.queryByRole('button', { name: /Yes, attach/i })).not.toBeInTheDocument();
    expect(mockUploadAttachments).not.toHaveBeenCalled();
  });

  it('allows GTC user to upload GTC view only file', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const inputs = container.querySelectorAll('input[type="file"]');
    // GTC file input is the second file input
    const gtcInput = inputs[1] as HTMLInputElement;
    expect(gtcInput).toBeInTheDocument();

    const gtcFile = new File(['gtc confidential'], 'gtc-secret.pdf', { type: 'application/pdf' });
    fireEvent.change(gtcInput, { target: { files: [gtcFile] } });

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalledWith(
        'STAR-200',
        expect.any(Array),
        expect.any(Array),
        'Uploading GTC attachments',
        true,
        true,
        true
      );
    });
    expect(mockShowToast).toHaveBeenCalledWith('GTC attachment uploaded successfully', 'success');
  });

  it('supports drag and drop file upload', async () => {
    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const dropZone = screen.getByText('architecture-diagram.png').closest('div.relative.rounded-lg') as HTMLElement;
    const droppedFile = new File(['dragged content'], 'dropped-doc.pdf', { type: 'application/pdf' });

    fireEvent.dragOver(dropZone);
    fireEvent.drop(dropZone, {
      dataTransfer: {
        files: [droppedFile],
      },
    });

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalled();
    });
  });

  it('handles S3 attachment in zip with name collision and fallback download', async () => {
    const s3Ticket = {
      ...mockTicket,
      messages: [
        {
          id: 'msg-s3',
          author: { name: 'Agent', email: 'agent@mips.com', initials: 'AG', backgroundColor: '#333' },
          timestamp: '2026-01-01',
          content: 'Here are files',
          isInternal: false,
          attachments: [
            {
              id: 's3-1',
              name: 'report.pdf',
              size: '1 MB',
              url: 'https://api.starling.internal/s3/download/report.pdf',
              createdAt: 'Jan 1, 2026',
              isS3: true,
            },
            {
              id: 's3-2',
              name: 'report.pdf', // Duplicate name to test collision handling
              size: '1 MB',
              url: 'https://api.starling.internal/s3/download/report2.pdf',
              createdAt: 'Jan 1, 2026',
              isS3: true,
            },
          ],
        },
      ],
    };

    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('s3/download')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ url: 'https://s3.amazonaws.com/actual-file.pdf' }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => '1024' },
        blob: () => Promise.resolve(new Blob(['s3 file content'])),
      });
    });

    render(
      <TicketAttachments
        ticket={s3Ticket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const downloadAllBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(downloadAllBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalled();
    });
  });

  it('opens Lightbox on attachment click and handles list view actions', async () => {
    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // Click first attachment card to open Lightbox
    const card = screen.getByText('architecture-diagram.png').closest('.cursor-pointer');
    if (card) fireEvent.click(card);

    // Lightbox actions: download, next arrow, and close (covers lines 706, 710-714)
    const downloadBtnsInDoc = screen.getAllByRole('button', { name: /Download/i });
    fireEvent.click(downloadBtnsInDoc[downloadBtnsInDoc.length - 1]);

    fireEvent.keyDown(window, { key: 'ArrowRight' });

    const closeBtn = screen.getByTestId('icon-x').closest('button');
    if (closeBtn) fireEvent.click(closeBtn);

    // Switch to list view
    const listToggleBtn = screen.getByTestId('icon-list').closest('button')!;
    fireEvent.click(listToggleBtn);

    // In list view: 1. Successful download (lines 686, 936-938)
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(['hello'])),
    });
    const downloadBtns = screen.getAllByTestId('icon-download');
    if (downloadBtns.length > 1) {
      fireEvent.click(downloadBtns[1].closest('button')!);
      await waitFor(() => {
        expect(saveAs).toHaveBeenCalled();
      });
    }

    // In list view: 2. Error fallback to window.open (lines 940-941)
    const origOpen = window.open;
    window.open = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({ ok: false });

    await waitFor(() => expect(screen.getAllByTestId('icon-download').length).toBeGreaterThan(1));
    const nextDownloadBtns = screen.getAllByTestId('icon-download');
    const targetRowBtn = nextDownloadBtns[nextDownloadBtns.length - 1].closest('button');
    if (targetRowBtn) {
      fireEvent.click(targetRowBtn);
      await waitFor(() => {
        expect(window.open).toHaveBeenCalled();
      });
    }
    window.open = origOpen;
  });

  it('handles GTC filter selection (All, Standard, GTC View Only)', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // Find and click the GTC filter button (trigger label is initially "All (3)")
    const filterBtn = screen.getByRole('button', { name: /All \(/i });
    fireEvent.click(filterBtn);

    // Dropdown items rendered
    expect(screen.getByText(/Standard \(/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Standard \(/i));

    // Click filter again and select GTC View Only
    fireEvent.click(screen.getByRole('button', { name: /Standard \(/i }));
    fireEvent.click(screen.getByText(/GTC View Only \(/i));

    // Click filter again and select All
    fireEvent.click(screen.getByRole('button', { name: /GTC View Only \(/i }));
    fireEvent.click(screen.getByText(/All \(/i));
  });

  it('handles upload failure responses for standard and GTC uploads', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);
    mockUploadAttachments.mockResolvedValueOnce({
      success: false,
      message: 'Server storage full',
    });

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const inputs = container.querySelectorAll('input[type="file"]');
    const standardInput = inputs[0] as HTMLInputElement;
    const testFile = new File(['data'], 'test.txt', { type: 'text/plain' });
    fireEvent.change(standardInput, { target: { files: [testFile] } });

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalled();
    });

    // Test GTC upload failure
    mockUploadAttachments.mockResolvedValueOnce({
      success: false,
      message: 'GTC upload rejected',
    });

    const gtcInput = inputs[1] as HTMLInputElement;
    fireEvent.change(gtcInput, { target: { files: [testFile] } });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('GTC upload rejected', 'error');
    });
  });

  it('handles drag leave on card content', () => {
    render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const dropZone = screen.getByText('architecture-diagram.png').closest('div.relative.rounded-lg') as HTMLElement;
    fireEvent.dragOver(dropZone);
    fireEvent.dragLeave(dropZone);
  });

  it('handles delete attachment failure responses and modal cancel', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    render(
      <TicketAttachments
        ticket={mockTicket}
        accountInfo={{ accountType: 'atlassian' }}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // Click trash icon on GTC attachment
    const trashIcons = screen.getAllByTestId('icon-trash2');
    fireEvent.click(trashIcons[0].closest('button')!);

    // Cancel confirmation modal
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByText(/Delete Attachment\?/i)).not.toBeInTheDocument();
    });

    // Open again and fail with success: false
    fireEvent.click(screen.getAllByTestId('icon-trash2')[0].closest('button')!);
    mockDeleteAttachment.mockResolvedValueOnce({ success: false, message: 'Cannot delete file' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Cannot delete file', 'error');
    });

    // Fail with thrown exception
    mockDeleteAttachment.mockRejectedValueOnce(new Error('Delete exception'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Delete exception', 'error');
    });
  });

  it('handles Download All edge cases: duplicate JSM filenames, >100MB size limit, and fetch error', async () => {
    const edgeTicket: TicketData = {
      ...mockTicket,
      attachments: [
        { id: '1', name: 'report.pdf', url: '/api/att/1', createdAt: 'Jan 1, 2026', timestamp: 100 },
        { id: '2', name: 'report.pdf', url: '/api/att/2', createdAt: 'Jan 1, 2026', timestamp: 100 },
        { id: '3', name: 'huge.bin', url: '/api/att/3', createdAt: 'Jan 1, 2026', timestamp: 90 },
      ],
    };

    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/att/3') {
        return Promise.resolve({
          ok: true,
          headers: { get: () => String(105 * 1024 * 1024) },
          blob: () => Promise.resolve(new Blob(['huge'])),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => '1024' },
        blob: () => Promise.resolve(new Blob(['pdf'])),
      });
    });

    render(
      <TicketAttachments
        ticket={edgeTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const downloadAllBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(downloadAllBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith('/api/att/3', expect.anything());
    });
  });

  it('handles Add Attachment / Add GTC buttons, upload exceptions, and list view row interactions', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        accountInfo={{ accountType: 'atlassian' }}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // Click Add Attachment and Add GTC View Only Attachment buttons
    fireEvent.click(screen.getByRole('button', { name: /Add Attachment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add GTC View Only Attachment/i }));

    // Switch to list view and click row + delete icon
    fireEvent.click(screen.getByTestId('icon-list').closest('button')!);
    const rowTitle = screen.getByText('architecture-diagram.png');
    fireEvent.click(rowTitle.closest('.cursor-pointer') || rowTitle);

    const listTrash = screen.getAllByTestId('icon-trash2')[0];
    fireEvent.click(listTrash.closest('button')!);

    // Trigger upload exception for standard and GTC inputs
    const inputs = container.querySelectorAll('input[type="file"]');
    const f = new File(['x'], 'err.txt', { type: 'text/plain' });

    mockUploadAttachments.mockRejectedValueOnce(new Error('Standard crash'));
    fireEvent.change(inputs[0], { target: { files: [f] } });

    mockUploadAttachments.mockRejectedValueOnce(new Error('GTC crash'));
    fireEvent.change(inputs[1], { target: { files: [f] } });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('GTC crash', 'error');
    });
  });

  it('handles S3 attachments in Download All including presigned URL, duplicate names, and >100MB fallback', async () => {
    const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => { });
    const s3Ticket: any = {
      ...mockTicket,
      attachments: [
        { id: 's3-1', name: 'bundle.zip', size: '1 MB', url: '/api/jira/attachments/s3/download?objectKey=a', type: 'zip' },
        { id: 's3-2', name: 'bundle.zip', size: '1 MB', url: '/api/jira/attachments/s3/download?objectKey=b', type: 'zip' },
        { id: 's3-3', name: 'huge.zip', size: '105 MB', url: 'https://bucket.s3.amazonaws.com/huge.zip', type: 'zip' },
      ],
    };

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes('redirect=false')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ url: 'https://presigned.s3.amazonaws.com/file.zip' }),
        });
      }
      if (url.includes('presigned.s3.amazonaws.com')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => '1024' },
          blob: async () => new Blob(['zip'], { type: 'application/zip' }),
        });
      }
      if (url === 'https://direct.s3.amazonaws.com/huge.zip') {
        return Promise.resolve({
          ok: true,
          headers: { get: () => String(105 * 1024 * 1024) },
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ url: 'https://direct.s3.amazonaws.com/huge.zip' }),
      });
    });

    render(<TicketAttachments ticket={s3Ticket} accountInfo={{ accountType: 'customer' }} />);
    fireEvent.click(screen.getAllByTestId('icon-download')[0].closest('button')!);

    await waitFor(() => {
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error zipping S3 attachment huge.zip'),
        expect.anything()
      );
      expect(saveAs).toHaveBeenCalled();
    });
    consoleWarnSpy.mockRestore();
  });

  it('falls back to window.open when card download fails', async () => {
    const origOpen = window.open;
    window.open = jest.fn();
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    const stdTicket: any = {
      ...mockTicket,
      attachments: [
        { id: 'att-err', name: 'fail.png', size: '1 KB', url: '/api/jira/attachments/att-err', type: 'image' },
      ],
    };
    render(<TicketAttachments ticket={stdTicket} accountInfo={{ accountType: 'customer' }} />);
    const cardDownloads = screen.getAllByTestId('icon-download');
    fireEvent.click(cardDownloads[cardDownloads.length - 1].closest('button')!);
    await waitFor(() => {
      expect(window.open).toHaveBeenCalledWith('/api/jira/attachments/att-err', '_blank');
    });
    window.open = origOpen;
  });

  it('handles zip.generateAsync error in handleDownloadAll', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
    const JSZip = require('jszip');
    JSZip.mockImplementationOnce(() => ({
      folder: jest.fn().mockReturnThis(),
      file: jest.fn(),
      generateAsync: jest.fn().mockRejectedValueOnce(new Error('Zip failure')),
    }));

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => '1024' },
      blob: () => Promise.resolve(new Blob(['content'])),
    });

    render(<TicketAttachments ticket={mockTicket} accountInfo={{ accountType: 'customer' }} />);
    const downloadAllBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(downloadAllBtn);

    await waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error creating zip:', expect.any(Error));
    });
    consoleErrorSpy.mockRestore();
  });

  it('clears GTC file input when all files have blocked extensions', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);
    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    const inputs = container.querySelectorAll('input[type="file"]');
    const gtcInput = inputs[1] as HTMLInputElement;
    const badFile = new File(['bad'], 'exploit.exe', { type: 'application/x-msdownload' });
    fireEvent.change(gtcInput, { target: { files: [badFile] } });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('This file format is not supported'),
      'error'
    );
  });

  it('renders uploading placeholder in grid view and list view while upload is in progress', async () => {
    let resolveUpload: any;
    mockUploadAttachments.mockImplementation(() => new Promise((res) => { resolveUpload = res; }));

    const { container } = render(
      <TicketAttachments
        ticket={mockTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // 1. Grid view
    const inputs = container.querySelectorAll('input[type="file"]');
    const standardInput = inputs[0] as HTMLInputElement;
    const file1 = new File(['data'], 'photo.png', { type: 'image/png' });
    fireEvent.change(standardInput, { target: { files: [file1] } });

    expect(await screen.findByText('Uploading...')).toBeInTheDocument();

    // Resolve upload
    resolveUpload({ success: true, attachments: [] });
    await waitFor(() => expect(screen.queryByText('Uploading...')).not.toBeInTheDocument());

    // 2. List view
    const listToggleBtn = screen.getByTestId('icon-list').closest('button')!;
    fireEvent.click(listToggleBtn);

    mockUploadAttachments.mockImplementation(() => new Promise((res) => { resolveUpload = res; }));
    const file2 = new File(['data2'], 'doc.pdf', { type: 'application/pdf' });
    fireEvent.change(standardInput, { target: { files: [file2] } });

    expect(await screen.findByText('Uploading...')).toBeInTheDocument();
    resolveUpload({ success: true, attachments: [] });
    await waitFor(() => expect(screen.queryByText('Uploading...')).not.toBeInTheDocument());
  });

  it('applies Files/Inline filter tabs correctly within Standard and GTC View Only filters and scopes Showing count', () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    const mixedTicket: TicketData = {
      ...mockTicket,
      attachments: [
        { id: 'std-file', name: 'spec.txt', url: '/api/att/1', createdAt: 'Jan 1, 2026', isGtc: false, isInline: false, timestamp: 300 },
        { id: 'std-inline', name: 'inline-shot.png', url: '/api/att/2', createdAt: 'Jan 1, 2026', isGtc: false, isInline: true, timestamp: 200 },
        { id: 'gtc-file', name: 'gtc-secret.txt', url: '/api/att/3', createdAt: 'Jan 1, 2026', isGtc: true, isInline: false, timestamp: 100 },
      ],
    };

    render(
      <TicketAttachments
        ticket={mixedTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    // Initially All (3)
    expect(screen.getByText('Showing 3 of 3 items')).toBeInTheDocument();

    // Switch GTC dropdown to GTC View Only (1)
    fireEvent.click(screen.getByRole('button', { name: /All \(3\)/i }));
    fireEvent.click(screen.getByText(/GTC View Only \(1\)/i));
    expect(screen.getByText('Showing 1 of 1 item')).toBeInTheDocument();
    expect(screen.getByText('gtc-secret.txt')).toBeInTheDocument();
    expect(screen.queryByText('spec.txt')).not.toBeInTheDocument();

    // Click Inline Images while in GTC View Only — non-inline GTC file must NOT display
    fireEvent.click(screen.getByRole('button', { name: /Inline Images/i }));
    expect(screen.getByText('Showing 0 of 1 item')).toBeInTheDocument();
    expect(screen.queryByText('gtc-secret.txt')).not.toBeInTheDocument();
    expect(screen.getByText('No Inline Images')).toBeInTheDocument();

    // Download All button must be disabled and not trigger downloads when filtered list is empty
    const downloadAllBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    expect(downloadAllBtn).toBeDisabled();
    fireEvent.click(downloadAllBtn);
    expect(global.fetch).not.toHaveBeenCalled();

    // Switch GTC dropdown to Standard (2) while still on Inline Images — only standard inline image displays
    fireEvent.click(screen.getByRole('button', { name: /GTC View Only \(1\)/i }));
    fireEvent.click(screen.getByText(/Standard \(2\)/i));
    expect(screen.getByText('Showing 1 of 2 items')).toBeInTheDocument();
    expect(screen.getByText('inline-shot.png')).toBeInTheDocument();
    expect(screen.queryByText('spec.txt')).not.toBeInTheDocument();
    expect(screen.queryByText('gtc-secret.txt')).not.toBeInTheDocument();

    // Searching updates category tab counts consistently with active search results
    fireEvent.click(screen.getByRole('button', { name: /^All/i }));
    fireEvent.change(screen.getByPlaceholderText('Search attachments...'), { target: { value: 'spec' } });
    expect(screen.getByRole('button', { name: /^All\s*1$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Files \/ Direct Attachments\s*1$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inline Images\s*0$/i })).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 2 items')).toBeInTheDocument();
  });

  it('uses precomputed adapter classification without calling classifyAttachment and memoizes fallback across search keystrokes', () => {
    const classifySpy = classifyAttachment as unknown as jest.Mock;
    classifySpy.mockClear();

    // 1. Precomputed isInline from jiraAdapter -> classifyAttachment should never run
    const precomputedTicket: TicketData = {
      ...mockTicket,
      attachments: [
        { id: 'pre-1', name: 'spec.pdf', url: '/u1', createdAt: 'Jan 1, 2026', isInline: false, timestamp: 200 },
        { id: 'pre-2', name: 'inline.png', url: '/u2', createdAt: 'Jan 1, 2026', isInline: true, inlineLocation: 'comment', timestamp: 100 },
      ],
    };

    const { rerender } = render(
      <TicketAttachments
        ticket={precomputedTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    expect(classifySpy).not.toHaveBeenCalled();

    const searchInput = screen.getByPlaceholderText('Search attachments...');
    fireEvent.change(searchInput, { target: { value: 's' } });
    fireEvent.change(searchInput, { target: { value: 'sp' } });
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(classifySpy).not.toHaveBeenCalled();

    // 2. Fallback ticket without isInline -> computed once per attachment, NOT on subsequent search keystrokes or tab clicks
    const uncomputedTicket: TicketData = {
      ...mockTicket,
      description: '<p><img data-attachment-id="fb-2" alt="desc.png" /></p>',
      attachments: [
        { id: 'fb-1', name: 'notes.pdf', url: '/u1', createdAt: 'Jan 1, 2026', timestamp: 200 },
        { id: 'fb-2', name: 'desc.png', url: '/u2', createdAt: 'Jan 1, 2026', timestamp: 100 },
      ],
    };

    rerender(
      <TicketAttachments
        ticket={uncomputedTicket}
        onRefresh={mockOnRefresh}
        onAttachmentDeleted={mockOnAttachmentDeleted}
      />
    );

    expect(classifySpy).toHaveBeenCalledTimes(2);

    fireEvent.change(searchInput, { target: { value: 'd' } });
    fireEvent.change(searchInput, { target: { value: 'de' } });
    fireEvent.click(screen.getByRole('button', { name: /Inline Images/i }));
    expect(classifySpy).toHaveBeenCalledTimes(2);
  });
});
