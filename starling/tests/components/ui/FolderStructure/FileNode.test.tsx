import React from 'react';
import { render, screen } from '@testing-library/react';
import FileNode from '@/components/ui/FolderStructure/FileNode';

let mockPath = '/downloads/docs';
jest.mock('next/dist/client/components/navigation', () => ({
  usePathname: () => mockPath,
}));

describe('FileNode', () => {
  beforeEach(() => {
    mockPath = '/downloads/docs';
  });

  it('renders active file when id matches effectiveActiveKey', () => {
    render(
      <FileNode
        id="spec-doc"
        href="/other-path"
        label="Specification PDF"
        effectiveActiveKey="spec-doc"
        level={1}
      />
    );
    expect(screen.getByText('Specification PDF')).toBeInTheDocument();
    expect(screen.getByTitle('Specification PDF')).toHaveClass('text-brand-primary');
  });

  it('renders active file when pathNorm matches hrefNorm', () => {
    mockPath = '/downloads/docs';
    render(
      <FileNode
        id="other-id"
        href="/downloads/docs"
        label="Docs Link"
        effectiveActiveKey=""
        level={0}
      />
    );
    expect(screen.getByTitle('Docs Link')).toHaveClass('text-brand-primary');
  });

  it('renders inactive file when neither matches', () => {
    mockPath = '/downloads/other';
    render(
      <FileNode
        id="inactive-id"
        href="/downloads/docs"
        label="Inactive File"
        effectiveActiveKey="different-key"
        level={2}
      />
    );
    expect(screen.getByTitle('Inactive File')).not.toHaveClass('text-brand-primary');
  });

  it('handles empty/undefined pathname gracefully', () => {
    mockPath = '';
    render(
      <FileNode
        id="file-1"
        href="/docs"
        label="File 1"
        effectiveActiveKey=""
      />
    );
    expect(screen.getByText('File 1')).toBeInTheDocument();
  });
});

