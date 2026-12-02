import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CustomerPortal from '@/components/CustomerPortal';
import { http } from '@/lib/http';
import { useUserManagement } from '@/hooks/useUserManagement';
import { useMsal } from '@azure/msal-react';
import { useRouter } from 'next/navigation';
import { buildCiamLogoutUrl } from '@/lib/ciam';

jest.setTimeout(25000);

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
    get: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('@/hooks/useUserManagement', () => ({
  useUserManagement: jest.fn(),
}));

jest.mock('@azure/msal-react', () => ({
  useMsal: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
}));

jest.mock('@/lib/ciam', () => ({
  buildCiamLogoutUrl: jest.fn(),
  purgeCiamMsalCache: jest.fn(),
}));

describe('CustomerPortal Component', () => {
  const mockPush = jest.fn();
  const mockLogoutRedirect = jest.fn();
  const mockAcquireTokenSilent = jest.fn();
  const mockOnboardUser = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();

    (useRouter as jest.Mock).mockReturnValue({
      push: mockPush,
    });

    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent,
        getConfiguration: () => ({ auth: { authority: 'https://tenant.ciamlogin.com/policy' } }),
      },
      accounts: [],
    });
    global.fetch = jest.fn().mockResolvedValue({ ok: true });

    (useUserManagement as jest.Mock).mockReturnValue({
      onboardUser: mockOnboardUser.mockResolvedValue({ created: false, message: 'Verified' }),
      isLoading: false,
      error: null,
    });

    (http.post as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
    });

    (http.get as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        email: 'user@mips.com',
        displayName: 'Test User',
      }),
    });

    (http.delete as jest.Mock).mockResolvedValue({
      ok: true,
    });

    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('redirects to /login if rendered without session and without MSAL accounts', () => {
    render(<CustomerPortal />);
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('renders user details and fetches fresh session when session is provided', async () => {
    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'john.doe@mips.com',
          displayName: 'John Doe',
          groups: ['76422c61-ee06-4fbe-a58d-6ac31f1d58a8'],
        }}
      />
    );

    expect(screen.getByText(/John Doe/i)).toBeInTheDocument();
    expect(screen.getByText('john.doe@mips.com')).toBeInTheDocument();
    expect(screen.getByText('Back to MIPS Home')).toBeInTheDocument();

    await waitFor(() => {
      expect(http.post).toHaveBeenCalledWith('/api/admin/context', {});
      expect(http.get).toHaveBeenCalledWith('/api/auth/session');
    });

    // Admin button should be present because admin context returned ok: true
    expect(screen.getByTitle('Admin Panel')).toBeInTheDocument();
  });

  it('extracts name from email prefix if displayName is missing', async () => {
    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'alice@example.com',
          groups: [],
        }}
      />
    );

    expect(screen.getAllByText(/alice/i).length).toBeGreaterThan(0);
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
  });

  it('falls back to MSAL accounts if session is not passed', async () => {
    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect.mockResolvedValue(undefined),
        acquireTokenSilent: mockAcquireTokenSilent,
      },
      accounts: [
        {
          name: 'MSAL User',
          username: 'msal@mips.com',
        },
      ],
    });

    render(<CustomerPortal />);

    expect(screen.getAllByText(/MSAL User/i).length).toBeGreaterThan(0);
    expect(screen.getByText('msal@mips.com')).toBeInTheDocument();
  });

  it('executes user onboarding for Microsoft users and shows notification', async () => {
    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect.mockResolvedValue(undefined),
        acquireTokenSilent: mockAcquireTokenSilent,
      },
      accounts: [{ name: 'New User', username: 'new@mips.com' }],
    });

    mockOnboardUser.mockResolvedValueOnce({ created: true });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'new@mips.com',
          displayName: 'New User',
          groups: [],
        }}
      />
    );

    await waitFor(() => {
      expect(mockOnboardUser).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Welcome! Your account has been created/i)
      ).toBeInTheDocument();
    });

    expect(localStorage.getItem('onboarded_new@mips.com')).toBe('true');
  });

  it('performs logout redirect via MSAL when accounts exist', async () => {
    const mockAccount = {
      name: 'MS User',
      username: 'ms@mips.com',
      environment: 'tenant.ciamlogin.com',
    };
    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect.mockResolvedValue(undefined),
        acquireTokenSilent: mockAcquireTokenSilent,
        getConfiguration: () => ({ auth: { authority: 'https://tenant.ciamlogin.com/policy' } }),
      },
      accounts: [mockAccount],
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ms@mips.com',
          groups: [],
        }}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Logout/i })).toBeInTheDocument();
    });

    const logoutBtn = screen.getByRole('button', { name: /Logout/i });
    await userEvent.click(logoutBtn);

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/auth/session'),
        expect.objectContaining({ method: 'DELETE', credentials: 'include' })
      );
      expect(mockLogoutRedirect).toHaveBeenCalledWith(
        expect.objectContaining({
          account: mockAccount,
          logoutHint: 'ms@mips.com',
        })
      );
    });
  });

  it('calls buildCiamLogoutUrl during CIAM logout when no MSAL account exists', async () => {
    (buildCiamLogoutUrl as jest.Mock).mockReturnValue('');

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'user@mips.com',
          groups: [],
        }}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Logout/i })).toBeInTheDocument();
    });

    const logoutBtn = screen.getByRole('button', { name: /Logout/i });
    await userEvent.click(logoutBtn);

    await waitFor(() => {
      expect(buildCiamLogoutUrl).toHaveBeenCalledWith('/login', 'user@mips.com');
    });
  });

  it('fetches ECR credentials and copies fields to clipboard', async () => {
    process.env.NEXT_PUBLIC_ECR_API_URL = 'https://api.example.com/ecr';

    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent.mockResolvedValueOnce({
          accessToken: 'fake-token-123',
        }),
      },
      accounts: [{ username: 'ecr-user@mips.com' }],
    });

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        registry: '12345.dkr.ecr.us-east-1.amazonaws.com',
        username: 'AWS',
        password: 'secret-ecr-password',
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      }),
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ecr-user@mips.com',
          groups: [],
        }}
      />
    );

    const getCredsBtn = screen.getAllByRole('button', { name: /Get Credentials/i })[0];
    await userEvent.click(getCredsBtn);

    await waitFor(() => {
      expect(screen.getByText(/ECR credentials retrieved successfully!/i)).toBeInTheDocument();
      expect(screen.getByDisplayValue('12345.dkr.ecr.us-east-1.amazonaws.com')).toBeInTheDocument();
      expect(screen.getByDisplayValue('AWS')).toBeInTheDocument();
      expect(screen.getByDisplayValue('secret-ecr-password')).toBeInTheDocument();
    });

    // Copy buttons
    const copyButtons = screen.getAllByRole('button', { name: '' });
    // Click registry copy button
    if (copyButtons.length > 0) {
      await userEvent.click(copyButtons[0]);
      expect(navigator.clipboard.writeText).toHaveBeenCalled();
    }
  });

  it('handles ECR fetch failure and displays error message', async () => {
    process.env.NEXT_PUBLIC_ECR_API_URL = 'https://api.example.com/ecr';

    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent.mockResolvedValueOnce({
          accessToken: 'fake-token-123',
        }),
      },
      accounts: [{ username: 'ecr-user@mips.com' }],
    });

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({
        error: 'ECR service unavailable',
      }),
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ecr-user@mips.com',
          groups: [],
        }}
      />
    );

    const getCredsBtn = screen.getAllByRole('button', { name: /Get Credentials/i })[0];
    await userEvent.click(getCredsBtn);

    await waitFor(() => {
      expect(screen.getByText(/Failed to get ECR credentials: ECR service unavailable/i)).toBeInTheDocument();
    });
  });

  it('renders loading overlay when isLoading is true and handles onboarding error', async () => {
    (useUserManagement as jest.Mock).mockReturnValue({
      onboardUser: jest.fn().mockRejectedValue(new Error('Network fail')),
      isLoading: true,
      error: 'Onboarding failed',
    });

    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent,
      },
      accounts: [{ name: 'MS User', username: 'ms@mips.com' }],
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ms@mips.com',
          displayName: 'MS User',
          groups: [],
        }}
      />
    );

    expect(screen.getByText(/Verifying your account/i)).toBeInTheDocument();
    expect(screen.getByText(/Authenticating with Azure AD/i)).toBeInTheDocument();

    // Also test onboarding error branch when isLoading is false
    (useUserManagement as jest.Mock).mockReturnValue({
      onboardUser: jest.fn().mockRejectedValue(new Error('Network fail')),
      isLoading: false,
      error: 'Onboarding failed',
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ms-err@mips.com',
          displayName: 'MS Err',
          groups: [],
        }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Error: Onboarding failed/i)).toBeInTheDocument();
    });
  });

  it('navigates to configurators and handles MSAL cached groups in isMipsUser', async () => {
    localStorage.setItem(
      'user_groups_msal-mips@mips.com',
      JSON.stringify(['76422c61-ee06-4fbe-a58d-6ac31f1d58a8'])
    );

    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent,
      },
      accounts: [{ name: 'MSAL MIPS', username: 'msal-mips@mips.com' }],
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'msal-mips@mips.com',
          displayName: 'MSAL MIPS',
          groups: [],
        }}
      />
    );

    await userEvent.click(screen.getByText('I8500 Configurator'));
    expect(mockPush).toHaveBeenCalledWith('/configurator/I8500');

    await userEvent.click(screen.getByText('M8500 Configurator'));
    expect(mockPush).toHaveBeenCalledWith('/configurator/M8500');

    await userEvent.click(screen.getByText('RavenDrive Configurator'));
    expect(mockPush).toHaveBeenCalledWith('/configurator/ravenDrive');
  });

  it('handles invalid cached groups JSON, missing ECR account/url, copy buttons, and toggle expand', async () => {
    localStorage.setItem('user_groups_bad@mips.com', '{invalid-json');
    delete process.env.NEXT_PUBLIC_ECR_API_URL;

    // 1) No MSAL account -> ECR error
    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'no-msal@mips.com',
          displayName: 'No MSAL',
          groups: [],
        }}
      />
    );

    await userEvent.click(screen.getAllByRole('button', { name: /Get Credentials/i })[0]);
    expect(screen.getByText(/Please login to fetch ECR credentials\./i)).toBeInTheDocument();

    // 2) With MSAL account, missing NEXT_PUBLIC_ECR_API_URL
    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent.mockResolvedValue({ accessToken: 'tok' }),
      },
      accounts: [{ username: 'bad@mips.com' }],
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'bad@mips.com',
          displayName: 'Bad Cache',
          groups: [],
        }}
      />
    );

    const credsBtns = screen.getAllByRole('button', { name: /Get Credentials/i });
    await userEvent.click(credsBtns[credsBtns.length - 1]);
    await waitFor(() => {
      expect(screen.getByText(/ECR API URL not configured/i)).toBeInTheDocument();
    });

    // 3) Success + copy Username/Password/Docker command + Collapse/Expand
    process.env.NEXT_PUBLIC_ECR_API_URL = 'https://api.example.com/ecr';
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        registry: 'reg.ecr.aws',
        username: 'AWS_USER',
        password: 'AWS_PASSWORD',
        expiresAt: new Date(Date.now() + 7200000).toISOString(),
      }),
    });

    await userEvent.click(credsBtns[credsBtns.length - 1]);
    await waitFor(() => {
      expect(screen.getByDisplayValue('AWS_USER')).toBeInTheDocument();
    });

    // Click all copy buttons (registry, username, password, docker cmd)
    const allIconBtns = screen.getAllByRole('button', { name: '' });
    for (const btn of allIconBtns) {
      await userEvent.click(btn);
    }
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('AWS_USER');
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('AWS_PASSWORD');

    // Collapse & Expand ECR section
    const collapseBtn = screen.getByRole('button', { name: /Collapse section/i });
    await userEvent.click(collapseBtn);
    const expandBtn = screen.getByRole('button', { name: /Expand section/i });
    await userEvent.click(expandBtn);
  });

  it('handles CIAM redirect URL, Google logout, and clipboard copy failure', async () => {
    const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);
    (navigator.clipboard.writeText as jest.Mock).mockRejectedValueOnce(new Error('Clipboard denied'));

    // CIAM redirect URL (window.location.assign is a no-op or throws in jsdom; catch block covers 236-237 too)
    (buildCiamLogoutUrl as jest.Mock).mockReturnValueOnce('https://ciam.example.com/logout');
    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'ciam@mips.com',
          displayName: 'CIAM User',
          groups: [],
        }}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: /Logout/i }));
    await waitFor(() => {
      expect(buildCiamLogoutUrl).toHaveBeenCalledWith('/login', 'ciam@mips.com');
    });

    // Google user logout
    (buildCiamLogoutUrl as jest.Mock).mockReturnValueOnce('');
    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'tester@gmail.com',
          displayName: 'Google User',
          groups: [],
        }}
      />
    );
    const logoutBtns = screen.getAllByRole('button', { name: /Logout/i });
    await userEvent.click(logoutBtns[logoutBtns.length - 1]);
    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith('https://accounts.google.com/Logout', '_blank');
    });
    openSpy.mockRestore();
  });

  it('covers fetchFreshSession failure (line 75) and copyToClipboard failure (line 369)', async () => {
    (http.get as jest.Mock).mockRejectedValueOnce(new Error('Session fetch crash'));
    (navigator.clipboard.writeText as jest.Mock).mockRejectedValueOnce(new Error('Clipboard copy error'));

    process.env.NEXT_PUBLIC_ECR_API_URL = 'https://api.example.com/ecr';
    (useMsal as jest.Mock).mockReturnValue({
      instance: {
        logoutRedirect: mockLogoutRedirect,
        acquireTokenSilent: mockAcquireTokenSilent.mockResolvedValue({ accessToken: 'tok' }),
      },
      accounts: [{ username: 'test@mips.com' }],
    });

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        registry: 'reg.ecr.aws',
        username: 'AWS_USER',
        password: 'AWS_PASSWORD',
        expiresAt: new Date(Date.now() + 7200000).toISOString(),
      }),
    });

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'test@mips.com',
          displayName: 'Test',
          groups: [],
        }}
      />
    );

    const credsBtns = screen.getAllByRole('button', { name: /Get Credentials/i });
    await userEvent.click(credsBtns[credsBtns.length - 1]);
    await waitFor(() => {
      expect(screen.getByDisplayValue('AWS_USER')).toBeInTheDocument();
    });

    // Click copy icon to trigger clipboard failure
    const iconBtns = screen.getAllByRole('button', { name: '' });
    await userEvent.click(iconBtns[0]);
    await waitFor(() => {
      expect(screen.getByText('Failed to copy to clipboard')).toBeInTheDocument();
    });
  });

  it('shows logout failure without redirecting', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('Network error'));
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    render(
      <CustomerPortal
        session={{
          authenticated: true,
          email: 'crash-logout@mips.com',
          displayName: 'Crash Logout',
          groups: [],
        }}
      />
    );

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const logoutBtns = screen.getAllByRole('button', { name: /Logout/i });
    await userEvent.click(logoutBtns[logoutBtns.length - 1]);
    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith('Logout could not be completed. Please try again.');
    });
    expect(consoleSpy).toHaveBeenCalledWith('Logout error:', expect.any(Error));
    global.fetch = originalFetch;
    alertSpy.mockRestore();
    consoleSpy.mockRestore();
  });
});
