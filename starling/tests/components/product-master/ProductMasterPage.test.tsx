import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProductMasterPage } from '@/components/product-master/ProductDataPage';
import { useProductMasterService } from '@/hooks/useProductMasterService';
import { useBofData } from '@/hooks/useBofData';
import { useToast } from '@/components/ui/Toast/Toast';
import { MASTER_PRODUCT_COLUMNS, BOF_COLUMNS } from '@/types/productData';
import type { MasterProduct, BofDetail } from '@/types/productData';

// BOF row with every column present; only the fields a test cares about need passing.
const bofRecord = (fields: Partial<BofDetail>): BofDetail => ({
  ...(Object.fromEntries(BOF_COLUMNS.map((column) => [column, ''])) as Omit<BofDetail, 'id'>),
  ...fields,
  id: `${fields.Material}#${fields.Feature_Name}`,
});

// ─── Mock: service hooks ──────────────────────────────────────────────────────
jest.mock('@/hooks/useProductMasterService');
const mockUseService = jest.mocked(useProductMasterService);

jest.mock('@/hooks/useBofData');
const mockUseBofData = jest.mocked(useBofData);

jest.mock('@/lib/http', () => ({
  http: {
    post: jest.fn().mockResolvedValue({ status: 200, ok: true }),
  },
}));

// ─── Mock: toast ─────────────────────────────────────────────────────────────
jest.mock('@/components/ui/Toast/Toast', () => ({
  useToast: jest.fn(),
}));
const mockUseToast = jest.mocked(useToast);

// ─── Mock: layout components ──────────────────────────────────────────────────
jest.mock('@/components/layout/PageHeader', () => ({
  PageHeader: ({ children }: any) => <div data-testid="page-header">{children}</div>,
  TitleMain: ({ children }: any) => <div>{children}</div>,
  ActionRight: ({ children }: any) => <div>{children}</div>,
}));
jest.mock('@/components/layout/PageContent', () => ({
  PageContent: ({ children }: any) => <main data-testid="page-content">{children}</main>,
}));

import { http } from '@/lib/http';

// ─── Mock: table components ───────────────────────────────────────────────────
jest.mock('@/components/product-master/MasterProductsTable', () => ({
  MasterProductsTable: ({ data, loading, currentPage, itemsPerPage, setPage, setItemsPerPage }: any) => (
    <div
      data-testid="master-table"
      data-loading={String(loading)}
      data-count={data.length}
      data-page={currentPage}
      data-items-per-page={itemsPerPage}
    >
      Master Products Table
      <button data-testid="master-next-page" onClick={() => setPage(currentPage + 1)}>Next</button>
      <button data-testid="master-set-limit" onClick={() => setItemsPerPage(25)}>Limit 25</button>
    </div>
  ),
}));
jest.mock('@/components/product-master/BomDetailsTable', () => ({
  BomDetailsTable: ({ data, loading, currentPage, itemsPerPage, setPage, setItemsPerPage }: any) => (
    <div
      data-testid="bom-table"
      data-loading={String(loading)}
      data-count={data.length}
      data-page={currentPage}
      data-items-per-page={itemsPerPage}
    >
      BOM Details Table
      <button data-testid="bom-next-page" onClick={() => setPage(currentPage + 1)}>Next</button>
      <button data-testid="bom-set-limit" onClick={() => setItemsPerPage(25)}>Limit 25</button>
    </div>
  ),
}));
jest.mock('@/components/product-master/BofDetailsTable', () => ({
  BofDetailsTable: ({ data, loading, currentPage, itemsPerPage, setPage, setItemsPerPage }: any) => (
    <div
      data-testid="bof-table"
      data-loading={String(loading)}
      data-count={data.length}
      data-page={currentPage}
      data-items-per-page={itemsPerPage}
    >
      BOF Details Table
      <button data-testid="bof-next-page" onClick={() => setPage(currentPage + 1)}>Next</button>
      <button data-testid="bof-set-limit" onClick={() => setItemsPerPage(25)}>Limit 25</button>
    </div>
  ),
}));

