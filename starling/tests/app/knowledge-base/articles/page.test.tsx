import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import ArticlesPage from '@/components/knowledge-base/ArticlesPage';
import { useKnowledgebaseService } from '@/hooks/useKnowledgebaseService';
import { ToastProvider } from '@/components/ui/Toast/Toast';

// Mock the service hook to isolate the component and control API states
jest.mock('@/hooks/useKnowledgebaseService', () => ({
  useKnowledgebaseService: jest.fn(),
}));

const mockFetchArticles = jest.fn();

// Sample mock data for articles
const mockArticles = [
  {
    id: '1',
    article_number: 'ART-001',
    title: 'How to restart router',
    product: 'Router',
    article_type: 'Guide',
    view_id: 'view-1',
    path: 'path1.html',
  },
  {
    id: '2',
    article_number: 'ART-002',
    title: 'Network troubleshooting',
    product: 'Network',
    article_type: 'Manual',
    view_id: 'view-2',
    path: 'path2.html',
  },
];

// Kept as a safety net: other DataTable/UI pieces may call useToast().
const renderWithToast = (ui: React.ReactElement) => render(<ToastProvider>{ui}</ToastProvider>);

// DataTable reads window.matchMedia for its responsive layout; jsdom doesn't provide it.
beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    })),
  });
});

describe('ArticlesPage Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // Ensures loader is shown before API resolves (basic smoke test & loading behavior)
  it('renders loading state initially', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: [],
      loading: true,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    const { container } = renderWithToast(<ArticlesPage />);

    // Check loading spinner is rendered
    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    expect(mockFetchArticles).toHaveBeenCalled();
  });

  // Ensures error mapping/access restriction is handled
  it('displays access restricted state gracefully', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: [],
      loading: false,
      hasAccess: false,
      error: 'Not authenticated',
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
    expect(screen.getByText('You do not have permission to view articles.')).toBeInTheDocument();
  });

  // Ensures successful fetch and UI rendering with empty handling implied (no articles crash test)
  it('renders successfully with empty data', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: [],
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    expect(screen.getByRole('heading', { level: 1, name: /Articles/i })).toBeInTheDocument();
  });

  // Ensures successful data fetch renders the component properly
  it('fetches and renders article data correctly', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    expect(screen.getByText('How to restart router')).toBeInTheDocument();
    expect(screen.getByText('Network troubleshooting')).toBeInTheDocument();
  });

  // The Bookmarked/Trending/Recently Published tabs are commented out (no
  // backing data yet) — only the search box should remain as a filter.
  it('does not render the removed article tabs', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    expect(screen.queryByText('Bookmarked Articles')).not.toBeInTheDocument();
    expect(screen.queryByText('Trending Articles')).not.toBeInTheDocument();
    expect(screen.queryByText('Recently Published Articles')).not.toBeInTheDocument();
  });

  it('sends the search to the backend after a debounce, starting from page 1', () => {
    jest.useFakeTimers();
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    const searchInput = screen.getByPlaceholderText('Search title, product, number...');
    fireEvent.change(searchInput, { target: { value: '  router ' } });

    // Not sent while still typing
    expect(mockFetchArticles).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'router' }));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(mockFetchArticles).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'router' });
    jest.useRealTimers();
  });

  it('shows a clear button once search text is entered, and clearing it re-fetches without a search', () => {
    jest.useFakeTimers();
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    });

    renderWithToast(<ArticlesPage />);

    // No clear button while search is empty
    expect(screen.queryByLabelText('Clear search')).not.toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText('Search title, product, number...');
    fireEvent.change(searchInput, { target: { value: 'router' } });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    fireEvent.click(screen.getByLabelText('Clear search'));
    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(searchInput).toHaveValue('');
    expect(mockFetchArticles).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: '' });
    expect(screen.queryByLabelText('Clear search')).not.toBeInTheDocument();
    jest.useRealTimers();
  });

  it('keeps the search input mounted while a search with no results is loading', () => {
    const loaded = {
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 2, totalPages: 1 },
    };
    (useKnowledgebaseService as jest.Mock).mockReturnValue(loaded);

    const { rerender } = renderWithToast(<ArticlesPage />);

    fireEvent.change(screen.getByPlaceholderText('Search title, product, number...'), { target: { value: 'zzz' } });

    // The previous search matched nothing and the next one is in flight.
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      ...loaded,
      articles: [],
      loading: true,
      articlesPageMeta: { totalItems: 0, totalPages: 0 },
    });
    rerender(<ToastProvider><ArticlesPage /></ToastProvider>);

    expect(screen.getByPlaceholderText('Search title, product, number...')).toHaveValue('zzz');
  });

  it('handles sorting and pagination page size change and article link click', () => {
    (useKnowledgebaseService as jest.Mock).mockReturnValue({
      articles: mockArticles,
      loading: false,
      hasAccess: true,
      error: null,
      fetchArticles: mockFetchArticles,
      articlesPageMeta: { totalItems: 50, totalPages: 5 },
    });

    renderWithToast(<ArticlesPage />);

    // Click Article Number or Title link to trigger datadog and stopPropagation (ArticlesTable lines 20-21)
    const link = screen.getByText('ART-001');
    fireEvent.click(link);

    // Click table column header to trigger sorting (ArticlesTable line 77)
    const articleHeader = screen.getByText('Article Number');
    fireEvent.click(articleHeader);

    // Change items per page (ArticlesPage lines 134-135)
    // Find page size select buttons (combobox button in page footer)
    const buttons = screen.getAllByRole('button');
    const pageSizeBtn = buttons.find((b) => b.textContent?.includes('20'));
    if (pageSizeBtn) {
      fireEvent.click(pageSizeBtn);
      const allButtons = screen.getAllByRole('button');
      const option50 = allButtons.find((b) => b.textContent?.trim() === '50');
      if (option50) {
        fireEvent.click(option50);
      }
    }

    expect(mockFetchArticles).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 50 })
    );
  });
});
