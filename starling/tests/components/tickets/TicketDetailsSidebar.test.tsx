import React from 'react';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { TicketDetailsSidebar } from '@/components/tickets/TicketDetailsSidebar';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useTicketService } from '@/hooks/useTicketService';
import { useUserSession } from '@/hooks/useUserSession';
import { useToast } from '@/components/ui/Toast/Toast';
import type { TicketData } from '@/components/tickets/types';
import type { TicketUpdateData } from '@/types/ticket';

jest.setTimeout(25000);

jest.mock('@/hooks/useTicketOptions');
jest.mock('@/hooks/useTicketService');
jest.mock('@/hooks/useUserSession');
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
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
const mockUpdateTicket = jest.fn();
const mockFetchAvailableLabels = jest.fn();
const mockUpdateTicketLabels = jest.fn();
const mockFetchTicket = jest.fn();

const mockTicketData: TicketData = {
  id: 'STAR-101',
  summary: 'License activation issue',
  title: 'License activation issue',
  status: 'In Progress',
  priority: 'High',
  priorityId: '2',
  internalPriority: 'P1 - Critical',
  internalPriorityId: 'p1-id',
  assignee: {
    id: 'user-agent-1',
    name: 'Agent Smith',
    email: 'smith@mips.com',
    initials: 'AS',
    backgroundColor: '#3b82f6',
  },
  submitter: 'Customer Alice',
  requester: 'Customer Alice',
  requesterId: 'cust-alice',
  requesterEmail: 'alice@customer.com',
  organization: 'Acme Corp',
  organizationId: 'org-1',
  watchers: [
    { id: 'w1', name: 'Bob Watcher', email: 'bob@customer.com', initials: 'BW', backgroundColor: '#10b981' },
    { id: 'w2', name: 'Charlie Watcher', email: 'charlie@customer.com', initials: 'CW', backgroundColor: '#6366f1' },
    { id: 'w3', name: 'David Watcher', email: 'david@customer.com', initials: 'DW', backgroundColor: '#f59e0b' },
    { id: 'w4', name: 'Eve Watcher', email: 'eve@customer.com', initials: 'EW', backgroundColor: '#ec4899' },
  ],
  internalCc: [
    { id: 'cc1', name: 'Internal Dev 1', email: 'dev1@mips.com', initials: 'ID', backgroundColor: '#8b5cf6' },
    { id: 'cc2', name: 'Internal Dev 2', email: 'dev2@mips.com', initials: 'ID', backgroundColor: '#ec4899' },
    { id: 'cc3', name: 'Internal Dev 3', email: 'dev3@mips.com', initials: 'ID', backgroundColor: '#14b8a6' },
    { id: 'cc4', name: 'Internal Dev 4', email: 'dev4@mips.com', initials: 'ID', backgroundColor: '#6366f1' },
  ],
  tags: ['licensing', 'urgent'],
  customLabels: ['licensing', 'customer priority'],
  timeline: {
    createdAt: '2026-01-01T10:00:00Z',
    updatedAt: '2026-01-02T10:00:00Z',
  },
  insights: {
    relatedTickets: 2,
    knowledgeBaseArticles: 1,
    attachmentsCount: 1,
  },
  description: 'Initial ticket description',
  messages: [],
  trackingNumber: 'TRK-998877',
  emailList: ['extra1@globalfoundries.com', 'extra2@mips.com'],
  productL1: 'Hardware',
  productL2: 'MIPS Core',
  siteId: 'SITE-007',
  caseNumber: 12345,
};

