import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TicketOverviewCard } from '@/components/dashboard/TicketOverviewCard';

const mockPush = jest.fn();
// Mock next/navigation
jest.mock('next/navigation', () => ({
    useRouter: () => ({
        push: mockPush,
    }),
}));

describe('TicketOverviewCard Component', () => {
    const mockData = {
        unassigned: 12,
        urgentTickets: 3,
        inProgress: 24
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('renders with correct data values and handles card clicks', () => {
        render(<TicketOverviewCard data={mockData} isInternal={true} />);

        expect(screen.getByText('12')).toBeInTheDocument();
        expect(screen.getByText('3')).toBeInTheDocument();
        expect(screen.getByText('24')).toBeInTheDocument();

        expect(screen.getByText('Unassigned Requests')).toBeInTheDocument();
        expect(screen.getByText('Critical Requests')).toBeInTheDocument();
        expect(screen.getByText('In Progress Requests')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Unassigned Requests'));
        expect(mockPush).toHaveBeenCalledWith('/tickets?filter=unassigned');
    });

    test('renders Spin loaders when loading is true', () => {
        const { container } = render(<TicketOverviewCard data={mockData} isInternal={true} loading={true} />);
        
        // Assert that Spin components are rendered (e.g. animate-spin classes)
        const spinners = container.querySelectorAll('.animate-spin');
        expect(spinners.length).toBeGreaterThan(0);
    });
});

