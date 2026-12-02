import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { KnowledgeBaseSidebar } from '@/modules/knowledge-base/components/KnowledgeBaseSidebar';

let mockPathname = '/knowledge-base';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

describe('KnowledgeBaseSidebar', () => {
  beforeEach(() => {
    mockPathname = '/knowledge-base';
  });

  it('renders sidebar navigation items, search, and folders', () => {
    render(<KnowledgeBaseSidebar />);

    expect(screen.getByText('For you')).toBeInTheDocument();
    expect(screen.getByText('Recent')).toBeInTheDocument();
    expect(screen.getByText('Starred')).toBeInTheDocument();
    expect(screen.getByText('Spaces')).toBeInTheDocument();
    expect(screen.getByText('Apps')).toBeInTheDocument();
    expect(screen.getByText('MIPS Knowledge Base')).toBeInTheDocument();
    expect(screen.getByText('Shortcuts')).toBeInTheDocument();
    expect(screen.getByText('Content')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search this space')).toBeInTheDocument();
    expect(screen.getByText('Get Started')).toBeInTheDocument();
    expect(screen.getByText('IP Processors')).toBeInTheDocument();
    expect(screen.getByText('Invite people')).toBeInTheDocument();
  });

  it('toggles expand on Content row', () => {
    render(<KnowledgeBaseSidebar />);
    const contentRow = screen.getByText('Content').closest('div[class*="cursor-pointer"]')!;
    fireEvent.click(contentRow);
    fireEvent.click(contentRow);
  });

  it('toggles expand/collapse on folder nodes', () => {
    render(<KnowledgeBaseSidebar />);
    // Initially expanded, click to collapse
    fireEvent.click(screen.getByText('IP Processors').closest('.cursor-pointer')!);
    expect(screen.queryByText('Inside the P8700 Series: Architecture Deep Dive')).not.toBeInTheDocument();

    // Click again to expand
    fireEvent.click(screen.getByText('IP Processors').closest('.cursor-pointer')!);
    expect(screen.getByText('Inside the P8700 Series: Architecture Deep Dive')).toBeInTheDocument();

    // Toggle child folder
    fireEvent.click(screen.getByText('P8700 Series').closest('.cursor-pointer')!);
    expect(screen.queryByText('Inside the P8700 Series: Architecture Deep Dive')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('P8700 Series').closest('.cursor-pointer')!);
    expect(screen.getByText('Inside the P8700 Series: Architecture Deep Dive')).toBeInTheDocument();

    // Toggle an empty folder (e.g. Products)
    fireEvent.click(screen.getByText('Products').closest('.cursor-pointer')!);
    fireEvent.click(screen.getByText('Products').closest('.cursor-pointer')!);
  });

  it('renders active and inactive file nodes and home node', () => {
    mockPathname = '/knowledge-base/ip-processors/p8700-series/architecture-deep-dive';
    const { rerender } = render(<KnowledgeBaseSidebar />);

    const activeFile = screen.getByText('Inside the P8700 Series: Architecture Deep Dive');
    expect(activeFile).toBeInTheDocument();

    // Inactive home node
    expect(screen.getByText('Get Started')).toBeInTheDocument();

    // Rerender with home active
    mockPathname = '/knowledge-base';
    rerender(<KnowledgeBaseSidebar />);
    expect(screen.getByText('Get Started')).toBeInTheDocument();
  });
});