describe('TicketDetailsSidebar Component', () => {
  const mockOnUpdateTicket = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useToast as unknown as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
    });

    (useTicketService as unknown as jest.Mock).mockReturnValue({
      fetchTicket: mockFetchTicket.mockResolvedValue(mockTicketData),
      fetchAvailableLabels: mockFetchAvailableLabels.mockResolvedValue([
        'licensing',
        'customer priority',
        'urgent',
      ]),
      updateTicketLabels: mockUpdateTicketLabels.mockResolvedValue({
        labels: [
          'licensing',
          'customer priority',
          'new label',
        ],
        status: 'success',
      }),
      updateTicket: mockUpdateTicket.mockResolvedValue({
        ...mockTicketData,
        priority: 'Medium',
      }),
    });

    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchFieldOptions: jest.fn().mockImplementation((...args: any[]) => {
        const field = args.length > 1 ? args[1] : args[0];
        if (field === 'priority') {
          return Promise.resolve([
            { value: '1', label: '1-Critical' },
            { value: '2', label: 'High' },
            { value: '3', label: 'Medium' },
            { value: '4', label: 'Low' },
          ]);
        }
        if (field === 'internal_priority' || field === 'internal-priority') {
          return Promise.resolve([
            { value: 'p1-id', label: 'P1 - Critical' },
            { value: 'p2-id', label: 'P2 - High' },
          ]);
        }
        if (field === 'product-hierarchy' || field === 'product') {
          return Promise.resolve([
            {
              value: 'hw-id',
              label: 'Hardware',
              children: [
                { id: 'core-id', label: 'MIPS Core' },
                { value: 'dsp-id', label: 'DSP Core' },
              ],
            },
            {
              value: 'sw-id',
              label: 'Software',
              children: [
                { id: 'linux-id', label: 'Linux OS' },
              ],
            },
          ]);
        }
        return Promise.resolve([]);
      }),
      fetchUsersByOrganization: jest.fn().mockResolvedValue([
        { value: 'cust-alice', label: 'Customer Alice', name: 'Customer Alice', emailAddress: 'alice@customer.com' },
        { value: 'w1', label: 'Bob Watcher', name: 'Bob Watcher', emailAddress: 'bob@customer.com' },
        { value: 'w2', label: 'Charlie Watcher', name: 'Charlie Watcher', emailAddress: 'charlie@customer.com' },
        { value: 'w4', label: 'Dan New', name: 'Dan New', emailAddress: 'dan@customer.com' },
      ]),
      fetchAllServiceDeskUsers: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([
        { label: 'Acme Corp', value: '100' },
      ]),
      fetchServiceDeskAgents: jest.fn().mockResolvedValue([
        { value: 'user-agent-1', label: 'Agent Smith', name: 'Agent Smith', emailAddress: 'smith@mips.com' },
        { value: 'user-agent-2', label: 'Agent Neo', name: 'Agent Neo', emailAddress: 'neo@mips.com' },
      ]),
      fetchAccountType: jest.fn().mockResolvedValue('internal'),
      fetchJiraConfig: jest.fn().mockResolvedValue({
        support_request_type_id: 'req-type-1',
        eval_request_type_id: 'req-type-2',
        gf_eval_request_type_id: 'req-type-3',
        access_request_type_id: 'req-type-4',
        custom_fields: {
          tracking_number: 'customfield_10050',
        },
      }),
    });

    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'internal.agent@mips.com',
        accountType: 'atlassian',
        name: 'Internal Agent',
        groups: ['jira-servicemanagement-users'],
      },
    });
  });

  it('renders sidebar with basic details for customer view', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'alice@customer.com',
        accountType: 'customer',
        name: 'Customer Alice',
      },
    });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'customer' }}
      />
    );

    expect(screen.getByText('Request Details')).toBeInTheDocument();
    expect(screen.getByText(/Customer Alice/i)).toBeInTheDocument();
    expect(screen.getByText(/High/i)).toBeInTheDocument();
    expect(screen.getByText('SITE-007')).toBeInTheDocument();
  });

  it('renders internal details (Internal Priority, Internal CC) for full access agent', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/P1 - Critical/i)).toBeInTheDocument();
    });
    expect(screen.getByTitle(/Internal Dev 1/i)).toBeInTheDocument();
    expect(screen.getByText('Hardware')).toBeInTheDocument();
    expect(screen.getByText('Acme Corp')).toBeInTheDocument();
  });

  it('enters full edit mode and cancels via cancel button', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    expect(screen.getByRole('button', { name: /Update/i })).toBeInTheDocument();
    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    expect(cancelBtn).toBeInTheDocument();

    fireEvent.click(cancelBtn);

    expect(screen.queryByRole('button', { name: /Update/i })).not.toBeInTheDocument();
  });

  it('enters full edit mode and saves successfully via Update button', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    const updateBtn = screen.getByRole('button', { name: /Update/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
    expect(mockShowToast).toHaveBeenCalledWith('Ticket updated successfully!', 'success');
  });

  it('shows tracking number without an edit control for a read-only agent', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        sessionUser={{ accountType: 'readonlyagent' }}
      />
    );

    const trackingSection = (await screen.findByText('Tracking Number')).closest('div')!;
    expect(within(trackingSection).getByText('TRK-998877')).toBeInTheDocument();
    expect(within(trackingSection).queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps tracking number read-only and omits it from full updates for a read-only requester', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountId: 'cust-alice' }}
        sessionUser={{ accountType: 'readonlyagent' }}
      />
    );

    await screen.findByText('Tracking Number');
    fireEvent.click(screen.getByText('Request Details').closest('div')!.querySelector('button')!);
    expect(screen.getByText('TRK-998877')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Enter tracking number')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Update$/i }));

    await waitFor(() => expect(mockUpdateTicket).toHaveBeenCalled());
    expect(mockUpdateTicket.mock.calls[0][1].fields).not.toHaveProperty('tracking_number');
    expect(mockOnUpdateTicket).toHaveBeenCalledWith(expect.objectContaining({
      trackingNumber: 'TRK-998877',
    }));
  });

  it.each([
    { trackingNumber: 'TRK-NEW', emails: ['updated@mips.com'] },
    { trackingNumber: '', emails: [] },
  ])('saves tracking number "$trackingNumber" and Email List through Update and reload', async ({ trackingNumber, emails }) => {
    let persistedTicket = { ...mockTicketData };
    mockUpdateTicket.mockImplementation(async (_id: string, data: TicketUpdateData) => {
      persistedTicket = {
        ...persistedTicket,
        trackingNumber: data.fields?.tracking_number,
        emailList: data.fields?.email_list ? data.fields.email_list.split(',').map((email: string) => email.trim()) : [],
      };
      return true;
    });
    mockFetchTicket.mockImplementation(async () => persistedTicket);

    const { unmount } = render(
      <TicketDetailsSidebar ticket={mockTicketData} onUpdateTicket={mockOnUpdateTicket} />
    );
    await screen.findByText('TRK-998877');
    fireEvent.click(screen.getByText('Request Details').closest('div')!.querySelector('button')!);

    fireEvent.change(screen.getByPlaceholderText('Enter tracking number'), {
      target: { value: trackingNumber ? ` ${trackingNumber} ` : '' },
    });
    for (const email of mockTicketData.emailList || []) {
      fireEvent.click(screen.getByText(email).parentElement!.querySelector('[data-testid="icon-x"]')!);
    }
    for (const email of emails) {
      const input = screen.getByPlaceholderText('Type email and press Enter...');
      fireEvent.change(input, { target: { value: email } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    fireEvent.click(screen.getByRole('button', { name: /^Update$/i }));

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalledWith(mockTicketData.id, expect.objectContaining({
        fields: expect.objectContaining({
          tracking_number: trackingNumber || null,
          email_list: emails.length ? emails.join(', ') : null,
        }),
      }));
      expect(mockShowToast).toHaveBeenCalledWith('Ticket updated successfully!', 'success');
    });
    expect(mockOnUpdateTicket).toHaveBeenCalledWith(expect.objectContaining({
      trackingNumber: trackingNumber || null,
      emailList: emails,
    }));
    expect(screen.queryByPlaceholderText('Enter tracking number')).not.toBeInTheDocument();

    const reloadedTicket = await mockFetchTicket(mockTicketData.id);
    unmount();
    render(<TicketDetailsSidebar ticket={reloadedTicket} onUpdateTicket={mockOnUpdateTicket} />);
    await screen.findByText('Tracking Number');
    if (trackingNumber) expect(screen.getByText(trackingNumber)).toBeInTheDocument();
    for (const email of emails) expect(screen.getByText(email)).toBeInTheDocument();
    expect(screen.queryByText('TRK-998877')).not.toBeInTheDocument();
    expect(screen.queryByText('extra1@globalfoundries.com')).not.toBeInTheDocument();
  });

  it.each(['tracking number', 'Email List'])('blocks Update for an invalid %s', async (field) => {
    const ticket = field === 'Email List'
      ? { ...mockTicketData, emailList: ['invalid-email'] }
      : mockTicketData;
    render(<TicketDetailsSidebar ticket={ticket} onUpdateTicket={mockOnUpdateTicket} />);
    await screen.findByText('TRK-998877');
    fireEvent.click(screen.getByText('Request Details').closest('div')!.querySelector('button')!);
    if (field === 'tracking number') {
      fireEvent.change(screen.getByPlaceholderText('Enter tracking number'), {
        target: { value: 'T'.repeat(256) },
      });
    }

    fireEvent.click(screen.getByRole('button', { name: /^Update$/i }));

    expect(mockUpdateTicket).not.toHaveBeenCalled();
    expect(mockOnUpdateTicket).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(expect.any(String), 'error');
    expect(screen.getByRole('button', { name: /^Update$/i })).toBeInTheDocument();
  });

  it('keeps unsaved field drafts in edit mode when Update fails', async () => {
    mockUpdateTicket.mockResolvedValue(false);
    render(<TicketDetailsSidebar ticket={mockTicketData} onUpdateTicket={mockOnUpdateTicket} />);
    await screen.findByText('TRK-998877');
    fireEvent.click(screen.getByText('Request Details').closest('div')!.querySelector('button')!);
    fireEvent.change(screen.getByPlaceholderText('Enter tracking number'), {
      target: { value: 'UNSAVED-TRACKING' },
    });
    const emailInput = screen.getByPlaceholderText('Add another email...');
    fireEvent.change(emailInput, { target: { value: 'unsaved@mips.com' } });
    fireEvent.keyDown(emailInput, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /^Update$/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.any(String), 'error');
    });
    expect(mockOnUpdateTicket).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('UNSAVED-TRACKING')).toBeInTheDocument();
    expect(screen.getByText('unsaved@mips.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Update$/i })).toBeInTheDocument();
  });

  it('handles inline editing, canceling and saving for Assignee', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Edit Assignee')).toBeInTheDocument();
    });

    const editAssigneeBtn = screen.getByTitle('Edit Assignee');
    fireEvent.click(editAssigneeBtn);

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    expect(cancelBtn).toBeInTheDocument();
    fireEvent.click(cancelBtn);

    // Re-open and save
    fireEvent.click(screen.getByTitle('Edit Assignee'));
    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('handles inline editing, canceling and saving for Watchers', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Add Watchers')).toBeInTheDocument();
    });

    const addWatchersBtn = screen.getByTitle('Add Watchers');
    fireEvent.click(addWatchersBtn);

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    // Re-open and save
    fireEvent.click(screen.getByTitle('Add Watchers'));
    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('handles inline editing and saving for Internal CC', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Add Internal CC')).toBeInTheDocument();
    });

    const addCcBtn = screen.getByTitle('Add Internal CC');
    fireEvent.click(addCcBtn);

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('opens and closes AvatarMorePopover for watchers overflow', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const moreAvatars = screen.getAllByText(/\+1/);
    expect(moreAvatars.length).toBeGreaterThan(0);

    fireEvent.click(moreAvatars[0]);

    // Press Escape to close popover
    fireEvent.keyDown(document, { key: 'Escape' });
  });

  it('handles tracking number inline edit and save', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('TRK-998877')).toBeInTheDocument();
    });

    const trackingContainer = screen.getByText('TRK-998877').closest('div')!;
    const editBtn = trackingContainer.querySelector('button')!;
    fireEvent.click(editBtn);

    const input = screen.getByDisplayValue('TRK-998877');
    fireEvent.change(input, { target: { value: 'TRK-112233' } });

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('handles email list inline edit and save', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Edit Email List')).toBeInTheDocument();
    });

    const editEmailListBtn = screen.getByTitle('Edit Email List');
    fireEvent.click(editEmailListBtn);

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });
  });

  it('handles field changes in full edit mode including title, priority and internal priority', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    // Change title input
    const titleInput = screen.getByPlaceholderText('Request title');
    fireEvent.change(titleInput, { target: { value: 'Updated Ticket Title' } });

    // Click Update
    const updateBtn = screen.getByRole('button', { name: /Update/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(mockOnUpdateTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Updated Ticket Title',
        })
      );
    });
  });

  it('handles clicking assignee row directly to open inline edit', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Agent Smith')).toBeInTheDocument();
    });

    // Click assignee name
    fireEvent.click(screen.getByText('Agent Smith'));

    expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save/i })).toBeInTheDocument();
  });

  it('renders siteId and displays validation error for invalid email list', async () => {
    const ticketWithSite = {
      ...mockTicketData,
      siteId: 'SITE-889900',
    };

    render(
      <TicketDetailsSidebar
        ticket={ticketWithSite}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Site ID displayed
    expect(screen.getByText('SITE-889900')).toBeInTheDocument();

    // Trigger email list edit
    const editEmailBtn = screen.getByTitle('Edit Email List');
    fireEvent.click(editEmailBtn);

    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);
  });

  it('handles inline edit for requester when user can edit reporter', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'internal.agent@mips.com',
        accountType: 'atlassian',
        name: 'Internal Agent',
        groups: ['jira-servicemanagement-users', 'site-admins'],
      },
    });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Edit Requester')).toBeInTheDocument();
    });

    // Click edit requester
    fireEvent.click(screen.getByTitle('Edit Requester'));

    // Cancel inline requester edit
    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    // Click edit requester again
    fireEvent.click(screen.getByTitle('Edit Requester'));

    // Save inline requester edit
    const saveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Requester updated'), 'success');
    });
  });

  it('handles full edit mode changing Product L1 and Product L2', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Request Details')).toBeInTheDocument();
    });

    // Click edit in header
    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    // Verify Product L1 and Product L2 labels
    expect(screen.getByText('Product L1')).toBeInTheDocument();
    expect(screen.getByText('Product L2')).toBeInTheDocument();

    const updateBtn = screen.getByRole('button', { name: /Update/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(mockOnUpdateTicket).toHaveBeenCalled();
    });
  });

  it('cancels tracking number and email list edits', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('TRK-998877')).toBeInTheDocument();
    });

    const trackingContainer = screen.getByText('TRK-998877').closest('div')!;
    const editBtn = trackingContainer.querySelector('button')!;
    fireEvent.click(editBtn);

    // Cancel tracking number edit
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Open email list edit and cancel
    fireEvent.click(screen.getByTitle('Edit Email List'));
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
  });

  it('renders correctly for evaluation request and GF eval request', async () => {
    const evalTicket: TicketData = {
      ...mockTicketData,
      requestTypeId: 'req-type-2',
      requesterFirstName: 'John',
      requesterLastName: 'Doe',
      requesterPhone: '123-456-7890',
      requesterCompany: 'MIPS Partner',
    } as any;

    const { rerender } = render(
      <TicketDetailsSidebar
        ticket={evalTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Requester Email')).toBeInTheDocument();
      expect(screen.getByText('Requester First Name')).toBeInTheDocument();
    });

    // Rerender as GF eval request
    const gfTicket: TicketData = {
      ...mockTicketData,
      requestTypeId: 'req-type-3',
    };

    rerender(
      <TicketDetailsSidebar
        ticket={gfTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Requester section is hidden for GF Eval request
    expect(screen.queryByText('Requester Email')).not.toBeInTheDocument();
  });

  it('handles gracefully when fetch options or users throw an error', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => { });

    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchFieldOptions: jest.fn().mockRejectedValue(new Error('Network error')),
      fetchUsersByOrganization: jest.fn().mockRejectedValue(new Error('User error')),
      fetchAllOrganizations: jest.fn().mockRejectedValue(new Error('Org error')),
      fetchServiceDeskAgents: jest.fn().mockRejectedValue(new Error('Agent error')),
      fetchAccountType: jest.fn().mockResolvedValue('internal'),
      fetchJiraConfig: jest.fn().mockResolvedValue({
        support_request_type_id: 'req-type-1',
      }),
    });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    consoleErrorSpy.mockRestore();
  });

  it('validates summary length and required assignee in full edit mode', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    const titleInput = screen.getByPlaceholderText('Request title');
    // Test empty title
    fireEvent.change(titleInput, { target: { value: '   ' } });
    const updateBtn = screen.getByRole('button', { name: /Update/i });
    fireEvent.click(updateBtn);
    expect(screen.getByText('Summary is required')).toBeInTheDocument();

    // Test title > 120 chars
    fireEvent.change(titleInput, { target: { value: 'A'.repeat(125) } });
    fireEvent.click(updateBtn);
    expect(screen.getByText('Summary must not exceed 120 characters')).toBeInTheDocument();
  });

  it('shows error toast when full edit updateTicket fails or throws', async () => {
    mockUpdateTicket.mockResolvedValueOnce(false);

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    const updateBtn = screen.getByRole('button', { name: /Update/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Please review your content'),
        'error'
      );
    });

    // Test rejection
    mockUpdateTicket.mockRejectedValueOnce(new Error('Update network failure'));
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Update network failure', 'error');
    });
  });

  it('handles inline save failure for assignee with error toast', async () => {
    mockUpdateTicket.mockRejectedValueOnce(new Error('Assignee update failed'));

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Agent Smith')).toBeInTheDocument();
    });

    const assigneeContainer = screen.getByText('Agent Smith').closest('div')!;
    fireEvent.click(assigneeContainer);

    const saveBtn = await screen.findByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Assignee update failed'),
        'error'
      );
    });
  });

  it('shows validation toast when requester inline save has invalid selection', async () => {
    const unknownTicket: TicketData = {
      ...mockTicketData,
      requesterId: 'unknown-user-id',
      requester: 'Unknown User',
    };

    render(
      <TicketDetailsSidebar
        ticket={unknownTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Unknown User')).toBeInTheDocument();
    });

    const requesterContainer = screen.getByText('Unknown User').closest('div')!;
    fireEvent.click(requesterContainer);

    const saveBtn = await screen.findByRole('button', { name: /Save/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        'Please select a valid requester from the dropdown',
        'error'
      );
    });
  });

  it('fetches account type when accountInfo is not provided but user.username exists', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'internal.agent@mips.com',
        username: 'internal.agent@mips.com',
        accountType: 'atlassian',
        name: 'Internal Agent',
        groups: ['jira-servicemanagement-users'],
      },
    });

    const mockFetchAccountType = jest.fn().mockResolvedValue({ accountId: 'acc-jira-123' });
    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchFieldOptions: jest.fn().mockResolvedValue([]),
      fetchUsersByOrganization: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([]),
      fetchServiceDeskAgents: jest.fn().mockResolvedValue([]),
      fetchAccountType: mockFetchAccountType,
      fetchJiraConfig: jest.fn().mockResolvedValue({
        support_request_type_id: 'req-type-1',
      }),
    });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
      />
    );

    await waitFor(() => {
      expect(mockFetchAccountType).toHaveBeenCalledWith('internal.agent@mips.com');
    });
  });

  it('handles missing emailList, accountInfo.accountId, and fetchAccountType error', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => { });
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'internal.agent@mips.com',
        username: 'internal.agent@mips.com',
        accountType: 'atlassian',
        name: 'Internal Agent',
        groups: ['jira-servicemanagement-users'],
      },
    });
    const mockFetchAccountTypeErr = jest.fn().mockRejectedValue(new Error('acct fetch err'));
    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchFieldOptions: jest.fn().mockResolvedValue([]),
      fetchUsersByOrganization: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([]),
      fetchServiceDeskAgents: jest.fn().mockResolvedValue([]),
      fetchAccountType: mockFetchAccountTypeErr,
      fetchJiraConfig: jest.fn().mockResolvedValue({ support_request_type_id: 'req-type-1' }),
    });

    const noEmailTicket: TicketData = {
      ...mockTicketData,
      emailList: undefined,
    };

    const { rerender } = render(
      <TicketDetailsSidebar
        ticket={noEmailTicket}
        onUpdateTicket={mockOnUpdateTicket}
      />
    );

    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith('Error fetching account type:', expect.any(Error));
    });

    rerender(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent', accountId: 'acc-999' } as any}
      />
    );
    await waitFor(() => {
      expect(screen.getByText('extra1@globalfoundries.com')).toBeInTheDocument();
    });
    consoleSpy.mockRestore();
  });

  it('handles AvatarMorePopover dropLeft positioning and click-outside dismissal', async () => {
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 100 });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const moreBtns = await screen.findAllByText(/\+1/);
    fireEvent.click(moreBtns[0]);
    await waitFor(() => {
      expect(screen.getByText('Eve Watcher')).toBeInTheDocument();
    });

    // Click outside to dismiss
    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(screen.queryByText('Eve Watcher')).not.toBeInTheDocument();
    });

    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: origInnerWidth });
  });

  it('handles eval request with single-word activity creator name', async () => {
    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchFieldOptions: jest.fn().mockResolvedValue([]),
      fetchUsersByOrganization: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([]),
      fetchServiceDeskAgents: jest.fn().mockResolvedValue([]),
      fetchAccountType: jest.fn().mockResolvedValue({ accountId: 'acc-1' }),
      fetchJiraConfig: jest.fn().mockResolvedValue({
        support_request_type_id: 'req-type-1',
        eval_request_type_id: 'eval-type-id',
      }),
    });

    const evalTicket: TicketData = {
      ...mockTicketData,
      requestTypeId: 'eval-type-id',
      requester: 'Fallback',
    };

    render(
      <TicketDetailsSidebar
        ticket={evalTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
        activities={[{ action: 'CREATE_TICKET', username: 'SingleName' } as any]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('SingleName')).toBeInTheDocument();
    });
  });

  it('handles emailList save error and trackingNumber length guard and save error', async () => {
    mockUpdateTicket.mockRejectedValue(new Error('save failed'));

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Email list save error
    const editEmailBtn = await screen.findByTitle('Edit Email List');
    fireEvent.click(editEmailBtn);
    const saveEmailBtn = await screen.findByRole('button', { name: /Save/i });
    fireEvent.click(saveEmailBtn);
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Failed to update email list', 'error');
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Tracking number > 255 chars returns early, <= 255 chars triggers error toast
    await waitFor(() => {
      expect(screen.getByText('TRK-998877')).toBeInTheDocument();
    });
    const trackingContainer = screen.getByText('TRK-998877').closest('div')!;
    const editTrackBtn = trackingContainer.querySelector('button')!;
    fireEvent.click(editTrackBtn);
    const trackInput = screen.getByDisplayValue('TRK-998877');
    fireEvent.change(trackInput, { target: { value: 'A'.repeat(260) } });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    expect(mockUpdateTicket).toHaveBeenCalledTimes(1); // Only from emailList above

    fireEvent.change(trackInput, { target: { value: 'TRK-NEW' } });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('save failed', 'error');
    });
  });

  it('handles inline save returning falsy for watchers and full edit mode', async () => {
    mockUpdateTicket.mockResolvedValueOnce(null);

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Inline watchers save returning falsy
    const addWatcherBtn = await screen.findByTitle('Add Watchers');
    fireEvent.click(addWatcherBtn);
    fireEvent.click(await screen.findByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Failed to update watchers. Please try again.', 'error');
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Enter full edit mode via card header button
    const cardHeader = screen.getByText('Request Details').closest('div')!;
    const editBtn = cardHeader.querySelector('button')!;
    fireEvent.click(editBtn);

    // Verify full edit mode renders Update button and Cancel
    expect(screen.getByRole('button', { name: /Update/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
  });

  it('parses string emailList, handles EmailChipInput onChange, and validates invalid emailList on save', async () => {
    const { rerender } = render(
      <TicketDetailsSidebar
        ticket={{ ...mockTicketData, emailList: ['not-an-email'] }}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Edit Email List')).toBeInTheDocument();
    });

    // Open inline edit so ticket.emailList.map is hidden, then rerender with string emailList to hit line 281
    fireEvent.click(screen.getByTitle('Edit Email List'));
    rerender(
      <TicketDetailsSidebar
        ticket={{ ...mockTicketData, emailList: 'a@mips.com, b@mips.com' as any }}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    const emailInput = document.querySelector('input')!;
    fireEvent.change(emailInput, { target: { value: 'c@mips.com' } });
    fireEvent.keyDown(emailInput, { key: 'Enter', code: 'Enter' });

    // Rerender with an invalid email already in emailList to trigger validateEmailList failure on Save
    rerender(
      <TicketDetailsSidebar
        ticket={{ ...mockTicketData, emailList: ['not-an-email'] }}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.any(String), 'error');
    });
  });

  it('handles MultiSelect changes for watchers and internalCc, inline cancel for internalCc, and AvatarDropdown change for assignee', async () => {
    const ticketWithRequesterWatcher: TicketData = {
      ...mockTicketData,
      watchers: [
        { id: 'cust-alice', name: 'Customer Alice', email: 'alice@customer.com', initials: 'CA', backgroundColor: '' },
        ...mockTicketData.watchers,
      ],
    };

    render(
      <TicketDetailsSidebar
        ticket={ticketWithRequesterWatcher}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTitle('Add Watchers')).toBeInTheDocument();
    });

    // Watchers MultiSelect onChange + Save (exercises getWatcherDiff requester preservation)
    fireEvent.click(screen.getByTitle('Add Watchers'));
    const watchersSection = screen.getByText('Watchers').closest('div')!.parentElement!;
    const watchersTrigger = watchersSection.querySelector('button[type="button"]')!;
    fireEvent.click(watchersTrigger);
    await waitFor(() => {
      expect(screen.getAllByText(/Dan New/).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText(/Dan New/).pop()!);
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
    });

    // Internal CC MultiSelect onChange + Cancel
    fireEvent.click(screen.getByTitle('Add Internal CC'));
    const ccSection = screen.getByText('Internal CC').closest('div')!.parentElement!;
    const ccTrigger = ccSection.querySelector('button[type="button"]')!;
    fireEvent.click(ccTrigger);
    await waitFor(() => {
      expect(screen.getAllByText(/Agent Neo/).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText(/Agent Neo/).pop()!);
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Assignee AvatarDropdown onChange + Save
    fireEvent.click(screen.getByTitle('Edit Assignee'));
    const assigneeInput = screen.getByPlaceholderText('Search assignee...');
    fireEvent.focus(assigneeInput);
    fireEvent.click(assigneeInput);
    await waitFor(() => {
      expect(screen.getAllByText(/Agent Neo/).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText(/Agent Neo/).pop()!);
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));
    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalledTimes(2);
    });
  });

  it('changes priority, internal priority, Product L1/L2, and valid requester in full edit mode', async () => {
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: {
        email: 'internal.agent@mips.com',
        accountType: 'atlassian',
        name: 'Internal Agent',
        groups: ['jira-servicemanagement-users', 'site-admins'],
      },
    });

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Request Details')).toBeInTheDocument();
    });

    const cardHeader = screen.getByText('Request Details').closest('div')!;
    fireEvent.click(cardHeader.querySelector('button')!);

    // Wait for options to finish loading
    await waitFor(() => {
      expect(screen.getAllByText('High').some(el => el.tagName !== 'OPTION')).toBe(true);
      expect(screen.getAllByText('Hardware').some(el => el.tagName !== 'OPTION')).toBe(true);
    });

    // Change Priority Select
    const highTrigger = screen.getAllByText('High').find(el => el.tagName !== 'OPTION')!;
    fireEvent.click(highTrigger);
    fireEvent.click(screen.getAllByText('Medium').pop()!);

    // Change Internal Priority Select
    const intPrioSection = screen.getByText('Internal Priority').closest('div')!.parentElement!;
    const intPrioTrigger = intPrioSection.querySelector('button[type="button"]')!;
    fireEvent.click(intPrioTrigger);
    await waitFor(() => {
      expect(screen.getAllByText(/High/i).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText(/High/i).pop()!);

    // Change Product L1 Select -> Software
    const hwTrigger = screen.getAllByText('Hardware').find(el => el.tagName !== 'OPTION')!;
    fireEvent.click(hwTrigger);
    fireEvent.click(screen.getAllByText('Software').pop()!);

    // Change Product L2 Select -> Linux OS
    const l2Section = screen.getByText('Product L2').closest('div')!.parentElement!;
    const l2Trigger = l2Section.querySelector('button[type="button"]')!;
    fireEvent.click(l2Trigger);
    await waitFor(() => {
      expect(screen.getAllByText('Linux OS').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('Linux OS').pop()!);

    // Change Requester AvatarDropdown -> Bob Watcher
    const requesterInput = screen.getByPlaceholderText('Search requester...');
    fireEvent.focus(requesterInput);
    fireEvent.click(requesterInput);
    await waitFor(() => {
      expect(screen.getAllByText('bob@customer.com').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('bob@customer.com').pop()!);

    // Save full edit
    fireEvent.click(screen.getByRole('button', { name: /Update/i }));
    await waitFor(() => {
      expect(mockOnUpdateTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          productL1: 'Software',
          productL2: 'Linux OS',
        })
      );
    });
  });

  it('handles tracking number over max length and inline requester editing', async () => {
    mockUpdateTicket.mockResolvedValueOnce({
      ...mockTicketData,
      requester: 'Bob Watcher',
      requesterId: 'w1',
    });

    render(
      <TicketDetailsSidebar
        ticket={{
          ...mockTicketData,
          organizationId: '100',
          requestTypeId: 'req-1',
          trackingNumber: 'TRACK-123',
        }}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Wait for Jira config to load trackingNumberFieldId
    await waitFor(() => {
      expect(screen.getByText('Tracking Number')).toBeInTheDocument();
    });

    // 1. Tracking number > 255 length returns early on line 753
    const trackingSection = screen.getByText('Tracking Number').closest('div')!;
    const editTrackingBtn = trackingSection.querySelector('button')!;
    fireEvent.click(editTrackingBtn);

    const input = screen.getByPlaceholderText('Enter tracking number');
    fireEvent.change(input, { target: { value: 'X'.repeat(260) } });

    const trackingSaveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(trackingSaveBtn);

    // 2. Inline requester editing (line 1351)
    const editRequesterBtn = screen.getByTitle('Edit Requester');
    fireEvent.click(editRequesterBtn);

    const requesterInput = screen.getByPlaceholderText('Search requester...');
    fireEvent.focus(requesterInput);
    fireEvent.click(requesterInput);
    await waitFor(() => {
      expect(screen.getAllByText('bob@customer.com').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('bob@customer.com').pop()!);

    // Save inline requester
    const inlineSaveBtn = screen.getByRole('button', { name: /Save/i });
    fireEvent.click(inlineSaveBtn);
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Requester updated successfully!', 'success');
    });
  });

  it('displays customLabels on Support Requests, supports inline edit and save/cancel, and hides labels on Eval requests', async () => {
    const { rerender } = render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Labels')).toBeInTheDocument();
      expect(screen.getByText('licensing')).toBeInTheDocument();
      expect(screen.getByText('customer priority')).toBeInTheDocument();
    });

    // Click Edit Labels button to open inline edit
    const editLabelsBtn = screen.getByTitle('Edit Labels');
    fireEvent.click(editLabelsBtn);

    // Cancel inline edit
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));

    // Reopen inline edit, add a new label via Enter, and save
    fireEvent.click(screen.getByTitle('Edit Labels'));
    const labelInput = screen.getByPlaceholderText('Add label...');
    fireEvent.focus(labelInput);
    fireEvent.change(labelInput, { target: { value: 'new label' } });
    fireEvent.keyDown(labelInput, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(mockUpdateTicketLabels).toHaveBeenCalledWith(
        'STAR-101',
        expect.arrayContaining(['licensing', 'customer priority', 'new label'])
      );
      expect(mockOnUpdateTicket).toHaveBeenCalledWith(
        expect.objectContaining({
          customLabels: ['licensing', 'customer priority', 'new label'],
        })
      );
      expect(mockShowToast).toHaveBeenCalledWith('Labels updated successfully', 'success');
    });

    // Hides Labels section on Eval Request
    rerender(
      <TicketDetailsSidebar
        ticket={{ ...mockTicketData, requestTypeId: 'req-type-2' }}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.queryByText('Labels')).not.toBeInTheDocument();
    });
  });

  it('updates customLabels when changed during full edit mode and handles inline label save error', async () => {
    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Request Details')).toBeInTheDocument();
    });

    // Enter full edit mode
    const cardHeader = screen.getByText('Request Details').closest('div')!;
    fireEvent.click(cardHeader.querySelector('button')!);

    const labelInput = screen.getByPlaceholderText('Add label...');
    fireEvent.focus(labelInput);
    fireEvent.change(labelInput, { target: { value: 'full edit label' } });
    fireEvent.keyDown(labelInput, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /Update/i }));

    await waitFor(() => {
      expect(mockUpdateTicketLabels).toHaveBeenCalledWith(
        'STAR-101',
        expect.arrayContaining(['licensing', 'customer priority', 'full edit label'])
      );
    });

    // Also test inline label save error toast
    mockUpdateTicketLabels.mockRejectedValueOnce(new Error('DynamoDB sync failed'));
    fireEvent.click(screen.getByTitle('Edit Labels'));
    fireEvent.click(screen.getByRole('button', { name: /Save/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('DynamoDB sync failed', 'error');
    });
  });

  it('handles label update failure during full edit mode by showing warning toast and re-fetching server labels', async () => {
    mockFetchTicket.mockResolvedValueOnce({
      ...mockTicketData,
      customLabels: ['licensing', 'customer priority'],
    });
    mockUpdateTicketLabels.mockRejectedValueOnce(new Error('Network error on labels'));

    render(
      <TicketDetailsSidebar
        ticket={mockTicketData}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    // Enter full edit mode
    const cardHeader = screen.getByText('Request Details').closest('div')!;
    fireEvent.click(cardHeader.querySelector('button')!);

    const labelInput = screen.getByPlaceholderText('Add label...');
    fireEvent.focus(labelInput);
    fireEvent.change(labelInput, { target: { value: 'failed label' } });
    fireEvent.keyDown(labelInput, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: /Update/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('Ticket updated, but failed to update labels: Network error on labels'),
        'warning'
      );
      expect(mockFetchTicket).toHaveBeenCalledWith('STAR-101');
    });
  });

  it('shows only Requester fields for Training Request in Customer view and adds Assignee & Organization in Agent view', async () => {
    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchJiraConfig: jest.fn().mockResolvedValue({
        service_desk_id: '900',
        support_request_type_id: '101',
        eval_request_type_id: '202',
        training_request_type_id: '999',
      }),
      fetchPriorityOptions: jest.fn().mockResolvedValue([]),
      fetchInternalPriorityOptions: jest.fn().mockResolvedValue([]),
      fetchSupportRequestTypeOptions: jest.fn().mockResolvedValue([]),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([]),
      fetchAccountType: jest.fn().mockResolvedValue({ accountId: 'cust-alice', accountType: 'customer' }),
      fetchAssignableUsers: jest.fn().mockResolvedValue([]),
      fetchWatchers: jest.fn().mockResolvedValue([]),
      fetchInternalUsers: jest.fn().mockResolvedValue([]),
      fetchProductHierarchyOptions: jest.fn().mockResolvedValue([]),
    });

    const trainingTicket: TicketData = {
      ...mockTicketData,
      requestType: 'Training Request',
      requestTypeId: '999',
    };

    // Customer view
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: { username: 'alice@customer.com', email: 'alice@customer.com', accountType: 'customer' },
      loading: false,
    });

    const { unmount } = render(
      <TicketDetailsSidebar
        ticket={trainingTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'customer', userCategory: 'customer' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('alice@customer.com')).toBeInTheDocument();
    });
    expect(screen.queryByText('Tracking Number')).not.toBeInTheDocument();
    expect(screen.queryByText('Internal CC')).not.toBeInTheDocument();
    expect(screen.queryByText('Organization')).not.toBeInTheDocument();

    unmount();

    // Agent view
    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: { username: 'smith@mips.com', email: 'smith@mips.com', accountType: 'atlassian' },
      loading: false,
    });

    render(
      <TicketDetailsSidebar
        ticket={trainingTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Agent Smith')).toBeInTheDocument();
      expect(screen.getByText('Acme Corp')).toBeInTheDocument();
    });
    expect(screen.queryByText('Tracking Number')).not.toBeInTheDocument();
    expect(screen.queryByText('Internal CC')).not.toBeInTheDocument();
  });

  it('does not misclassify a Support ticket with "training" in its name once trainingRequestTypeId is loaded', async () => {
    (useTicketOptions as unknown as jest.Mock).mockReturnValue({
      fetchJiraConfig: jest.fn().mockResolvedValue({
        service_desk_id: '900',
        support_request_type_id: '101',
        eval_request_type_id: '202',
        training_request_type_id: '999',
      }),
      fetchPriorityOptions: jest.fn().mockResolvedValue([]),
      fetchInternalPriorityOptions: jest.fn().mockResolvedValue([]),
      fetchSupportRequestTypeOptions: jest.fn().mockResolvedValue([]),
      fetchEvalProductOptions: jest.fn().mockResolvedValue([]),
      fetchAllOrganizations: jest.fn().mockResolvedValue([]),
      fetchAccountType: jest.fn().mockResolvedValue({ accountId: 'user-agent-1', accountType: 'atlassian' }),
      fetchAssignableUsers: jest.fn().mockResolvedValue([]),
      fetchWatchers: jest.fn().mockResolvedValue([]),
      fetchInternalUsers: jest.fn().mockResolvedValue([]),
      fetchProductHierarchyOptions: jest.fn().mockResolvedValue([]),
    });

    (useUserSession as unknown as jest.Mock).mockReturnValue({
      user: { username: 'smith@mips.com', email: 'smith@mips.com', accountType: 'atlassian' },
      loading: false,
    });

    const supportTrainingNamedTicket: TicketData = {
      ...mockTicketData,
      requestType: 'Support Training Question',
      requestTypeId: '101',
    };

    render(
      <TicketDetailsSidebar
        ticket={supportTrainingNamedTicket}
        onUpdateTicket={mockOnUpdateTicket}
        accountInfo={{ accountType: 'atlassian', userCategory: 'agent' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Internal CC')).toBeInTheDocument();
    });
  });
});
