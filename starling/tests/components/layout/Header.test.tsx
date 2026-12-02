import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Header } from '../../../src/components/layout/Header';
import { useUserSession } from '@/hooks/useUserSession';
import { usePathname } from 'next/navigation';
import { useJira } from '@/context/JiraContext';
import { useAdminAccess } from '@/hooks/useAdminAccess';
import { useIsAccessApprover } from '@/hooks/useAccessPermissions';
import { useFeatureFlag } from '@/hooks/useFeatureFlag';
import { useTicketService } from '@/hooks/useTicketService';
import { getNavAccessType } from '@/utils/navAccess';

const mockUseUserSession = useUserSession as jest.MockedFunction<typeof useUserSession>;
const mockUsePathname = usePathname as jest.MockedFunction<typeof usePathname>;
const mockUseJira = useJira as jest.MockedFunction<typeof useJira>;
const mockUseAdminAccess = useAdminAccess as jest.MockedFunction<typeof useAdminAccess>;
const mockUseIsAccessApprover = useIsAccessApprover as jest.MockedFunction<typeof useIsAccessApprover>;
const mockUseFeatureFlag = useFeatureFlag as jest.MockedFunction<typeof useFeatureFlag>;
const mockUseTicketService = useTicketService as jest.MockedFunction<typeof useTicketService>;
const mockGetNavAccessType = getNavAccessType as jest.MockedFunction<typeof getNavAccessType>;

// Mock MSAL
jest.mock('@azure/msal-react', () => ({
    useMsal: () => ({
        instance: {
            acquireTokenSilent: jest.fn(),
            loginPopup: jest.fn(),
            logoutPopup: jest.fn(),
        },
        accounts: [
            {
                name: 'Matt Johnson',
                username: 'matt@mips.com',
                idTokenClaims: {
                    picture: null,
                },
            },
        ],
    }),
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

// Mock Next.js navigation
jest.mock('next/navigation', () => ({
    usePathname: jest.fn(() => '/dashboard'),
    useRouter: () => ({
        push: jest.fn(),
    }),
}));

// Mock hooks and utils
jest.mock('@/hooks/useTicketService', () => ({
    useTicketService: jest.fn(() => ({
        hasAccess: true,
        loading: false,
    })),
}));

jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlag: jest.fn((flag: string) => ({
        enabled: flag === 'KNOWLEDGE_BASE',
        loading: false,
    })),
}));

jest.mock('@/hooks/useAdminAccess', () => ({
    useAdminAccess: jest.fn(() => ({ canAccessAdminPanel: true, canAccessAdminTools: true })),
}));

jest.mock('@/hooks/useAccessPermissions', () => ({
    useIsAccessApprover: jest.fn(() => ({ data: false })),
}));

jest.mock('@/context/JiraContext', () => ({
    useJira: jest.fn(() => ({
        config: null,
        configLoading: false,
        hasAccess: true,
        organizationLoading: false,
    })),
}));

jest.mock('@/utils/navAccess', () => ({
    getNavAccessType: jest.fn(() => 'FULL_ACCESS'),
}));

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: jest.fn(() => ({
        user: {
            name: 'Matt Johnson',
            username: 'matt@mips.com',
            email: 'matt@mips.com',
            initials: 'MJ',
            profileImage: null,
            groups: [],
        },
        loading: false,
    })),
    clearSessionCache: jest.fn(),
}));

jest.mock('@/components/ThemeToggle', () => ({
    ThemeToggle: () => <div data-testid="theme-toggle" />,
}));

jest.mock('../../../src/components/layout/MobileDrawer', () => ({
    MobileDrawer: ({
        isOpen,
        onClose,
        activeTab,
        isRestrictedView,
        onOpenReleaseNotes,
    }: {
        isOpen: boolean;
        onClose: () => void;
        activeTab: string;
        isRestrictedView: boolean;
        onOpenReleaseNotes: () => void;
    }) => (
        <div
            data-testid="mobile-drawer"
            data-open={String(isOpen)}
            data-active-tab={activeTab}
            data-restricted={String(isRestrictedView)}
        >
            <button type="button" onClick={onClose}>Close Mobile Drawer</button>
            <button type="button" onClick={onOpenReleaseNotes}>Mobile Release Notes</button>
        </div>
    ),
}));

jest.mock('@/components/release-notes/ReleaseNotesModal', () => ({
    ReleaseNotesModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => (
        isOpen ? (
            <div data-testid="release-notes-modal">
                <button type="button" onClick={onClose}>Close Release Notes</button>
            </div>
        ) : null
    ),
}));

