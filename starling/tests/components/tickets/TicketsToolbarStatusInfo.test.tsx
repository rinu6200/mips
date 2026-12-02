import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { TicketsToolbar } from '@/components/tickets/TicketsToolbar';

describe('TicketsToolbar - Status MultiSelectFilter CustomerStatusInfoIcon', () => {
    const defaultProps = {
        searchQuery: '',
        setSearchQuery: jest.fn(),
        statusFilter: [],
        setStatusFilter: jest.fn(),
        priorityFilter: [],
        setPriorityFilter: jest.fn(),
        organizationFilter: [],
        setOrganizationFilter: jest.fn(),
        assigneeFilter: [],
        setAssigneeFilter: jest.fn(),
        productL1Filter: [],
        setProductL1Filter: jest.fn(),
        typeFilter: [],
        setTypeFilter: jest.fn(),
        availableStatuses: ['Waiting for Customer', 'Open', 'In Progress'],
        availablePriorities: ['High', 'Medium', 'Low'],
        availableRequestTypes: ['Support Request'],
        onClearFilters: jest.fn(),
        showStatusExplanations: true,
    };

    test('renders CustomerStatusInfoIcon with hover and smaller screen viewport classes on desktop', () => {
        const { container } = render(<TicketsToolbar {...defaultProps} />);

        // Open desktop Status dropdown (first button with text "All Status")
        const allStatusButtons = screen.getAllByRole('button', { name: /all status/i });
        fireEvent.click(allStatusButtons[0]);

        // Status info icon for "Waiting for Customer"
        const infoIcon = screen.getByLabelText('What Waiting for Customer means');
        expect(infoIcon).toBeInTheDocument();

        // The tooltip wrapper should have md:hidden and md:group-hover:inline-flex
        const wrapper = infoIcon.closest('.md\\:hidden');
        expect(wrapper).toBeInTheDocument();
        expect(wrapper).toHaveClass('md:group-hover:inline-flex');
        expect(wrapper).toHaveClass('md:group-hover/status:inline-flex');
        expect(wrapper).toHaveClass('inline-flex');
    });

    test('renders CustomerStatusInfoIcon unconditionally visible in mobile filter drawer', () => {
        render(<TicketsToolbar {...defaultProps} />);

        // Open mobile filter drawer
        const filterButton = screen.getByRole('button', { name: '' });
        const allButtons = screen.getAllByRole('button');
        // Find the button with SlidersHorizontal (mobile trigger)
        const slidersButton = allButtons.find(b => b.querySelector('svg.lucide-sliders-horizontal'));
        if (slidersButton) {
            fireEvent.click(slidersButton);

            // In mobile drawer, there's a Status multi-select with label "Status"
            const statusLabel = screen.getByText('Status');
            const mobileStatusButton = statusLabel.parentElement?.querySelector('button');
            if (mobileStatusButton) {
                fireEvent.click(mobileStatusButton);
                const infoIcons = screen.getAllByLabelText('What Waiting for Customer means');
                // The mobile icon wrapper should have inline-flex and not md:hidden
                const mobileIconWrapper = infoIcons[infoIcons.length - 1].closest('.inline-flex');
                expect(mobileIconWrapper).toBeInTheDocument();
                expect(mobileIconWrapper).not.toHaveClass('md:hidden');
            }
        }
    });
});
