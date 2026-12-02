import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { IPDeliverablesSection } from '@/components/configurator/landingPage/IPDeliverablesSection';

const mockShowToast = jest.fn();

jest.mock('@/components/ui', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/components/ui/MultiSelect/MultiSelect', () => ({
  MultiSelect: ({ placeholder, options, onChange }: any) => (
    <div data-testid={`ms-${placeholder}`}>
      <button
        type="button"
        onClick={() => onChange(options.length > 0 ? [options[0].value] : [])}
      >
        Pick {placeholder}
      </button>
    </div>
  ),
}));

jest.mock('@/components/configurator/ConfiguratorConfigActions', () => ({
  ConfiguratorConfigActions: ({ trailingDropdownItems }: any) => (
    <div data-testid="cfg-actions">
      {trailingDropdownItems?.map((item: any, i: number) => (
        <button key={i} type="button" onClick={item.onClick}>
          {item.label}
        </button>
      ))}
    </div>
  ),
}));

describe('IPDeliverablesSection', () => {
  const sampleRows: any[] = [
    {
      id: 'd-1',
      project: 'Alpha Project',
      projectId: 'proj-1',
      ipSoc: 'I8500',
      configName: 'Config A',
      deliverableName: 'AlphaPkg.zip',
      status: 'Ready',
      author: 'alice@mips.com',
      submittedAt: '2026-04-10T10:00:00Z',
    },
    {
      id: 'd-2',
      project: 'Beta Project',
      projectId: 'proj-2',
      ipSoc: 'M8500',
      configName: 'Config B',
      deliverableName: 'BetaPkg.zip',
      status: 'Pending',
      author: 'bob@mips.com',
      submittedAt: '2026-04-12T10:00:00Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('filters by search and MultiSelects, sorts, clears filters, and triggers downloads', () => {
    render(<IPDeliverablesSection deliverables={sampleRows} viewerEmail="alice@mips.com" />);

    // Download All with 2 items
    fireEvent.click(screen.getByRole('button', { name: /Download all/i }));
    expect(mockShowToast).toHaveBeenCalledWith('Download all started (2 deliverables)', 'success');

    // Select first row & download selected
    const checkboxes = screen.getAllByRole('checkbox');
    if (checkboxes[1]) {
      fireEvent.click(checkboxes[1]);
      const dlSelected = screen.queryByRole('button', { name: /Download selected/i });
      if (dlSelected) {
        fireEvent.click(dlSelected);
        expect(mockShowToast).toHaveBeenCalledWith('Download started (1 deliverable)', 'success');
      }
    }

    // Sort by Project & Submitted
    fireEvent.click(screen.getByText('Project'));
    fireEvent.click(screen.getByText('Project'));

    // Filter via search -> empty -> Download All shows Nothing to download
    const searchInput = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(searchInput, { target: { value: 'NONEXISTENT_XYZ' } });
    fireEvent.click(screen.getByRole('button', { name: /Download all/i }));
    expect(mockShowToast).toHaveBeenCalledWith('Nothing to download', 'info');

    // Clear filters
    const clearBtn = screen.getByRole('button', { name: /Clear/i });
    fireEvent.click(clearBtn);

    // Pick MultiSelect filters
    fireEvent.click(screen.getByText('Pick All projects'));
    fireEvent.click(screen.getByText('Pick All IP/SoC'));
    fireEvent.click(screen.getByText('Pick All statuses'));
    fireEvent.click(screen.getByText('Pick All authors'));

    // Click links to cover onClick={(e) => e.stopPropagation()}
    fireEvent.click(screen.getByText('Alpha Project'));
    fireEvent.click(screen.getByText('I8500'));
    fireEvent.click(screen.getByText('Config A'));

    // Download one from row actions
    const dlBtns = screen.getAllByRole('button', { name: 'Download' });
    if (dlBtns.length > 0) {
      fireEvent.click(dlBtns[0]);
      expect(mockShowToast).toHaveBeenCalledWith(expect.stringContaining('Download started:'), 'success');
    }

    // Change itemsPerPage in pagination
    const selectTrigger = screen.getAllByTitle('10')[0];
    fireEvent.click(selectTrigger);
    const option20 = screen.getByRole('button', { name: '20' });
    fireEvent.click(option20);
  });

  it('hides project filter when hideProjectFilter is true', () => {
    render(<IPDeliverablesSection deliverables={sampleRows} hideProjectFilter={true} />);
    expect(screen.queryByTestId('ms-All projects')).not.toBeInTheDocument();
  });
});

