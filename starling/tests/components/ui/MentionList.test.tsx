import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MentionList, MentionOption } from '@/components/ui/RichTextEditor/MentionList';

describe('MentionList', () => {
  const mockCommand = jest.fn();
  const mockOnClose = jest.fn();

  const sampleItems: MentionOption[] = [
    { id: '1', name: 'Alice Smith', username: 'alice', email: 'alice@example.com', avatar: 'https://avatar.png' },
    { id: '2', name: 'Bob Jones', username: 'bob', email: '' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders loading state', () => {
    render(<MentionList items={[]} command={mockCommand} loading={true} />);
    expect(screen.getByText('Loading users...')).toBeInTheDocument();
  });

  it('renders empty state when items is empty and not loading', () => {
    render(<MentionList items={[]} command={mockCommand} loading={false} />);
    expect(screen.getByText('No users found')).toBeInTheDocument();
  });

  it('renders items with avatars and without avatars', () => {
    render(<MentionList items={sampleItems} command={mockCommand} />);
    expect(screen.getByText('Alice Smith')).toBeInTheDocument();
    expect(screen.getByText('Bob Jones')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Alice Smith' })).toBeInTheDocument();
    expect(screen.getByText('· alice@example.com')).toBeInTheDocument();
  });

  it('handles mouse click and mouse enter on items', () => {
    render(<MentionList items={sampleItems} command={mockCommand} />);
    const bobBtn = screen.getByText('Bob Jones').closest('button')!;
    fireEvent.mouseEnter(bobBtn);
    fireEvent.click(bobBtn);
    expect(mockCommand).toHaveBeenCalledWith(sampleItems[1]);
  });

  it('handles keyboard navigation and selection', () => {
    const { rerender } = render(<MentionList items={sampleItems} command={mockCommand} onClose={mockOnClose} />);

    // ArrowDown
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    // ArrowDown again wraps around to 0
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    // ArrowUp wraps to end
    fireEvent.keyDown(document, { key: 'ArrowUp' });
    // Enter selects
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(mockCommand).toHaveBeenCalledWith(sampleItems[1]);

    // Tab selects
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(mockCommand).toHaveBeenCalledTimes(2);

    // Escape closes
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalled();

    // Default unhandled key (e.g. 'a') does nothing
    fireEvent.keyDown(document, { key: 'a' });

    // ArrowUp when prev > 0
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    fireEvent.keyDown(document, { key: 'ArrowUp' });

    // Update items to trigger reset
    rerender(<MentionList items={[sampleItems[0]]} command={mockCommand} />);
  });

  it('handles Escape without onClose callback', () => {
    render(<MentionList items={sampleItems} command={mockCommand} />);
    expect(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    }).not.toThrow();
  });
});

