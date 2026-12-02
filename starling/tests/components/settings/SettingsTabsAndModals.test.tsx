import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { SettingsTabs } from '@/components/settings/SettingsTabs';
import { ChangePasswordForm } from '@/components/settings/ChangePasswordForm';
import { NotificationSettings } from '@/components/settings/NotificationSettings';
import TokenCreatedModal from '@/components/settings/TokenCreatedModal';
import { ArtifactoryTokensTabContent } from '@/components/settings/ArtifactoryTokensTabContent';
import { useUserSession } from '@/hooks/useUserSession';
import { useGetArtifactoryTokens } from '@/hooks/artifactory/useGetArtifactoryTokens';

jest.mock('@/hooks/useUserSession');
jest.mock('@/hooks/artifactory/useGetArtifactoryTokens');
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

describe('Settings Components & Tabs', () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (useUserSession as jest.Mock).mockReturnValue({
      user: { id: 'user-1', name: 'Dev User', accountType: 'internal' },
      loading: false,
    });
    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: {
        tokens: [
          {
            token_id: 'tok-1',
            token_name: 'CI Token',
            created_at: '2026-01-01T00:00:00Z',
            expires_at: '2027-01-01T00:00:00Z',
            status: 'active',
          },
        ],
      },
      isLoading: false,
      refetch: jest.fn(),
    });
  });

  describe('SettingsTabs', () => {
    it('renders tabs and handles tab change', async () => {
      const mockSetTab = jest.fn();
      render(<SettingsTabs activeTab="general" setActiveTab={mockSetTab} />);

      expect(screen.getByText('General')).toBeInTheDocument();
      expect(screen.getByText('Site ID')).toBeInTheDocument();

      const siteIdTab = screen.getByText('Site ID');
      await userEvent.click(siteIdTab);
      expect(mockSetTab).toHaveBeenCalledWith('site_id');
    });

    it('filters download hub tab for customer account types', () => {
      (useUserSession as jest.Mock).mockReturnValue({
        user: { id: 'user-2', accountType: 'customer' },
        loading: false,
      });

      render(<SettingsTabs activeTab="general" setActiveTab={jest.fn()} />);
      expect(screen.queryByText('Download Hub')).not.toBeInTheDocument();
    });
  });

  describe('ChangePasswordForm', () => {
    it('renders form inputs and password requirement rules', () => {
      const { container } = render(<ChangePasswordForm />);

      expect(screen.getByText('Current Password')).toBeInTheDocument();
      expect(screen.getByText('New Password')).toBeInTheDocument();
      expect(screen.getByText('Confirm New Password')).toBeInTheDocument();

      const passwordInputs = container.querySelectorAll('input[type="password"]');
      expect(passwordInputs.length).toBe(3);

      expect(screen.getByText(/At least 8 characters/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Change Password/i })).toBeInTheDocument();
    });
  });

  describe('NotificationSettings', () => {
    it('renders notification options and handles toggles', async () => {
      render(<NotificationSettings />);

      expect(screen.getAllByText('Ticket creation').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Ticket escalation').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Ticket mentions').length).toBeGreaterThanOrEqual(1);

      // Find checkboxes
      const checkboxes = screen.getAllByRole('checkbox');
      expect(checkboxes.length).toBeGreaterThan(0);

      // Toggle first checkbox
      await userEvent.click(checkboxes[0]);
    });
  });

  describe('TokenCreatedModal', () => {
    it('renders creation form when token is null and validates token name', async () => {
      const mockCreate = jest.fn();
      const mockClose = jest.fn();

      render(
        <TokenCreatedModal
          isOpen={true}
          token={null}
          onCreateToken={mockCreate}
          onClose={mockClose}
        />
      );

      expect(screen.getByText(/Create Access Token/i)).toBeInTheDocument();

      const input = screen.getByPlaceholderText(/e\.g\. Production API Token/i);
      await userEvent.type(input, 'ab'); // too short (<3)

      const createBtn = screen.getByRole('button', { name: /Create Token/i });
      await userEvent.click(createBtn);

      expect(screen.getByText(/Token name must be at least 3 characters/i)).toBeInTheDocument();
      expect(mockCreate).not.toHaveBeenCalled();

      // Valid name
      await userEvent.type(input, 'cd-token');
      await userEvent.click(createBtn);
      expect(mockCreate).toHaveBeenCalledWith('abcd-token');
    });

    it('renders token value and copy button when token is provided', async () => {
      const mockToken = {
        token_id: 'tok-123',
        token_name: 'Production Key',
        access_token: 'secret-artifactory-token-12345',
        created_at: '2026-01-01',
        expires_at: '2027-01-01',
      };

      Object.assign(navigator, {
        clipboard: {
          writeText: jest.fn().mockResolvedValue(undefined),
        },
      });

      render(
        <TokenCreatedModal
          isOpen={true}
          token={mockToken as any}
          onCreateToken={jest.fn()}
          onClose={jest.fn()}
        />
      );

      expect(screen.getByText(/Access Token Created/i)).toBeInTheDocument();
      expect(screen.getByText('tok-123')).toBeInTheDocument();

      const copyBtn = screen.getByRole('button', { name: /Copy/i });
      await userEvent.click(copyBtn);
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('secret-artifactory-token-12345');
    });

    it('returns null when isOpen is false', () => {
      const { container } = render(
        <TokenCreatedModal
          isOpen={false}
          token={null}
          onCreateToken={jest.fn()}
          onClose={jest.fn()}
        />
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('ArtifactoryTokensTabContent', () => {
    it('renders tokens list and Create Token button', () => {
      render(
        <QueryClientProvider client={queryClient}>
          <ArtifactoryTokensTabContent />
        </QueryClientProvider>
      );

      expect(screen.getByText('CI Token')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Create Token/i })).toBeInTheDocument();
    });
  });
});
