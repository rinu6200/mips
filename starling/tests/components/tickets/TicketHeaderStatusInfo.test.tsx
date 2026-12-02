import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TicketHeader } from '@/components/tickets/TicketHeader';

// Mock next/navigation
jest.mock('next/navigation', () => ({
    useRouter: () => ({
        push: jest.fn(),
        refresh: jest.fn(),
    }),
    useSearchParams: () => ({
        get: jest.fn().mockReturnValue(null),
    }),
}));

// Mock hooks
const mockUserSession = {
    user: {
        username: 'john.doe',
        email: 'john@example.com',
        accountType: 'customer',
    },
};

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: () => mockUserSession,
}));

jest.mock('@/hooks/useTicketService', () => ({
    useTicketService: () => ({
        fetchTransitions: jest.fn().mockResolvedValue([
            { id: '11', to: { name: 'In Progress' } },
            { id: '21', to: { name: 'Waiting for Customer' } },
        ]),
        doTransition: jest.fn().mockResolvedValue(true),
        loading: false,
    }),
}));

jest.mock('@/components/ui', () => {
    const actual = jest.requireActual('@/components/ui');
    return {
        ...actual,
        useToast: () => ({ showToast: jest.fn() }),
    };
});

const baseTicket: any = {
    id: 'MIPS-101',
    title: 'Test Support Ticket',
    status: 'Waiting for Customer',
    priority: 'High',
    timeline: {
        createdAt: '2026-11-01T10:00:00Z',
    },
};

describe('TicketHeader Status Hover Explanation', () => {
    test('renders status info icon and shows hover explanation for customer view', async () => {
        mockUserSession.user.accountType = 'customer';
        render(<TicketHeader ticket={baseTicket} />);

        // Customer view renders badge and status info icon
        const icon = screen.getByLabelText('What Waiting for Customer means');
        expect(icon).toBeInTheDocument();

        fireEvent.mouseEnter(icon);

        await waitFor(() => {
            expect(
                screen.getByText(
                    "The Customer Success Team has asked a question and needs the customer's response before proceeding."
                )
            ).toBeInTheDocument();
        });
    });

    test('hides status info icon for agent login (full access agent)', () => {
        mockUserSession.user.accountType = 'atlassian';
        render(
            <TicketHeader
                ticket={{
                    ...baseTicket,
                    status: 'Waiting for Customer Ack',
                }}
            />
        );

        // Icon should be hidden for agent login
        expect(screen.queryByLabelText(/What .* means/)).not.toBeInTheDocument();
        expect(screen.queryByTestId('status-info-icon')).not.toBeInTheDocument();
    });

    test('hides status info icon for read-only agent login', () => {
        mockUserSession.user.accountType = 'readonlyagent';
        render(
            <TicketHeader
                ticket={{
                    ...baseTicket,
                    status: 'Waiting for Customer',
                }}
            />
        );

        // Icon should be hidden for read-only agent login
        expect(screen.queryByLabelText(/What .* means/)).not.toBeInTheDocument();
        expect(screen.queryByTestId('status-info-icon')).not.toBeInTheDocument();
    });
});
