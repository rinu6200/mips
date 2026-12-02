import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TicketDetailsPage from '../../../../src/app/tickets/[ticketId]/page';

// Mock Next.js hooks
jest.mock('next/navigation', () => ({
    useParams: () => ({ ticketId: '1457' }),
    useRouter: () => ({
        back: jest.fn(),
        push: jest.fn(),
    }),
    useSearchParams: () => ({
        get: jest.fn().mockReturnValue(null),
    }),
}));

const mockFetchTicket = jest.fn();
const mockFetchActivities = jest.fn();
const mockFetchTicketChangelog = jest.fn();
const mockFetchTransitions = jest.fn();

jest.mock('@/hooks/useTicketService', () => ({
    useTicketService: () => ({
        fetchTicket: mockFetchTicket,
        fetchActivities: mockFetchActivities,
        fetchTicketChangelog: mockFetchTicketChangelog,
        fetchTransitions: mockFetchTransitions,
        fetchAvailableLabels: jest.fn().mockResolvedValue([]),
        updateTicketLabels: jest.fn().mockResolvedValue([]),
    }),
}));

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: () => ({
        user: { username: 'testuser', accountType: 'internal' },
        loading: false,
    }),
}));

const mockFetchAccountType = jest.fn();
const mockFetchJiraConfig = jest.fn();
const mockFetchServiceDeskAgents = jest.fn();

jest.mock('@/hooks/useTicketOptions', () => ({
    useTicketOptions: () => ({
        fetchAccountType: mockFetchAccountType,
        fetchJiraConfig: mockFetchJiraConfig,
        fetchServiceDeskAgents: mockFetchServiceDeskAgents,
        fetchFieldOptions: jest.fn().mockResolvedValue([]),
        fetchUsersByOrganization: jest.fn().mockResolvedValue([]),
        fetchAllServiceDeskUsers: jest.fn().mockResolvedValue([]),
        fetchAllOrganizations: jest.fn().mockResolvedValue([]),
    }),
}));

jest.mock('@/hooks/useLinkedRequests', () => ({
    useLinkedRequests: () => ({
        linkedRequests: [],
        linkedLoading: false,
        linkedTotal: 2,
        fetchLinkedRequests: jest.fn(),
    }),
}));

jest.mock('@/components/ui/Toast/Toast', () => ({
    useToast: () => ({ showToast: jest.fn() }),
    ToastProvider: ({ children }: any) => <>{children}</>,
}));

const mockRawJiraTicket = {
    id: "1457",
    key: "1457",
    summary: "Integration error with peripheral bus",
    status: "In Progress",
    priority: "Urgent",
    requestType: "Support Request",
    requestTypeId: "standard-issue-id",
    organizations: [{ name: "Acme Electronics" }],
    reporter: { displayName: "John Davis", emailAddress: "john@acme.com" },
    assignee: { displayName: "Matt Johnson", name: "mjohnson" },
    labels: ["Bug", "Hardware"],
    created: "2025-04-27T10:32:00.000Z",
    updated: "2025-04-28T14:15:00.000Z",
    description: "Sample description text",
    comments: [
        {
            id: "m1",
            author: { displayName: "John Davis" },
            body: "We are experiencing an integration error with the peripheral bus on our test board.",
            created: "2025-04-27T10:32:00.000Z",
        }
    ],
    attachments: [
        { id: "att-1", filename: "error_log.txt", name: "error_log.txt" }
    ],
    linkedTickets: [{}, {}],
};

describe('Figma UI Ticket Details Page', () => {
    beforeEach(() => {
        mockFetchTicket.mockResolvedValue(mockRawJiraTicket);
        mockFetchActivities.mockResolvedValue([]);
        mockFetchTicketChangelog.mockResolvedValue(null);
        mockFetchTransitions.mockResolvedValue([{ id: '10', name: 'In Progress' }]);
        mockFetchAccountType.mockResolvedValue({ accountType: 'internal' });
        mockFetchJiraConfig.mockResolvedValue({ eval_request_type_id: "eval-999" });
        mockFetchServiceDeskAgents.mockResolvedValue([]);
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    it('renders loading initially', () => {
        mockFetchTicket.mockReturnValue(new Promise(() => {}));
        const { container } = render(<TicketDetailsPage />);
        expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    });

    it('loads ticket data and renders title/header correctly', async () => {
        render(<TicketDetailsPage />);
        await waitFor(() => {
            expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/1457.*Integration error with peripheral bus/);
            expect(screen.getAllByText('In Progress').length).toBeGreaterThan(0);
        });
    });

    it('renders ticket details sidebar', async () => {
        render(<TicketDetailsPage />);
        await waitFor(() => {
            expect(screen.getAllByText('Request Details').length).toBeGreaterThan(0);
        });
        expect(screen.getByText('Acme Electronics')).toBeInTheDocument();
        expect(screen.getAllByText(/Critical/i).length).toBeGreaterThan(0);
    });

    it('renders discussion section and messages', async () => {
        render(<TicketDetailsPage />);
        await waitFor(() => {
            expect(screen.getByText('Comments')).toBeInTheDocument();
            expect(screen.getByText(/We are experiencing an integration error/)).toBeInTheDocument();
        });
    });

    it('renders right sidebar timeline and insights', async () => {
        render(<TicketDetailsPage />);
        await waitFor(() => {
            expect(screen.getByText('Timeline')).toBeInTheDocument();
            expect(screen.getByText(/Apr 27, 2025/)).toBeInTheDocument();
            expect(screen.getByText('Related Requests')).toBeInTheDocument();
            expect(screen.getByText('2 linked')).toBeInTheDocument();
        });
    });
});
