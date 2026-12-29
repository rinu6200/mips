import React from 'react';
import { render, screen } from '@testing-library/react';
import KnowledgeBasePage from '@/modules/knowledge-base/pages/KnowledgeBasePage';

// Mock next/navigation
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
  usePathname: () => '/knowledge-base',
  useParams: () => ({}),
}));

// Mock Layout components
jest.mock('@/components/layout/DashboardLayout', () => ({
  DashboardLayout: ({ children }: any) => <div data-testid="dashboard-layout">{children}</div>,
}));

// Mock Lucide icons
jest.mock('lucide-react', () => {
  return new Proxy({}, {
    get: (_target, name) => {
      return () => <span>{String(name)}</span>;
    }
  });
});

describe('KnowledgeBasePage Component', () => {
  it('renders the page heading and layout', () => {
    render(<KnowledgeBasePage />);
    expect(screen.getByTestId('dashboard-layout')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Knowledge Base' })).toBeInTheDocument();
  });

  // STARLINGEX-752: Articles and Documents are temporarily hidden on the
  // Knowledge Base page (synopsis content not ready to go live).
  it('does not render category cards for Articles and Documents', () => {
    render(<KnowledgeBasePage />);
    expect(screen.queryByRole('button', { name: /Articles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Documents/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Browse technical guides, how-tos, and reference documentation\./i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Access datasheets, specifications, and official product documents\./i)).not.toBeInTheDocument();
  });

  // Regression guard: the "Jump Right to what you Need" subtitle and the
  // "Latest Updates" section were both intentionally removed from the page.
  it('does not render the removed subtitle or Latest Updates section', () => {
    render(<KnowledgeBasePage />);
    expect(screen.queryByText(/Jump Right to what you Need/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Get the right documentation for your role/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Latest Updates')).not.toBeInTheDocument();
  });
});
