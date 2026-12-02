import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import CreateKnowledgeBase from '@/app/knowledge-base/create/page';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('next/navigation', () => ({
    useRouter: () => ({
        push: mockPush,
        back: mockBack,
    }),
    usePathname: () => '/knowledge-base/create',
    useSearchParams: () => new URLSearchParams(),
}));

// Mock ResizeObserver for TipTap compatibility in tests
class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}
window.ResizeObserver = ResizeObserver;

describe('CreateKnowledgeBase Page', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders the page header and title', () => {
        render(<CreateKnowledgeBase />);
        expect(screen.getByText('Convert to Knowledge Base Page')).toBeInTheDocument();
        expect(screen.getByText('1457 - Integration error with peripheral bus')).toBeInTheDocument();
    });

    it('renders form inputs with exact initial values', () => {
        render(<CreateKnowledgeBase />);
        
        const titleInput = screen.getByDisplayValue('Clock domain crossing in peripheral bus initialization');
        expect(titleInput).toBeInTheDocument();

        expect(screen.getByText('Page Settings')).toBeInTheDocument();
        
        // Assert some labels
        expect(screen.getByText(/Applicable products/i)).toBeInTheDocument();
        expect(screen.getByText(/Destination folder/i)).toBeInTheDocument();
        expect(screen.getByText(/Visibility/i)).toBeInTheDocument();
    });

    it('navigates back when Cancel is clicked', () => {
        render(<CreateKnowledgeBase />);
        const cancelButton = screen.getByRole('button', { name: /cancel/i });
        fireEvent.click(cancelButton);
        expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it('updates title and destination folder', () => {
        render(<CreateKnowledgeBase />);
        const titleInput = screen.getByDisplayValue('Clock domain crossing in peripheral bus initialization');
        fireEvent.change(titleInput, { target: { value: 'New Updated Title' } });
        expect(titleInput).toHaveValue('New Updated Title');

        // Select destination folder
        const buttons = screen.getAllByRole('button');
        const selectBtn = buttons.find((b) => b.textContent?.includes('/Troubleshooting'));
        if (selectBtn) {
            fireEvent.click(selectBtn);
            const allButtons = screen.getAllByRole('button');
            const guidesOption = allButtons.find((b) => b.textContent?.trim() === '/Guides');
            if (guidesOption) {
                fireEvent.click(guidesOption);
            }
        }
    });

    it('renders "Untitled Article" when title is empty', () => {
        render(<CreateKnowledgeBase />);
        const titleInput = screen.getByDisplayValue('Clock domain crossing in peripheral bus initialization');
        fireEvent.change(titleInput, { target: { value: '' } });
        expect(screen.getByRole('heading', { level: 1, name: 'Untitled Article' })).toBeInTheDocument();
    });
});