// ─── Mock: UI components ──────────────────────────────────────────────────────
jest.mock('@/components/ui/Typography/Typography', () => ({
  Title: ({ children }: any) => <h3>{children}</h3>,
}));
jest.mock('@/components/ui/Icon/Icon', () => ({
  Icon: () => <span data-testid="icon" />,
}));
jest.mock('@/components/ui/Tabs/Tabs', () => ({
  Tabs: ({ tabs, activeTab, onTabChange }: any) => (
    <div data-testid="tabs">
      {tabs.map((tab: string) => (
        <button
          key={tab}
          data-testid={`tab-${tab.replace(/\s+/g, '-').toLowerCase()}`}
          aria-selected={tab === activeTab}
          onClick={() => onTabChange(tab)}
        >
          {tab}
        </button>
      ))}
    </div>
  ),
}));
jest.mock('@/components/ui/Input/Input', () => ({
  Input: ({ value, onChange, onKeyDown, placeholder }: any) => (
    <input
      data-testid="search-input"
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
    />
  ),
}));
jest.mock('@/components/ui/Button/Button', () => ({
  Button: ({ children, onClick }: any) => (
    <button data-testid="search-btn" onClick={onClick}>
      {children}
    </button>
  ),
}));

// ─── Mock: lucide-react ───────────────────────────────────────────────────────
jest.mock('lucide-react', () =>
  new Proxy({}, { get: (_t, name) => () => <span>{String(name)}</span> })
);

// ─── Helpers ──────────────────────────────────────────────────────────────────
const mockShowToast = jest.fn();

type MockedService = jest.Mocked<ReturnType<typeof useProductMasterService>>;
type MockedBofData = jest.Mocked<ReturnType<typeof useBofData>>;

const buildServiceState = (overrides: Partial<MockedService> = {}): MockedService => ({
  masterAllRecords: [],
  masterHasMore: false,
  masterLoading: false,
  masterError: null,
  fetchMoreMaster: jest.fn(),
  bomAllRecords: [],
  bomHasMore: false,
  bomLoading: false,
  bomError: null,
  fetchMoreBom: jest.fn(),
  ...overrides,
} as MockedService);

const buildBofState = (overrides: Partial<MockedBofData> = {}): MockedBofData => ({
  allRecords: [],
  loading: false,
  error: null,
  refresh: jest.fn(),
  ...overrides,
} as MockedBofData);

