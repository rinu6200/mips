import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import DashboardPage from '@/components/dashboard/DashboardPage';

// Mock next/navigation
jest.mock('next/navigation', () => ({
    usePathname: jest.fn(() => '/dashboard'),
    useRouter: jest.fn(() => ({
        push: jest.fn(),
    })),
    useSearchParams: jest.fn(() => ({
        get: jest.fn().mockReturnValue(null),
    })),
}));

jest.mock('@/hooks/useTicketService', () => ({
    useTicketService: () => ({
        tickets: [],
        loading: false,
        error: null,
        hasAccess: true,
        fetchTickets: jest.fn(),
        fetchCounts: jest.fn().mockResolvedValue({ unassigned: 0, urgent: 0, in_progress: 0 }),
        fetchOrganization: jest.fn(),
    }),
}));

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: () => ({
        user: { name: 'Michael Scott', username: 'michael@example.com', email: 'michael@example.com', groups: ['group-1'] },
        loading: false,
    }),
}));

jest.mock('@/context/JiraContext', () => ({
    useJira: () => ({ hasAccess: true, organization: null, isOrgLoading: false }),
    JiraProvider: ({ children }: any) => <>{children}</>,
}));

jest.mock('@/hooks/useAdminAccess', () => ({
    useAdminAccess: () => ({ canAccessAdminPanel: false, canAccessAdminTools: false }),
}));

jest.mock('@/components/dashboard/WhatsNewCard', () => ({
    WhatsNewCard: () => <div data-testid="whats-new-card" />,
}));

describe('DashboardPage Component', () => {
    test('renders welcome message and last login', async () => {
        render(<DashboardPage />);

        await waitFor(() => {
            expect(screen.getByText('Michael')).toBeInTheDocument();
            expect(screen.getByText(/Last login/i)).toBeInTheDocument();
        });
    });

    test('redirects to /login if error is Not authenticated', async () => {
        const mockPush = jest.fn();
        const { useRouter } = jest.requireMock('next/navigation');
        useRouter.mockReturnValue({ push: mockPush });

        const ticketModule = require('@/hooks/useTicketService');
        jest.spyOn(ticketModule, 'useTicketService').mockReturnValue({
            tickets: [],
            loading: false,
            error: "Not authenticated",
            hasAccess: false,
            fetchTickets: jest.fn(),
            fetchCounts: jest.fn().mockResolvedValue({ unassigned: 0, urgent: 0, in_progress: 0 }),
            fetchOrganization: jest.fn(),
        });

        render(<DashboardPage />);

        await waitFor(() => {
            expect(mockPush).toHaveBeenCalledWith('/login');
        });
    });
});
