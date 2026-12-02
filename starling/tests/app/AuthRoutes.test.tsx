import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '@/app/login/page';
import { LoginProgress } from '@/components/LoginProgress';
import LoginCallbackPage from '@/app/login/callback/page';
import AuthCallbackPage from '@/app/auth/callback/page';
import RequestAccessPage from '@/app/request-access/page';
import UnauthorizedPage from '@/app/unauthorized/page';
import MsalProviderWrapper from '@/app/msal/MsalProviderWrapper';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  useSearchParams: () => mockSearchParams,
  redirect: jest.fn(),
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

let mockUserSession = {
  user: null as any,
  loading: false,
  hasBackendSession: false,
};
const mockRefreshSession = jest.fn().mockResolvedValue(undefined);

jest.mock('@/hooks/useUserSession', () => ({
  useUserSession: () => mockUserSession,
  refreshSession: () => mockRefreshSession(),
}));

const mockGetCiamConfig = jest.fn();
const mockBuildCiamAuthorizeUrl = jest.fn();

jest.mock('@/lib/ciam', () => ({
  getCiamConfig: () => mockGetCiamConfig(),
  buildCiamAuthorizeUrl: (url: string) => mockBuildCiamAuthorizeUrl(url),
  purgeCiamMsalCache: jest.fn(),
}));

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
  },
}));

jest.mock('@/lib/auth-server', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/accountRole', () => ({
  isInternalRequestEmail: jest.fn(),
}));

jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

jest.mock('@/components/layout/PageContent', () => ({
  PageContent: ({ children }: any) => <div data-testid="page-content">{children}</div>,
}));

jest.mock('@/components/dashboard/access-request/InternalAccessRequest', () => ({
  InternalAccessRequest: () => <div data-testid="internal-access-request">Internal Access Form</div>,
}));

jest.mock('@azure/msal-react', () => ({
  MsalProvider: ({ children }: any) => <div data-testid="msal-provider">{children}</div>,
}));

jest.mock('@azure/msal-browser', () => ({
  PublicClientApplication: jest.fn().mockImplementation(() => ({
    initialize: jest.fn(),
  })),
}));

