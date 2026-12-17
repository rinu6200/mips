import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TicketsView } from '../../../src/components/tickets/TicketsView';

jest.setTimeout(25000);

const mockSearchParams = new URLSearchParams();
const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  useSearchParams: () => mockSearchParams,
  usePathname: () => '/tickets',
}));

// Mock Lucide icons using a Proxy
jest.mock('lucide-react', () => {
  return new Proxy({}, {
    get: (target, prop) => {
      const MockIcon = (props: any) => <div data-testid={`icon-${String(prop).toLowerCase()}`} {...props} />;
      MockIcon.displayName = String(prop);
      return MockIcon;
    },
  });
});

const mockTickets = [
  {
    id: 'MIPS-1457',
    key: 'MIPS-1457',
    issueKey: 'MIPS-1457',
    caseNumber: '1457',
    summary: 'Integration error with peripheral bus 1457',
    status: 'In Progress',
    priority: 'High',
    created: '2026-01-15T10:00:00Z',
    updated: '2026-01-16T12:00:00Z',
    assignee: { displayName: 'John Developer', emailAddress: 'john@mips.com' },
    reporter: { displayName: 'Customer User', emailAddress: 'client@example.com' },
    issueType: { name: 'Support Request' },
    accountType: 'Customer',
  },
  {
    id: 'MIPS-1002',
    key: 'MIPS-1002',
    issueKey: 'MIPS-1002',
    caseNumber: '1002',
    summary: 'Bootloader failure on startup',
    status: 'Open',
    priority: 'Critical',
    created: '2026-01-10T08:00:00Z',
    updated: '2026-01-11T09:00:00Z',
    assignee: { displayName: 'Alice Engineer', emailAddress: 'alice@mips.com' },
    reporter: { displayName: 'Bob Client', emailAddress: 'bob@example.com' },
    issueType: { name: 'Support Request' },
    accountType: 'Customer',
  },
];

let mockCurrentTickets: any[] = mockTickets;
let mockInfiniteLoading = false;
let mockInfiniteError: string | null = null;
let mockInfiniteHasMore = false;
const mockResetTickets = jest.fn();
const mockLoadMore = jest.fn();
const mockRetry = jest.fn();
const mockSentinelRef = { current: null };

jest.mock('@/hooks/useInfiniteTickets', () => ({
  useInfiniteTickets: () => ({
    tickets: mockCurrentTickets,
    loading: mockInfiniteLoading,
    loadingMore: false,
    error: mockInfiniteError,
    hasMore: mockInfiniteHasMore,
    totalCount: mockCurrentTickets.length,
    loadMore: mockLoadMore,
    reset: mockResetTickets,
    retry: mockRetry,
    sentinelRef: mockSentinelRef,
  }),
}));

const mockUser = {
  name: 'Agent User',
  username: 'agent@mips.com',
  email: 'agent@mips.com',
  accountType: 'atlassian',
  groups: ['mips-employee-group'],
};

let mockCurrentUser: any = mockUser;

jest.mock('@/hooks/useUserSession', () => ({
  useUserSession: () => ({
    user: mockCurrentUser,
    loading: false,
  }),
}));

const mockFetchAccountType = jest.fn().mockResolvedValue({ userCategory: 'agent', accountType: 'Internal' });
const mockFetchEvalEligibility = jest.fn().mockResolvedValue({ canCreateEval: true });
const mockFetchTicketConfig = jest.fn().mockResolvedValue({});
const mockFetchJiraConfig = jest.fn().mockResolvedValue({ support_request_type_id: '104' });
const mockFetchBulkOptions = jest.fn().mockResolvedValue({});

jest.mock('@/hooks/useTicketOptions', () => ({
  useTicketOptions: () => ({
    fetchAccountType: mockFetchAccountType,
    fetchEvalEligibility: mockFetchEvalEligibility,
    fetchTicketConfig: mockFetchTicketConfig,
    fetchJiraConfig: mockFetchJiraConfig,
    fetchBulkOptions: mockFetchBulkOptions,
  }),
}));

let mockHasAccess = true;
const mockFetchTickets = jest.fn();
const mockUpdateTicket = jest.fn().mockResolvedValue({ success: true });
const mockDoTransition = jest.fn().mockResolvedValue(true);
const mockFetchTransitions = jest.fn().mockResolvedValue([
  { id: '10', name: 'In Progress', to: { name: 'In Progress' } }
]);

