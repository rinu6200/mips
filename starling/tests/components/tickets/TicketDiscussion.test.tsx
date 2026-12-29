import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { TicketDiscussion, highlightDescriptionAnswers } from '@/components/tickets/TicketDiscussion';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { useToast } from '@/components/ui/Toast/Toast';
import type { TicketData } from '@/components/tickets/types';

jest.mock('@/hooks/useTicketService');
jest.mock('@/hooks/useUserSession');
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
}));
const mockSendMentionNotifications = jest.fn().mockResolvedValue({});
jest.mock('@/hooks/useMentionSuggestions', () => ({
  useMentionNotifications: () => ({
    sendMentionNotifications: mockSendMentionNotifications,
  }),
}));
jest.mock('@/lib/datadog', () => ({
  trackDatadogAction: jest.fn(),
}));

jest.mock('@/components/tickets/CommentInput', () => ({
  CommentInput: ({ onSubmit, disableMentions, accountType }: any) => (
    <div data-testid="comment-input">
      <button onClick={() => onSubmit('<p>New public comment</p>', false, []).catch(() => {})}>
        Submit Public Comment
      </button>
      <button onClick={() => onSubmit('<p>New internal note</p>', true, []).catch(() => {})}>
        Submit Internal Note
      </button>
      <button onClick={() => onSubmit('<p><img src="data:image/png;base64,abc" alt="screenshot.png" /></p>', false, []).catch(() => {})}>
        Submit Image Comment
      </button>
      <button onClick={() => onSubmit('<p><img src="/api/jira/attachments/att-existing" alt="already.png" /></p>', false, []).catch(() => {})}>
        Submit Existing Proxy Comment
      </button>
      <button onClick={() => onSubmit('<p><img src="/api/jira/attachments/att-external" alt="external.png" /></p>', false, []).catch(() => {})}>
        Submit External Proxy Comment
      </button>
      <button
        onClick={() =>
          onSubmit(
            '<p>' +
              '<img src="data:image/png;base64,AAA" alt="dup.png" />' +
              '<img src="data:image/png;base64,BBB" alt="dup.png" />' +
              '<img src="data:image/png;base64,CCC" alt="image.png" />' +
              '<img src="data:image/png;base64,DDD" alt="note.heic" />' +
              '<img src="blob:http://localhost/fail" alt="fail.png" />' +
              '<img src="https://example.com/skip.png" alt="skip.png" />' +
              '<span data-mention="Alice" data-user-id="u1">@Alice</span>' +
            '</p>',
            false,
            [{ id: 'std-1', name: 'doc.txt', file: new File(['hi'], 'doc.txt', { type: 'text/plain' }), isInline: false }]
          ).catch(() => {})
        }
      >
        Submit Complex Comment
      </button>
    </div>
  ),
}));