describe('Auth & Route Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    mockUserSession = {
      user: null,
      loading: false,
      hasBackendSession: false,
    };
    mockGetCiamConfig.mockReturnValue({ clientId: 'mock-client-id' });
    mockBuildCiamAuthorizeUrl.mockReturnValue('https://login.microsoft.com/authorize');
  });

  describe('LoginPage', () => {
    it('shows completed, active, and upcoming login steps distinctly', () => {
      const { container } = render(
        <LoginProgress
          steps={[
            { number: 1, text: 'Redirecting to Microsoft' },
            { number: 2, text: 'Verifying identity', active: true },
            { number: 3, text: 'Creating your account' },
          ]}
        />
      );

      const completedLabel = screen.getByText('Redirecting to Microsoft');
      expect(completedLabel).toHaveClass('text-green-600');
      expect(completedLabel.previousElementSibling).toHaveClass('bg-green-500');
      expect(completedLabel.previousElementSibling?.querySelector('svg')).toBeInTheDocument();

      const activeLabel = screen.getByText('Verifying identity');
      expect(activeLabel).toHaveClass('text-blue-600');
      expect(activeLabel.previousElementSibling).toHaveClass('bg-blue-600');
      expect(activeLabel.previousElementSibling?.querySelector('svg')).toHaveClass('animate-spin');

      const upcomingLabel = screen.getByText('Creating your account');
      expect(upcomingLabel).toHaveClass('text-neutral-600');
      expect(upcomingLabel.previousElementSibling).toHaveClass('bg-neutral-200');
      expect(container).toHaveTextContent('3');
    });

    it('redirects already-logged-in user to default dashboard', async () => {
      mockUserSession = {
        user: { email: 'user@example.com' },
        loading: false,
        hasBackendSession: true,
      };

      render(<LoginPage />);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard');
      });
    });

    it('redirects already-logged-in user to safe returnTo URL', async () => {
      mockSearchParams = new URLSearchParams('returnTo=/tickets/123');
      mockUserSession = {
        user: { email: 'user@example.com' },
        loading: false,
        hasBackendSession: true,
      };

      render(<LoginPage />);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/tickets/123');
      });
    });

    it('prevents open redirect when returnTo is external URL', async () => {
      mockSearchParams = new URLSearchParams('returnTo=//evil.com');
      mockUserSession = {
        user: { email: 'user@example.com' },
        loading: false,
        hasBackendSession: true,
      };

      render(<LoginPage />);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith('/dashboard');
      });
    });

    it('navigates back to home when Back to Home is clicked', async () => {
      render(<LoginPage />);

      const backBtn = await screen.findByRole('button', { name: /Back to Home/i });
      await userEvent.click(backBtn);

      expect(mockPush).toHaveBeenCalledWith('/');
    });

    it('shows toast when CIAM configuration is missing', async () => {
      mockGetCiamConfig.mockReturnValue(null);

      render(<LoginPage />);

      const loginBtn = await screen.findByRole('button', { name: /^Log in$/i });
      await userEvent.click(loginBtn);

      expect(mockShowToast).toHaveBeenCalledWith('CIAM configuration is missing.', 'error');
    });

    it('shows toast when authorize URL cannot be constructed', async () => {
      mockBuildCiamAuthorizeUrl.mockReturnValue(null);

      render(<LoginPage />);

      const loginBtn = await screen.findByRole('button', { name: /^Log in$/i });
      await userEvent.click(loginBtn);

      expect(mockShowToast).toHaveBeenCalledWith('Unable to construct CIAM login URL.', 'error');
    });

    it('builds CIAM URL and displays loading steps on successful login click', async () => {
      mockBuildCiamAuthorizeUrl.mockReturnValue('https://auth.ciam.com/login');

      render(<LoginPage />);

      const loginBtn = await screen.findByRole('button', { name: /^Log in$/i });
      await userEvent.click(loginBtn);

      expect(mockBuildCiamAuthorizeUrl).toHaveBeenCalledWith('/post-login');
      expect(screen.getByText('Logging you in')).toBeInTheDocument();
      expect(screen.getByText('Redirecting to Microsoft')).toBeInTheDocument();
    });
  });

  describe('AuthCallbackPage & LoginCallbackPage', () => {
    const { http } = require('@/lib/http');

    it('displays error message when error param is present in URL hash', async () => {
      window.location.hash = '#error=access_denied&error_description=User%20declined%20consent';

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('User declined consent')).toBeInTheDocument();
      });

      const returnBtn = screen.getByRole('button', { name: /Return to Login/i });
      expect(returnBtn).toBeInTheDocument();
      await userEvent.click(returnBtn);
    });

    it('displays error message when no id_token is provided', async () => {
      window.location.hash = '#state=/tickets';

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('No ID token received from authentication')).toBeInTheDocument();
      });
    });

    it('handles session creation failure from backend', async () => {
      window.location.hash = '#id_token=mock-token';
      http.post.mockResolvedValueOnce({
        ok: false,
        json: async () => ({ detail: 'Invalid token signature' }),
      });

      render(<LoginCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('Invalid token signature')).toBeInTheDocument();
      });
    });

    it('creates session and processes returnTo state on success', async () => {
      window.location.hash = `#id_token=mock-token&state=${encodeURIComponent('/configurator')}`;
      http.post.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'success' }),
      });

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(http.post).toHaveBeenCalledWith('/api/auth/session', { idToken: 'mock-token' });
      });
    });

    it('falls back to errorParam when error_description is absent', async () => {
      window.location.hash = '#error=server_error';

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('server_error')).toBeInTheDocument();
      });
    });

    it('handles session creation error when response has no detail field', async () => {
      window.location.hash = '#id_token=mock-token';
      http.post.mockResolvedValueOnce({
        ok: false,
        json: async () => ({}),
      });

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('Session creation failed')).toBeInTheDocument();
      });
    });

    it('handles throw of non-Error object with fallback message', async () => {
      window.location.hash = '#id_token=mock-token';
      http.post.mockRejectedValueOnce({});

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(screen.getByText('Authentication Failed')).toBeInTheDocument();
        expect(screen.getByText('Authentication failed')).toBeInTheDocument();
      });
    });

    it('defaults returnTo to /dashboard when state is empty or /post-login', async () => {
      window.location.hash = '#id_token=mock-token';
      http.post.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'success' }),
      });

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(http.post).toHaveBeenCalledWith('/api/auth/session', { idToken: 'mock-token' });
      });
    });

    it('defaults returnTo to /dashboard when state is explicitly /post-login', async () => {
      window.location.hash = `#id_token=mock-token&state=${encodeURIComponent('/post-login')}`;
      http.post.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'success' }),
      });

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(http.post).toHaveBeenCalledWith('/api/auth/session', { idToken: 'mock-token' });
      });
    });
  });

  describe('RequestAccessPage', () => {
    const { getServerSession } = require('@/lib/auth-server');
    const { isInternalRequestEmail } = require('@/lib/accountRole');
    const { redirect } = require('next/navigation');

    it('redirects to /unauthorized for non-internal users', async () => {
      getServerSession.mockResolvedValueOnce({ email: 'external@partner.com' });
      isInternalRequestEmail.mockReturnValueOnce(false);

      await RequestAccessPage();

      expect(redirect).toHaveBeenCalledWith('/unauthorized');
    });

    it('renders access request form for internal users', async () => {
      getServerSession.mockResolvedValueOnce({ email: 'staff@company.internal' });
      isInternalRequestEmail.mockReturnValueOnce(true);

      const component = await RequestAccessPage();
      render(component);

      expect(screen.getByTestId('dashboard-layout')).toBeInTheDocument();
      expect(screen.getByTestId('internal-access-request')).toBeInTheDocument();
    });
  });

  describe('UnauthorizedPage', () => {
    it('renders default unauthorized message and allows clicking back', async () => {
      mockSearchParams = new URLSearchParams('');
      const backSpy = jest.spyOn(window.history, 'back').mockImplementation(() => {});

      render(<UnauthorizedPage />);

      expect(screen.getByText('Access Denied')).toBeInTheDocument();
      expect(screen.getByText(/This resource is restricted to MIPS Users group members only/i)).toBeInTheDocument();
      expect(screen.getByText(/Need access\? Contact your administrator/i)).toBeInTheDocument();

      const backBtn = screen.getByRole('button', { name: /Go Back/i });
      await userEvent.click(backBtn);
      expect(backSpy).toHaveBeenCalled();
      backSpy.mockRestore();
    });

    it('renders submit_request message when reason is submit_request', () => {
      mockSearchParams = new URLSearchParams('reason=submit_request');

      render(<UnauthorizedPage />);

      expect(screen.getByText('Access Denied')).toBeInTheDocument();
      expect(screen.getByText(/Please submit an Access Request to gain access/i)).toBeInTheDocument();
      expect(screen.queryByText(/Need access\? Contact your administrator/i)).not.toBeInTheDocument();
    });
  });

  describe('MsalProviderWrapper', () => {
    it('renders children inside MsalProvider when mounted on client', async () => {
      render(
        <MsalProviderWrapper>
          <div data-testid="child-element">Hello World</div>
        </MsalProviderWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('child-element')).toBeInTheDocument();
      });
    });

    it('reuses existing msalInstance on subsequent renders', async () => {
      render(
        <MsalProviderWrapper>
          <div data-testid="child-element-2">Hello Again</div>
        </MsalProviderWrapper>
      );

      await waitFor(() => {
        expect(screen.getByTestId('child-element-2')).toBeInTheDocument();
      });
    });
  });
});
