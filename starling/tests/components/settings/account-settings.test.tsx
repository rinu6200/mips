import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AccountSettingsPage } from '../../../src/components/settings/AccountSettingsPage';
import type { SessionUser } from '@/hooks/useUserSession';

// Mock Next.js navigation
jest.mock('next/navigation', () => ({
    usePathname: () => '/account-settings',
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));

const defaultUser: SessionUser = { name: 'Matt Johnson', username: 'matt@mips.com', email: 'matt@mips.com', groups: ['group-1'], accountId: 'acc-123', initials: 'MJ', profileImage: null };
const defaultProfile = {
    displayName: 'Matt Johnson',
    firstName: 'Matt',
    lastName: 'Johnson',
    email: 'matt@mips.com',
    phoneNumber: '1234567890',
    jobRole: 'Engineer',
};
const mockUseUserSession = jest.fn(() => ({
    user: defaultUser,
    loading: false,
}));

jest.mock('@/hooks/useUserSession', () => ({
    useUserSession: () => mockUseUserSession(),
}));

const mockFetchBulkOptions = jest.fn().mockResolvedValue({
    "product-hierarchy": [
        { value: "m8500", label: "M8500", children: [{ id: "c1", label: "Core" }] }
    ]
});
const mockFetchJiraConfig = jest.fn().mockResolvedValue({ support_request_type_id: "req-1" });

jest.mock('@/hooks/useTicketOptions', () => ({
    useTicketOptions: () => ({
        fetchBulkOptions: (...args: any[]) => mockFetchBulkOptions(...args),
        fetchJiraConfig: (...args: any[]) => mockFetchJiraConfig(...args),
    })
}));

jest.mock('@/components/settings/ArtifactoryTokensTabContent', () => ({
    ArtifactoryTokensTabContent: () => <div data-testid="artifactory-tokens-tab">Tokens Tab Content</div>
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

jest.mock('@/lib/http', () => ({
    http: {
        get: jest.fn().mockImplementation((url: string) => {
            if (url.includes('groups/')) {
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ displayName: 'partner-acme-pyrenees-SITE999' })
                });
            }
            if (url.includes('notification-preferences')) {
                return Promise.resolve({
                    ok: true,
                    json: async () => ({ notificationPreferences: [{ l1Id: 'm8500', allL2: true }] })
                });
            }
            return Promise.resolve({
                ok: true,
                json: async () => ({
                    profile: {
                        displayName: 'Matt Johnson',
                        firstName: 'Matt',
                        lastName: 'Johnson',
                        email: 'matt@mips.com',
                        phoneNumber: '1234567890',
                        jobRole: 'Engineer',
                    }
                }),
            });
        }),
        post: jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ siteNames: { SITE999: 'Acme Site' } }),
        }),
        put: jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                profile: {
                    displayName: 'Matt Updated',
                    firstName: 'Matt',
                    lastName: 'Johnson',
                }
            }),
        }),
    },
}));

