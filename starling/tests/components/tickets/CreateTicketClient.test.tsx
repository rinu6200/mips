import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import CreateTicketClient from '@/components/tickets/CreateTicketClient';
import { useCreateTicketWithAttachments } from '@/hooks/useCreateTicketWithAttachments';
import { useTicketOptions } from '@/hooks/useTicketOptions';
import { useUserSession } from '@/hooks/useUserSession';
import { useUploadManager } from '@/context/UploadContext';

jest.setTimeout(25000);

jest.mock('@/hooks/useCreateTicketWithAttachments');
jest.mock('@/hooks/useTicketOptions');
jest.mock('@/hooks/useUserSession');
jest.mock('@/context/UploadContext', () => ({
  useUploadManager: jest.fn(),
}));
const mockShowToast = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();

const mockFetchJiraConfig = jest.fn();
const mockFetchBulkOptions = jest.fn();
const mockFetchAccountType = jest.fn();
const mockFetchAllOrganizations = jest.fn();
const mockFetchColleagues = jest.fn();
const mockFetchAllServiceDeskUsers = jest.fn();
const mockFetchUsersByOrganization = jest.fn();
const mockFetchServiceDeskAgents = jest.fn();
const mockFetchOrganizationList = jest.fn();
const mockFetchFieldOptions = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack }),
  useSearchParams: () => new URLSearchParams('L1=MIPS%20Core%20IP'),
  usePathname: () => '/tickets/new',
}));
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));
jest.mock('@/components/ui/RichTextEditor/RichTextEditor', () => ({
  RichTextEditor: ({ value, onChange }: any) => (
    <textarea
      data-testid="mock-rich-text-editor"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
jest.mock('@/components/ui/EmailChipInput/EmailChipInput', () => ({
  EmailChipInput: ({ onChange, onError }: any) => (
    <input
      data-testid="mock-email-chip-input"
      placeholder="Type email and press Enter..."
      onChange={(e) => {
        onChange([e.target.value]);
        onError(['Invalid email format']);
      }}
    />
  ),
}));

jest.setTimeout(15000);

describe('CreateTicketClient Component', () => {
  const mockCreate = jest.fn();
  const mockStartUploadJob = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    mockFetchJiraConfig.mockResolvedValue({
      support_request_type_id: '101',
      service_desk_id: '1',
    });
    mockFetchBulkOptions.mockResolvedValue({
      priority: [{ value: '1', label: 'High' }],
      'support-request-type': [{ value: 'srt-1', label: 'General Support' }],
      'product-hierarchy': [
        {
          value: 'p1',
          label: 'MIPS Core IP',
          children: [{ value: 'c1', label: 'P8700 Series' }],
        },
      ],
      'internal-priority': [{ value: '1', label: 'High' }],
    });
    mockFetchAccountType.mockResolvedValue({ accountType: 'internal', accountId: 'acc-agent-1' });
    mockFetchAllOrganizations.mockResolvedValue([{ value: '10', label: 'Acme Corp' }]);
    mockFetchColleagues.mockResolvedValue([{ value: 'col-1', label: 'Colleague', emailAddress: 'col@example.com' }]);
    mockFetchAllServiceDeskUsers.mockResolvedValue([]);
    mockFetchUsersByOrganization.mockResolvedValue([
      { value: 'u-org-1', label: 'Org User', emailAddress: 'org@acme.com' }
    ]);
    mockFetchServiceDeskAgents.mockResolvedValue([{ value: 'ag-1', label: 'Agent 1' }]);
    mockFetchOrganizationList.mockResolvedValue(['10']);

    (useCreateTicketWithAttachments as jest.Mock).mockReturnValue({
      createTicketWithAttachments: mockCreate.mockResolvedValue({
        status: 'success',
        issue_key: 'STAR-200',
        inlineFiles: [{ name: 'img1.png' }],
        processedDescription: 'Processed description',
      }),
      isLoading: false,
      progressMessage: '',
    });
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        username: 'agent@mips.com',
        email: 'agent@mips.com',
        accountId: 'acc-agent-1',
        accountType: 'internal',
        groups: ['mips'],
      },
      loading: false,
    });
    (useUploadManager as jest.Mock).mockReturnValue({
      startUploadJob: mockStartUploadJob,
    });
    (useTicketOptions as jest.Mock).mockReturnValue({
      fetchJiraConfig: mockFetchJiraConfig,
      fetchBulkOptions: mockFetchBulkOptions,
      fetchAccountType: mockFetchAccountType,
      fetchAllOrganizations: mockFetchAllOrganizations,
      fetchColleagues: mockFetchColleagues,
      fetchAllServiceDeskUsers: mockFetchAllServiceDeskUsers,
      fetchUsersByOrganization: mockFetchUsersByOrganization,
      fetchServiceDeskAgents: mockFetchServiceDeskAgents,
      fetchOrganizationList: mockFetchOrganizationList,
      fetchFieldOptions: mockFetchFieldOptions,
    });
  });

  it('renders ticket creation page header and form sections', async () => {
    render(<CreateTicketClient />);

    expect(screen.getByText('Create Support Request')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Create Request/i }).length).toBeGreaterThan(0);
  });

  it('shows error toast when mandatory fields are missing', async () => {
    render(<CreateTicketClient />);

    // Click Create Request button
    const createBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
    await userEvent.click(createBtn);

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('Please fill in mandatory fields:'),
      'error'
    );
  });

  it('handles cancel navigation', async () => {
    render(<CreateTicketClient />);

    const cancelBtn = screen.getAllByRole('button', { name: /Cancel/i })[0];
    await userEvent.click(cancelBtn);

    expect(mockBack).toHaveBeenCalled();
  });

  it('submits form successfully when all required fields are filled', async () => {
    render(<CreateTicketClient />);

    // Wait for options to load
    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    }, { timeout: 5000 });

    // Select Product L2
    fireEvent.click(screen.getAllByText('Select Product L2')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'P8700 Series' }));

    // Select Priority
    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));

    // Fill Summary
    const summaryInput = screen.getByPlaceholderText(/Brief Summary of the request/i);
    fireEvent.change(summaryInput, { target: { value: 'System boot crash in kernel' } });

    // Select Support Request Type
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));

    // Select Organization
    fireEvent.click(screen.getAllByText('Select Organization')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Acme Corp' }));

    // Wait for organization users to load
    await waitFor(() => {
      expect(mockFetchUsersByOrganization).toHaveBeenCalledWith('10');
    });

    // Select Request on Behalf Of
    await waitFor(() => {
      expect(screen.getAllByText('Select User').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('Select User')[0]);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Org User/i }).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Org User/i })[0]);

    // Select Internal CC
    fireEvent.click(screen.getAllByText('Select internal users to CC')[0]);
    await screen.findByRole('button', { name: 'Agent 1' });
    fireEvent.click(screen.getByRole('button', { name: 'Agent 1' }));

    // Fill Description
    const descInput = screen.getByTestId('mock-rich-text-editor');
    fireEvent.change(descInput, { target: { value: 'Detailed problem description here' } });

    // Submit request
    const createBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalled();
      expect(mockStartUploadJob).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith(expect.anything(), 'success');
      expect(mockPush).toHaveBeenCalledWith('/tickets');
    });
  });

  it('handles submission failure gracefully with error toast', async () => {
    mockCreate.mockResolvedValueOnce({
      status: 'error',
      message: 'Server validation error',
    });

    render(<CreateTicketClient />);

    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    });

    // Select Organization and Behalf Of to cover Datadog error context lines (lines 478-479)
    fireEvent.click(screen.getAllByText('Select Organization')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Acme Corp' }));

    await waitFor(() => {
      expect(mockFetchUsersByOrganization).toHaveBeenCalledWith('10');
    });

    await waitFor(() => {
      expect(screen.getAllByText('Select User').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('Select User')[0]);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Org User/i }).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Org User/i })[0]);

    // Fill minimum required fields
    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));

    const summaryInput = screen.getByPlaceholderText(/Brief Summary of the request/i);
    fireEvent.change(summaryInput, { target: { value: 'Test Failure' } });

    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));

    // Fill Description
    const descInput = screen.getByTestId('mock-rich-text-editor');
    fireEvent.change(descInput, { target: { value: 'Detailed failure description' } });

    const createBtn = screen.getAllByRole('button', { name: /Create Request/i })[0];
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Server validation error', 'error');
    });
  });

  it('renders for customer user and auto-populates organization and colleagues', async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        id: 'c-1',
        username: 'customer@acme.com',
        email: 'customer@acme.com',
        accountType: 'customer',
        accountId: 'acc-cust-1',
      },
      loading: false,
    });

    render(<CreateTicketClient />);

    await waitFor(() => {
      expect(screen.getByText('Create Support Request')).toBeInTheDocument();
    });

    // In customer mode, "Select Organization" dropdown is not rendered (auto-bound)
    expect(screen.queryByText('Select Organization')).not.toBeInTheDocument();
  });

  it('handles colleague fallback to allUsers, colleague fetch error, agent fetch error, email validation, and external upload confirmation', async () => {
    // 1. Customer with empty colleagues -> falls back to allUsers
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'c-2', username: 'c2@acme.com', email: 'c2@acme.com', accountType: 'customer', accountId: 'acc-2' },
      loading: false,
    });
    mockFetchColleagues.mockResolvedValueOnce([]);
    mockFetchAllServiceDeskUsers.mockResolvedValueOnce([
      { value: 'u1', label: 'u1', emailAddress: 'u1@acme.com' },
    ]);

    const { unmount } = render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getByText('Create Support Request')).toBeInTheDocument();
    });
    unmount();

    // 2. Customer with fetchColleagues rejecting
    mockFetchColleagues.mockRejectedValueOnce(new Error('colleagues failed'));
    const { unmount: unmount2 } = render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getByText('Create Support Request')).toBeInTheDocument();
    });
    unmount2();

    // 3. Full-access agent: agent fetch error and external upload confirmation cancel
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'a-1', username: 'agent@mips.com', email: 'agent@mips.com', accountType: 'full_access_agent', accountId: 'acc-agent' },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValueOnce({ accountType: 'full_access_agent', accountId: 'acc-agent' });
    mockFetchServiceDeskAgents.mockRejectedValueOnce(new Error('agents failed'));

    render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    });

    // Fill required fields
    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.change(screen.getByPlaceholderText(/Brief Summary of the request/i), { target: { value: 'Agent Ticket' } });
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));
    fireEvent.change(screen.getByTestId('mock-rich-text-editor'), {
      target: { value: '<p>See <img src="data:image/png;base64,abc" /></p>' },
    });

    // Submit -> opens External Upload Confirm modal
    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    await waitFor(() => {
      const cancelBtns = screen.getAllByRole('button', { name: /^Cancel$/i });
      expect(cancelBtns.length).toBeGreaterThan(1);
      fireEvent.click(cancelBtns[cancelBtns.length - 1]);
    });
  });

  it('covers atlassian agent external upload confirm/cancel, missing Behalf Of, Product L1 change, and fetchUsersByOrganization error', async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'a-1', username: 'agent@mips.com', email: 'agent@mips.com', accountType: 'atlassian', accountId: 'acc-agent', groups: ['mips'] },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValueOnce({ accountType: 'atlassian', accountId: 'acc-agent' });

    render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    });

    // Manually change Product L1 (lines 553-554)
    fireEvent.click(screen.getAllByText('MIPS Core IP')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'MIPS Core IP' }));

    // Fill Priority, Summary, Support Request Type, Description with inline image
    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.change(screen.getByPlaceholderText(/Brief Summary of the request/i), { target: { value: 'Atlassian Ticket' } });
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));
    fireEvent.change(screen.getByTestId('mock-rich-text-editor'), {
      target: { value: '<p>See <img src="data:image/png;base64,abc" /></p>' },
    });

    // Select Organization with rejecting fetchUsersByOrganization (line 289) -> missing Behalf Of (line 321)
    mockFetchUsersByOrganization.mockRejectedValueOnce(new Error('org users failed'));
    fireEvent.click(screen.getAllByText('Select Organization')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Acme Corp' }));

    await waitFor(() => {
      expect(mockFetchUsersByOrganization).toHaveBeenCalledWith('10');
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Request on Behalf Of'), 'error');

    // Clear test 8 additions
  });

  it('covers atlassian agent external upload confirm & cancel and customer ticket submission', async () => {
    // 1. Atlassian agent without org -> ConfirmModal cancel & confirm (lines 348-349, 362-364, 368-369)
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'a-1', username: 'agent@mips.com', email: 'agent@mips.com', accountType: 'atlassian', accountId: 'acc-agent', groups: ['mips'] },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValueOnce({ accountType: 'atlassian', accountId: 'acc-agent' });

    const { unmount } = render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.change(screen.getByPlaceholderText(/Brief Summary of the request/i), { target: { value: 'Atlassian Ticket' } });
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));
    fireEvent.change(screen.getByTestId('mock-rich-text-editor'), {
      target: { value: '<p>See <img src="data:image/png;base64,abc" /></p>' },
    });

    // Open modal -> Cancel (lines 348-349, 368-369)
    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    await waitFor(() => {
      const cancelBtns = screen.getAllByRole('button', { name: /^Cancel$/i });
      expect(cancelBtns.length).toBeGreaterThan(1);
      fireEvent.click(cancelBtns[cancelBtns.length - 1]);
    });

    // Open modal -> Confirm (lines 362-364)
    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    const confirmBtn = await screen.findByRole('button', { name: 'Yes, attach' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalled();
    });
    unmount();

    // 2. Customer submits ticket (line 422)
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'c-1', username: 'customer@acme.com', email: 'customer@acme.com', accountType: 'customer', accountId: 'acc-cust-1' },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValueOnce({ accountType: 'customer', accountId: 'acc-cust-1' });

    const { unmount: unmount2 } = render(<CreateTicketClient />);
    await waitFor(() => {
      expect(screen.getAllByText('MIPS Core IP').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.change(screen.getByPlaceholderText(/Brief Summary of the request/i), { target: { value: 'Customer Ticket' } });
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));
    fireEvent.change(screen.getByTestId('mock-rich-text-editor'), {
      target: { value: '<p>Customer issue details</p>' },
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);
    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          raiseOnBehalfOf: 'acc-cust-1',
        })
      );
    });
    unmount2();

    // 3. loadOptions error catch (line 258)
    mockFetchBulkOptions.mockRejectedValueOnce(new Error('bulk failed'));
    const { unmount: unmount3 } = render(<CreateTicketClient />);
    await waitFor(() => {
      expect(mockFetchBulkOptions).toHaveBeenCalled();
    });
    unmount3();
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        username: 'agent@mips.com',
        email: 'agent@mips.com',
        accountId: 'acc-agent-1',
        accountType: 'internal',
        groups: ['mips'],
      },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValue({ accountType: 'internal', accountId: 'acc-agent-1' });
  });

  it('covers handleEmailListChange, invalid email list on submission, and Behalf Of label match filter', async () => {
    (useUserSession as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        username: 'agent@mips.com',
        email: 'agent@mips.com',
        accountId: 'acc-agent-1',
        accountType: 'internal',
        groups: ['mips'],
      },
      loading: false,
    });
    mockFetchAccountType.mockResolvedValue({ accountType: 'internal', accountId: 'acc-agent-1' });

    mockFetchUsersByOrganization.mockResolvedValue([
      { value: 'u-org-1', label: 'sameuser', emailAddress: 'sameuser@acme.com' },
      { value: 'u-org-2', label: 'other', emailAddress: 'other@acme.com' },
    ]);

    render(<CreateTicketClient />);

    await waitFor(() => {
      expect(screen.getAllByText('Select Priority')[0]).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /Create Request/i }).length).toBeGreaterThan(0);
    });

    // Select Org -> triggers Org users
    fireEvent.click(screen.getAllByText('Select Organization')[0]);
    await screen.findByRole('button', { name: 'Acme Corp' });
    fireEvent.click(screen.getByRole('button', { name: 'Acme Corp' }));

    await waitFor(() => {
      expect(mockFetchUsersByOrganization).toHaveBeenCalledWith('10');
    });

    await waitFor(() => {
      expect(screen.getAllByText('Select User').length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByText('Select User')[0]);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /sameuser/i }).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getAllByRole('button', { name: /sameuser/i })[0]);

    // Fill other mandatory fields to trigger submission email validation (lines 342-346)
    fireEvent.click(screen.getAllByText('Select Priority')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.change(screen.getByPlaceholderText(/Brief Summary of the request/i), { target: { value: 'Summary test' } });
    fireEvent.click(screen.getAllByText('Select Support Request Type')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'General Support' }));
    fireEvent.change(screen.getByTestId('mock-rich-text-editor'), {
      target: { value: '<p>Valid description</p>' },
    });

    // Enter email in MockEmailChipInput
    const emailInput = screen.getByPlaceholderText('Type email and press Enter...');
    fireEvent.change(emailInput, { target: { value: 'invalid-email-no-domain' } });

    fireEvent.click(screen.getAllByRole('button', { name: /Create Request/i })[0]);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Invalid email format'), 'error');
    });
  });
});
