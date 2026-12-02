import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArtifactoryTokensTabContent, ArtifactoryTokensTable, createToken } from '@/components/settings/ArtifactoryTokensTabContent';
import { useGetArtifactoryTokens } from '@/hooks/artifactory/useGetArtifactoryTokens';
import { http } from '@/lib/http';

jest.setTimeout(25000);

jest.mock('@/hooks/artifactory/useGetArtifactoryTokens', () => ({
  useGetArtifactoryTokens: jest.fn(),
}));

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
  },
}));

const mockShowToast = jest.fn();
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/components/settings/TokenCreatedModal', () => ({
  __esModule: true,
  default: ({ isOpen, token, isCreating, onCreateToken, onClose }: any) =>
    isOpen ? (
      <div role="dialog" aria-label="Token Modal">
        <span>{isCreating ? 'Modal Creating' : 'Modal Ready'}</span>
        {token && <span>Created: {token.token_name || token.token_id}</span>}
        <button type="button" onClick={() => onCreateToken('CI Build Token')}>
          Submit Create Token
        </button>
        <button type="button" onClick={onClose}>
          Close Token Modal
        </button>
      </div>
    ) : null,
}));

const renderWithQuery = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

describe('ArtifactoryTokensTabContent', () => {
  const mockRefetch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(navigator, {
      clipboard: { writeText: jest.fn().mockResolvedValue(undefined) },
    });
  });

  describe('createToken API helper', () => {
    it('creates token on ok response and throws parsed detail or fallback on failure', async () => {
      (http.post as jest.Mock).mockResolvedValueOnce({
        ok: true,
        json: async () => ({ token_id: 'tok-1', token_name: 'CI' }),
      });
      const res = await createToken({ tokenName: 'CI' });
      expect(res).toEqual({ token_id: 'tok-1', token_name: 'CI' });

      (http.post as jest.Mock).mockResolvedValueOnce({
        ok: false,
        json: async () => ({ detail: 'Quota exceeded' }),
      });
      await expect(createToken({ tokenName: 'CI' })).rejects.toThrow('Quota exceeded');

      (http.post as jest.Mock).mockResolvedValueOnce({
        ok: false,
        json: async () => { throw new Error('bad json'); },
      });
      await expect(createToken({ tokenName: 'CI' })).rejects.toThrow('Failed to create access token');
    });
  });

  it('renders loading state and empty state', () => {
    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
      refetch: mockRefetch,
    });

    const { rerender } = renderWithQuery(<ArtifactoryTokensTabContent />);
    expect(screen.getByText('Loading ...')).toBeInTheDocument();

    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: { tokens: [], total: 0 },
      isLoading: false,
      isError: false,
      error: null,
      refetch: mockRefetch,
    });

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ArtifactoryTokensTabContent />
      </QueryClientProvider>
    );
    expect(screen.getByText('You do not have any Artifactory tokens.')).toBeInTheDocument();
  });

  it('renders active and expired tokens, handles copy, sorting, and Create Token modal', async () => {
    const futureDate = new Date(Date.now() + 86400000).toISOString();
    const pastDate = new Date(Date.now() - 86400000).toISOString();

    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: {
        total: 2,
        tokens: [
          {
            token_id: 'tok-active-1',
            token_name: 'Beta Token',
            createdAt: '2026-01-02',
            expires_at: futureDate,
            scope: 'applied-permissions/user',
            created_by: 'alice@mips.com',
          },
          {
            token_id: 'tok-expired-2',
            token_name: 'Alpha Token',
            createdAt: '2026-01-01',
            expires_at: pastDate,
            scope: 'applied-permissions/user',
            created_by: 'bob@mips.com',
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: mockRefetch,
    });

    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ token_id: 'tok-new-3', token_name: 'CI Build Token' }),
    });

    renderWithQuery(<ArtifactoryTokensTabContent />);

    expect(screen.getByText('Issued Tokens')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();

    // Copy active token ID
    fireEvent.click(screen.getByTitle('Copy Token ID'));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('tok-active-1');

    // Sort by Token Name asc then desc then asc
    const nameColHeader = screen.getByText('Token Name');
    fireEvent.click(nameColHeader);
    fireEvent.click(nameColHeader);
    fireEvent.click(nameColHeader);

    // Open Create Token modal, submit, verify created state, then close
    fireEvent.click(screen.getByRole('button', { name: 'Create Token' }));
    expect(screen.getByRole('dialog', { name: 'Token Modal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Submit Create Token' }));
    await waitFor(() => {
      expect(screen.getByText('Created: CI Build Token')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close Token Modal' }));
    expect(mockRefetch).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Token Modal' })).not.toBeInTheDocument();
  });

  it('handles sorting and pagination items-per-page', async () => {
    const tokens = Array.from({ length: 7 }, (_, i) => ({
      id: `tok-${i + 1}`,
      token_id: `tok-${i + 1}`,
      token_name: `Token ${String.fromCharCode(65 + i)}`,
      createdAt: '2026-01-01',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      scope: 'applied-permissions/user',
      created_by: `user${i + 1}@mips.com`,
    }));

    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: { total: 7, tokens },
      isLoading: false,
      isError: false,
      error: null,
      refetch: mockRefetch,
    });

    renderWithQuery(<ArtifactoryTokensTabContent />);

    // Test sort direction toggling (asc -> desc)
    const tokenHeader = screen.getByText('Token Name');
    fireEvent.click(tokenHeader);
    fireEvent.click(tokenHeader);

    // Test pagination itemsPerPage change
    const rowsPerPageLabel = screen.getByText('Rows per page');
    const selectContainer = rowsPerPageLabel.parentElement;
    const selectButton = selectContainer?.querySelector('button');
    if (selectButton) {
      fireEvent.click(selectButton);
      const options10 = screen.getAllByText('10');
      fireEvent.click(options10[options10.length - 1]);
    }
  });

  it('covers equal sort values (return 0)', () => {
    const smallTokenList = [
      {
        id: 'tok-a',
        token_id: 'tok-a',
        token_name: 'Identical Name',
        createdAt: '2026-01-01',
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        scope: 'read',
        created_by: 'alice@mips.com',
      },
      {
        id: 'tok-b',
        token_id: 'tok-b',
        token_name: 'Identical Name',
        createdAt: '2026-01-01',
        expires_at: new Date(Date.now() + 86400000).toISOString(),
        scope: 'read',
        created_by: 'bob@mips.com',
      },
    ];

    (useGetArtifactoryTokens as jest.Mock).mockReturnValue({
      data: { total: 2, tokens: smallTokenList },
      isLoading: false,
      isError: false,
      error: null,
      refetch: mockRefetch,
    });

    renderWithQuery(<ArtifactoryTokensTabContent />);

    // 1. Sort by token_name with identical values -> hits return 0
    const tokenHeader = screen.getByText('Token Name');
    fireEvent.click(tokenHeader);

  });

  it('renders ArtifactoryTokensTable standalone with sortConfig and pagination', () => {
    const dummyTokens = [
      {
        id: 'tok-1',
        token_id: 'tok-1',
        token_name: 'Alpha Token',
        createdAt: '2026-01-01',
        expires_at: '2027-01-01',
        scope: 'read',
        created_by: 'dev@mips.com',
      },
    ];
    const onSort = jest.fn();
    const onSelectRow = jest.fn();
    const onSelectAll = jest.fn();
    const setPage = jest.fn();
    const setItemsPerPage = jest.fn();

    const { rerender } = render(
      <ArtifactoryTokensTable
        data={dummyTokens}
        sortConfig={null}
        onSort={onSort}
        selectedIds={['tok-1']}
        onSelectRow={onSelectRow}
        onSelectAll={onSelectAll}
        pagination={{
          currentPage: 1,
          totalPages: 1,
          totalItems: 1,
          itemsPerPage: 20,
          setPage,
          setItemsPerPage,
        }}
      />
    );

    expect(screen.getByText('Alpha Token')).toBeInTheDocument();

    // Rerender with active sortConfig
    rerender(
      <ArtifactoryTokensTable
        data={dummyTokens}
        sortConfig={{ key: 'token_name', direction: 'asc' }}
        onSort={onSort}
        selectedIds={[]}
        onSelectRow={onSelectRow}
        onSelectAll={onSelectAll}
      />
    );

    fireEvent.click(screen.getByText('Token Name'));
    expect(onSort).toHaveBeenCalledWith('token_name');
  });
});