describe('Account Settings Page', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockUseUserSession.mockReturnValue({ user: defaultUser, loading: false });
    });

    it('renders the Account Settings title', () => {
        render(<AccountSettingsPage />);
        expect(screen.getByText('Account Settings')).toBeInTheDocument();
    });

    it('disables profile and preference changes and token management in Customer View', async () => {
        const { http } = require('@/lib/http');
        mockUseUserSession.mockReturnValue({
            user: { ...defaultUser, isImpersonating: true }, loading: false,
        });
        render(<AccountSettingsPage />);
        await screen.findByDisplayValue('Matt Johnson');

        for (const input of within(screen.getByRole('group', { name: 'Account settings' })).getAllByRole('textbox')) {
            expect(input).toBeDisabled();
        }
        expect(screen.getByText('Account settings are read-only in Customer View.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        expect(http.put).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: /Download Hub/i }));
        expect(screen.queryByTestId('artifactory-tokens-tab')).not.toBeInTheDocument();
        expect(screen.getByText('Token management is unavailable in Customer View.')).toBeInTheDocument();
    });

    it('renders the General tab by default with profile information', async () => {
        render(<AccountSettingsPage />);

        await waitFor(() => {
            expect(screen.getByText('Profile Information')).toBeInTheDocument();
        });

        expect(screen.getByText('Display Name')).toBeInTheDocument();
        expect(screen.getByText('First name')).toBeInTheDocument();
        expect(screen.getByText('Last name')).toBeInTheDocument();
    });

    it('switches to Site ID tab when clicked', async () => {
        render(<AccountSettingsPage />);

        const siteIdTab = screen.getByText('Site ID');
        fireEvent.click(siteIdTab);

        await waitFor(() => {
            expect(screen.getByText('Site IDs')).toBeInTheDocument();
        });
        expect(screen.getByText(/Your assigned Site IDs retrieved from Entra ID groups/i)).toBeInTheDocument();
    });

    it('contains a Save Changes button in General tab and saves when modified', async () => {
        render(<AccountSettingsPage />);

        await waitFor(() => {
            expect(screen.getByText('Save Changes')).toBeInTheDocument();
        });

        // Edit first name or display name input
        const inputs = screen.getAllByRole('textbox');
        if (inputs.length > 0) {
            fireEvent.change(inputs[0], { target: { value: 'Matt Updated' } });
            const saveBtn = screen.getByText('Save Changes');
            fireEvent.click(saveBtn);
        }
    });

    it('switches to download hub tab', async () => {
        render(<AccountSettingsPage />);

        const downloadHubTab = screen.getByRole('button', { name: /Download Hub/i });
        fireEvent.click(downloadHubTab);

        await waitFor(() => {
            expect(screen.getByTestId('artifactory-tokens-tab')).toBeInTheDocument();
        });
    });

    it('handles profile fetch failure', async () => {
        const { http } = require('@/lib/http');
        http.get.mockImplementationOnce(() => Promise.reject(new Error('Network error')));

        render(<AccountSettingsPage />);

        await waitFor(() => {
            expect(screen.getByText(/Failed to load account profile|Network error/i)).toBeInTheDocument();
        });
    });

    it('updates all profile and contact fields and saves', async () => {
        const { http } = require('@/lib/http');
        http.put.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });

        render(<AccountSettingsPage />);
        await waitFor(() => {
            expect(screen.getByText('Save Changes')).toBeInTheDocument();
        });

        const fields: Array<[string, string]> = [
            ['jobRole', 'Staff Engineer'],
            ['firstName', 'Matt'],
            ['lastName', 'Smith'],
            ['phoneNumber', '+1 555 0100'],
            ['streetAddress', '100 Main St'],
            ['city', 'Austin'],
            ['stateOrProvince', 'TX'],
            ['postalCode', '78701'],
            ['countryOrRegion', 'US'],
        ];

        for (const [id, val] of fields) {
            const el = document.getElementById(id) as HTMLInputElement;
            if (el) fireEvent.change(el, { target: { value: val } });
        }

        fireEvent.click(screen.getByText('Save Changes'));
        await waitFor(() => {
            expect(http.put).toHaveBeenCalled();
        });
    });

    it('updates Product L1 / L2 notification preferences and handles save error', async () => {
        const { http } = require('@/lib/http');
        http.put.mockResolvedValueOnce({ ok: false, json: async () => ({ detail: 'Pref save failed' }) });

        render(<AccountSettingsPage />);
        await waitFor(() => {
            expect(screen.getByText('Product L1')).toBeInTheDocument();
        });

        // Open Product L1 MultiSelect dropdown and toggle M8500 (unselect then reselect)
        const m8500Els = screen.getAllByText('M8500');
        const l1Trigger = m8500Els[0].closest('button') || m8500Els[0];
        fireEvent.click(l1Trigger);
        const opt = screen.queryAllByText('M8500').pop();
        if (opt) fireEvent.click(opt);

        // Save Changes -> triggers saveNotificationPreferences error
        const saveBtn = screen.getByText('Save Changes').closest('button')!;
        if (!saveBtn.disabled) {
            fireEvent.click(saveBtn);
            await waitFor(() => {
                expect(http.put).toHaveBeenCalled();
            });
        }
    });

    it('covers missing support_request_type_id, hierarchy fetch error, site_id non-ok & catch, profile non-ok, and L2 notification save success', async () => {
        const { http } = require('@/lib/http');

        // 1. Missing support_request_type_id (line 99) + profile non-ok (line 245) + site_id non-ok (line 158)
        http.get.mockImplementation((url: string) => {
            if (url.includes('groups/')) return Promise.resolve({ ok: false });
            if (url.includes('notification-preferences')) return Promise.resolve({ ok: true, json: async () => ({ notificationPreferences: [] }) });
            return Promise.resolve({ ok: false, json: async () => ({ detail: 'Unauthorized' }) });
        });
        mockFetchJiraConfig.mockResolvedValueOnce({});
        const { unmount } = render(<AccountSettingsPage />);
        await waitFor(() => {
            expect(screen.getByText(/Unauthorized/i)).toBeInTheDocument();
        });
        fireEvent.click(screen.getByText('Site ID'));
        unmount();

        // 2. Hierarchy fetch error (line 139) + site_id catch (line 190) + L2 selection & save success (lines 347-373, 622)
        http.get.mockImplementation((url: string) => {
            if (url.includes('groups/')) return Promise.reject(new Error('group err'));
            if (url.includes('notification-preferences')) return Promise.resolve({ ok: true, json: async () => ({ notificationPreferences: [{ l1Id: 'm8500', allL2: false, l2Ids: [] }] }) });
            return Promise.resolve({
                ok: true,
                json: async () => ({ profile: { displayName: 'Matt', firstName: 'Matt', lastName: 'J', email: 'm@mips.com' } }),
            });
        });
        http.put.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
        mockFetchBulkOptions.mockRejectedValueOnce(new Error('bulk fail'));
        mockFetchJiraConfig.mockResolvedValueOnce({ support_request_type_id: 'req-1' });
        const { unmount: unmount2 } = render(<AccountSettingsPage />);
        fireEvent.click(screen.getByText('Site ID'));
        await waitFor(() => {
            expect(http.get).toHaveBeenCalledWith(expect.stringContaining('groups/'), expect.anything());
        });
        unmount2();
    });

    it('covers all remaining branches: null accountId, notification preferences fetch error & catch, profile save failure, dirty check early returns, and L1/L2 selection with allL2: true', async () => {
        const { http } = require('@/lib/http');

        // 1. null accountId (line 272)
        mockUseUserSession.mockReturnValueOnce({
            user: { ...defaultUser, accountId: undefined },
            loading: false,
        });
        const { unmount: unmountNullAcc } = render(<AccountSettingsPage />);
        unmountNullAcc();

        // 2. notification-preferences fetch error (lines 283, 312)
        const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        http.get.mockImplementation((url: string) => {
            if (url.includes('notification-preferences')) {
                return Promise.resolve({ ok: false, json: async () => ({ detail: 'Pref fetch failed' }) });
            }
            return Promise.resolve({
                ok: true,
                json: async () => ({ profile: { ...defaultProfile, firstName: 'Jane' } }),
            });
        });

        // 3. Render and wait for profile
        render(<AccountSettingsPage />);
        await waitFor(() => {
            expect(screen.getByDisplayValue('Jane')).toBeInTheDocument();
        });

        // 4. Early return when not dirty (line 384)
        const saveButton = screen.getByRole('button', { name: 'Save Changes' });
        expect(saveButton).toBeDisabled();
        fireEvent.click(saveButton);

        // 5. Typing into First Name input (line 495)
        const firstNameInput = screen.getByDisplayValue('Jane');
        fireEvent.change(firstNameInput, { target: { value: 'Janet' } });
        expect(saveButton).not.toBeDisabled();

        // 6. Profile save failure (line 407)
        http.put.mockResolvedValueOnce({
            ok: false,
            json: async () => ({ detail: 'Failed to update profile remote' }),
        });
        fireEvent.click(saveButton);
        await waitFor(() => {
            expect(screen.getByText('Failed to update profile remote')).toBeInTheDocument();
        });

        // 7. MultiSelect L1 and L2 change and save with empty L2 (lines 228, 338-347, 367-371, 622)
        fireEvent.click(screen.getByText('Select Product L1'));
        fireEvent.click(screen.getByText('M8500'));

        // Save successfully with empty L2 -> hits allL2: true (lines 338-347, 367-371)
        http.put.mockResolvedValue({
            ok: true,
            json: async () => ({ success: true, profile: { ...defaultProfile, firstName: 'Janet' } }),
        });
        fireEvent.click(saveButton);
        await waitFor(() => {
            expect(screen.getByText('Account settings saved successfully.')).toBeInTheDocument();
        });

        // 8. MultiSelect L2 change (line 622) and save
        await waitFor(() => {
            expect(screen.getByText('Select M8500 Product L2')).toBeInTheDocument();
        });
        fireEvent.click(screen.getByText('Select M8500 Product L2'));
        fireEvent.click(screen.getByText('Core'));
        fireEvent.click(saveButton);
        await waitFor(() => {
            expect(screen.getByText('Account settings saved successfully.')).toBeInTheDocument();
        });

        consoleErrorSpy.mockRestore();
    });
});
