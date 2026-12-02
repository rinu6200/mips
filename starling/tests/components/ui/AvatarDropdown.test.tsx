import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { AvatarDropdown } from '@/components/ui/AvatarDropdown/AvatarDropdown';

describe('AvatarDropdown Component', () => {
  const options = [
    { name: 'Alice Smith', value: 'alice', email: 'alice@example.com', initials: 'AS' },
    { name: 'Bob Jones', value: 'bob', emailAddress: 'bob@example.com', label: 'Bob J' },
    { name: 'Charlie Brown', value: 'charlie', assignToMe: true },
    { name: 'Dave Miller', value: 'dave' },
    { name: 'Eve Adams', value: 'eve' },
  ];

  it('renders single-selection mode, displays avatar, and selects an option', () => {
    const handleChange = jest.fn();
    render(
      <AvatarDropdown
        value="alice"
        onChange={handleChange}
        options={options}
        placeholder="Assign user"
      />
    );

    const input = screen.getByDisplayValue('Alice Smith');
    expect(input).toBeInTheDocument();

    // Focus input to open menu
    fireEvent.focus(input);
    expect(screen.getByText('Bob Jones')).toBeInTheDocument();
    expect(screen.getByText('(Assign to me)')).toBeInTheDocument();

    // Click container wrapper (line 110)
    const wrapper = input.parentElement!;
    fireEvent.click(wrapper);

    // Select Charlie
    fireEvent.click(screen.getByText('Charlie Brown'));
    expect(handleChange).toHaveBeenCalledWith('charlie');
  });

  it('renders multi-selection mode with avatar group and overflow count', () => {
    const handleChange = jest.fn();
    const { rerender } = render(
      <AvatarDropdown
        multiple
        value={['alice', 'bob', 'charlie', 'dave']}
        onChange={handleChange}
        options={options}
      />
    );

    // Overflow avatar (+1)
    expect(screen.getByText('+1')).toBeInTheDocument();

    // Open dropdown
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    // Deselect Alice
    fireEvent.click(screen.getByText('Alice Smith'));
    expect(handleChange).toHaveBeenCalledWith(['bob', 'charlie', 'dave']);

    // Rerender with 2 items and add Eve
    rerender(
      <AvatarDropdown
        multiple
        value={['bob', 'charlie']}
        onChange={handleChange}
        options={options}
      />
    );
    fireEvent.click(screen.getByText('Eve Adams'));
    expect(handleChange).toHaveBeenCalledWith(['bob', 'charlie', 'eve']);
  });

  it('filters options by name, email, emailAddress, label, and handles no matches', () => {
    render(
      <AvatarDropdown
        value=""
        onChange={jest.fn()}
        options={options}
      />
    );

    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    // Search by email
    fireEvent.change(input, { target: { value: 'alice@example' } });
    expect(screen.getByText('Alice Smith')).toBeInTheDocument();
    expect(screen.queryByText('Bob Jones')).not.toBeInTheDocument();

    // Search by emailAddress
    fireEvent.change(input, { target: { value: 'bob@example' } });
    expect(screen.getByText('Bob Jones')).toBeInTheDocument();

    // Search by label
    fireEvent.change(input, { target: { value: 'Bob J' } });
    expect(screen.getByText('Bob Jones')).toBeInTheDocument();

    // Search non-existent
    fireEvent.change(input, { target: { value: 'NonExistent' } });
    expect(screen.getByText('No options found')).toBeInTheDocument();
  });

  it('renders loading state', () => {
    render(
      <AvatarDropdown
        loading
        value=""
        onChange={jest.fn()}
        options={options}
      />
    );

    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    expect(screen.getByText('Loading users...')).toBeInTheDocument();
  });

  it('handles click outside and computes dropUp when space below is limited', () => {
    const { container } = render(
      <AvatarDropdown
        value=""
        onChange={jest.fn()}
        options={options}
      />
    );

    const dropdownRoot = container.firstChild as HTMLElement;
    jest.spyOn(dropdownRoot, 'getBoundingClientRect').mockReturnValue({
      top: 500,
      bottom: 750,
      left: 100,
      right: 300,
      width: 200,
      height: 40,
    } as any);

    window.innerHeight = 800; // spaceBelow = 800 - 750 = 50 < 300, rect.top = 500 > 300 -> dropUp = true

    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    expect(screen.getByText('Alice Smith')).toBeInTheDocument();
    const menu = container.querySelector('.bottom-full');
    expect(menu).toBeInTheDocument();

    // Click outside closes
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Alice Smith')).not.toBeInTheDocument();
  });
});
