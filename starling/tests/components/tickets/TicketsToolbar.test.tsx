import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TicketsToolbar } from '../../../src/components/tickets/TicketsToolbar';

jest.mock('lucide-react', () => {
    return new Proxy({}, {
        get: (target, prop) => {
            const MockIcon = (props: any) => <span data-testid={`icon-${String(prop).toLowerCase()}`} {...props} />;
            MockIcon.displayName = String(prop);
            return MockIcon;
        },
    });
});

jest.mock('@/components/ui', () => {
    const actual = jest.requireActual('@/components/ui');
    return {
        ...actual,
        MultiSelectFilter: ({
            label,
            placeholder,
            options,
            value,
            onChange,
        }: {
            label?: string;
            placeholder: string;
            options: Array<{ label: string; value: string; render?: () => React.ReactNode }>;
            value: string[];
            onChange: (val: string[]) => void;
        }) => (
            <div data-testid={`filter-${placeholder}`}>
                {label && <span>{label}</span>}
                <span>{placeholder}</span>
                <div data-testid={`options-${placeholder}`}>
                    {options.map((opt) => (
                        <button
                            key={opt.value}
                            type="button"
                            onClick={() => onChange([...value, opt.value])}
                        >
                            {opt.render ? opt.render() : opt.label}
                        </button>
                    ))}
                </div>
            </div>
        ),
    };
});

const baseProps = {
    searchQuery: '',
    setSearchQuery: jest.fn(),
    statusFilter: [] as string[],
    setStatusFilter: jest.fn(),
    priorityFilter: [] as string[],
    setPriorityFilter: jest.fn(),
    organizationFilter: [] as string[],
    setOrganizationFilter: jest.fn(),
    assigneeFilter: [] as string[],
    setAssigneeFilter: jest.fn(),
    productL1Filter: [] as string[],
    setProductL1Filter: jest.fn(),
    typeFilter: [] as string[],
    setTypeFilter: jest.fn(),
    onClearFilters: jest.fn(),
};

