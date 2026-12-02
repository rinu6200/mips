import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import DocumentsPage from '@/modules/knowledge-base/pages/Documents';
import { useKnowledgebaseService } from '@/hooks/useKnowledgebaseService';
import type { DocumentItem } from '@/types/articles';

jest.mock('next/link', () => {
  return ({ children, href, onClick, className }: any) => (
    <a href={href} onClick={onClick} className={className}>{children}</a>
  );
});

jest.mock('@/hooks/useKnowledgebaseService', () => ({
  useKnowledgebaseService: jest.fn(),
}));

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

const mockFetchDocuments = jest.fn();

const DOCUMENTS: DocumentItem[] = [
  {
    id: 'a1b2c3d4e5f60718',
    view_id: 'a1b2c3d4e5f60718',
    path: 'Knowledgebase/Documents/ASIP PROGRAMMER/X-2025.12/chkrs_interf-manual.pdf',
    title: 'chkrs interf-manual',
    product: 'ASIP PROGRAMMER',
    release: 'X-2025.12',
    document_type: 'PDF',
  },
  {
    id: 'f1e2d3c4b5a69788',
    view_id: 'f1e2d3c4b5a69788',
    path: 'Knowledgebase/Documents/DesignWare Cores ARC Tools/U-2022.12/C_C++_Language_Reference.html',
    title: 'C/C++ Language Reference',
    product: 'DesignWare Cores ARC Tools',
    release: 'U-2022.12',
    document_type: 'HTML',
  },
];

function mockService(overrides: Partial<ReturnType<typeof useKnowledgebaseService>> = {}) {
  (useKnowledgebaseService as jest.Mock).mockReturnValue({
    documents: DOCUMENTS,
    documentsPageMeta: { totalItems: 2, totalPages: 1 },
    loading: false,
    hasAccess: true,
    error: null,
    fetchDocuments: mockFetchDocuments,
    ...overrides,
  });
}

describe('DocumentsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requests the first server page on load', () => {
    mockService();
    render(<DocumentsPage />);

    expect(mockFetchDocuments).toHaveBeenCalledWith({ page: 1, pageSize: 20, search: '' });
  });

  it('shows a spinner during the initial load', () => {
    mockService({ documents: [], loading: true });
    const { container } = render(<DocumentsPage />);

    expect(container.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('renders each document with its product, release and type, linking to the document view', () => {
    mockService();
    render(<DocumentsPage />);

    const link = screen.getByText('chkrs interf-manual').closest('a');
    expect(link).toHaveAttribute(
      'href',
      '/knowledge-base/documents/a1b2c3d4e5f60718'
    );
    expect(screen.getByText('ASIP PROGRAMMER')).toBeInTheDocument();
    expect(screen.getByText('X-2025.12')).toBeInTheDocument();
    expect(screen.getByText('PDF')).toBeInTheDocument();
    expect(screen.getByText('HTML')).toBeInTheDocument();
  });

  it('sends the search to the backend after a debounce, starting from page 1', () => {
    jest.useFakeTimers();
    mockService();
    render(<DocumentsPage />);

    fireEvent.change(screen.getByPlaceholderText('Search title, product, release...'), {
      target: { value: '  X-2025.12 ' },
    });
    expect(mockFetchDocuments).not.toHaveBeenCalledWith(expect.objectContaining({ search: 'X-2025.12' }));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(mockFetchDocuments).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: 'X-2025.12' });
    jest.useRealTimers();
  });

  it('shows an error state with a retry that re-requests the current page', () => {
    mockService({ documents: [], error: 'Request failed: 500' });
    render(<DocumentsPage />);

    expect(screen.getByText("Couldn't Load Documents")).toBeInTheDocument();
    mockFetchDocuments.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(mockFetchDocuments).toHaveBeenCalledWith({ page: 1, pageSize: 20, search: '' });
  });

  it('shows the access restricted state when the session is not authorised', () => {
    mockService({ documents: [], hasAccess: false });
    render(<DocumentsPage />);

    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
  });
});
