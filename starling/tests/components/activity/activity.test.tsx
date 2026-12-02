import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ActivityPage } from '../../../src/components/activity/ActivityPage';
import { ActivityItem } from '../../../src/components/activity/ActivityItem';

// Mock Next.js navigation
jest.mock('next/navigation', () => ({
    usePathname: () => '/activity',
    useRouter: () => ({
        push: jest.fn(),
        replace: jest.fn(),
        back: jest.fn(),
    }),
    useSearchParams: () => new URLSearchParams(),
}));

// Mock user session
jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: () => ({
        user: { name: 'Matt Johnson', email: 'matt@mips.com', userCategory: 'internal', groups: [] },
        backendUser: { name: 'Matt Johnson', email: 'matt@mips.com', userCategory: 'internal', groups: [] },
        loading: false,
    }),
}));

// Mock MSAL
jest.mock('@azure/msal-react', () => ({
    useMsal: () => ({
        instance: {
            acquireTokenSilent: jest.fn(),
            loginPopup: jest.fn(),
            logoutPopup: jest.fn(),
        },
        accounts: [{ name: 'Matt Johnson', username: 'matt@mips.com' }],
    }),
}));

// Mock Lucide Icons
jest.mock('lucide-react', () => {
    return new Proxy({}, {
        get: (target, prop) => {
            if (prop === '__esModule') return true;
            return (props: any) => <div data-testid={`icon-${String(prop)}`} {...props} />;
        }
    });
});

describe('Activity Page', () => {
    it('renders the Activity title', () => {
        render(<ActivityPage />);
        expect(screen.getByText('Activity')).toBeInTheDocument();
    });

    it('renders filters in the header', () => {
        render(<ActivityPage />);
        expect(screen.getAllByText('All Activity').length).toBeGreaterThan(0);
        expect(screen.getAllByText('All Users').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Oldest First').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Export Activity Log').length).toBeGreaterThan(0);
    });

    it('renders the activity list with items', () => {
        render(<ActivityPage />);
        // Based on mockActivities in ActivityList.tsx
        const activityItems = screen.getAllByText(/Ticket created/i);
        expect(activityItems.length).toBeGreaterThan(0);
        expect(screen.getAllByText('Me:').length).toBeGreaterThan(0);
    });

    it('renders activity timestamps', () => {
        render(<ActivityPage />);
        expect(screen.getAllByText(/Apr 29, 2025/i).length).toBeGreaterThan(0);
    });

    describe('ActivityItem colorClass variants', () => {
        it('handles non-tailwind colorClass (not starting with bg-)', () => {
            render(
                <ActivityItem
                    initials="JD"
                    userName="John Doe"
                    description="Updated a project"
                    timestamp="10 mins ago"
                    colorClass="#ff0000"
                />
            );
            expect(screen.getByText('John Doe:')).toBeInTheDocument();
        });

        it('handles colorClass === "bg-teal-900"', () => {
            render(
                <ActivityItem
                    initials="JD"
                    userName="Jane Doe"
                    description="Created a task"
                    timestamp="5 mins ago"
                    colorClass="bg-teal-900"
                />
            );
            expect(screen.getByText('Jane Doe:')).toBeInTheDocument();
        });

        it('handles undefined colorClass and metadata absent', () => {
            render(
                <ActivityItem
                    initials="AB"
                    userName="Alice Brown"
                    description="Closed ticket"
                    timestamp="Just now"
                />
            );
            expect(screen.getByText('Alice Brown:')).toBeInTheDocument();
        });
    });
});