jest.mock('@/hooks/useTicketService', () => ({
  useTicketService: () => ({
    hasAccess: mockHasAccess,
    loading: false,
    fetchTickets: mockFetchTickets,
    updateTicket: mockUpdateTicket,
    doTransition: mockDoTransition,
    fetchTransitions: mockFetchTransitions,
  }),
}));

const mockFetchSavedFilters = jest.fn();
const mockSaveFilter = jest.fn();
const mockUpdateFilter = jest.fn();
const mockDeleteFilter = jest.fn();

let mockSavedFiltersList: any[] = [];

jest.mock('@/hooks/useSavedFilters', () => ({
  useSavedFilters: () => ({
    savedFilters: mockSavedFiltersList,
    fetchSavedFilters: mockFetchSavedFilters,
    saveFilter: mockSaveFilter,
    updateFilter: mockUpdateFilter,
    deleteFilter: mockDeleteFilter,
  }),
}));

const mockIsExporting = jest.fn().mockReturnValue(false);
const mockStartFullDatasetExport = jest.fn();

jest.mock('@/context/ExportContext', () => ({
  useBackgroundExport: () => ({
    isExporting: mockIsExporting,
    startFullDatasetExport: mockStartFullDatasetExport,
  }),
}));

let mockOrganizations: any[] = [];

jest.mock('@/context/JiraContext', () => ({
  useJira: () => ({
    hasAccess: true,
    organization: null,
    organizations: mockOrganizations,
    isOrgLoading: false,
  }),
}));

const mockShowToast = jest.fn();

jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, preferences: {} }),
    }),
    put: jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }),
    post: jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }),
  },
}));

