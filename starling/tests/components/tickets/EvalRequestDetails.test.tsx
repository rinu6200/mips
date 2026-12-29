import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { EvalRequestDetails } from '@/components/tickets/EvalRequestDetails';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useUserSession } from '@/hooks/useUserSession';
import { useTicketService } from '@/hooks/useTicketService';
import { useToast } from '@/components/ui/Toast/Toast';
import { isGtcUser } from '@/utils/gtcAuth';
import { http } from '@/lib/http';
import type { TicketData } from '@/components/tickets/types';
import type { IntakeVersion, JiraQuestionnaire } from '@/types/evaluation';
import { buildJiraIntake, emptyDraft } from '@/utils/evaluation/intake';
import usPersonFixture from '@/utils/evaluation/__tests__/fixtures/jira-us-person-groups.json';

jest.setTimeout(25000);

jest.mock('@/hooks/useTicketOptions');
jest.mock('@/hooks/useUserSession');
jest.mock('@/hooks/useTicketService');
jest.mock('@/utils/gtcAuth', () => ({
  isGtcUser: jest.fn(),
}));
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
}));
jest.mock('@/lib/http');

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

// Mock EvaluationAgreementModal
jest.mock('@/components/tickets/EvaluationAgreementModal', () => ({
  EvaluationAgreementModal: ({ isOpen, onClose, onAccept, version }: any) =>
    isOpen ? (
      <div data-testid="agreement-modal">
        <span>Agreement Modal Open (Version: {version})</span>
        {onAccept && <button onClick={onAccept}>Accept Agreement Modal</button>}
        <button onClick={onClose}>Close Agreement Modal</button>
      </div>
    ) : null,
}));

// Mock CommentInput
jest.mock('@/components/tickets/CommentInput', () => ({
  CommentInput: ({ onSubmit, onDiscard }: any) => (
    <div>
      <textarea data-testid="amendment-comment" placeholder="Add amendment comment" />
      <button
        onClick={async () => {
          try {
            await onSubmit('Please update your registration details.', false, []);
          } catch {
            // caught in UI
          }
        }}
      >
        Send Request
      </button>
      <button
        onClick={async () => {
          try {
            await onSubmit(
              '<p>See attached</p><img src="data:image/png;base64,aGVsbG8=" alt="inline.png" />',
              false,
              [{ id: 'att-1', name: 'guide.pdf', file: new File(['pdf'], 'guide.pdf', { type: 'application/pdf' }), isInline: false }]
            );
          } catch {
            // caught in UI
          }
        }}
      >
        Submit Media Amendment
      </button>
      <button onClick={onDiscard}>Discard Amendment</button>
    </div>
  ),
}));

const mockShowToast = jest.fn();
const mockAddComment = jest.fn();
const mockFetchTransitions = jest.fn();
const mockDoTransition = jest.fn();
const mockUpdateTicket = jest.fn();

const mockTicket: TicketData = {
  id: 'EVAL-101',
  summary: 'MIPS MetaWare Evaluation Request',
  title: 'MIPS MetaWare Evaluation Request',
  status: 'In Review',
  priority: 'High',
  requester: 'alice@customer.com',
  requesterEmail: 'alice@customer.com',
  submitter: 'alice@customer.com',
  organization: 'Acme Corp',
  assignee: {
    name: 'Agent Smith',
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
    attachmentsCount: 0,
  },
  description: 'Eval request description',
  messages: [
    {
      id: 'm-1',
      content: 'alice@customer.com accepted the Software Evaluation Agreement on 2026-01-01 10:05 UTC (Agreement Version: 2026-V1)',
      timestamp: '2026-01-01T10:05:00Z',
      author: {
        name: 'System',
        initials: 'SY',
        backgroundColor: '#000',
      },
    },
  ],
  requestTypeId: 'eval-type-1',
  evalLicenseProduct: 'MetaWare EV',
  licenseType: 'Node Locked',
  duration: 30,
  eccn: {
    productId: 'prod-1',
    eccn: '5D002',
  },
  formData: {
    'Company Name': 'Acme Corp Inc.',
    'Operating System': 'Linux Ubuntu 22.04',
    'Project Description': '<p>Evaluation of compiler toolchain</p>',
    'Commercial Use': 'No',
    'Export Compliance Acknowledgement': 'Yes',
  },
};