jest.mock('@/components/ui/Select/Select', () => ({
  Select: ({ value, onValueChange, options }: any) => (
    <select
      data-testid="mock-select"
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {options?.map((opt: any) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  ),
}));

jest.mock('@/components/ui/RichTextEditor/RichTextEditor', () => ({
  RichTextEditor: ({ value, onChange, attachments, onAttachmentsChange }: any) => (
    <div data-testid="rich-text-editor">
      <textarea
        data-testid="rich-editor-textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button data-testid="clear-attachments" onClick={() => onAttachmentsChange?.([])}>
        Clear Attachments
      </button>
      <button
        data-testid="add-inline-and-file-attachments"
        onClick={() =>
          onAttachmentsChange?.([
            { id: 'inline-1', name: 'inline.png', isInline: true },
            { id: 'new-file-1', name: 'new.txt', file: new File(['content'], 'new.txt', { type: 'text/plain' }) },
          ])
        }
      >
        Add Attachments
      </button>
      <button data-testid="set-undefined-attachments" onClick={() => onAttachmentsChange?.(undefined)}>
        Set Undefined Attachments
      </button>
    </div>
  ),
}));

jest.mock('@/components/tickets/EvaluationAgreementModal', () => ({
  EvaluationAgreementModal: ({ isOpen, onClose, version }: any) =>
    isOpen ? (
      <div role="dialog" aria-label="Evaluation Agreement Modal">
        <span>Agreement Version: {version}</span>
        <button onClick={onClose}>Close Agreement</button>
      </div>
    ) : null,
}));

jest.mock('@/components/tickets/TrainingNDAModal', () => ({
  TrainingNDAModal: ({ isOpen, onClose, version }: any) =>
    isOpen ? (
      <div role="dialog" aria-label="Training NDA Modal">
        <span>NDA Version: {version}</span>
        <button onClick={onClose}>Close NDA</button>
      </div>
    ) : null,
}));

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
const mockAddComment = jest.fn();
const mockUpdateComment = jest.fn();
const mockUpdateTicket = jest.fn();
const mockUploadAttachments = jest.fn();

const createMockTicket = (overrides?: Partial<TicketData>): TicketData => ({
  id: 'STAR-100',
  key: 'STAR-100',
  title: 'Test Ticket for Discussion',
  status: 'Open',
  statusCategory: 'indeterminate',
  description: 'Initial ticket description content',
  messages: [
    {
      id: 'msg-1',
      author: {
        name: 'Alice Customer',
        email: 'alice@customer.com',
        initials: 'AC',
        backgroundColor: '#134E48',
        organization: 'Customer Corp',
      },
      timestamp: '2 hours ago',
      content: '<p>First external comment</p>',
      isInternal: false,
      attachments: [],
    },
    {
      id: 'msg-2',
      author: {
        name: 'Bob Agent',
        email: 'bob@agent.com',
        initials: 'BA',
        backgroundColor: '#134E48',
      },
      timestamp: '1 hour ago',
      content: '<p>Internal investigation notes</p>',
      isInternal: true,
      attachments: [
        {
          id: 'att-1',
          name: 'debug-log.txt',
          url: 'https://example.com/debug-log.txt',
          createdAt: '2026-11-10T00:00:00Z',
        },
      ],
    },
    {
      id: 'msg-3',
      author: {
        name: 'Charlie Customer',
        email: 'charlie@customer.com',
        initials: 'CC',
      },
      timestamp: '30 mins ago',
      content: 'charlie@customer.com accepted the Software Evaluation Agreement on Nov 10, 2026 (Agreement Version: 2.1)',
      isInternal: false,
      attachments: [],
    },
    {
      id: 'msg-4',
      author: {
        name: 'Dana Support',
        email: 'dana@agent.com',
        initials: 'DS',
      },
      timestamp: '15 mins ago',
      content: 'Here is the S3 file: [[S3_ATTACHMENT|specs.pdf|https://s3.amazonaws.com/bucket/specs.pdf]]',
      isInternal: false,
      attachments: [],
    },
  ],
  attachments: [],
  ...overrides,
});

describe('TicketDiscussion Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    Object.defineProperty(global.Image.prototype, 'src', {
      set(src) {
        this.width = 100;
        this.height = 100;
        setTimeout(() => {
          this.onload?.();
        }, 0);
      },
    });

    window.fetch = global.fetch = jest.fn().mockImplementation(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ success: true }),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
        blob: () => Promise.resolve(new Blob(['test'], { type: 'image/png' })),
      })
    );

    (useToast as jest.Mock).mockReturnValue({ showToast: mockShowToast });
    (useTicketService as jest.Mock).mockReturnValue({
      addComment: mockAddComment.mockResolvedValue({ success: true }),
      updateComment: mockUpdateComment.mockResolvedValue({ success: true }),
      updateTicket: mockUpdateTicket.mockResolvedValue({ success: true }),
      uploadAttachments: mockUploadAttachments.mockResolvedValue({
        results: [{ success: true, data: { id: 'att-new', filename: 'diagram.png' } }],
      }),
      uploadProgress: 0,
      isUploading: false,
    });
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        name: 'Bob Agent',
        email: 'bob@agent.com',
        accountType: 'atlassian',
        accountId: 'acc-bob',
      },
    });
  });

  it('renders description, comments, and action buttons for agent', () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText('Initial ticket description content')).toBeInTheDocument();
    expect(screen.getByText('Comments')).toBeInTheDocument();
    expect(screen.getByText('First external comment')).toBeInTheDocument();
    expect(screen.getByText('Internal investigation notes')).toBeInTheDocument();
    expect(screen.getByText('Internal Reply')).toBeInTheDocument();
  });

  it('styles only the answers in "Question: answer" description lines', () => {
    const question = 'Designing, developing, production, stockpiling or using chemical or biological weapons, or precursors.';
    const ticket = createMockTicket({
      description:
        `<h3 class="font-medium">Customer</h3>` +
        `<ul class="list-disc pl-5 mb-2"><li><p class="mb-2">${question}: Yes</p></li></ul>` +
        `<p class="mb-2">Trade Compliance contact: Rinu, HR  +91 98546130<br />Purpose of use: Research: CPU evaluation</p>`,
    });
    render(<TicketDiscussion ticket={ticket} />);

    const description = screen.getByText('Customer').parentElement as HTMLElement;
    const answers = Array.from(description.querySelectorAll('span.text-neutral-900')).map((el) => el.textContent);
    expect(answers).toEqual(['Yes', 'Rinu, HR  +91 98546130', 'Research: CPU evaluation']);
    expect(description.querySelector('span.text-neutral-900')).toHaveClass('dark:text-neutral-800');
  });

  it('allows agent to edit ticket description and save it successfully', async () => {
    const onRefresh = jest.fn();
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} onRefresh={onRefresh} />);

    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const textarea = screen.getByTestId('rich-editor-textarea');
    expect(textarea).toBeInTheDocument();
    fireEvent.change(textarea, { target: { value: '<p>Updated description text</p>' } });

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalledWith(
        'STAR-100',
        expect.objectContaining({
          fields: expect.objectContaining({
            description: expect.any(Object),
          }),
        })
      );
    });

    expect(mockShowToast).toHaveBeenCalledWith('Description updated successfully', 'success');
    expect(onRefresh).toHaveBeenCalled();
  });

  it('shows error toast when saving an empty description', async () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const textarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(textarea, { target: { value: '' } });

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(mockShowToast).toHaveBeenCalledWith('Description should not be empty', 'error');
    expect(mockUpdateTicket).not.toHaveBeenCalled();
  });

  it('cancels description editing and restores original text', () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    expect(screen.queryByTestId('rich-editor-textarea')).not.toBeInTheDocument();
    expect(screen.getByText('Initial ticket description content')).toBeInTheDocument();
  });

  it('submits a new public comment successfully', async () => {
    const onRefresh = jest.fn();
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} onRefresh={onRefresh} />);

    const submitBtn = screen.getByText('Submit Public Comment');
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalledWith(
        'STAR-100',
        expect.stringContaining('New public comment'),
        [],
        true,
        [],
        []
      );
    });

    expect(mockShowToast).toHaveBeenCalledWith('Message sent successfully!', 'success');
    expect(onRefresh).toHaveBeenCalled();
  });

  it('handles addComment API failure with error toast', async () => {
    mockAddComment.mockRejectedValueOnce(new Error('Network error on comment'));
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const submitBtn = screen.getByText('Submit Public Comment');
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Network error on comment', 'error');
    });
  });

  it('allows author to edit their internal comment', async () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    // In msg-2, Bob Agent is author and message is internal
    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    // Description has title "Edit Request", comment has text "Edit"
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const textarea = screen.getByTestId('rich-editor-textarea');
    expect(textarea).toBeInTheDocument();
    fireEvent.change(textarea, { target: { value: '<p>Updated internal notes</p>' } });

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalledWith(
        'STAR-100',
        'msg-2',
        expect.stringContaining('Updated internal notes'),
        expect.any(Array),
        expect.any(Array),
        expect.any(Array),
        expect.any(Array),
        expect.any(Array)
      );
    });

    expect(mockShowToast).toHaveBeenCalledWith('Comment updated successfully', 'success');
  });

  it('cancels comment editing', () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    expect(screen.queryByTestId('rich-editor-textarea')).not.toBeInTheDocument();
    expect(screen.getByText('Internal investigation notes')).toBeInTheDocument();
  });

  it('filters comments by internal and external visibility', () => {
    const ticket = createMockTicket();
    const { container } = render(<TicketDiscussion ticket={ticket} />);

    expect(screen.getByText('First external comment')).toBeInTheDocument();
    expect(screen.getByText('Internal investigation notes')).toBeInTheDocument();

    const selects = container.querySelectorAll('select');
    // First select is the visibility filter
    fireEvent.change(selects[0], { target: { value: 'internal' } });

    expect(screen.queryByText('First external comment')).not.toBeInTheDocument();
    expect(screen.getByText('Internal investigation notes')).toBeInTheDocument();

    fireEvent.change(selects[0], { target: { value: 'public' } });
    expect(screen.getByText('First external comment')).toBeInTheDocument();
    expect(screen.queryByText('Internal investigation notes')).not.toBeInTheDocument();
  });

  it('sorts comments by oldest and newest', () => {
    const ticket = createMockTicket();
    const { container } = render(<TicketDiscussion ticket={ticket} />);

    const selects = container.querySelectorAll('select');
    // Second select is the sort order
    fireEvent.change(selects[1], { target: { value: 'oldest' } });

    expect(screen.getByText('First external comment')).toBeInTheDocument();
  });

  it('opens Evaluation Agreement Modal when agreement link is clicked', () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const agreementLink = screen.getByRole('button', { name: 'Software Evaluation Agreement' });
    expect(agreementLink).toBeInTheDocument();

    fireEvent.click(agreementLink);

    expect(screen.getByRole('dialog', { name: 'Evaluation Agreement Modal' })).toBeInTheDocument();
    expect(screen.getByText('Agreement Version: 2.1')).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: 'Close Agreement' });
    fireEvent.click(closeBtn);

    expect(screen.queryByRole('dialog', { name: 'Evaluation Agreement Modal' })).not.toBeInTheDocument();
  });

  it('processes S3 attachment markers in message content and displays download button', () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    expect(screen.getByText('specs.pdf')).toBeInTheDocument();
    expect(screen.queryByText(/\[\[S3_ATTACHMENT/)).not.toBeInTheDocument();
  });

  it('hides CommentInput and comment editing for read-only agent accounts', () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        name: 'Observer',
        email: 'observer@agent.com',
        accountType: 'readonlyagent',
      },
    });

    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    expect(screen.queryByTestId('comment-input')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Edit Request')).not.toBeInTheDocument();
  });

  it('hides edit actions when ticket is closed', () => {
    const ticket = createMockTicket({
      description: '',
      status: 'Closed',
      statusCategory: 'done',
    });
    render(<TicketDiscussion ticket={ticket} />);

    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('renders empty state when there are no comments', () => {
    const ticket = createMockTicket({
      messages: [],
    });
    render(<TicketDiscussion ticket={ticket} />);

    expect(screen.getByText('No comments exist yet.')).toBeInTheDocument();
  });

  it('handles load more comments when more than 5 comments exist', async () => {
    const manyMessages = Array.from({ length: 8 }, (_, i) => ({
      id: `msg-${i + 1}`,
      author: {
        name: `User ${i + 1}`,
        email: `user${i + 1}@example.com`,
        initials: `U${i + 1}`,
      },
      timestamp: `${i + 1} hours ago`,
      content: `<p>Comment number ${i + 1}</p>`,
      isInternal: false,
      attachments: [],
    }));

    const ticket = createMockTicket({ messages: manyMessages });
    render(<TicketDiscussion ticket={ticket} />);

    const loadMoreBtn = screen.getByRole('button', { name: /Load more comments/i });
    expect(loadMoreBtn).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(loadMoreBtn);
    });

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Load more comments/i })).not.toBeInTheDocument();
    }, { timeout: 3000 });
  });

  it('handles description edit with inline images, confirms modal, and calls updateTicket', async () => {
    const onRefresh = jest.fn();
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} onRefresh={onRefresh} />);

    // Click Description Edit button
    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const editor = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(editor, {
      target: {
        value: '<p>Updated description</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="diagram.png" />',
      },
    });

    // Click Save -> opens confirmation modal for external attachments
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    // Confirm Modal appears
    const confirmBtn = await screen.findByRole('button', { name: 'Yes, attach' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockUploadAttachments).toHaveBeenCalled();
      expect(mockUpdateTicket).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith('Description updated successfully', 'success');
      expect(onRefresh).toHaveBeenCalled();
    });
  });

  it('cancels description upload confirmation modal', async () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const editor = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(editor, {
      target: {
        value: '<p>Updated description</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="diagram.png" />',
      },
    });

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(saveBtn);

    // Cancel modal
    const cancelButtons = await screen.findAllByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelButtons[cancelButtons.length - 1]);

    expect(mockUploadAttachments).not.toHaveBeenCalled();
    expect(mockUpdateTicket).not.toHaveBeenCalled();
  });

  it('handles comment submission with inline images', async () => {
    const onRefresh = jest.fn();
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} onRefresh={onRefresh} />);

    const submitImgBtn = screen.getByText('Submit Image Comment');
    await act(async () => {
      fireEvent.click(submitImgBtn);
    });

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith('Message sent successfully!', 'success');
    });
  });

  it('handles comment edit with inline images, uploads them, and calls updateComment', async () => {
    const ticket = createMockTicket();
    render(<TicketDiscussion ticket={ticket} />);

    // Click Edit on Bob Agent's comment
    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const editor = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(editor, {
      target: {
        value: '<p>Updated internal notes with inline</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="edit-diag.png" />',
      },
    });

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith('Comment updated successfully', 'success');
    });
  });

  it('handles image click in message to open lightbox and closes lightbox on button click or Escape', async () => {
    const ticket = createMockTicket({
      messages: [
        {
          id: 'msg-img',
          author: { name: 'Alice', email: 'alice@customer.com', initials: 'AC' },
          timestamp: 'Just now',
          content: '<p>Here is image:</p><img src="https://example.com/screenshot.png" alt="screenshot" />',
          isInternal: false,
          attachments: [],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Click image to open lightbox
    const imgElement = screen.getByAltText('screenshot');
    fireEvent.click(imgElement);

    // Lightbox image should appear
    await waitFor(() => {
      expect(screen.getByAltText('Zoomed inline image')).toBeInTheDocument();
    });

    // Close via Escape key
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByAltText('Zoomed inline image')).not.toBeInTheDocument();
    });
  });

  it('handles comment edit API failure with error toast', async () => {
    mockUpdateComment.mockResolvedValueOnce({ success: false, message: 'Update failed on backend' });

    const ticket = createMockTicket({
      messages: [
        {
          id: 'msg-fail',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>Initial content</p>',
          isInternal: true,
          attachments: [],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Click edit button for the comment (not description)
    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Update failed on backend', 'error');
    });
  });

  it('triggers sendMentionNotifications and onAttachmentsRemoved when editing comment with mentions and removing attachments', async () => {
    mockUpdateComment.mockResolvedValueOnce({ success: true, data: {} });
    const mockOnAttachmentsRemoved = jest.fn();
    const mockOnRefresh = jest.fn();

    const ticket = createMockTicket({
      messages: [
        {
          id: 'msg-mention',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>Old content</p>',
          isInternal: true,
          attachments: [{ id: 'att-old-1', name: 'old_doc.pdf' }],
        },
      ],
    });

    render(
      <TicketDiscussion
        ticket={ticket}
        onAttachmentsRemoved={mockOnAttachmentsRemoved}
        onRefresh={mockOnRefresh}
      />
    );

    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const textarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(textarea, {
      target: { value: '<p>Hello <span data-mention-id="user-456">@Alice</span></p>' },
    });

    const clearAttachmentsBtn = screen.getByTestId('clear-attachments');
    fireEvent.click(clearAttachmentsBtn);

    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalled();
      expect(mockOnAttachmentsRemoved).toHaveBeenCalledWith(['att-old-1']);
      expect(mockOnRefresh).toHaveBeenCalled();
    });
  });

  it('handles description edit with existing and external proxy attachment URLs', async () => {
    mockUpdateTicket.mockResolvedValueOnce({ success: true });
    // Mock fetch for proxy image
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['fake image bytes'], { type: 'image/png' }),
      arrayBuffer: async () => new ArrayBuffer(8),
    } as any);

    const ticket = createMockTicket({
      attachments: [{ id: 'att-existing', name: 'already.png' }],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Click description edit button
    const editBtn = screen.getAllByRole('button', { name: 'Edit' })[0];
    fireEvent.click(editBtn);

    const textarea = screen.getByTestId('rich-editor-textarea');
    // Content has an existing proxy image (should be skipped) and an external one (should be fetched)
    fireEvent.change(textarea, {
      target: {
        value: '<p><img src="/api/jira/attachments/att-existing" alt="already.png" /><img src="/api/jira/attachments/att-external" alt="external.png" /></p>',
      },
    });

    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    // Confirmation modal should appear for external image
    expect(screen.getByText(/Yes, attach/i)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByText(/Yes, attach/i));
    });

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('handles comment submission with existing and external proxy images', async () => {
    mockAddComment.mockResolvedValueOnce({ success: true });
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['fake proxy bytes'], { type: 'image/png' }),
    } as any);

    const ticket = createMockTicket({
      attachments: [{ id: 'att-existing', name: 'already.png' }],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Submit existing proxy comment
    const existingProxyBtn = screen.getByText('Submit Existing Proxy Comment');
    await act(async () => {
      fireEvent.click(existingProxyBtn);
    });

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalled();
    });

    // Submit external proxy comment
    const externalProxyBtn = screen.getByText('Submit External Proxy Comment');
    await act(async () => {
      fireEvent.click(externalProxyBtn);
    });

    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalledTimes(2);
    });
  });

  it('preserves existing S3 attachments when editing comment', async () => {
    mockUpdateComment.mockResolvedValueOnce({ success: true, data: {} });

    const ticket = createMockTicket({
      messages: [
        {
          id: 'msg-s3',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>S3 content</p>',
          isInternal: true,
          attachments: [
            { id: 's3-doc-1', name: 'data.zip', url: 'https://bucket.s3.amazonaws.com/data.zip' },
          ],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} />);

    const commentEditBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(commentEditBtns[commentEditBtns.length - 1]);

    const textarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(textarea, { target: { value: '<p>Updated S3 content</p>' } });

    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalledWith(
        'STAR-100',
        'msg-s3',
        expect.stringContaining('[[S3_ATTACHMENT|data.zip|https://bucket.s3.amazonaws.com/data.zip]]'),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything()
      );
    });
  });

  it('renders agreement acceptance without explicit version, handles Upload aborted, and deduplicates inline images on comment edit', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['img'], { type: 'image/png' }),
      arrayBuffer: async () => new ArrayBuffer(8),
    } as any);

    mockAddComment.mockResolvedValueOnce({ success: false, message: 'Upload aborted' });
    mockUpdateComment.mockResolvedValueOnce({ success: true });

    const ticket = createMockTicket({
      attachments: [{ id: 'att-existing', name: 'already.png' }],
      messages: [
        {
          id: 'msg-agree-nover',
          author: { name: 'System', email: 'sys@mips.com', initials: 'SY' },
          timestamp: 'Just now',
          content: 'alice@customer.com accepted the Software Evaluation Agreement on 2026-01-01 10:05 UTC',
          isInternal: false,
          attachments: [],
        },
        {
          id: 'msg-edit-blob',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>Original text</p>',
          isInternal: true,
          attachments: [
            { id: 'att-std-1', name: 'spec.pdf', url: '/api/jira/attachments/att-std-1' },
          ],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // 1. Click agreement link without version string
    fireEvent.click(screen.getByRole('button', { name: 'Software Evaluation Agreement' }));

    // 2. Submit comment that returns Upload aborted (early return, no error toast)
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Internal Note'));
    });

    // 3. Edit msg-edit-blob with colliding alt="already.png" and a blob: image
    const editBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editBtns[editBtns.length - 1]);

    const textarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(textarea, {
      target: {
        value: '<p><img src="data:image/png;base64,AAAA" alt="already.png" /><img src="blob:http://localhost/123" alt="" /></p>',
      },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });

    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalled();
    });
  });

  it('handles colliding inline image names & mention notification errors on add/edit, kept Jira attachment IDs, and lightbox backdrop click', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['img'], { type: 'image/png' }),
      arrayBuffer: async () => new ArrayBuffer(8),
    } as any);
    mockAddComment.mockResolvedValue({ success: true });
    mockUpdateComment.mockResolvedValue({ success: true });

    const ticket = createMockTicket({
      attachments: [{ id: 'att-dup', filename: 'dup.png' }],
      messages: [
        {
          id: 'msg-img-edit',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>Look: <img src="/api/jira/attachments/att-orig-1" alt="orig.png" /> and <img src="/api/jira/attachments/att-kept-1" alt="kept.png" /></p>',
          isInternal: true,
          attachments: [],
        },
      ],
    });

    const { container } = render(<TicketDiscussion ticket={ticket} />);

    // 1. Open lightbox by clicking message image, then click backdrop to close
    const msgImg = container.querySelector('img[src="/api/jira/attachments/att-orig-1"]') as HTMLElement;
    if (msgImg) {
      fireEvent.click(msgImg);
      const backdrop = container.querySelector('.fixed.inset-0') as HTMLElement;
      if (backdrop) fireEvent.click(backdrop);
    }

    // 2. Submit comment
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Public Comment'));
    });
    await waitFor(() => {
      expect(mockAddComment).toHaveBeenCalled();
    });

    // 3. Edit msg-img-edit keeping /api/jira/attachments/att-kept-1 and adding mention
    const editBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editBtns[editBtns.length - 1]);
    fireEvent.change(screen.getByTestId('rich-editor-textarea'), {
      target: {
        value: '<p><img src="/api/jira/attachments/att-kept-1" alt="kept.png" /><span data-user-id="u2">@Bob</span></p>',
      },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });
    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalled();
    });
  });

  it('covers description Read Full/Less, oversized/HEIC/failing inline images, array upload result, and updateTicket error', async () => {
    const origScrollHeight = Object.getOwnPropertyDescriptor(HTMLDivElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLDivElement.prototype, 'scrollHeight', { configurable: true, value: 500 });

    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes('fail')) return Promise.reject(new Error('fetch failed'));
      return Promise.resolve({
        blob: async () => new Blob(['img'], { type: 'image/png' }),
        arrayBuffer: async () => new ArrayBuffer(8),
      });
    }) as any;

    // 1. Render with long description, links, and malformed S3 URL
    const ticket = createMockTicket({
      description: '<p>Very long description</p>',
      messages: [
        {
          id: 'msg-links',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p>See [[S3_ATTACHMENT|bad.txt|not a url s3.amazonaws.com]]</p>',
          isInternal: true,
          attachments: [],
          links: [{ id: 'lnk-1', label: 'Docs', url: 'https://example.com/docs' }],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Read Full / Read Less
    const readFullBtn = await screen.findByRole('button', { name: 'Read Full' });
    fireEvent.click(readFullBtn);
    expect(screen.getByRole('button', { name: 'Read Less' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read Less' }));

    // Link rendered
    expect(screen.getByText('Docs')).toBeInTheDocument();

    // Edit description with: external img (line 128), duplicate alt, generic alt, heic img, and failing fetch img
    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editButtons[0]);

    const textarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(textarea, {
      target: {
        value:
          '<p>' +
          '<img src="https://example.com/ext.png" alt="ext.png" />' +
          '<img src="data:image/png;base64,AAA" alt="chart.png" />' +
          '<img src="data:image/png;base64,BBB" alt="chart.png" />' +
          '<img src="data:image/png;base64,CCC" alt="image.png" />' +
          '<img src="data:image/png;base64,DDD" alt="photo.heic" />' +
          '<img src="blob:http://localhost/fail" alt="fail.png" />' +
          '</p>',
      },
    });

    // Save -> opens confirm modal
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    const confirmBtn = await screen.findByRole('button', { name: 'Yes, attach' });

    // Array upload result + updateTicket rejection
    mockUploadAttachments.mockResolvedValueOnce([{ id: 'att-arr-1', filename: 'chart.png' }]);
    mockUpdateTicket.mockRejectedValueOnce(new Error('Update failed'));

    await act(async () => {
      fireEvent.click(confirmBtn);
    });
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Update failed', 'error');
    });

    // Retry with object-wrapped array fallback (lines 307-308) and success
    mockUploadAttachments.mockResolvedValueOnce({ customList: [{ id: 'att-arr-2', filename: 'chart.png' }] });
    mockUpdateTicket.mockResolvedValueOnce({ success: true });

    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    const confirmBtn2 = await screen.findByRole('button', { name: 'Yes, attach' });
    await act(async () => {
      fireEvent.click(confirmBtn2);
    });
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Description updated successfully', 'success');
    });

    if (origScrollHeight) {
      Object.defineProperty(HTMLDivElement.prototype, 'scrollHeight', origScrollHeight);
    } else {
      delete (HTMLDivElement.prototype as any).scrollHeight;
    }
  });

  it('covers comment empty edit validation, lightbox close button, mentions, HEIC/failing images, and abort/error paths', async () => {
    global.fetch = jest.fn().mockImplementation((url: string) => {
      if (url.includes('fail')) return Promise.reject(new Error('fetch failed'));
      return Promise.resolve({
        blob: async () => new Blob(['img'], { type: 'image/png' }),
        arrayBuffer: async () => new ArrayBuffer(8),
      });
    }) as any;

    const ticket = createMockTicket({
      messages: [
        {
          id: 'msg-1',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA' },
          timestamp: 'Just now',
          content: '<p><img src="/api/jira/attachments/att-1" alt="pic.png" /></p>',
          isInternal: true,
          attachments: [],
        },
      ],
    });

    const { container } = render(<TicketDiscussion ticket={ticket} />);

    // 1. Open lightbox and click close button (line 1039)
    const msgImg = container.querySelector('img[src="/api/jira/attachments/att-1"]') as HTMLElement;
    fireEvent.click(msgImg);
    const lightboxBackdrop = container.querySelector('.fixed.inset-0') as HTMLElement;
    const closeBtn = lightboxBackdrop.querySelector('button') as HTMLElement;
    fireEvent.click(closeBtn);
    expect(container.querySelector('.fixed.inset-0')).not.toBeInTheDocument();

    // 2. Edit comment to empty -> error toast (lines 1324-1325)
    const editBtns = screen.getAllByRole('button', { name: 'Edit' });
    fireEvent.click(editBtns[editBtns.length - 1]);
    fireEvent.change(screen.getByTestId('rich-editor-textarea'), { target: { value: '<p></p>' } });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(mockShowToast).toHaveBeenCalledWith('Comment should not be empty', 'error');

    // 3. Edit comment with HEIC, failing fetch, and valid mention (lines 726-729, 737, 815-823)
    mockUpdateComment.mockResolvedValueOnce({ success: true });
    fireEvent.change(screen.getByTestId('rich-editor-textarea'), {
      target: {
        value:
          '<p>' +
          '<img src="data:image/png;base64,AAA" alt="edit.heic" />' +
          '<img src="blob:http://localhost/fail" alt="fail.png" />' +
          '<span data-mention="Bob" data-user-id="u2">@Bob</span>' +
          '</p>',
      },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });
    await waitFor(() => {
      expect(mockUpdateComment).toHaveBeenCalled();
    });

    // 4. addComment returns { success: false, message: 'Server err' } (line 571)
    mockAddComment.mockResolvedValueOnce({ success: false, message: 'Server err' });
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Public Comment'));
    });
    expect(mockShowToast).toHaveBeenCalledWith('Server err', 'error');

    // 5. addComment rejects with 'Upload aborted' (line 575)
    mockAddComment.mockRejectedValueOnce(new Error('Upload aborted'));
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Public Comment'));
    });

    // 6. Complex comment with duplicate/generic/HEIC/failing inline images, standard file, and mention
    mockAddComment.mockResolvedValueOnce({ success: true });
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Complex Comment'));
    });
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Message sent successfully!', 'success');
    });
  });

  it('covers mention failure and attachment handling on comment edit', async () => {
    mockUpdateComment.mockResolvedValue({ success: true, data: {} });

    const ticket = createMockTicket({
      description: '',
      messages: [
        {
          id: 'msg-final-1',
          author: { name: 'Bob Agent', email: 'bob@agent.com' },
          timestamp: 'Just now',
          content: '<p>Editable message</p>',
          isInternal: true,
          attachments: [
            { id: 's3-att-1', name: 's3file.pdf', url: 'https://s3.amazonaws.com/s3file.pdf' } as any,
            { id: 'att-std-1', name: 'std.pdf', url: 'https://example.com/std.pdf' } as any,
          ],
        },
      ],
    });

    render(<TicketDiscussion ticket={ticket} onRefresh={jest.fn()} />);

    // 0. Mention failure on add comment (line 566)
    mockAddComment.mockResolvedValueOnce({ success: true });
    mockSendMentionNotifications.mockRejectedValueOnce(new Error('fail add mention'));
    await act(async () => {
      fireEvent.click(screen.getByText('Submit Complex Comment'));
    });
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Message sent successfully!', 'success');
    });

    // 1. Mention failure on edit comment (line 828)
    mockSendMentionNotifications.mockRejectedValueOnce(new Error('fail edit mention'));
    const editBtn = screen.getByRole('button', { name: 'Edit' });
    fireEvent.click(editBtn);
    fireEvent.change(screen.getByTestId('rich-editor-textarea'), {
      target: { value: '<p><span data-mention="Carol" data-user-id="u99">@Carol</span></p>' },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });
    await waitFor(() => expect(mockUpdateComment).toHaveBeenCalled());

    // 2. Edit comment with inline and new file attachments (lines 609, 613)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByTestId('add-inline-and-file-attachments'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    });
    await waitFor(() => expect(mockUpdateComment).toHaveBeenCalledTimes(2));
  });

  it('rejects oversized inline images when editing description', async () => {
    const originalFetch = global.fetch;
    const originalFile = global.File;

    global.fetch = jest.fn().mockResolvedValue({
      blob: async () => new Blob(['x'], { type: 'image/png' }),
    }) as any;

    global.File = class MockFile extends originalFile {
      constructor(bits: any, name: string, options?: any) {
        super(bits, name, options);
        Object.defineProperty(this, 'size', { value: 150 * 1024 * 1024 });
      }
    } as any;

    const ticket = createMockTicket({
      description: 'Initial description',
      attachments: [{ id: 'att-existing', name: 'already.png' }],
    });

    render(<TicketDiscussion ticket={ticket} />);

    // Click description edit button
    const editBtn = screen.getByTitle('Edit Request');
    fireEvent.click(editBtn);

    const descTextarea = screen.getByTestId('rich-editor-textarea');
    fireEvent.change(descTextarea, {
      target: { value: '<p><img src="/api/jira/attachments/att-external" alt="external.png" /></p>' },
    });

    // Trigger Save
    const saveDescBtn = screen.getByRole('button', { name: /^Save$/i });
    fireEvent.click(saveDescBtn);

    // Confirm dialog opens
    const confirmBtn = await screen.findByText(/Yes, attach/i);
    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('File size should be less than 100MB'),
      'error'
    );

    global.fetch = originalFetch;
    global.File = originalFile;
  });

  it('sanitizes XSS payloads in ticket description and comments while preserving safe formatting', () => {
    const dirtyHtml = '<p>Question: <strong>Safe answer</strong><script>alert(1)</script><img src="x" onerror="alert(2)" /></p>';
    const highlighted = highlightDescriptionAnswers(dirtyHtml);
    expect(highlighted).toContain('<span class="text-neutral-900 dark:text-neutral-800"><strong>Safe answer</strong><img src="x"></span>');
    expect(highlighted).not.toContain('<script>');
    expect(highlighted).not.toContain('onerror');

    const ticket = createMockTicket({
      description: '<p>Label: <strong>Safe description detail</strong><script>window.__descXss=1</script><img src="x" onerror="window.__descImg=1" /></p>',
      messages: [
        {
          id: 'msg-xss',
          author: { name: 'Bob Agent', email: 'bob@agent.com', initials: 'BA', backgroundColor: '#134E48' },
          timestamp: 'Just now',
          content: '<p><em>Comment text</em><style>body{display:none}</style><a href="javascript:alert(1)">Bad link</a><img src="y" onerror="alert(3)" /></p>',
          isInternal: false,
          attachments: [],
        },
      ],
    });

    const { container } = render(<TicketDiscussion ticket={ticket} />);

    expect(screen.getByText('Safe description detail')).toBeInTheDocument();
    expect(screen.getByText('Comment text')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('style')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('renders Non-Disclosure Agreement as a clickable link that opens TrainingNDAModal', () => {
    const ticketWithNdaComment = createMockTicket({
      messages: [
        {
          id: 'nda-msg-1',
          author: { name: 'Jane Doe', email: 'jane.doe@example.com', initials: 'JD', backgroundColor: '#2563EB' },
          timestamp: '2026-12-09',
          content:
            'jane.doe@example.com accepted the Non-Disclosure Agreement on Dec 9, 2026, 10:00:00 AM GMT+5:30 (Agreement Version: Dec 7, 2026)',
        },
      ],
    });

    render(<TicketDiscussion ticket={ticketWithNdaComment} />);

    const ndaLink = screen.getByRole('button', { name: 'Non-Disclosure Agreement' });
    fireEvent.click(ndaLink);

    expect(screen.getByRole('dialog', { name: 'Training NDA Modal' })).toBeInTheDocument();
    expect(screen.getByText('NDA Version: Dec 7, 2026')).toBeInTheDocument();
  });
});
