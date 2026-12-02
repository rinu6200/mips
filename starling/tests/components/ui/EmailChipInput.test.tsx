import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { EmailChipInput } from '@/components/ui/EmailChipInput/EmailChipInput';

describe('EmailChipInput', () => {
  it('renders existing emails and allows typing new email', () => {
    const onChange = jest.fn();
    render(<EmailChipInput value={['first@mips.com']} onChange={onChange} />);

    expect(screen.getByText('first@mips.com')).toBeInTheDocument();
    expect(screen.getByText('1/10 email added')).toBeInTheDocument();
  });

  it('adds email via Enter key, comma, and space', () => {
    const onChange = jest.fn();
    render(<EmailChipInput value={[]} onChange={onChange} />);

    const input = screen.getByRole('textbox');

    // Enter key
    fireEvent.change(input, { target: { value: 'user1@mips.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['user1@mips.com']);

    // Comma key
    fireEvent.change(input, { target: { value: 'user2@mips.com,' } });
    fireEvent.keyDown(input, { key: ',' });
    expect(onChange).toHaveBeenCalledWith(['user2@mips.com']);

    // Space key
    fireEvent.change(input, { target: { value: 'user3@mips.com ' } });
    fireEvent.keyDown(input, { key: ' ' });
    expect(onChange).toHaveBeenCalledWith(['user3@mips.com']);
  });

  it('handles add and clear action buttons with onMouseDown', () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    render(<EmailChipInput value={[]} onChange={onChange} onError={onError} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'btn@mips.com' } });

    // Check button
    const checkBtn = screen.getByRole('button', { name: 'Add email' });
    fireEvent.mouseDown(checkBtn);
    fireEvent.click(checkBtn);
    expect(onChange).toHaveBeenCalledWith(['btn@mips.com']);

    // Clear button
    fireEvent.change(input, { target: { value: 'will-clear@mips.com' } });
    const clearBtn = screen.getByRole('button', { name: 'Clear input' });
    fireEvent.mouseDown(clearBtn);
    fireEvent.click(clearBtn);
    expect(input).toHaveValue('');
  });

  it('handles blur to add email and empty input on blur', () => {
    const onChange = jest.fn();
    render(<EmailChipInput value={[]} onChange={onChange} />);

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'blur@mips.com' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(['blur@mips.com']);

    // Empty blur does nothing
    fireEvent.blur(input);
  });

  it('removes email when chip remove icon is clicked', () => {
    const onChange = jest.fn();
    const { container } = render(
      <EmailChipInput value={['a@mips.com', 'b@mips.com']} onChange={onChange} />
    );

    const removeIcons = container.querySelectorAll('.cursor-pointer');
    fireEvent.click(removeIcons[0]);
    expect(onChange).toHaveBeenCalledWith(['b@mips.com']);
  });

  it('validates invalid, duplicate, and max email limits', () => {
    const onError = jest.fn();
    const { rerender } = render(
      <EmailChipInput value={['existing@mips.com']} onError={onError} />
    );

    const input = screen.getByRole('textbox');

    // Invalid email
    fireEvent.change(input, { target: { value: 'invalid-email' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText(/invalid/i)).toBeInTheDocument();

    // Clear error on input change
    fireEvent.change(input, { target: { value: 'something-else' } });

    // Duplicate email
    fireEvent.change(input, { target: { value: 'existing@mips.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('This email is already added')).toBeInTheDocument();

    // Max emails reached
    rerender(
      <EmailChipInput
        value={['u1@mips.com', 'u2@mips.com']}
        maxEmails={2}
        onError={onError}
      />
    );
    fireEvent.change(input, { target: { value: 'u3@mips.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Maximum 2 emails allowed')).toBeInTheDocument();
  });
});
