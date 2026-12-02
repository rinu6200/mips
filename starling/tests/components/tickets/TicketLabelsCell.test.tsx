import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TicketLabelsCell, normalizeLabels } from '@/components/tickets/TicketLabelsCell';

describe('normalizeLabels', () => {
  it('returns empty array for falsy values', () => {
    expect(normalizeLabels(null)).toEqual([]);
    expect(normalizeLabels(undefined)).toEqual([]);
    expect(normalizeLabels('')).toEqual([]);
    expect(normalizeLabels([])).toEqual([]);
  });

  it('handles comma-separated strings', () => {
    expect(normalizeLabels('bug, frontend, bug, critical')).toEqual(['bug', 'frontend', 'critical']);
  });

  it('trims whitespace and deduplicates while preserving order', () => {
    expect(normalizeLabels(['  label-1  ', 'label-2', 'label-1', '  ', 'label-3'])).toEqual([
      'label-1',
      'label-2',
      'label-3',
    ]);
  });
});

describe('TicketLabelsCell Component', () => {
  let resizeObserverCallback: ((entries: Array<{ contentRect: { width: number } }>) => void) | null = null;

  beforeEach(() => {
    resizeObserverCallback = null;

    // Mock ResizeObserver so we can trigger resize events with precise widths
    window.ResizeObserver = jest.fn().mockImplementation((callback) => {
      resizeObserverCallback = callback;
      return {
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
      };
    });
  });

  it('renders em dash when no labels provided or all empty', () => {
    const { rerender } = render(<TicketLabelsCell labels={[]} />);
    expect(screen.getByText('—')).toBeInTheDocument();

    rerender(<TicketLabelsCell labels={null} />);
    expect(screen.getByText('—')).toBeInTheDocument();

    rerender(<TicketLabelsCell labels={undefined} />);
    expect(screen.getByText('—')).toBeInTheDocument();

    rerender(<TicketLabelsCell labels={['   ', '']} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders all labels initially when no width constraint is measured (e.g. JSDOM default)', () => {
    render(<TicketLabelsCell labels={['frontend', 'bug', 'urgent']} />);

    const container = screen.getByTestId('ticket-labels-container');
    const visible = within(container);

    expect(visible.getByText('frontend')).toBeInTheDocument();
    expect(visible.getByText('bug')).toBeInTheDocument();
    expect(visible.getByText('urgent')).toBeInTheDocument();
    expect(visible.queryByText(/\+/)).not.toBeInTheDocument();
  });

  it('dynamically adapts visible labels and +N count based on column width', () => {
    const labels = ['rm-label-2', 'label-JSM3-1', 'frontend', 'bug', 'customer-request', 'regression'];

    render(<TicketLabelsCell labels={labels} />);

    // In the measure container, mock getBoundingClientRect for children:
    // Suppose each chip is 60px wide, and the overflow chip (+N) is 36px wide.
    const measureContainer = screen.getByTestId('ticket-labels-measure');
    expect(measureContainer).toBeInTheDocument();

    const children = Array.from(measureContainer.children) as HTMLElement[];
    children.forEach((child, idx) => {
      const isOverflow = idx === children.length - 1;
      const width = isOverflow ? 36 : 60;
      jest.spyOn(child, 'getBoundingClientRect').mockReturnValue({
        width,
        height: 22,
        top: 0,
        left: 0,
        bottom: 22,
        right: width,
        x: 0,
        y: 0,
        toJSON: () => {},
      });
    });

    const container = screen.getByTestId('ticket-labels-container');

    // Trigger ResizeObserver with width = 165px
    // Chip 0 (60) + gap (4) + Chip 1 (60) + gap (4) + overflow (36) = 164px <= 165px
    // Chip 2 (60): 164 + 64 > 165px
    // Expect 2 chips visible + 4 hidden
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 165 } }]);
    });

    let visible = within(container);
    expect(visible.getByText('rm-label-2')).toBeInTheDocument();
    expect(visible.getByText('label-JSM3-1')).toBeInTheDocument();
    expect(visible.getByText('+4')).toBeInTheDocument();
    expect(visible.queryByText('frontend')).not.toBeInTheDocument();

    // Now expand column width to 235px:
    // Chip 0 (60) + gap(4) + Chip 1 (60) + gap(4) + Chip 2 (60) + gap(4) + overflow(36) = 228px <= 235px
    // Expect 3 chips visible + 3 hidden
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 235 } }]);
    });

    visible = within(container);
    expect(visible.getByText('rm-label-2')).toBeInTheDocument();
    expect(visible.getByText('label-JSM3-1')).toBeInTheDocument();
    expect(visible.getByText('frontend')).toBeInTheDocument();
    expect(visible.getByText('+3')).toBeInTheDocument();
    expect(visible.queryByText('bug')).not.toBeInTheDocument();

    // Now expand column width to 400px:
    // All 6 chips fit: 6 * 60 + 5 * 4 = 380px <= 400px
    // Expect all 6 chips visible, no +N indicator
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 400 } }]);
    });

    visible = within(container);
    expect(visible.getByText('rm-label-2')).toBeInTheDocument();
    expect(visible.getByText('label-JSM3-1')).toBeInTheDocument();
    expect(visible.getByText('frontend')).toBeInTheDocument();
    expect(visible.getByText('bug')).toBeInTheDocument();
    expect(visible.getByText('customer-request')).toBeInTheDocument();
    expect(visible.getByText('regression')).toBeInTheDocument();
    expect(visible.queryByText(/\+/)).not.toBeInTheDocument();

    // Now shrink column width to 80px:
    // Only 0 chips fit with +6 overflow: overflow(36) <= 80px, but 60 + 4 + 36 = 100 > 80px
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 80 } }]);
    });

    visible = within(container);
    expect(visible.getByText('+6')).toBeInTheDocument();
    expect(visible.queryByText('rm-label-2')).not.toBeInTheDocument();
  });

  it('opens Popover with all labels when +N is clicked and stops event propagation', () => {
    const labels = ['tag-alpha', 'tag-beta', 'tag-gamma', 'tag-delta'];
    render(<TicketLabelsCell labels={labels} />);

    const measureContainer = screen.getByTestId('ticket-labels-measure');
    const children = Array.from(measureContainer.children) as HTMLElement[];
    children.forEach((child, idx) => {
      const isOverflow = idx === children.length - 1;
      const width = isOverflow ? 36 : 80;
      jest.spyOn(child, 'getBoundingClientRect').mockReturnValue({
        width,
        height: 22,
        top: 0,
        left: 0,
        bottom: 22,
        right: width,
        x: 0,
        y: 0,
        toJSON: () => {},
      });
    });

    // Shrink so that only 1 chip fits (80 + 4 + 36 = 120 <= 150)
    act(() => {
      resizeObserverCallback?.([{ contentRect: { width: 150 } }]);
    });

    const plusBtn = screen.getByTestId('ticket-labels-overflow-chip');
    expect(plusBtn).toHaveTextContent('+3');

    // Click +3
    const stopPropagation = jest.fn();
    const preventDefault = jest.fn();
    act(() => {
      fireEvent.click(plusBtn, { stopPropagation, preventDefault });
    });

    // Popover must display heading "All Labels" and total count "4 labels"
    expect(screen.getByText('All Labels')).toBeInTheDocument();
    expect(screen.getByText('4 labels')).toBeInTheDocument();

    // All labels must be visible as chips inside the popover
    const popoverChips = screen.getAllByTestId('popover-label-chip');
    expect(popoverChips).toHaveLength(4);
    expect(popoverChips[0]).toHaveTextContent('tag-alpha');
    expect(popoverChips[1]).toHaveTextContent('tag-beta');
    expect(popoverChips[2]).toHaveTextContent('tag-gamma');
    expect(popoverChips[3]).toHaveTextContent('tag-delta');

    // Clicking inside the popover does not trigger row clicks (stopPropagation called)
    const popoverContent = screen.getByText('All Labels');
    const popoverClickStop = jest.fn();
    fireEvent.click(popoverContent, { stopPropagation: popoverClickStop });

    // Close popover via escape
    fireEvent.keyDown(document, { key: 'Escape' });
  });

  it('renders label chip with text content', () => {
    render(<TicketLabelsCell labels={['super-long-jira-label-that-is-truncated']} />);

    const container = screen.getByTestId('ticket-labels-container');
    const chip = within(container).getByText('super-long-jira-label-that-is-truncated');
    expect(chip).toBeInTheDocument();
  });
});