beforeEach(() => {
  jest.clearAllMocks();
  (http.post as jest.Mock).mockResolvedValue({ status: 200, ok: true });
  mockUseToast.mockReturnValue({ showToast: mockShowToast } as any);
  mockUseService.mockReturnValue(buildServiceState());
  mockUseBofData.mockReturnValue(buildBofState());
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('ProductMasterPage', () => {
  describe('rendering', () => {
    it('renders the page title', () => {
      render(<ProductMasterPage />);
      expect(screen.getByText('Product Master')).toBeInTheDocument();
    });

    it('renders all three tabs', () => {
      render(<ProductMasterPage />);
      expect(screen.getByTestId('tab-master-products')).toBeInTheDocument();
      expect(screen.getByTestId('tab-bom-details')).toBeInTheDocument();
      expect(screen.getByTestId('tab-bof-details')).toBeInTheDocument();
    });

    it('renders search input and button', () => {
      render(<ProductMasterPage />);
      expect(screen.getByTestId('search-input')).toBeInTheDocument();
      expect(screen.getByTestId('search-btn')).toBeInTheDocument();
    });

    it('shows Master Products table by default', () => {
      render(<ProductMasterPage />);
      expect(screen.getByTestId('master-table')).toBeInTheDocument();
      expect(screen.queryByTestId('bom-table')).not.toBeInTheDocument();
      expect(screen.queryByTestId('bof-table')).not.toBeInTheDocument();
    });

    it('does not show search results banner when no search is applied', () => {
      render(<ProductMasterPage />);
      expect(screen.queryByText(/Showing results for/)).not.toBeInTheDocument();
    });
  });

  describe('tab switching', () => {
    it('shows BOM table when BOM Details tab is clicked', () => {
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bom-details'));
      expect(screen.getByTestId('bom-table')).toBeInTheDocument();
      expect(screen.queryByTestId('master-table')).not.toBeInTheDocument();
    });

    it('shows BOF table when BOF Details tab is clicked', () => {
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      expect(screen.getByTestId('bof-table')).toBeInTheDocument();
      expect(screen.queryByTestId('master-table')).not.toBeInTheDocument();
    });

    it('can switch back to Master Products tab', () => {
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bom-details'));
      fireEvent.click(screen.getByTestId('tab-master-products'));
      expect(screen.getByTestId('master-table')).toBeInTheDocument();
      expect(screen.queryByTestId('bom-table')).not.toBeInTheDocument();
    });
  });

  describe('search', () => {
    it('shows toast error when search query is fewer than 4 characters', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'ab' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('4 characters'), 'error'
      );
    });

    it('does not show toast when query is exactly 4 characters', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'abcd' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(mockShowToast).not.toHaveBeenCalled();
    });

    it('triggers search on Enter key press', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'testquery' } });
      fireEvent.keyDown(screen.getByTestId('search-input'), { key: 'Enter' });
      expect(screen.getByText(/Showing results for/)).toBeInTheDocument();
    });

    it('shows applied search banner after a valid search', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'testquery' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.getByText(/Showing results for/)).toBeInTheDocument();
      expect(screen.getByText('“testquery”')).toBeInTheDocument();
    });

    it('passes appliedSearch to useProductMasterService for API-side search', () => {
      render(<ProductMasterPage />);
      expect(mockUseService).toHaveBeenCalledWith(undefined);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'myquery' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(mockUseService).toHaveBeenCalledWith('myquery');
    });

    it('filters BOF records client-side without calling API', () => {
      const bofRecords = [
        bofRecord({ Material: 'A279-0', Feature_Name: 'arc_seif', Version_Description: 'SRM 2013.09' }),
        bofRecord({ Material: 'J699-0', Feature_Name: 'other_feature', Version_Description: 'SRM 2025.03' }),
      ];
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'arc_seif' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      // Only 1 record matches 'arc_seif' in Feature_Name
      expect(screen.getByTestId('bof-table').dataset.count).toBe('1');
    });

    it('BOF search matches on Material field', () => {
      const bofRecords = [
        bofRecord({ Material: 'A279-0', Feature_Name: 'feature_a', Version_Description: 'SRM 2013' }),
        bofRecord({ Material: 'J699-0', Feature_Name: 'feature_b', Version_Description: 'SRM 2025' }),
      ];
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'J699' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.getByTestId('bof-table').dataset.count).toBe('1');
    });

    it('BOF search matches on Version_Description field', () => {
      const bofRecords = [
        bofRecord({ Material: 'A279-0', Feature_Name: 'feature_a', Version_Description: 'SRM 2013.09 P_snpslmd-CVD' }),
        bofRecord({ Material: 'J699-0', Feature_Name: 'feature_b', Version_Description: 'SRM 2025.12 P_snpslmd-CVD' }),
      ];
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: '2013.09' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.getByTestId('bof-table').dataset.count).toBe('1');
    });

    it('shows all BOF records when no search is applied', () => {
      const bofRecords = Array.from({ length: 5 }, (_, i) =>
        bofRecord({ Material: `M${i}`, Feature_Name: `f${i}`, Version_Description: `V${i}` })
      );
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      expect(screen.getByTestId('bof-table').dataset.count).toBe('5');
    });

    it('shows clear button when input has a value', () => {
      render(<ProductMasterPage />);
      expect(screen.queryByLabelText('Clear search')).not.toBeInTheDocument();
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'test' } });
      expect(screen.getByLabelText('Clear search')).toBeInTheDocument();
    });

    it('clears search banner when clear button is clicked', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'testquery' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      fireEvent.click(screen.getByLabelText('Clear search'));
      expect(screen.queryByText(/Showing results for/)).not.toBeInTheDocument();
    });
  });

  describe('loading state', () => {
    it('passes loading=true to Master Products table when fetching', () => {
      mockUseService.mockReturnValue(buildServiceState({ masterLoading: true }));
      render(<ProductMasterPage />);
      expect(screen.getByTestId('master-table').dataset.loading).toBe('true');
    });

    it('passes loading=true to BOM table when fetching', () => {
      mockUseService.mockReturnValue(buildServiceState({ bomLoading: true }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bom-details'));
      expect(screen.getByTestId('bom-table').dataset.loading).toBe('true');
    });

    it('passes loading=true to BOF table while fetching from API', () => {
      mockUseBofData.mockReturnValue(buildBofState({ loading: true }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      expect(screen.getByTestId('bof-table').dataset.loading).toBe('true');
    });
  });

  describe('error handling', () => {
    it('shows toast when Master Products fetch fails', async () => {
      mockUseService.mockReturnValue(buildServiceState({ masterError: 'Network error' }));
      render(<ProductMasterPage />);
      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith('Failed to load Master Products.', 'error');
      });
    });

    it('shows toast when BOM Details fetch fails', async () => {
      mockUseService.mockReturnValue(buildServiceState({ bomError: 'Network error' }));
      render(<ProductMasterPage />);
      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith('Failed to load BOM Details.', 'error');
      });
    });

    it('shows toast when BOF data load fails', async () => {
      mockUseBofData.mockReturnValue(buildBofState({ error: 'Network error' }));
      render(<ProductMasterPage />);
      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith('Failed to load BOF Details.', 'error');
      });
    });
  });

  describe('data display', () => {
    it('passes client-side sliced master records (10 per page by default)', () => {
      const records = Array.from({ length: 15 }, (_, i) => ({
        id: `M${i}`,
        ...Object.fromEntries(MASTER_PRODUCT_COLUMNS.map((column) => [column, ''])),
        ProductId: `M${i}`, Name: `Product ${i}`,
      })) as MasterProduct[];
      mockUseService.mockReturnValue(buildServiceState({ masterAllRecords: records }));
      render(<ProductMasterPage />);
      expect(screen.getByTestId('master-table').dataset.count).toBe('10');
    });

    it('BOF table receives filtered + sliced records', () => {
      const bofRecords = Array.from({ length: 20 }, (_, i) =>
        bofRecord({ Material: `M${i}`, Feature_Name: 'arc_seif', Version_Description: `V${i}` })
      );
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords }));
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      // All 20 match, page 1 shows 10
      expect(screen.getByTestId('bof-table').dataset.count).toBe('10');
    });

    it('handles BOF records with undefined searchable columns during search', () => {
      mockUseBofData.mockReturnValue(
        buildBofState({ allRecords: [{ id: '1', Material: undefined } as unknown as BofDetail] })
      );
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'arc_seif' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.getByTestId('bof-table').dataset.count).toBe('0');
    });
  });

  describe('access control', () => {
    it('renders Access Denied when admin context returns 403', async () => {
      (http.post as jest.Mock).mockResolvedValueOnce({ status: 403, ok: false });
      render(<ProductMasterPage />);
      await waitFor(() => {
        expect(screen.getByText('Access Denied')).toBeInTheDocument();
      });
      expect(screen.getByRole('link', { name: 'Return to Dashboard' })).toHaveAttribute('href', '/dashboard');
    });

    it('renders Access Denied when admin context request rejects', async () => {
      (http.post as jest.Mock).mockRejectedValueOnce(new Error('Network fail'));
      render(<ProductMasterPage />);
      await waitFor(() => {
        expect(screen.getByText('Access Denied')).toBeInTheDocument();
      });
    });
  });

  describe('search edge cases', () => {
    it('clears applied search when searching with empty or whitespace-only input', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'testquery' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.getByText(/Showing results for/)).toBeInTheDocument();

      fireEvent.change(screen.getByTestId('search-input'), { target: { value: '   ' } });
      fireEvent.click(screen.getByTestId('search-btn'));
      expect(screen.queryByText(/Showing results for/)).not.toBeInTheDocument();
    });

    it('does not trigger search on non-Enter key presses', () => {
      render(<ProductMasterPage />);
      fireEvent.change(screen.getByTestId('search-input'), { target: { value: 'testquery' } });
      fireEvent.keyDown(screen.getByTestId('search-input'), { key: 'Escape' });
      expect(screen.queryByText(/Showing results for/)).not.toBeInTheDocument();
    });
  });

  describe('pagination and items per page', () => {
    it('fetches more master records when paging past loaded length and masterHasMore is true', () => {
      const fetchMoreMaster = jest.fn();
      mockUseService.mockReturnValue(
        buildServiceState({ masterAllRecords: [], masterHasMore: true, fetchMoreMaster })
      );
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('master-next-page'));
      expect(fetchMoreMaster).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('master-table').dataset.page).toBe('2');
    });

    it('does not fetch more master records when masterHasMore is false', () => {
      const fetchMoreMaster = jest.fn();
      mockUseService.mockReturnValue(
        buildServiceState({ masterAllRecords: [], masterHasMore: false, fetchMoreMaster })
      );
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('master-next-page'));
      expect(fetchMoreMaster).not.toHaveBeenCalled();
      expect(screen.getByTestId('master-table').dataset.page).toBe('2');
    });

    it('fetches more BOM records when paging past loaded length and bomHasMore is true', () => {
      const fetchMoreBom = jest.fn();
      mockUseService.mockReturnValue(
        buildServiceState({ bomAllRecords: [], bomHasMore: true, fetchMoreBom })
      );
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bom-details'));
      fireEvent.click(screen.getByTestId('bom-next-page'));
      expect(fetchMoreBom).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('bom-table').dataset.page).toBe('2');
    });

    it('does not fetch more BOM records when bomHasMore is false', () => {
      const fetchMoreBom = jest.fn();
      mockUseService.mockReturnValue(
        buildServiceState({ bomAllRecords: [], bomHasMore: false, fetchMoreBom })
      );
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bom-details'));
      fireEvent.click(screen.getByTestId('bom-next-page'));
      expect(fetchMoreBom).not.toHaveBeenCalled();
    });

    it('updates BOF page and clamps bofPage when records shrink', () => {
      const bofRecords20 = Array.from({ length: 20 }, (_, i) =>
        bofRecord({ Material: `M${i}`, Feature_Name: 'arc', Version_Description: `V${i}` })
      );
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords20 }));
      const { rerender } = render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('tab-bof-details'));
      fireEvent.click(screen.getByTestId('bof-next-page'));
      expect(screen.getByTestId('bof-table').dataset.page).toBe('2');

      const bofRecords5 = Array.from({ length: 5 }, (_, i) =>
        bofRecord({ Material: `M${i}`, Feature_Name: 'arc', Version_Description: `V${i}` })
      );
      mockUseBofData.mockReturnValue(buildBofState({ allRecords: bofRecords5 }));
      rerender(<ProductMasterPage />);
      expect(screen.getByTestId('bof-table').dataset.page).toBe('1');
    });

    it('resets pages to 1 and updates itemsPerPage when limit changes', () => {
      render(<ProductMasterPage />);
      fireEvent.click(screen.getByTestId('master-next-page'));
      expect(screen.getByTestId('master-table').dataset.page).toBe('2');
      fireEvent.click(screen.getByTestId('master-set-limit'));
      expect(screen.getByTestId('master-table').dataset.page).toBe('1');
      expect(screen.getByTestId('master-table').dataset.itemsPerPage).toBe('25');
    });
  });
});
