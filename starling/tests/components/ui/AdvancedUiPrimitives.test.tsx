import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Lightbox } from '@/components/ui/Lightbox/Lightbox';
import { DatePicker } from '@/components/ui/DatePicker/DatePicker';
import { Autocomplete } from '@/components/ui/Autocomplete/Autocomplete';
import { AvatarDropdown } from '@/components/ui/AvatarDropdown/AvatarDropdown';

describe('Advanced UI Primitives', () => {
  describe('Lightbox', () => {
    const mockAttachments = [
      { id: '1', name: 'image1.png', url: 'https://example.com/img1.png', size: '2 MB' },
      { id: '2', name: 'doc.pdf', url: 'https://example.com/doc.pdf', size: '5 MB' },
    ];

    it('renders open lightbox, previews item and allows navigation', async () => {
      const mockClose = jest.fn();
      const mockIndexChange = jest.fn();
      const mockDownload = jest.fn();

      const { container } = render(
        <Lightbox
          isOpen={true}
          onClose={mockClose}
          attachments={mockAttachments}
          startIndex={0}
          onIndexChange={mockIndexChange}
          onDownload={mockDownload}
        />
      );

      expect(screen.getByText('image1.png')).toBeInTheDocument();
      expect(screen.getByText(/1\s*\/\s*2/)).toBeInTheDocument();

      // Next button
      const nextBtn = container.querySelector('.lucide-chevron-right')?.closest('button');
      expect(nextBtn).toBeInTheDocument();
      await userEvent.click(nextBtn!);
      expect(mockIndexChange).toHaveBeenCalledWith(1);

      // Close button
      const closeBtn = container.querySelector('.lucide-x')?.closest('button');
      expect(closeBtn).toBeInTheDocument();
      await userEvent.click(closeBtn!);
      expect(mockClose).toHaveBeenCalled();
    });

    it('returns null when isOpen is false', () => {
      const { container } = render(
        <Lightbox
          isOpen={false}
          onClose={jest.fn()}
          attachments={mockAttachments}
          startIndex={0}
        />
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('DatePicker', () => {
    it('opens calendar popover, selects date, and triggers onChange', async () => {
      const mockOnChange = jest.fn();
      render(
        <DatePicker
          label="Target Date"
          value={new Date(2026, 5, 15)}
          onChange={mockOnChange}
        />
      );

      expect(screen.getByText('Target Date')).toBeInTheDocument();
      const input = screen.getByRole('textbox');
      expect(input).toBeInTheDocument();

      // Open popover
      await userEvent.click(input);
      expect(screen.getByText(/June 2026/i)).toBeInTheDocument();

      // Select day 20
      const day20 = screen.getByRole('button', { name: '20' });
      await userEvent.click(day20);
      expect(mockOnChange).toHaveBeenCalled();
    });
  });

  describe('Autocomplete', () => {
    const mockOptions = [
      { label: 'Apple', value: 'apple' },
      { label: 'Banana', value: 'banana' },
      { label: 'Cherry', value: 'cherry' },
    ];

    it('filters options on input and selects an option', async () => {
      const mockSelect = jest.fn();
      render(
        <Autocomplete
          label="Fruit"
          options={mockOptions}
          onSelect={mockSelect}
          placeholder="Pick fruit"
        />
      );

      const input = screen.getByPlaceholderText('Pick fruit');
      await userEvent.type(input, 'Ban');

      // Click Banana
      const bananaOpt = screen.getByText('Banana');
      await userEvent.click(bananaOpt);

      expect(mockSelect).toHaveBeenCalledWith('banana');
      expect(input).toHaveValue('Banana');
    });
  });

  describe('AvatarDropdown', () => {
    const mockOptions = [
      { name: 'Alice Smith', value: 'alice', email: 'alice@example.com' },
      { name: 'Bob Jones', value: 'bob', email: 'bob@example.com' },
    ];

    it('opens dropdown, displays options, and selects a user', async () => {
      const mockChange = jest.fn();
      render(
        <AvatarDropdown
          value=""
          onChange={mockChange}
          options={mockOptions}
          placeholder="Assignee..."
        />
      );

      const input = screen.getByPlaceholderText('Assignee...');
      await userEvent.click(input);

      expect(screen.getByText('Alice Smith')).toBeInTheDocument();
      expect(screen.getByText('Bob Jones')).toBeInTheDocument();

      await userEvent.click(screen.getByText('Alice Smith'));
      expect(mockChange).toHaveBeenCalledWith('alice');
    });
  });
});
