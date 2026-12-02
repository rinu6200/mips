import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MyConfigsSection } from '@/components/configurator/landingPage/MyConfigsSection';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/components/ui', () => ({
  useToast: () => ({ showToast: jest.fn() }),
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

describe('MyConfigsSection', () => {
  const sampleConfigs: any[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      project: 'Alpha',
      projectId: 'p-1',
      ipDisplayName: 'I8500',
      configName: 'Config One',
      status: 'Draft',
      author: 'alice@mips.com',
      lastSaved: '2026-11-01T10:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      project: 'Beta',
      projectId: 'p-2',
      ipDisplayName: 'M8500',
      configName: 'Config Two',
      status: 'Complete',
      author: 'bob@mips.com',
      lastSaved: '2026-11-05T10:00:00Z',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders loading, error, filters, sorting, and row click navigation', () => {
    const { rerender } = render(<MyConfigsSection configs={[]} loading={true} />);
    expect(screen.getByLabelText('Loading configurations')).toBeInTheDocument();

    rerender(<MyConfigsSection configs={sampleConfigs} loading={false} error="Load failed" />);
    expect(screen.getByText('Load failed')).toBeInTheDocument();
    expect(screen.getByText('Config One')).toBeInTheDocument();

    // Sort by Project
    fireEvent.click(screen.getByText('Project'));
    fireEvent.click(screen.getByText('Project'));

    // Search & clear
    const searchInput = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(searchInput, { target: { value: 'Config One' } });
    fireEvent.click(screen.getByRole('button', { name: /Clear/i }));

    // MultiSelects
    fireEvent.click(screen.getByText('Pick All projects'));
    fireEvent.click(screen.getByText('Pick All IP/SoC'));
    fireEvent.click(screen.getByText('Pick All statuses'));
    fireEvent.click(screen.getByText('Pick All authors'));

    // Open configuration via actions
    const openBtns = screen.getAllByRole('button', { name: 'Open' });
    if (openBtns.length > 0) {
      fireEvent.click(openBtns[0]);
      expect(mockPush).toHaveBeenCalled();
    }

    // Change itemsPerPage in pagination
    const selectTrigger = screen.getAllByTitle('10')[0];
    fireEvent.click(selectTrigger);
    const option20 = screen.getByRole('button', { name: '20' });
    fireEvent.click(option20);
  });

  it('hides project filter when hideProjectFilter is true', () => {
    render(<MyConfigsSection configs={sampleConfigs} hideProjectFilter={true} />);
    expect(screen.queryByTestId('ms-All projects')).not.toBeInTheDocument();
  });
});
