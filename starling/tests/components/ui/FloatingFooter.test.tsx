import React from 'react';
import { render, screen } from '@testing-library/react';
import { FloatingFooter } from '@/components/ui/FloatingFooter/FloatingFooter';

describe('FloatingFooter', () => {
  it('renders children with default classes', () => {
    render(<FloatingFooter><div>Footer Content</div></FloatingFooter>);
    expect(screen.getByText('Footer Content')).toBeInTheDocument();
  });

  it('renders with custom classNames', () => {
    const { container } = render(
      <FloatingFooter className="custom-class" containerClassName="custom-container">
        <span>Test</span>
      </FloatingFooter>
    );
    expect(container.firstChild).toHaveClass('custom-container');
    expect(screen.getByText('Test').parentElement).toHaveClass('custom-class');
  });
});