describe('TicketsView Integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentTickets = mockTickets;
    mockInfiniteLoading = false;
    mockInfiniteError = null;
    mockInfiniteHasMore = false;
    mockHasAccess = true;
    mockCurrentUser = mockUser;
    mockOrganizations = [];
    mockSavedFiltersList = [];
    Array.from(mockSearchParams.keys()).forEach((k) => mockSearchParams.delete(k));
    mockFetchAccountType.mockResolvedValue({ userCategory: 'agent', accountType: 'Internal' });
    mockFetchEvalEligibility.mockResolvedValue({ canCreateEval: true });
    mockFetchJiraConfig.mockResolvedValue({ support_request_type_id: '104' });
    mockFetchBulkOptions.mockResolvedValue({});
    const { http } = require('@/lib/http');
    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, preferences: {} }),
    });
    (http.put as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
  });

  it('renders main view with correct title and elements', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    expect(screen.getByText('Integration error with peripheral bus 1457')).toBeInTheDocument();
  });

  it('limits Product L2 options to the selected Product L1 using cached hierarchy options', async () => {
    mockFetchBulkOptions.mockResolvedValue({
      'product-hierarchy': [
        { value: 'l1-core', label: 'Core', children: [{ value: 'l2-mips', label: 'MIPS' }] },
        { value: 'l1-utilities', label: 'Utilities', children: [{ value: 'l2-installer', label: 'Installer' }] },
      ],
    });

    render(<TicketsView />);

    fireEvent.click(await screen.findByRole('button', { name: /All Product L1/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Core' }));
    fireEvent.click(await screen.findByRole('button', { name: /All Product L2/i }));

    expect(await screen.findByRole('button', { name: 'MIPS' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Installer' })).not.toBeInTheDocument();
    expect(mockFetchBulkOptions).toHaveBeenCalledWith('104');
  });

  it('filters table data on search', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Integration error with peripheral bus 1457')).toBeInTheDocument();
    });

    const searchInput = screen.getAllByPlaceholderText(/Search requests/i)[0];
    expect(searchInput).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: '1457' } });

    await waitFor(() => {
      expect(screen.getByText('Integration error with peripheral bus 1457')).toBeInTheDocument();
    });
  });

  it('renders ticket link with correct href', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Integration error with peripheral bus 1457')).toBeInTheDocument();
    });

    const ticketLink = screen.getByText('Integration error with peripheral bus 1457').closest('a');
    expect(ticketLink).toHaveAttribute('href', expect.stringContaining('/tickets/MIPS-1457'));
  });

  it('renders tabs and allows switching active tab', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const openRequestsBtn = screen.getByRole('button', { name: /Open Requests/i });
    expect(openRequestsBtn).toBeInTheDocument();
    fireEvent.click(openRequestsBtn);
  });

  it.each(['Open Requests', 'All Requests'])(
    'shows the appropriate status filter options on %s',
    async (tab) => {
      const { http } = require('@/lib/http');
      const excludedStatuses = ['Declined', 'Closed', 'Resolved', ' DECLINED ', ' closed ', 'rEsOlVeD'];
      mockSearchParams.set('tab', tab);
      (http.get as jest.Mock).mockImplementation((url: string) => Promise.resolve({
        ok: true,
        json: async () => url === '/api/jira/metadata'
          ? { success: true, statuses: ['Open', 'In Progress', 'Reopened', ...excludedStatuses] }
          : { success: true, preferences: {} },
      }));

      render(<TicketsView />);

      fireEvent.click(await screen.findByRole('button', { name: /All Status/i }));
      expect(await screen.findByRole('button', { name: /^Open(?: What Open means)?$/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^In Progress(?:\s|$)/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Reopened(?:\s|$)/ })).toBeInTheDocument();

      for (const status of ['Declined', 'Closed', 'Resolved']) {
        const options = screen.queryAllByRole('button', { name: new RegExp(`^${status}(?:\\s|$)`, 'i') });
        if (tab === 'Open Requests') {
          expect(options).toHaveLength(0);
        } else {
          expect(options).toHaveLength(2);
        }
      }
    }
  );

  it('opens configure columns dropdown and resets column visibility to default', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const configBtn = screen.getAllByLabelText('Configure columns')[0];
    fireEvent.click(configBtn);

    expect(screen.getByText('Configure Columns')).toBeInTheDocument();

    const resetBtn = screen.getByText('Reset to default');
    fireEvent.click(resetBtn);
  });

  it('navigates to linked Jira requests when clicked', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const linkedBtn = screen.getByRole('button', { name: /Linked Jira Requests/i });
    fireEvent.click(linkedBtn);

    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/tickets/linked-requests'));
  });

  it('triggers create request navigation from dropdown', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const createTrigger = screen.getByRole('button', { name: /Create New Request/i });
    fireEvent.click(createTrigger);

    const supportReqOption = screen.getByText('Create Support Request');
    fireEvent.click(supportReqOption);

    expect(mockPush).toHaveBeenCalledWith('/tickets/new');
  });

  it('triggers full dataset export from export dropdown', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const exportBtn = screen.getAllByTestId('icon-download')[0].closest('button');
    if (exportBtn) {
      fireEvent.click(exportBtn);
    }

    const fullDatasetItem = await screen.findByText(/Full Dataset/i);
    fireEvent.click(fullDatasetItem);

    expect(mockStartFullDatasetExport).toHaveBeenCalled();
  });

  it('handles table column sorting by subject, priority, and date', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    // Sort by Subject
    const subjectHeader = screen.getByText('Subject');
    fireEvent.click(subjectHeader);
    fireEvent.click(subjectHeader); // toggle direction

    // Sort by Priority
    const priorityHeader = screen.getByText('Priority');
    fireEvent.click(priorityHeader);

    // Sort by Status
    const statusHeader = screen.getByText('Status');
    fireEvent.click(statusHeader);

    // Sort by Created Date
    const createdHeader = screen.getByText('Created Date');
    fireEvent.click(createdHeader);
  });

  it('handles URL filter parameter for critical requests', async () => {
    mockSearchParams.set('filter', 'critical');
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });
    mockSearchParams.delete('filter');
  });

  it('handles URL filter parameter for unassigned requests', async () => {
    mockSearchParams.set('filter', 'unassigned');
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });
    mockSearchParams.delete('filter');
  });

  it('handles URL filter parameter for in-progress requests', async () => {
    mockSearchParams.set('filter', 'in-progress');
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });
    mockSearchParams.delete('filter');
  });

  it('toggles column checkboxes in Configure Columns dropdown', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    const configBtn = screen.getAllByLabelText('Configure columns')[0];
    fireEvent.click(configBtn);

    const checkboxes = screen.getAllByRole('checkbox');
    if (checkboxes.length > 0) {
      fireEvent.click(checkboxes[0]);
    }
  });

  it('handles selecting rows, floating bar actions, and executing bulk update', async () => {
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
      },
    });

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    // Check all row checkboxes
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.length).toBeGreaterThan(0);
    fireEvent.click(checkboxes[0]); // Select all

    // Floating bar appears with selected items
    await waitFor(() => {
      expect(screen.getByText(/selected/i)).toBeInTheDocument();
    });

    // Test copy to clipboard in floating bar
    const copyBtn = screen.getByTitle('Copy to clipboard');
    fireEvent.click(copyBtn);
    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith('Copied details to clipboard', 'info');

    // Click Edit button in floating bar to open Bulk Edit modal
    const editBtn = screen.getByRole('button', { name: /^Edit$/i });
    fireEvent.click(editBtn);

    expect(screen.getByText('Bulk edit')).toBeInTheDocument();

    // Click Save button in modal to trigger bulk update
    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Successfully updated'), 'success');
    });
  });

  it('triggers ticket row dropdown actions (Copy Link, View Details, View Activity)', async () => {
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
      },
    });

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    // Helper to get fresh action button reference
    const getActionButton = () => screen.getAllByTestId('icon-morevertical')[0].closest('button')!;

    // Click Copy Link
    fireEvent.click(getActionButton());
    const copyLinkItem = await screen.findByText('Copy Link');
    fireEvent.click(copyLinkItem);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('/tickets/MIPS-'));
    expect(mockShowToast).toHaveBeenCalledWith('Link copied to clipboard', 'success');

    // Reopen menu for View Details
    fireEvent.click(getActionButton());
    const viewDetailsItem = await screen.findByText('View Details');
    fireEvent.click(viewDetailsItem);
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('tab=overview'));

    // Reopen menu for View Activity
    fireEvent.click(getActionButton());
    const viewActivityItem = await screen.findByText('View Activity');
    fireEvent.click(viewActivityItem);
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('tab=activity'));
  });

  it('renders customer view with 0 organizations, shows custom empty state, and navigates to eval request', async () => {
    mockCurrentUser = {
      name: 'Customer Zero',
      username: 'custzero@client.com',
      email: 'custzero@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [];
    mockCurrentTickets = [];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });
    mockFetchEvalEligibility.mockResolvedValue({ canCreateEval: true });

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('No Requests Yet')).toBeInTheDocument();
    });

    const createEvalBtn = screen.getByRole('button', { name: /Create Eval Request/i });
    expect(createEvalBtn).toBeInTheDocument();
    fireEvent.click(createEvalBtn);

    expect(mockPush).toHaveBeenCalledWith('/tickets/new?type=eval');
  });

  it('renders customer view with organizations and allows switching to My Site Id Requests tab', async () => {
    mockCurrentUser = {
      name: 'Customer Org',
      username: 'custorg@client.com',
      email: 'custorg@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [{ id: 'org-1', name: 'Client Corp' }];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('My Site Id Requests')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('My Site Id Requests'));
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining('tab=My+Site+Id+Requests'), expect.anything());
  });

  it('renders read-only agent view with limited tabs and disabled create actions', async () => {
    mockCurrentUser = {
      name: 'Readonly Agent',
      username: 'ro@mips.com',
      email: 'ro@mips.com',
      accountType: 'readonlyagent',
      groups: [],
    };
    mockFetchAccountType.mockResolvedValue({ userCategory: 'agent', accountType: 'readonlyagent' });

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('All Unassigned Requests')).toBeInTheDocument();
    });

    expect(screen.queryByText('My Requests')).toBeNull();
  });

  it('sorts table by Assignee and Reporter', async () => {
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    // Sort by Assignee
    const assigneeHeader = screen.getByText('Assignee');
    fireEvent.click(assigneeHeader);

    // Sort by Reporter
    const reporterHeader = screen.getByText('Reporter');
    fireEvent.click(reporterHeader);
  });

  it('applies saved filter when clicked from Saved Filters modal', async () => {
    mockSavedFiltersList = [
      {
        id: 'sf-1',
        name: 'Urgent Tickets',
        tab: 'All Requests',
        filters: { searchQuery: 'bus', priorityFilter: 'High' },
      },
    ];

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Requests')).toBeInTheDocument();
    });

    // Open Saved Filters modal (use first button with saved filters label)
    const savedFilterBtns = screen.getAllByRole('button', { name: /Saved filters/i });
    fireEvent.click(savedFilterBtns[0]);

    // Filter row appears
    const filterItem = await screen.findByText('Urgent Tickets');
    expect(filterItem).toBeInTheDocument();

    // Click Apply on saved filter with different tab & rich filters
    mockSavedFiltersList = [
      {
        id: 'sf-2',
        name: 'Cross Tab Filter',
        tab: 'My Requests',
        filters: {
          searchQuery: 'boot',
          statusFilter: 'Open',
          priorityFilter: 'Critical',
          organizationFilter: 'Acme',
          assigneeFilter: 'alice',
          productL1Filter: 'MIPS',
          productL2Filter: 'P8700',
          typeFilter: 'Support Request',
          siteIdFilter: 'SITE-1',
          labelFilter: 'urgent',
        },
      },
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(mockReplace).toHaveBeenCalled();
  });

  it('hydrates session tab filters, saves active filter, and fetches customer site IDs', async () => {
    const { http } = require('@/lib/http');
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/jira/user/site-ids') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ success: true, site_ids: ['SITE-100'] }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true, preferences: {} }),
      });
    });

    sessionStorage.setItem(
      'starling_requests_tab_filters',
      JSON.stringify({
        'My Requests': {
          searchQuery: 'peripheral',
          statusFilter: ['In Progress'],
          priorityFilter: [],
          organizationFilter: [],
          assigneeFilter: [],
          productL1Filter: [],
          productL2Filter: [],
          typeFilter: [],
          siteIdFilter: [],
        },
      })
    );

    mockCurrentUser = {
      name: 'Customer Org',
      username: 'cust@client.com',
      email: 'cust@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [{ id: 'org-1', name: 'Client Corp' }];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });

    render(<TicketsView />);

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith('/api/jira/user/site-ids');
    });

    // Ensure an active search filter is set and open Save Filter modal
    const searchInputs = screen.getAllByPlaceholderText(/Search/i);
    if (searchInputs[0]) {
      fireEvent.change(searchInputs[0], { target: { value: 'peripheral' } });
    }
    const saveFilterBtn = screen.queryAllByRole('button', { name: /Save filter/i })[0];
    if (saveFilterBtn) {
      fireEvent.click(saveFilterBtn);
      const nameInput = await screen.findByPlaceholderText(/e\.g\. Critical Open Tickets/i);
      fireEvent.change(nameInput, { target: { value: 'My Saved View' } });
      fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
      await waitFor(() => {
        expect(mockSaveFilter).toHaveBeenCalled();
      });
    }

    sessionStorage.removeItem('starling_requests_tab_filters');
  });

  it('renders string reporters, displayName-only object reporters, and watchers', async () => {
    mockCurrentTickets = [
      {
        ...mockTickets[0],
        id: 'MIPS-2001',
        key: 'MIPS-2001',
        issueKey: 'MIPS-2001',
        reporter: 'Jane Doe',
        watchers: ['agent@mips.com', { displayName: 'Watcher Two' }],
      },
      {
        ...mockTickets[1],
        id: 'MIPS-2002',
        key: 'MIPS-2002',
        issueKey: 'MIPS-2002',
        reporter: 'jane@example.com',
        watchers: [],
      },
      {
        ...mockTickets[1],
        id: 'MIPS-2003',
        key: 'MIPS-2003',
        issueKey: 'MIPS-2003',
        reporter: { displayName: 'Alan Turing' },
        watchers: [],
      },
    ];

    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Jane D.')).toBeInTheDocument();
      expect(screen.getByText('jane@example.com')).toBeInTheDocument();
      expect(screen.getByText('Alan T.')).toBeInTheDocument();
    });
  });

  it('handles ConfigureColumnsDropdown click-outside and preference persistence errors', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { http } = require('@/lib/http');
    (http.put as jest.Mock).mockRejectedValueOnce(new Error('put fail'));

    render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());

    const colBtn = screen.getAllByRole('button', { name: /Configure columns/i })[0];
    fireEvent.click(colBtn);
    expect(screen.getByText('Configure Columns')).toBeInTheDocument();

    // Trigger saveColumnPreferenceToBackend error via Reset
    fireEvent.click(screen.getByRole('button', { name: /Reset to default/i }));
    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith('Failed to persist column preferences to backend:', expect.any(Error));
    });

    // Click outside to close dropdown
    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(screen.queryByText('Configure Columns')).not.toBeInTheDocument();
    });

    consoleSpy.mockRestore();
  });

  it('handles account loading failure and user without username', async () => {
    mockFetchAccountType.mockRejectedValueOnce(new Error('account error'));
    const { rerender } = render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());

    mockCurrentUser = {
      name: 'No Username',
      email: 'nouser@mips.com',
      accountType: 'atlassian',
      groups: [],
    };
    rerender(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());
  });

  it('loads GTC user column preferences and handles preferences/metadata fetch errors', async () => {
    const prevGtc = process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS;
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = 'agent@mips.com';
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { http } = require('@/lib/http');

    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/user/preferences') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            preferences: { ticketsTableColumns: ['id', 'subject', 'status'] },
          }),
        });
      }
      if (url === '/api/jira/metadata') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            statuses: ['Open', 'Declined', 'In Progress'],
            priorities: ['1-Highest', '3-Medium', 'CustomPriority'],
            assignees: ['John:acc-1', 'John Developer:acc-1', 'Alice:acc-2'],
            organizations: ['Org A'],
            products: ['Prod A'],
            productL2s: ['L2 A'],
            requestTypes: ['Submit a request or incident', 'Eval Request'],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({ success: true }) });
    });

    const { unmount } = render(<TicketsView />);
    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith('/api/user/preferences');
      expect(http.get).toHaveBeenCalledWith('/api/jira/metadata');
    });
    unmount();

    // Now test both endpoints rejecting
    (http.get as jest.Mock).mockRejectedValue(new Error('network error'));
    render(<TicketsView />);
    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalledWith('Failed to fetch user preferences from backend:', expect.any(Error));
      expect(consoleSpy).toHaveBeenCalledWith('Failed to fetch JIRA metadata', expect.any(Error));
    });

    consoleSpy.mockRestore();
    process.env.NEXT_PUBLIC_TRADE_COMPLIANCE_USERS = prevGtc;
  });

  it('cleans obsolete localStorage keys, hydrates session filters on tab param, and handles beforeunload', async () => {
    localStorage.setItem('lastAppliedFilter_legacy', 'old');
    mockSearchParams.set('tab', 'All Requests');
    sessionStorage.setItem(
      'starling_requests_tab_filters',
      JSON.stringify({
        'All Requests': {
          searchQuery: 'Bootloader',
          statusFilter: ['Open'],
          priorityFilter: [],
          organizationFilter: [],
          assigneeFilter: [],
          productL1Filter: [],
          productL2Filter: [],
          typeFilter: [],
          siteIdFilter: [],
        },
      })
    );

    const { unmount } = render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());
    expect(localStorage.getItem('lastAppliedFilter_legacy')).toBeNull();

    fireEvent(window, new Event('beforeunload'));
    unmount();
    sessionStorage.removeItem('starling_requests_tab_filters');
  });

  it('handles invalid tab param and All Unassigned Requests redirect for customer', async () => {
    mockCurrentUser = {
      name: 'Customer Org',
      username: 'cust@client.com',
      email: 'cust@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [{ id: 'org-1', name: 'Client Corp' }];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });

    mockSearchParams.set('tab', 'All Unassigned Requests');
    const { rerender } = render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());

    mockSearchParams.set('tab', 'Unknown Tab');
    rerender(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());
  });

  it('renders Access Restricted when user has no access and is not customer', async () => {
    mockHasAccess = false;
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    });
  });

  it('renders error banner and calls retry on Retry button click', async () => {
    mockInfiniteError = 'Failed to load tickets';
    render(<TicketsView />);

    await waitFor(() => {
      expect(screen.getByText('Failed to load tickets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(mockRetry).toHaveBeenCalled();
  });

  it('sorts by ID column and renders single-word assignee/reporter names', async () => {
    mockCurrentTickets = [
      {
        ...mockTickets[0],
        id: 'MIPS-20',
        key: 'MIPS-20',
        issueKey: 'MIPS-20',
        assignee: 'Bob',
        reporter: 'Alice',
      },
      {
        ...mockTickets[1],
        id: 'MIPS-5',
        key: 'MIPS-5',
        issueKey: 'MIPS-5',
        assignee: { displayName: 'Charlie' },
        reporter: { displayName: 'Dana' },
      },
    ];

    render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Bob')).toBeInTheDocument());
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Dana')).toBeInTheDocument();

    const idHeader = screen.getByText('ID');
    fireEvent.click(idHeader);
    fireEvent.click(idHeader);
  });

  it('exports Current View CSV for filtered tickets and handles empty export', async () => {
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();

    render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());

    // Open desktop export dropdown
    const exportIcon = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(exportIcon);
    const currentViewItem = await screen.findByText('Current View');
    fireEvent.click(currentViewItem);

    expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Exported'), 'success');
  });

  it('shows No records to export toast when exporting empty filtered view', async () => {
    mockCurrentTickets = [];
    render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Requests')).toBeInTheDocument());

    const exportIcon = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(exportIcon);
    const currentViewItem = await screen.findByText('Current View');
    fireEvent.click(currentViewItem);

    expect(mockShowToast).toHaveBeenCalledWith('No records to export', 'info');
  });

  it('navigates to Create Eval Request from header dropdown and empty state', async () => {
    mockCurrentTickets = [];
    render(<TicketsView />);
    const createNewReqBtn = await screen.findByRole('button', { name: /Create New Request/i });

    // Header Create New Request dropdown
    fireEvent.click(createNewReqBtn);
    const evalItem = await screen.findByText('Create Eval Request');
    fireEvent.click(evalItem);
    expect(mockPush).toHaveBeenCalledWith('/tickets/new?type=eval');

    // Empty state Create New dropdown
    fireEvent.click(screen.getByRole('button', { name: /^Create New$/i }));
    const emptyEvalItem = await screen.findByText('Create Eval Request');
    fireEvent.click(emptyEvalItem);
    expect(mockPush).toHaveBeenCalledWith('/tickets/new?type=eval');
  });

  it('handles customer My Site Id Requests Linked Jira Requests button and mobile Linked Jira button', async () => {
    mockCurrentUser = {
      name: 'Customer Org',
      username: 'cust@client.com',
      email: 'cust@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [{ id: 'org-1', name: 'Client Corp' }];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });
    mockSearchParams.set('tab', 'My Site Id Requests');

    render(<TicketsView />);
    const linkedBtns = await screen.findAllByRole('button', { name: /Linked Jira Requests/i });
    expect(linkedBtns.length).toBeGreaterThanOrEqual(1);
    linkedBtns.forEach((btn) => fireEvent.click(btn));
    expect(mockPush).toHaveBeenCalledWith(expect.stringContaining('/tickets/linked-requests'));
  });

  it('handles individual row selection, clearing selection, bulk edit field changes, cancel, and error', async () => {
    const { http } = require('@/lib/http');
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/jira/metadata') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            statuses: ['Open', 'In Progress'],
            priorities: ['1-Highest', '2-High'],
            assignees: ['John Developer:acc-1'],
          }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({ success: true, preferences: {} }) });
    });

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    render(<TicketsView />);
    await waitFor(() => expect(screen.getByText('Integration error with peripheral bus 1457')).toBeInTheDocument());

    // Select a single row via its checkbox (index 1, after select-all at index 0)
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[1]);
    await waitFor(() => expect(screen.getByText(/selected/i)).toBeInTheDocument());

    // Clear selection via X button in floating bar
    const clearBtn = screen.getByTestId('icon-x').closest('button')!;
    fireEvent.click(clearBtn);
    await waitFor(() => expect(screen.queryByText(/work items/i)).not.toBeInTheDocument());

    // Re-select single row and open Bulk Edit modal
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    expect(screen.getByText('Bulk edit')).toBeInTheDocument();

    // Close modal via modal header close button (onClose prop)
    const closeBtns = screen.getAllByRole('button', { name: /Close|Close modal/i });
    if (closeBtns.length > 0) fireEvent.click(closeBtns[closeBtns.length - 1]);
    await waitFor(() => expect(screen.queryByText('Bulk edit')).not.toBeInTheDocument());

    // Reopen and Cancel modal
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => expect(screen.queryByText('Bulk edit')).not.toBeInTheDocument());

    // Reopen Bulk Edit modal and change Assignee, Status, Priority
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    const keepAsIsButtons = screen.getAllByText('Keep as is');
    // 1. Assignee -> Unassigned
    fireEvent.click(keepAsIsButtons[0]);
    const unassignedOpts = await screen.findAllByText('Unassigned');
    fireEvent.click(unassignedOpts[unassignedOpts.length - 1]);
    // 2. Status -> In Progress
    fireEvent.click(keepAsIsButtons[1]);
    const inProgressOptions = await screen.findAllByText('In Progress');
    fireEvent.click(inProgressOptions[inProgressOptions.length - 1]);
    // 3. Priority -> High
    fireEvent.click(keepAsIsButtons[2]);
    const highOptions = await screen.findAllByText('High');
    fireEvent.click(highOptions[highOptions.length - 1]);

    // Save successfully
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await waitFor(() => {
      expect(mockUpdateTicket).toHaveBeenCalled();
      expect(mockFetchTransitions).toHaveBeenCalled();
      expect(mockDoTransition).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Successfully updated'), 'success');
    });

    // Now test bulk update error path
    mockUpdateTicket.mockRejectedValueOnce(new Error('bulk fail'));
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    const keepBtns2 = screen.getAllByText('Keep as is');
    fireEvent.click(keepBtns2[0]);
    const unassignedOpts2 = await screen.findAllByText('Unassigned');
    fireEvent.click(unassignedOpts2[unassignedOpts2.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Failed to update some requests', 'error');
    });
    consoleSpy.mockRestore();
  });

  it('covers remaining branches: custom priorities sort, duplicate assignees, non-numeric IDs, site-ids catch, sessionStorage error, mobile search, and selected CSV export', async () => {
    global.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    global.URL.revokeObjectURL = jest.fn();
    sessionStorage.setItem('starling_requests_tab_filters', '{invalid-json');

    const { http } = require('@/lib/http');
    (http.get as jest.Mock).mockImplementation((url: string) => {
      if (url === '/api/jira/metadata') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            success: true,
            statuses: ['Open', 'Resolved'],
            priorities: ['CustomZ', 'CustomA'],
            assignees: ['John:acc-99', 'Jonathan Longname:acc-99'],
          }),
        });
      }
      if (url === '/api/jira/user/site-ids') {
        return Promise.reject(new Error('Site IDs network error'));
      }
      return Promise.resolve({ ok: true, json: async () => ({ success: true, preferences: {} }) });
    });

    mockCurrentUser = {
      name: 'Customer NoOrg',
      username: 'cust_no_org@client.com',
      email: 'cust_no_org@client.com',
      accountType: 'customer',
      groups: [],
    };
    mockOrganizations = [];
    mockFetchAccountType.mockResolvedValue({ userCategory: 'customer', accountType: 'Customer' });
    mockSearchParams.set('tab', 'Open Requests');

    // Tickets with non-numeric IDs to hit non-numeric ID sort fallback (lines 1247-1248)
    mockCurrentTickets = [
      {
        id: 'ALPHA',
        issueKey: 'ALPHA',
        key: 'ALPHA',
        summary: 'Non numeric ticket Alpha',
        status: 'Open',
        priority: 'CustomA',
        created: '2026-01-15T10:00:00Z',
        assignee: { displayName: 'John', accountId: 'acc-99', fullName: 'John' },
        reporter: { displayName: 'Customer User', emailAddress: 'client@example.com' },
        issueType: { name: 'Support Request' },
        accountType: 'Customer',
      },
      {
        id: 'BETA',
        issueKey: 'BETA',
        key: 'BETA',
        summary: 'Non numeric ticket Beta',
        status: 'Resolved',
        priority: 'CustomZ',
        created: '2026-01-16T10:00:00Z',
        assignee: { displayName: 'Jonathan Longname', accountId: 'acc-99', fullName: 'Jonathan Longname' },
        reporter: { displayName: 'Customer User', emailAddress: 'client@example.com' },
        issueType: { name: 'Support Request' },
        accountType: 'Customer',
      },
    ];

    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    render(<TicketsView />);

    await waitFor(() => expect(screen.getByText('Non numeric ticket Alpha')).toBeInTheDocument());

    // 1. Sort by ID (both ALPHA and BETA have no numbers, hitting non-numeric fallback)
    const idHeader = screen.getByRole('columnheader', { name: /^ID/i });
    fireEvent.click(idHeader);

    // 2. Mobile and desktop search inputs (hit both onChange handlers)
    const searchInputs = screen.getAllByPlaceholderText('Search requests');
    if (searchInputs[0]) fireEvent.change(searchInputs[0], { target: { value: 'Alpha' } });
    if (searchInputs[1]) fireEvent.change(searchInputs[1], { target: { value: 'AlphaMobile' } });

    // 3. Open Saved Filters and Save Filter from toolbar
    const savedFiltersBtn = screen.queryByRole('button', { name: /^Saved filters$/i });
    if (savedFiltersBtn) fireEvent.click(savedFiltersBtn);

    const saveFilterButtons = screen.queryAllByRole('button', { name: /^Save filter$/i });
    saveFilterButtons.forEach((btn) => fireEvent.click(btn));

    // 4. Select row and export selected
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[1]);

    const exportBtn = screen.getAllByTestId('icon-download')[0].closest('button')!;
    fireEvent.click(exportBtn);
    const currentViewOption = await screen.findByText(/Current View/i);
    fireEvent.click(currentViewOption);
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Exported 1 records'), 'success');

    // Wait for site-ids catch to execute
    await waitFor(() => {
      expect(consoleErrorSpy).toHaveBeenCalledWith('Failed to fetch user site IDs', expect.anything());
    });

    // 5. Test Empty state Create Support Request
    mockCurrentTickets = [];
    mockOrganizations = [{ id: 'org-1', name: 'Org 1' }];
    const { unmount } = render(<TicketsView />);
    const createNewDropdown = await screen.findByRole('button', { name: /^Create New$/i });
    fireEvent.click(createNewDropdown);
    const createSupportItem = await screen.findByText('Create Support Request');
    fireEvent.click(createSupportItem);
    expect(mockPush).toHaveBeenCalledWith('/tickets/new');

    unmount();
    sessionStorage.removeItem('starling_requests_tab_filters');
    consoleErrorSpy.mockRestore();
  });
});
