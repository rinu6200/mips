import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MipsHomepage from '@/components/MipsHomepage';

jest.mock('@/components/ThemeToggle', () => ({
  ThemeToggle: () => <button data-testid="theme-toggle">Theme</button>,
}));

describe('MipsHomepage Component', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders brand header, navigation links, and theme toggle', () => {
    render(<MipsHomepage />);

    expect(screen.getByText('MIPS (Staging)')).toBeInTheDocument();
    expect(screen.getAllByText('Customer Portal').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('theme-toggle').length).toBeGreaterThan(0);
    expect(screen.getByText(/Powering the/i)).toBeInTheDocument();
  });

  it('toggles mobile navigation menu', async () => {
    render(<MipsHomepage />);

    const menuButton = screen.getByRole('button', { name: /Toggle menu/i });
    act(() => {
      menuButton.click();
    });

    // Should now show mobile dropdown links
    const mobileProducts = screen.getAllByRole('button', { name: 'Products' });
    expect(mobileProducts.length).toBeGreaterThan(1);

    // Clicking mobile links while menu is open
    const prodBtns = screen.getAllByRole('button', { name: 'Products' });
    fireEvent.click(prodBtns[prodBtns.length - 1]);

    fireEvent.click(menuButton);
    const solBtns = screen.getAllByRole('button', { name: 'Solutions' });
    fireEvent.click(solBtns[solBtns.length - 1]);

    fireEvent.click(menuButton);
    const resBtns = screen.getAllByRole('button', { name: 'Resources' });
    fireEvent.click(resBtns[resBtns.length - 1]);

    fireEvent.click(menuButton);
    const companyBtns = screen.getAllByRole('button', { name: 'Company' });
    fireEvent.click(companyBtns[companyBtns.length - 1]);

    fireEvent.click(menuButton);
    const allNews = screen.getAllByRole('button', { name: 'News' });
    // Desktop is index 0, mobile is index 1
    fireEvent.click(allNews[1]);
  });

  it('switches market tabs (Automotive, Industrial, Edge AI)', () => {
    render(<MipsHomepage />);

    const industrialBtn = screen.getAllByRole('button', { name: /Industrial/i })[0];
    act(() => {
      industrialBtn.click();
    });
    expect(screen.getByText('Industrial Solutions')).toBeInTheDocument();

    const edgeBtn = screen.getAllByRole('button', { name: /Edge AI/i })[0];
    act(() => {
      edgeBtn.click();
    });
    expect(screen.getByText('Edge AI Solutions')).toBeInTheDocument();

    const autoBtn = screen.getAllByRole('button', { name: /Automotive/i })[0];
    act(() => {
      autoBtn.click();
    });
    expect(screen.getByText('Automotive Solutions')).toBeInTheDocument();
  });

  it('advances testimonials via dots and timer', () => {
    render(<MipsHomepage />);

    expect(screen.getByText(/Jim McGregor/i)).toBeInTheDocument();

    // Click dot 2
    const dot2 = screen.getByRole('button', { name: /Go to testimonial 2/i });
    act(() => {
      dot2.click();
    });
    expect(screen.getByText(/Steven Dickens/i)).toBeInTheDocument();

    // Advance 6000ms timer
    act(() => {
      jest.advanceTimersByTime(6500);
    });
    expect(screen.getByText(/Nitin Dahad/i)).toBeInTheDocument();
  });

  it('advances live performance metrics timer', () => {
    render(<MipsHomepage />);

    act(() => {
      jest.advanceTimersByTime(11000);
    });

    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('System Performance')).toBeInTheDocument();
  });

  it('renders footer with copyright and social links', () => {
    render(<MipsHomepage />);

    expect(screen.getByText(/© 2025 MIPS Technologies/i)).toBeInTheDocument();
    expect(screen.getByTitle('LinkedIn')).toBeInTheDocument();
    expect(screen.getByTitle('Twitter')).toBeInTheDocument();
    expect(screen.getByTitle('YouTube')).toBeInTheDocument();
  });
});
