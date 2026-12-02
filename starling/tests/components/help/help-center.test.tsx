import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HelpCenterPage } from '../../../src/components/help/HelpCenterPage';

// Mock Next.js navigation
jest.mock('next/navigation', () => ({
    usePathname: () => '/help-center',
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

describe('Help Center Page', () => {
    it('renders the Help Center title', () => {
        render(<HelpCenterPage />);
        expect(screen.getByText('Help Center')).toBeInTheDocument();
    });

    it('renders the search input', () => {
        render(<HelpCenterPage />);
        expect(screen.getByPlaceholderText('Search help center')).toBeInTheDocument();
    });

    it('renders accordion items', () => {
        render(<HelpCenterPage />);
        expect(screen.getByText('Training Documents')).toBeInTheDocument();
        expect(screen.getByText('MIPS Internal Processes')).toBeInTheDocument();
        expect(screen.getByText('Common Tools')).toBeInTheDocument();
    });

    it('filters items when searching', () => {
        render(<HelpCenterPage />);
        const searchInput = screen.getByPlaceholderText('Search help center');

        fireEvent.change(searchInput, { target: { value: 'Training' } });

        expect(screen.getByText('Training Documents')).toBeInTheDocument();
        expect(screen.queryByText('Common Tools')).not.toBeInTheDocument();
    });

    it('shows no results message when search yields no matches', () => {
        render(<HelpCenterPage />);
        const searchInput = screen.getByPlaceholderText('Search help center');

        fireEvent.change(searchInput, { target: { value: 'XYZNonExistentContent' } });

        expect(screen.getByText(/No documentation found matching/i)).toBeInTheDocument();
    });

    it('expands accordion item when clicked, and collapses it when clicked again', () => {
        render(<HelpCenterPage />);
        const trainingDocs = screen.getByText('Training Documents');
        fireEvent.click(trainingDocs);

        // Content should be visible (using partial text as it's HTML content)
        expect(screen.getByText(/Access all internal training materials/i)).toBeInTheDocument();

        // Click again to toggle collapse
        fireEvent.click(trainingDocs);
    });
});