describe('TicketsToolbar', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders default filters without optional internal or action buttons', () => {
        render(<TicketsToolbar {...baseProps} />);

        expect(screen.getByTestId('filter-All Types')).toBeInTheDocument();
        expect(screen.getByTestId('filter-All Status')).toBeInTheDocument();
        expect(screen.getByTestId('filter-All Priority')).toBeInTheDocument();
        expect(screen.getByTestId('filter-All Product L1')).toBeInTheDocument();

        expect(screen.queryByTestId('filter-All Assignees')).not.toBeInTheDocument();
        expect(screen.queryByTestId('filter-All Organizations')).not.toBeInTheDocument();
        expect(screen.queryByTestId('filter-All Product L2')).not.toBeInTheDocument();
        expect(screen.queryByTestId('filter-All Site Ids')).not.toBeInTheDocument();
        expect(screen.queryByText('Clear Filter')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Saved filters' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save filter' })).not.toBeInTheDocument();
    });

    it('renders request types, status explanations, priorities, assignees, orgs, product L2, and site IDs', () => {
        const setProductL2Filter = jest.fn();
        const setSiteIdFilter = jest.fn();

        render(
            <TicketsToolbar
                {...baseProps}
                canViewInternalFilters={true}
                showAssigneeFilter={true}
                showSiteIdFilter={true}
                showStatusExplanations={true}
                availableRequestTypes={[
                    'Submit a request or incident',
                    'Access Request',
                    'Custom Unknown Type',
                ]}
                availableStatuses={['Waiting for customer', 'Open']}
                availablePriorities={['High', 'Low']}
                availableAssignees={[
                    { name: 'Alice', accountId: 'acc-1' },
                    { name: 'Bob', accountId: '' },
                    'Charlie',
                ]}
                availableOrganizations={['Org A', 'Org B']}
                availableProductL1s={['L1-A']}
                productL2Filter={['L2-1']}
                setProductL2Filter={setProductL2Filter}
                availableProductL2s={['L2-1', 'L2-2']}
                siteIdFilter={['SITE-1']}
                setSiteIdFilter={setSiteIdFilter}
                availableSiteIds={['SITE-1', 'SITE-2']}
                labelFilter={['urgent']}
                setLabelFilter={jest.fn()}
                availableLabels={['urgent', 'customer priority']}
            />
        );

        expect(screen.getByText('Support Request')).toBeInTheDocument();
        expect(screen.getByText('Access Request')).toBeInTheDocument();
        expect(screen.getByText('Custom Unknown Type')).toBeInTheDocument();

        expect(screen.getByText('Waiting for customer')).toBeInTheDocument();
        expect(screen.getByLabelText('What Waiting for customer means')).toBeInTheDocument();
        expect(screen.getByText('Open')).toBeInTheDocument();

        expect(screen.getByTestId('filter-All Assignees')).toBeInTheDocument();
        expect(screen.getByText('Unassigned')).toBeInTheDocument();
        expect(screen.getByText('Alice')).toBeInTheDocument();
        expect(screen.getByText('Bob')).toBeInTheDocument();
        expect(screen.getByText('Charlie')).toBeInTheDocument();

        expect(screen.getByTestId('filter-All Organizations')).toBeInTheDocument();
        expect(screen.getByText('Org A')).toBeInTheDocument();

        expect(screen.getByTestId('filter-All Product L2')).toBeInTheDocument();
        expect(screen.getByText('L2-2')).toBeInTheDocument();

        expect(screen.getByTestId('filter-All Site Ids')).toBeInTheDocument();
        expect(screen.getByText('SITE-2')).toBeInTheDocument();
        expect(screen.getByTestId('filter-All Labels')).toBeInTheDocument();
        expect(screen.getByText('customer priority')).toBeInTheDocument();
    });

    it('hides assignee filter when showAssigneeFilter is false even if canViewInternalFilters is true', () => {
        render(
            <TicketsToolbar
                {...baseProps}
                canViewInternalFilters={true}
                showAssigneeFilter={false}
            />
        );

        expect(screen.queryByTestId('filter-All Assignees')).not.toBeInTheDocument();
        expect(screen.getByTestId('filter-All Organizations')).toBeInTheDocument();
    });

    it('computes activeFiltersCount and hasFilters across all filter types and handles Clear Filter', () => {
        const onClearFilters = jest.fn();
        render(
            <TicketsToolbar
                {...baseProps}
                searchQuery="bug"
                statusFilter={['Open']}
                priorityFilter={['High']}
                organizationFilter={['Org A']}
                assigneeFilter={['acc-1']}
                productL1Filter={['L1']}
                productL2Filter={['L2']}
                typeFilter={['Access Request']}
                siteIdFilter={['SITE-1']}
                showAssigneeFilter={true}
                showSiteIdFilter={true}
                onClearFilters={onClearFilters}
            />
        );

        // Mobile badge shows 8 active filters
        expect(screen.getByText('8')).toBeInTheDocument();

        const clearBtn = screen.getByRole('button', { name: /Clear Filter/i });
        fireEvent.click(clearBtn);
        expect(onClearFilters).toHaveBeenCalledTimes(1);
    });

    it('renders Saved Filters and Save Filter buttons with count badge and disabled state', () => {
        const onOpenSavedFilters = jest.fn();
        const onOpenSaveFilter = jest.fn();

        const { rerender } = render(
            <TicketsToolbar
                {...baseProps}
                savedFiltersCount={3}
                onOpenSavedFilters={onOpenSavedFilters}
                onOpenSaveFilter={onOpenSaveFilter}
                hasActiveFilters={false}
            />
        );

        expect(screen.getByText('3')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Saved filters' }));
        expect(onOpenSavedFilters).toHaveBeenCalledTimes(1);

        const saveBtn = screen.getByRole('button', { name: 'Save filter' });
        expect(saveBtn).toBeDisabled();

        rerender(
            <TicketsToolbar
                {...baseProps}
                savedFiltersCount={0}
                onOpenSavedFilters={onOpenSavedFilters}
                onOpenSaveFilter={onOpenSaveFilter}
                hasActiveFilters={true}
            />
        );

        expect(screen.queryByText('0')).not.toBeInTheDocument();
        const enabledSaveBtn = screen.getByRole('button', { name: 'Save filter' });
        expect(enabledSaveBtn).not.toBeDisabled();
        fireEvent.click(enabledSaveBtn);
        expect(onOpenSaveFilter).toHaveBeenCalledTimes(1);
    });

    it('opens and closes the mobile filter drawer via trigger, backdrop, close button, Clear All, and Apply', () => {
        const onClearFilters = jest.fn();
        render(
            <TicketsToolbar
                {...baseProps}
                onClearFilters={onClearFilters}
                canViewInternalFilters={true}
                showAssigneeFilter={true}
                setProductL2Filter={jest.fn()}
                showSiteIdFilter={true}
                setSiteIdFilter={jest.fn()}
                setLabelFilter={jest.fn()}
                availableLabels={['urgent']}
            />
        );

        // Open drawer via mobile trigger button (contains icon-slidershorizontal)
        const triggerIcon = screen.getByTestId('icon-slidershorizontal');
        fireEvent.click(triggerIcon.closest('button')!);

        expect(screen.getByText('Filters')).toBeInTheDocument();
        expect(screen.getByText('Type')).toBeInTheDocument();
        expect(screen.getByText('Status')).toBeInTheDocument();
        expect(screen.getByText('Priority')).toBeInTheDocument();
        expect(screen.getByText('Assignee')).toBeInTheDocument();
        expect(screen.getByText('Organization')).toBeInTheDocument();
        expect(screen.getByText('Product L1')).toBeInTheDocument();
        expect(screen.getByText('Product L2')).toBeInTheDocument();
        expect(screen.getByText('Site ID')).toBeInTheDocument();
        expect(screen.getByText('Labels')).toBeInTheDocument();

        // Close via Apply button
        fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
        expect(screen.queryByText('Filters')).not.toBeInTheDocument();

        // Re-open and close via Clear All button
        fireEvent.click(screen.getByTestId('icon-slidershorizontal').closest('button')!);
        fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
        expect(onClearFilters).toHaveBeenCalledTimes(1);
        expect(screen.queryByText('Filters')).not.toBeInTheDocument();

        // Re-open and close via header X button
        fireEvent.click(screen.getByTestId('icon-slidershorizontal').closest('button')!);
        const closeIcons = screen.getAllByTestId('icon-x');
        fireEvent.click(closeIcons[closeIcons.length - 1].closest('button')!);
        expect(screen.queryByText('Filters')).not.toBeInTheDocument();

        // Re-open and close via backdrop click
        fireEvent.click(screen.getByTestId('icon-slidershorizontal').closest('button')!);
        const filtersHeading = screen.getByText('Filters');
        const drawerOverlay = filtersHeading.closest('.fixed')!;
        const backdrop = drawerOverlay.firstElementChild!;
        fireEvent.click(backdrop);
        expect(screen.queryByText('Filters')).not.toBeInTheDocument();
    });
});
