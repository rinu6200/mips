import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CustomerMasterPage } from '@/components/customer-master/CustomerMasterPage';
import { http } from '@/lib/http';
import { useCustomerMasterService } from '@/hooks/useCustomerMasterService';

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn(),
  },
}));

jest.mock('@/hooks/useCustomerMasterService', () => ({
  useCustomerMasterService: jest.fn(),
}));

jest.mock('@/components/customer-master/CustomerMasterTable', () => ({
  CustomerMasterTable: ({ data, searchQuery, loading }: any) => (
    <div data-testid="customer-master-table">
      <span>Rows count: {data.length}</span>
      <span>Query: {searchQuery}</span>
      {loading && <span>Loading Table...</span>}
    </div>
  ),
}));

describe('CustomerMasterPage Component', () => {
  const mockRefetch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useCustomerMasterService as jest.Mock).mockReturnValue({
      items: [
        { id: '1', accountID: 'A1', accountName: 'Alpha' },
        { id: '2', accountID: 'B2', accountName: 'Beta', region: 'US' },
      ],
      loading: false,
      error: null,
      refetch: mockRefetch,
    });
  });

  it('renders access denied if admin context check fails or returns 403', async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 403,
    });

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
      expect(screen.getByText(/You do not have permission to access the Customer Master admin section/i)).toBeInTheDocument();
    });
  });

  it('renders access denied if admin context request throws an error', async () => {
    (http.post as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByText('Access Denied')).toBeInTheDocument();
    });
  });

  it('renders Customer Master page when admin check succeeds', async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
    });

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByText('Customer Master')).toBeInTheDocument();
    });

    expect(screen.getByText('2')).toBeInTheDocument(); // 2 total records
    expect(screen.getByText('3')).toBeInTheDocument(); // 3 detected columns (accountID, accountName, region)
    expect(screen.getByTestId('customer-master-table')).toBeInTheDocument();
  });

  it('supports search query filtering and clearing', async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
    });

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Search across all columns...')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText('Search across all columns...');
    await userEvent.type(searchInput, 'Alpha');

    expect(screen.getByText('Query: Alpha')).toBeInTheDocument();

    const clearBtn = screen.getByTitle('Clear search');
    await userEvent.click(clearBtn);

    expect(screen.getByText('Query:')).toBeInTheDocument();
  });

  it('triggers refetch when Refresh button is clicked', async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
    });

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Refresh/i })).toBeInTheDocument();
    });

    const refreshBtn = screen.getByRole('button', { name: /Refresh/i });
    await userEvent.click(refreshBtn);

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders error banner and retry button when error occurs', async () => {
    (http.post as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
    });
    (useCustomerMasterService as jest.Mock).mockReturnValue({
      items: [],
      loading: false,
      error: 'Failed to fetch customer data',
      refetch: mockRefetch,
    });

    render(<CustomerMasterPage />);

    await waitFor(() => {
      expect(screen.getByText('Failed to fetch customer data')).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /Retry/i });
    await userEvent.click(retryBtn);

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});

