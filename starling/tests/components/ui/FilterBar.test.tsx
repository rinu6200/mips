import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { FilterBar } from '@/components/ui/FilterBar/FilterBar';
import { Filter } from 'lucide-react';

describe('FilterBar', () => {
  it('renders input, triggers search change, and handles empty callbacks', () => {
    const onSearchChange = jest.fn();
    const { rerender } = render(
      <FilterBar
        searchPlaceholder="Find items"
        searchValue="initial"
        onSearchChange={onSearchChange}
      />
    );

    const input = screen.getByPlaceholderText('Find items');
    expect(input).toHaveValue('initial');

    fireEvent.change(input, { target: { value: 'updated' } });
    expect(onSearchChange).toHaveBeenCalledWith('updated');

    // Rerender without onSearchChange to cover optional chaining
    rerender(<FilterBar searchPlaceholder="Find items" searchValue="" />);
    fireEvent.change(screen.getByPlaceholderText('Find items'), { target: { value: 'noop' } });
  });

  it('renders filter buttons and triggers onFilterClick', () => {
    const onFilterClick = jest.fn();
    const filters = [
      { key: 'status', label: 'Status', icon: Filter },
      { key: 'type', label: 'Type' },
    ];

    const { rerender } = render(
      <FilterBar filters={filters} onFilterClick={onFilterClick} />
    );

    const statusBtn = screen.getByRole('button', { name: 'Status' });
    fireEvent.click(statusBtn);
    expect(onFilterClick).toHaveBeenCalledWith('status');

    // Rerender without onFilterClick to cover optional chaining
    rerender(<FilterBar filters={filters} />);
    fireEvent.click(screen.getByRole('button', { name: 'Type' }));
  });

  it('renders extended filters button and triggers onExtendedFiltersClick', () => {
    const onExtendedFiltersClick = jest.fn();
    render(
      <FilterBar
        showExtendedFilters={true}
        onExtendedFiltersClick={onExtendedFiltersClick}
      />
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBe(1);
    fireEvent.click(buttons[0]);
    expect(onExtendedFiltersClick).toHaveBeenCalled();
  });
});