describe('Header Component', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockUsePathname.mockReturnValue('/dashboard');
        mockUseTicketService.mockReturnValue({ hasAccess: true, loading: false } as any);
        mockUseFeatureFlag.mockImplementation((flag: string) => ({
            enabled: flag === 'KNOWLEDGE_BASE',
            loading: false,
        }) as any);
        mockUseAdminAccess.mockReturnValue({ canAccessAdminPanel: true, canAccessAdminTools: true } as any);
        mockUseIsAccessApprover.mockReturnValue({ data: false } as any);
        mockUseJira.mockReturnValue({
            config: null,
            configLoading: false,
            hasAccess: true,
            organizationLoading: false,
        } as any);
        mockGetNavAccessType.mockReturnValue('FULL_ACCESS' as any);
        mockUseUserSession.mockReturnValue({
            user: {
                name: 'Matt Johnson',
                username: 'matt@mips.com',
                email: 'matt@mips.com',
                initials: 'MJ',
                profileImage: null,
                groups: [],
            },
            loading: false,
            sessionToken: null,
        } as any);
    });

    it('renders the header with logo text', () => {
        render(<Header />);
        expect(screen.getByText('Atlas Portal')).toBeInTheDocument();
    });

    it('renders all navigation items', () => {
        render(<Header />);
        expect(screen.getByText('Dashboard')).toBeInTheDocument();
        expect(screen.getByText('Support Requests')).toBeInTheDocument();
        expect(screen.getByText('Knowledge Base')).toBeInTheDocument();
        expect(screen.getByText('Download Hub')).toBeInTheDocument();
        expect(screen.getByText('Config Studio')).toBeInTheDocument();
        expect(screen.getByText('Licenses')).toBeInTheDocument();
        expect(screen.getByText('Admin')).toBeInTheDocument();
    });

    it('hides Config Studio for non-MIPS users', () => {
        mockUseUserSession.mockReturnValue({
            user: {
                name: 'Partner User',
                username: 'partner@example.com',
                email: 'partner@example.com',
                initials: 'PU',
                profileImage: null,
                groups: [],
            },
            loading: false,
            sessionToken: null,
        } as any);
        render(<Header />);
        expect(screen.queryByText('Config Studio')).not.toBeInTheDocument();
    });

    it('identifies active tab from pathname for nested routes and unknown fallback', () => {
        mockUsePathname.mockReturnValue('/tickets');
        const { rerender } = render(<Header />);
        expect(screen.getByText('Support Requests')).toHaveClass('text-brand-primary');
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-active-tab', 'Support Requests');

        mockUsePathname.mockReturnValue('/');
        rerender(<Header />);
        expect(screen.getByText('Dashboard')).toHaveClass('text-brand-primary');
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-active-tab', 'Dashboard');

        mockUsePathname.mockReturnValue('/dashboard/overview');
        rerender(<Header />);
        expect(screen.getByText('Dashboard')).toHaveClass('text-brand-primary');

        mockUsePathname.mockReturnValue('/admin/product-master');
        rerender(<Header />);
        expect(screen.getByText('Admin')).toHaveClass('text-brand-primary');

        mockUsePathname.mockReturnValue('/unknown-route');
        rerender(<Header />);
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-active-tab', 'Dashboard');
    });

    it('renders user initials in profile dropdown if no image', () => {
        render(<Header />);
        expect(screen.getByText('MJ')).toBeInTheDocument();
    });

    it('renders restricted view with only restricted Dashboard link and hides full nav', () => {
        render(<Header isRestrictedView={true} />);
        expect(screen.getByText('Dashboard')).toBeInTheDocument();
        expect(screen.queryByText('Support Requests')).not.toBeInTheDocument();
        expect(screen.queryByText('Admin')).not.toBeInTheDocument();
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-restricted', 'true');
    });

    it('hides nav items while loading', () => {
        mockUseUserSession.mockReturnValue({ user: null, loading: true, sessionToken: null } as any);
        render(<Header />);
        expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
        expect(screen.queryByText('Support Requests')).not.toBeInTheDocument();
    });

    it('filters nav items for ACCESS_ONLY and EVAL_USER access types', () => {
        mockGetNavAccessType.mockReturnValue('ACCESS_ONLY' as any);
        const { rerender } = render(<Header />);
        expect(screen.getByText('Dashboard')).toBeInTheDocument();
        expect(screen.getByText('Support Requests')).toBeInTheDocument();
        expect(screen.queryByText('Knowledge Base')).not.toBeInTheDocument();
        expect(screen.queryByText('Download Hub')).not.toBeInTheDocument();
        expect(screen.queryByText('Licenses')).not.toBeInTheDocument();

        mockGetNavAccessType.mockReturnValue('EVAL_USER' as any);
        rerender(<Header />);
        expect(screen.queryByText('Knowledge Base')).not.toBeInTheDocument();
        expect(screen.getByText('Download Hub')).toBeInTheDocument();
        expect(screen.getByText('Licenses')).toBeInTheDocument();
    });

    it('filters Admin dropdown children based on admin panel, admin tools, and approver permissions', () => {
        // Approver only (not admin panel/tools)
        mockUseAdminAccess.mockReturnValue({ canAccessAdminPanel: false, canAccessAdminTools: false } as any);
        mockUseIsAccessApprover.mockReturnValue({ data: true } as any);
        const { rerender } = render(<Header />);

        fireEvent.click(screen.getByText('Admin'));
        expect(screen.getByText('Access Approvals')).toBeInTheDocument();
        expect(screen.queryByText('Admin Panel')).not.toBeInTheDocument();
        expect(screen.queryByText('Product Master')).not.toBeInTheDocument();

        // Admin panel only (no tools, no approver)
        mockUseAdminAccess.mockReturnValue({ canAccessAdminPanel: true, canAccessAdminTools: false } as any);
        mockUseIsAccessApprover.mockReturnValue({ data: false } as any);
        rerender(<Header />);

        expect(screen.getByText('Admin Panel')).toBeInTheDocument();
        expect(screen.queryByText('Product Master')).not.toBeInTheDocument();
        expect(screen.queryByText('Access Approvals')).not.toBeInTheDocument();

        // No admin access and undefined approver data -> defaults to false -> Admin hidden
        mockUseAdminAccess.mockReturnValue({ canAccessAdminPanel: false, canAccessAdminTools: false } as any);
        mockUseIsAccessApprover.mockReturnValue({ data: undefined } as any);
        rerender(<Header />);
        expect(screen.queryByText('Admin')).not.toBeInTheDocument();
    });

    it('clears ticket filters in sessionStorage when clicking Dashboard or Support Requests and handles storage errors', () => {
        const removeItemSpy = jest.spyOn(Storage.prototype, 'removeItem');
        render(<Header />);

        fireEvent.click(screen.getByText('Support Requests'));
        expect(removeItemSpy).toHaveBeenCalledWith('starling_tickets_list_filters');

        fireEvent.click(screen.getByText('Dashboard'));
        expect(removeItemSpy).toHaveBeenCalledTimes(2);

        fireEvent.click(screen.getByText('Download Hub'));
        expect(removeItemSpy).toHaveBeenCalledTimes(2);

        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        removeItemSpy.mockImplementation(() => {
            throw new Error('Storage disabled');
        });
        fireEvent.click(screen.getByText('Support Requests'));
        expect(consoleSpy).toHaveBeenCalledWith('Failed to clear filters', expect.any(Error));

        consoleSpy.mockRestore();
        removeItemSpy.mockRestore();
    });

    it('renders Help link as internal Link when hasJiraAccess is true and mailto link when false', () => {
        const { rerender } = render(<Header />);
        const helpLink = screen.getByRole('link', { name: 'Help' });
        expect(helpLink).toHaveAttribute('href', '/tickets/new?L1=Atlas Portal');

        mockUseJira.mockReturnValue({
            config: null,
            configLoading: false,
            hasAccess: false,
            organizationLoading: false,
        } as any);
        rerender(<Header />);
        const mailHelpLink = screen.getByRole('link', { name: 'Help' });
        expect(mailHelpLink).toHaveAttribute('href', 'mailto:atlasportal-feedback@globalfoundries.com');
    });

    it('opens and closes MobileDrawer and ReleaseNotesModal', () => {
        render(<Header />);

        // Mobile menu button
        const menuButton = screen.getByTestId('icon-menu').closest('button')!;
        fireEvent.click(menuButton);
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-open', 'true');

        fireEvent.click(screen.getByText('Close Mobile Drawer'));
        expect(screen.getByTestId('mobile-drawer')).toHaveAttribute('data-open', 'false');

        // Open ReleaseNotesModal via What's New button
        fireEvent.click(screen.getByRole('button', { name: "What's New" }));
        expect(screen.getByTestId('release-notes-modal')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Close Release Notes'));
        expect(screen.queryByTestId('release-notes-modal')).not.toBeInTheDocument();

        // Open ReleaseNotesModal via MobileDrawer callback
        fireEvent.click(screen.getByText('Mobile Release Notes'));
        expect(screen.getByTestId('release-notes-modal')).toBeInTheDocument();
    });
});