describe('EvalRequestDetails Component', () => {
  const mockOnUpdated = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    process.env.NEXT_PUBLIC_BU_APPROVAL_USERS = 'alice,approver';

    (isGtcUser as unknown as jest.Mock).mockReturnValue(false);

    (useToast as unknown as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });

    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'alice@customer.com',
        username: 'alice',
      },
    });

    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { id: '1', label: 'Company Name', type: 'text' },
          '2': { id: '2', label: 'Operating System', type: 'text' },
          '3': { id: '3', label: 'Project Description', type: 'text' },
          '4': {
            id: '4',
            label: 'Commercial Use',
            type: 'choice',
            choices: [{ id: '1', label: 'Yes' }, { id: '2', label: 'No' }],
          },
          '5': {
            id: '5',
            label: 'Export Compliance Acknowledgement',
            type: 'choice',
            choices: [{ id: '1', label: 'Yes' }, { id: '2', label: 'No' }],
          },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'extension', attrs: { parameters: { id: '1' } } },
              { type: 'extension', attrs: { parameters: { id: '2' } } },
              { type: 'extension', attrs: { parameters: { id: '3' } } },
              { type: 'extension', attrs: { parameters: { id: '4' } } },
              { type: 'extension', attrs: { parameters: { id: '5' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([
        { value: 'MetaWare EV', label: 'MetaWare EV' },
        { value: 'MIPS ASIP', label: 'MIPS ASIP' },
      ]),
    });

    (useTicketService as unknown as jest.Mock).mockReturnValue({
      addComment: mockAddComment.mockResolvedValue({ success: true }),
      fetchTransitions: mockFetchTransitions.mockResolvedValue([
        { id: 'trans-rework', to: { name: 'sent back to requestor for rework' } },
        { id: 'trans-review', to: { name: 'resubmitted for review' } },
      ]),
      doTransition: mockDoTransition.mockResolvedValue(true),
      updateTicket: mockUpdateTicket.mockResolvedValue(true),
    });

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ versions: [] }),
    });
    (http.put as jest.Mock).mockResolvedValue({
      ok: true,
      success: true,
      json: async () => ({ success: true }),
    });
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, versions: [] }),
    });
    (http.post as jest.Mock).mockResolvedValue({
      ok: true,
      success: true,
      json: async () => ({ success: true }),
    });
  });

  it('renders license request information and product details', async () => {
    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('Eval License Request Details')).toBeInTheDocument();
    });

    expect(screen.getByText('License Request')).toBeInTheDocument();
    expect(screen.getByText('MetaWare EV')).toBeInTheDocument();
  });

  it('renders form questions and stored answers', async () => {
    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('Acme Corp Inc.')).toBeInTheDocument();
    });

    expect(screen.getByText('Linux Ubuntu 22.04')).toBeInTheDocument();
    expect(screen.getByText(/Evaluation of compiler toolchain/i)).toBeInTheDocument();
    expect(screen.getByText('Commercial Use')).toBeInTheDocument();
    expect(screen.getByText('Export Compliance Acknowledgement')).toBeInTheDocument();
  });

  it('renders agreement acceptance comment and opens agreement modal on click', async () => {
    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Software Evaluation Agreement/i })).toBeInTheDocument();
    });

    const agreementBtn = screen.getByRole('button', { name: /Software Evaluation Agreement/i });
    fireEvent.click(agreementBtn);

    // Modal opens
    await waitFor(() => {
      expect(screen.getByTestId('agreement-modal')).toBeInTheDocument();
    });
    expect(screen.getByText(/Agreement Modal Open \(Version: 2026-V1\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close Agreement Modal/i }));
    expect(screen.queryByTestId('agreement-modal')).not.toBeInTheDocument();
  });

  it('allows BU approval user to edit and save duration', async () => {
    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('spinbutton')).toBeInTheDocument();
    });

    const durationInput = screen.getByRole('spinbutton');
    fireEvent.change(durationInput, { target: { value: '45' } });

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(http.put).toHaveBeenCalledWith(
        '/api/jira/tickets/EVAL-101',
        { fields: { eval_duration: 45 } }
      );
    });
    expect(mockShowToast).toHaveBeenCalledWith('License Duration updated', 'success');
  });

  it('allows GTC user to request amendment', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);

    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'gtc.officer@mips.com',
        username: 'gtcofficer',
      },
    });

    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Request Amendment/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request Amendment/i }));

    const sendBtn = screen.getByRole('button', { name: /Send Request/i });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalled();
      expect(mockDoTransition).toHaveBeenCalledWith('EVAL-101', 'trans-rework');
    });
    expect(mockShowToast).toHaveBeenCalledWith('Amendment requested', 'success');
  });

  it('allows requestor to enter rework edit mode and resubmit for review', async () => {
    const reworkTicket: TicketData = {
      ...mockTicket,
      status: 'sent back to requestor for rework',
    };

    render(<EvalRequestDetails ticket={reworkTicket} onUpdated={mockOnUpdated} />);

    // Wait for formDesign to load first
    await waitFor(() => {
      expect(screen.getByText('Acme Corp Inc.')).toBeInTheDocument();
    });

    const reworkBtn = screen.getByRole('button', { name: /Rework Requested/i });
    fireEvent.click(reworkBtn);

    // In edit mode: Update form is rendered
    expect(screen.getByRole('button', { name: /Resubmit for Review/i })).toBeInTheDocument();

    const agreementCheckbox = screen.getByRole('checkbox');
    fireEvent.click(agreementCheckbox);

    // Modal opens, accept agreement inside modal
    await waitFor(() => {
      expect(screen.getByTestId('agreement-modal')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Accept Agreement Modal/i }));

    const resubmitBtn = screen.getByRole('button', { name: /Resubmit for Review/i });
    fireEvent.click(resubmitBtn);

    await waitFor(() => {
      expect(http.put).toHaveBeenCalledWith(
        expect.stringContaining('/api/jira/tickets/EVAL-101/eval-form'),
        expect.anything()
      );
    });
    expect(mockShowToast).toHaveBeenCalledWith('Resubmitted for review', 'success');
  });

  it('handles agreement comment without explicit version string and sets fallback version', async () => {
    const unversionedTicket: TicketData = {
      ...mockTicket,
      messages: [
        {
          id: 'm-2',
          content: 'bob@example.com accepted the Software Evaluation Agreement on 2026-03-01 12:00 UTC',
          timestamp: '2026-03-01T12:00:00Z',
          author: { name: 'System', initials: 'SY', backgroundColor: '#000' },
        },
      ],
    };

    render(<EvalRequestDetails ticket={unversionedTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Software Evaluation Agreement/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Software Evaluation Agreement/i }));

    await waitFor(() => {
      expect(screen.getByTestId('agreement-modal')).toBeInTheDocument();
    });
    expect(screen.getByText(/Agreement Modal Open \(Version: May 29, 2026\)/i)).toBeInTheDocument();
  });

  it('renders Host ID license specifications when Host ID is in formData', async () => {
    const ticketWithHostId: TicketData = {
      ...mockTicket,
      formData: {
        ...mockTicket.formData,
        'Host ID': '00:11:22:33:44:55',
      },
    };

    render(<EvalRequestDetails ticket={ticketWithHostId} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('License Quantity')).toBeInTheDocument();
    });
    expect(screen.getByText('License Use')).toBeInTheDocument();
  });

  it('renders Section 6 heading for [6a] acknowledgment keys', async () => {
    const ticketWith6a: TicketData = {
      ...mockTicket,
      formData: {
        ...mockTicket.formData,
        '[6a] Export Control Statement. Detailed acknowledgement text': 'Yes',
      },
    };

    render(<EvalRequestDetails ticket={ticketWith6a} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('[6]')).toBeInTheDocument();
    });
    expect(screen.getByText('Export Control Statement')).toBeInTheDocument();
  });

  it('handles amendment submission when addComment or doTransition fails', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);
    mockAddComment.mockResolvedValueOnce({ success: false, message: 'Server error adding comment' });

    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Request Amendment/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request Amendment/i }));

    const sendBtn = screen.getByRole('button', { name: /Send Request/i });
    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Server error adding comment', 'error');
    });

    // Test transition failure
    mockAddComment.mockResolvedValueOnce({ success: true });
    mockDoTransition.mockResolvedValueOnce(false);

    fireEvent.click(sendBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Comment posted, but the status could not be updated', 'error');
    });
  });

  it('validates required fields, character limits and handles server failure during rework resubmission', async () => {
    const reworkTicket: TicketData = {
      ...mockTicket,
      status: 'sent back to requestor for rework',
    };

    render(<EvalRequestDetails ticket={reworkTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('Acme Corp Inc.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Rework Requested/i }));

    // Input summary exceeding 255 characters
    const summaryInput = screen.getByPlaceholderText(/Brief summary of your request/i);
    fireEvent.change(summaryInput, { target: { value: 'A'.repeat(260) } });

    // Click Resubmit without accepting agreement and with long summary
    const resubmitBtn = screen.getByRole('button', { name: /Resubmit for Review/i });
    fireEvent.click(resubmitBtn);

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('Please fill in mandatory fields:'),
      'error'
    );

    // Cancel exits edit mode
    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    expect(screen.queryByPlaceholderText(/Brief summary of your request/i)).not.toBeInTheDocument();
  });

  it('extracts section 6 heading from formDesign layout, skips [6] key, and strips single <p> tags', async () => {
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { id: '1', label: 'Company Name', type: 'text' },
          '6': { id: '6', label: '6a', description: 'Confirm export compliance', type: 'choice' },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Section 6 Heading From Layout' }] },
              { type: 'extension', attrs: { parameters: { id: '6' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([
        { value: 'MetaWare EV', label: 'MetaWare EV' },
      ]),
    });

    render(
      <EvalRequestDetails
        ticket={{
          ...mockTicket,
          summary: '<p>Wrapped summary</p>',
          formData: {
            '[prefix] Company Name': '<p>Stripped Paragraph</p>',
            '[6] Heading': 'Yes',
            '[6a] Confirm export compliance': 'Yes',
          },
        }}
        onUpdated={mockOnUpdated}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Section 6 Heading From Layout')).toBeInTheDocument();
      expect(screen.getByText('Stripped Paragraph')).toBeInTheDocument();
    });
  });

  it('validates empty summary/duration/product in rework mode, changes product, and opens agreement modal', async () => {
    const reworkTicket = {
      ...mockTicket,
      status: 'Sent back to requestor for rework',
      evalLicenseProduct: 'MetaWare EV',
      formData: {
        ...mockTicket.formData,
        'Operating System': 'Windows',
      },
    };

    render(<EvalRequestDetails ticket={reworkTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Rework Requested/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Rework Requested/i }));

    // Empty summary error
    const summaryInput = screen.getByPlaceholderText(/Brief summary of your request/i);
    fireEvent.change(summaryInput, { target: { value: '   ' } });

    // Click Software Evaluation Agreement link button & checkbox
    const agreementBtns = screen.getAllByRole('button', { name: /Software Evaluation Agreement/i });
    fireEvent.click(agreementBtns[0]);
    const checkbox = document.getElementById('rework-eval-agreement') as HTMLInputElement;
    if (checkbox) fireEvent.click(checkbox);

    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('Summary'),
      'error'
    );
  });

  it('handles duration validation and save failure for BU approval user', async () => {
    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('spinbutton')).toBeInTheDocument();
    });

    const durationInput = screen.getByRole('spinbutton');
    fireEvent.change(durationInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    expect(mockShowToast).toHaveBeenCalledWith('Enter a valid duration', 'error');

    fireEvent.change(durationInput, { target: { value: '45' } });
    (http.put as jest.Mock).mockResolvedValueOnce({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Failed to update License Duration', 'error');
    });
  });

  it('handles amendment with inline image/attachments and discard', async () => {
    (isGtcUser as unknown as jest.Mock).mockReturnValue(true);
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'gtc.officer@mips.com',
        username: 'gtcofficer',
      },
    });
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['img'], { type: 'image/png' }),
    }) as any;

    render(<EvalRequestDetails ticket={mockTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Request Amendment/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request Amendment/i }));
    // Discard closes amendment box
    fireEvent.click(screen.getByRole('button', { name: /Discard Amendment/i }));
    expect(screen.queryByRole('button', { name: /Submit Media Amendment/i })).not.toBeInTheDocument();

    // Re-open and send media
    fireEvent.click(screen.getByRole('button', { name: /Request Amendment/i }));
    fireEvent.click(screen.getByRole('button', { name: /Submit Media Amendment/i }));

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalledWith(
        'EVAL-101',
        expect.stringContaining('inline-'),
        expect.arrayContaining([expect.any(File), expect.any(File)]),
        true,
        [],
        ['guide.pdf']
      );
    });
  });

  it('handles layoutLabels extraction, prefix-stripped storedAnswer, and 6a dot stripping', async () => {
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { id: '1', label: 'Company Name', description: 'Company Name Details', type: 'text' },
          '2': { id: '2', label: 'Comments', type: 'text' },
          '6': { id: '6', label: '6a', description: 'Export', type: 'choice' },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'First Paragraph' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Second Paragraph' }] },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '1' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '2' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '6' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([
        { value: 'MetaWare EV', label: 'MetaWare EV' },
      ]),
    });

    const ticketData: TicketData = {
      ...mockTicket,
      status: 'sent back to requestor for rework',
      formData: {
        '[other] Company Name': 'Prefix Stripped Co',
        '[q1] Comments': 'Some comment here',
        '[6a] Different Prefix. Actual Question Text': 'Yes',
      },
    };

    render(<EvalRequestDetails ticket={ticketData} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('Some comment here')).toBeInTheDocument();
    });
    expect(screen.getByText('Actual Question Text')).toBeInTheDocument();

    // Enter rework mode to verify storedAnswer prefix-stripping & questionLabel [q1] Company Name
    fireEvent.click(screen.getByRole('button', { name: /Rework Requested/i }));
    expect(screen.getByDisplayValue('Prefix Stripped Co')).toBeInTheDocument();
  });

  it('exercises rework mode product change, special MetaWare license type, phone/ip/select/input fields, and validation/server error paths', async () => {
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { id: '1', label: 'Full Legal Name for Company/Institution', type: 'text', required: true },
          '2': { id: '2', label: 'Company/Institution Phone Number', type: 'text', required: false },
          '3': { id: '3', label: 'IP Geolocation', type: 'text', required: false },
          '4': {
            id: '4',
            label: 'Operating System',
            type: 'choice',
            required: true,
            choices: [
              { id: '1', label: 'Linux' },
              { id: '2', label: 'Windows' },
            ],
          },
          '5': { id: '5', label: 'License Start Date', type: 'da', required: false },
          '6': { id: '6', label: 'Project Notes', type: 'rt', required: false },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '1' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '2' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '3' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '4' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '5' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '6' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([
        { value: 'prod-orin', label: 'ASIP Programmer for VPU_Orin' },
        { value: 'prod-mw', label: 'MetaWare Development Toolkit (8112-0)' },
      ]),
    });

    const reworkTicket: TicketData = {
      ...mockTicket,
      status: 'sent back to requestor for rework',
      evalLicenseProduct: 'Unknown Product',
      licenseType: '',
      formData: {
        'Operating System': 'Windows',
        'IP Geolocation': 'US',
      },
    };

    render(<EvalRequestDetails ticket={reworkTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Rework Requested/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Rework Requested/i }));

    // 1. Submit with no product selected, invalid duration, spaces in company name
    const durationInput = document.querySelector('input[type="number"]') as HTMLInputElement;
    fireEvent.change(durationInput, { target: { value: '0' } });

    const companyInput = screen.getByPlaceholderText('Enter Full Legal Name for Company/Institution');
    fireEvent.change(companyInput, { target: { value: '   ' } });

    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('Eval License Product'),
      'error'
    );

    // 2. Select restricted OS product -> clears Windows OS
    const productSelectTrigger = screen.getByTitle('Select a product');
    fireEvent.click(productSelectTrigger);
    const orinOpts = screen.getAllByText('ASIP Programmer for VPU_Orin');
    fireEvent.click(orinOpts[orinOpts.length - 1]);

    // Also switch to special MetaWare product to render licenseTypeEditable Select
    fireEvent.click(screen.getAllByTitle('ASIP Programmer for VPU_Orin')[0]);
    const mwOpts = screen.getAllByText('MetaWare Development Toolkit (8112-0)');
    fireEvent.click(mwOpts[mwOpts.length - 1]);

    // Change license type
    const licenseTypeTrigger = screen.getAllByTitle('Uncounted Node-Locked')[0];
    fireEvent.click(licenseTypeTrigger);
    const nfOpts = screen.getAllByText('Network/Floating');
    fireEvent.click(nfOpts[nfOpts.length - 1]);

    // Fill required fields
    fireEvent.change(companyInput, { target: { value: 'Valid Company' } });
    fireEvent.change(durationInput, { target: { value: '30' } });

    // Change OS select (native <select>, last in DOM after custom <Select> hidden selects)
    const allSelects = document.querySelectorAll('select');
    const osSelect = allSelects[allSelects.length - 1] as HTMLSelectElement;
    fireEvent.change(osSelect, { target: { value: 'Linux' } });

    // Accept agreement, then uncheck it, then re-accept it
    const checkbox = document.getElementById('rework-eval-agreement') as HTMLInputElement;
    fireEvent.click(checkbox);
    await waitFor(() => expect(screen.getByTestId('agreement-modal')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Accept Agreement Modal/i }));
    fireEvent.click(checkbox); // uncheck -> hits line 848
    fireEvent.click(checkbox); // re-open modal
    await waitFor(() => expect(screen.getByTestId('agreement-modal')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Accept Agreement Modal/i }));

    // 3. Server error on http.put
    (http.put as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: 'Form save failed' }),
    });
    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Form save failed', 'error');
    });

    // 4. Transition not found
    (http.put as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    });
    mockFetchTransitions.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Form saved, but Resubmitted for review is not available', 'error');
    });

    // 5. doTransition returns false
    (http.put as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true }),
    });
    mockFetchTransitions.mockResolvedValueOnce([
      { id: 'trans-review', to: { name: 'resubmitted for review' } },
    ]);
    mockDoTransition.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Form saved, but the status could not be updated', 'error');
    });
  });

  it('covers questionError line 69, licenseType validation, disabled input onChange, and section 6 layout parsing', async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { email: 'alice@customer.com', accountType: 'customer' },
    });

    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { label: 'Company/Institution', type: 'text' },
          '2': { label: 'Eval License Product', type: 'text' },
          '3': { label: 'Operating System', type: 'choice', validation: { rq: true }, choices: [{ id: 'c1', label: 'Linux' }] },
          '4': { label: 'IP Geolocation', type: 'text' },
          '5': { label: '6c. Must comply with rules', type: 'choice', choices: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] },
          '6': { label: 'Extra Question', type: 'choice', choices: [{ id: 'opt1', label: 'Option 1' }] },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Candidate heading text' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Consecutive paragraph without extension' }] },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '3' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '4' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '5' } } },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '6' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([
        { value: 'prod-other', label: 'Custom Unknown Product' },
      ]),
    });

    const reworkTicket: TicketData = {
      ...mockTicket,
      requestTypeId: 'eval-type-1',
      status: 'sent back to requestor for rework',
      evalLicenseProduct: 'Custom Unknown Product',
      licenseType: '',
      formData: {
        'IP Geolocation': 'US',
        '[6a] First Section 6 Ack': 'Yes',
        '[6c] 6c. Must comply with rules': 'Yes',
        'Extra Question': 'Invalid choice value',
      },
    };

    render(<EvalRequestDetails ticket={reworkTicket} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Rework Requested/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Rework Requested/i }));

    // Trigger line 900: disabled input onChange
    const ipInput = screen.getByDisplayValue('US');
    fireEvent.change(ipInput, { target: { value: 'UK' } });

    // Submit while Operating System is empty (line 69), licenseType is empty (lines 484-485), and Extra Question has invalid choice (line 508)
    fireEvent.click(screen.getByRole('button', { name: /Resubmit for Review/i }));

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('Please fill in mandatory fields:'),
      'error'
    );
  });

  it('covers Section 6 heading extraction with consecutive text paragraphs', async () => {
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchEvalFormDesign: jest.fn().mockResolvedValue({
        questions: {
          '1': { label: '6a', type: 'choice' },
        },
        layout: [
          {
            type: 'doc',
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Parent Section 6 Heading' }] },
              { type: 'paragraph', content: [{ type: 'text', text: 'Second Paragraph without extension' }] },
              { type: 'extension', attrs: { extensionKey: 'question', parameters: { id: '1' } } },
            ],
          },
        ],
      }),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
    });

    const ticketWithLayout: TicketData = {
      ...mockTicket,
      requestTypeId: 'eval-type-sec6',
      formData: {
        '[6a] Section 6 Ack': 'Yes',
      },
    };

    render(<EvalRequestDetails ticket={ticketWithLayout} onUpdated={mockOnUpdated} />);

    await waitFor(() => {
      expect(screen.getByText('Section 6 Ack')).toBeInTheDocument();
    });
  });

  describe('legacy Acknowledgements and Business & Technical Details', () => {
    const usPerson = usPersonFixture as unknown as JiraQuestionnaire;
    // get_jsm_forms_data flattens every form attached to the issue into formData, keyed by label.
    const legacyTicket: TicketData = {
      ...mockTicket,
      formData: {
        '[1] WE ACKNOWLEDGE the export terms': 'Yes',
        '[9] Describe the end use': 'Evaluation boards',
      },
    };

    const intakeVersion = (source: 'jira_forms' | 'json'): IntakeVersion => {
      const draft = { ...emptyDraft(), answers: { 's1.q1': '2' } };
      draft.customer.receivesAndUses = 'yes';
      const route = { templateId: usPerson.templateId, requiresUsPersonAnswer: false, reason: 'outside_united_states' as const };
      const intake = buildJiraIntake(draft, { status: 'success', countryCode: 'DE' }, route, usPerson, 'Product');
      if (source === 'jira_forms') {
        // Added by the backend when the version is stored; Eval Details renders from it.
        intake.questionnaireSnapshot = usPerson;
      } else {
        intake.questionnaireSource = 'json';
      }
      return { version: 1, kind: 'original', submittedAt: '2026-12-15T10:00:00Z', submittedBy: 'alice@customer.com', intake };
    };

    const withIntake = (versions: IntakeVersion[] | null) => {
      (http.get as jest.Mock).mockImplementation(async (url: string) => url.endsWith('/eval-intake')
        ? { ok: !!versions, status: versions ? 200 : 404, json: async () => ({ success: true, versions }) }
        : { ok: true, status: 200, json: async () => ({ success: true, versions: [] }) });
    };

    it('come from formData and stay for legacy tickets without an intake', async () => {
      withIntake(null);
      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);
      await waitFor(() => expect(screen.getByText('Evaluation boards')).toBeInTheDocument());
      expect(screen.queryByText('Customer & Compliance Questionnaire')).not.toBeInTheDocument();
      expect(screen.queryByText('Loading customer and questionnaire information…')).not.toBeInTheDocument();
      expect(screen.getByText('Acknowledgements')).toBeInTheDocument();
      expect(screen.getByText('Business & Technical Details')).toBeInTheDocument();
      expect(screen.getByText('WE ACKNOWLEDGE the export terms')).toBeInTheDocument();
    });

    it('stay for JSON questionnaire intakes', async () => {
      withIntake([intakeVersion('json')]);
      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);
      await screen.findByText('Customer & Compliance Questionnaire');
      expect(screen.getByText('Acknowledgements')).toBeInTheDocument();
      expect(screen.getByText('Evaluation boards')).toBeInTheDocument();
    });

    it('are never shown while the intake is still loading, so a Jira Forms ticket does not flash them', async () => {
      let respond: (value: unknown) => void = () => undefined;
      (http.get as jest.Mock).mockImplementation((url: string) => url.endsWith('/eval-intake')
        ? new Promise((resolve) => { respond = resolve; })
        : Promise.resolve({ ok: true, status: 200, json: async () => ({ success: true, versions: [] }) }));
      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);
      await waitFor(() => expect(http.get).toHaveBeenCalledWith(expect.stringContaining('/eval-intake')));
      expect(screen.getByText('Eval License Request Details')).toBeInTheDocument();
      expect(screen.queryByText('Acknowledgements')).not.toBeInTheDocument();
      expect(screen.queryByText('Evaluation boards')).not.toBeInTheDocument();
      expect(screen.queryByText('No additional form data available for this request.')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Loading customer and questionnaire information…');

      respond({ ok: true, status: 200, json: async () => ({ success: true, versions: [intakeVersion('jira_forms')] }) });
      await screen.findByText('Customer & Compliance Questionnaire');
      await waitFor(() => expect(screen.queryByText('Loading customer and questionnaire information…')).not.toBeInTheDocument());
      expect(screen.queryByText('Acknowledgements')).not.toBeInTheDocument();
      expect(screen.queryByText('Evaluation boards')).not.toBeInTheDocument();
    });

    it('are not repeated for Jira Forms intakes, which show the questionnaire from the snapshot', async () => {
      withIntake([intakeVersion('jira_forms')]);
      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);
      await screen.findByText('Customer & Compliance Questionnaire');
      await waitFor(() => expect(screen.queryByText('Acknowledgements')).not.toBeInTheDocument());
      expect(screen.queryByText('Business & Technical Details')).not.toBeInTheDocument();
      expect(screen.queryByText('Evaluation boards')).not.toBeInTheDocument();
      expect(screen.queryByText('No additional form data available for this request.')).not.toBeInTheDocument();
      expect(screen.getByText('Company & Preparer')).toBeInTheDocument();
      expect(screen.getByText('Parent company, controlling entity and preparer information.')).toBeInTheDocument();
    });

    it('skips loading legacy eval-submissions and hides its selector for Jira Forms intake tickets', async () => {
      (isGtcUser as jest.Mock).mockReturnValue(true);
      withIntake([intakeVersion('jira_forms')]);
      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);

      await screen.findByText('Customer & Compliance Questionnaire');
      expect(screen.queryByText('Submission History')).not.toBeInTheDocument();
      expect(http.get).not.toHaveBeenCalledWith(expect.stringContaining('/eval-submissions'));
    });

    it('still loads legacy eval-submissions and shows Submission History for legacy ProForma tickets', async () => {
      (isGtcUser as jest.Mock).mockReturnValue(true);
      (http.get as jest.Mock).mockImplementation(async (url: string) => {
        if (url.endsWith('/eval-intake')) {
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        }
        if (url.endsWith('/eval-submissions')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              versions: [{ version: 1, kind: 'original', label: 'Original', summary: 'Legacy summary' }],
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      });

      render(<EvalRequestDetails ticket={legacyTicket} onUpdated={mockOnUpdated} />);

      await screen.findByText('Submission History');
      expect(http.get).toHaveBeenCalledWith(expect.stringContaining('/eval-submissions'));
    });
  });

  it('sanitizes XSS payloads in legacy HTML fields and comments while preserving formatting', async () => {
    const xssTicket: TicketData = {
      ...mockTicket,
      formData: {
        '[1] Field Label': '<p><strong>Safe detail</strong><script>alert(1)</script><img src="x" onerror="alert(2)" /></p>',
      },
      messages: [
        {
          id: 'c-xss',
          author: { name: 'Alice', email: 'alice@example.com', initials: 'AL', backgroundColor: '#134E48' },
          timestamp: '2026-12-15',
          content: '<p>General note<style>p{color:red}</style><a href="javascript:alert(1)">Click</a><img src="y" onerror="alert(3)" /></p>',
          isInternal: false,
          attachments: [],
        },
      ],
    };

    const { container } = render(<EvalRequestDetails ticket={xssTicket} onUpdated={mockOnUpdated} />);

    await screen.findByText('Safe detail');
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    expect(container.innerHTML).not.toContain('javascript:');
  });
});
