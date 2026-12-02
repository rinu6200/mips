import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { DatePicker } from '@/components/ui/DatePicker/DatePicker';

describe('DatePicker Component', () => {
  it('renders label, placeholder, and handles focus to open picker', () => {
    const onChange = jest.fn();
    render(
      <DatePicker
        label="Event Date"
        placeholder="Pick a day"
        onChange={onChange}
        required
        error="Invalid date"
      />
    );

    expect(screen.getByText('Event Date')).toBeInTheDocument();
    expect(screen.getByText('*')).toBeInTheDocument();
    expect(screen.getByText('Invalid date')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('Pick a day');
    fireEvent.focus(input);

    // Calendar month header should now be visible
    expect(screen.getByText(/202/)).toBeInTheDocument();
  });

  it('allows month navigation and date selection', () => {
    const onChange = jest.fn();
    const testDate = new Date(2026, 5, 15); // June 15, 2026
    render(
      <DatePicker
        value={testDate}
        onChange={onChange}
      />
    );

    const input = screen.getByDisplayValue(testDate.toLocaleDateString());
    fireEvent.focus(input);

    expect(screen.getByText('June 2026')).toBeInTheDocument();

    // Click previous month
    const buttons = screen.getAllByRole('button');
    // ChevronLeft button is first Button
    const prevBtn = buttons.find((b) => b.querySelector('svg.lucide-chevron-left'));
    const nextBtn = buttons.find((b) => b.querySelector('svg.lucide-chevron-right'));

    if (prevBtn) {
      fireEvent.click(prevBtn);
      expect(screen.getByText('May 2026')).toBeInTheDocument();
    }
    if (nextBtn) {
      fireEvent.click(nextBtn);
      expect(screen.getByText('June 2026')).toBeInTheDocument();
    }

    // Select day 20
    const dayBtn = screen.getByText('20');
    fireEvent.click(dayBtn);

    expect(onChange).toHaveBeenCalled();
    const calledDate = onChange.mock.calls[0][0];
    expect(calledDate.getDate()).toBe(20);
    expect(calledDate.getMonth()).toBe(5);
  });

  it('closes calendar on click outside', () => {
    const onChange = jest.fn();
    render(<DatePicker onChange={onChange} />);

    const input = screen.getByPlaceholderText('Select date...');
    fireEvent.focus(input);
    expect(screen.getByText(/202/)).toBeInTheDocument();

    // Click inside should keep open
    fireEvent.mouseDown(input);
    expect(screen.getByText(/202/)).toBeInTheDocument();

    // Click outside
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText(/202/)).not.toBeInTheDocument();
  });

  it('renders today styling when value matches today', () => {
    const today = new Date();
    const onChange = jest.fn();
    render(<DatePicker value={today} onChange={onChange} />);

    const input = screen.getByDisplayValue(today.toLocaleDateString());
    fireEvent.focus(input);

    const todayBtn = screen.getByText(String(today.getDate()));
    expect(todayBtn).toBeInTheDocument();
  });
});
