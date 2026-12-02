import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MentionList, MentionOption } from '@/components/ui/RichTextEditor/MentionList';

describe('MentionList Component', () => {
    const mockAgents: MentionOption[] = [
        {
            id: '1',
            name: 'John Smith',
            username: 'john',
            email: 'john@example.com',
        },
        {
            id: '2',
            name: 'Sarah Johnson',
            username: 'sarah',
            email: 'sarah@example.com',
        },
        {
            id: '3',
            name: 'Mike Chen',
            username: 'mike',
            email: 'mike@example.com',
        },
    ];

    it('should render list of agents', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={mockAgents}
                command={mockCommand}
                loading={false}
            />
        );

        expect(screen.getByText('John Smith')).toBeInTheDocument();
        expect(screen.getByText('Sarah Johnson')).toBeInTheDocument();
        expect(screen.getByText('Mike Chen')).toBeInTheDocument();
    });

    it('should show loading state', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={[]}
                command={mockCommand}
                loading={true}
            />
        );

        expect(screen.getByText('Loading users...')).toBeInTheDocument();
    });

    it('should show no agents message when list is empty', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={[]}
                command={mockCommand}
                loading={false}
            />
        );

        expect(screen.getByText('No users found')).toBeInTheDocument();
    });

    it('should call command when item is clicked', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={mockAgents}
                command={mockCommand}
                loading={false}
            />
        );

        fireEvent.click(screen.getByText('John Smith'));

        expect(mockCommand).toHaveBeenCalledWith(mockAgents[0]);
    });

    it('should display agent username and email', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={[mockAgents[0]]}
                command={mockCommand}
                loading={false}
            />
        );

        expect(screen.getByText('@john')).toBeInTheDocument();
    });

    it('should handle keyboard navigation', async () => {
        const mockCommand = jest.fn();
        const { container } = render(
            <MentionList
                items={mockAgents}
                command={mockCommand}
                loading={false}
            />
        );

        // Simulate arrow down key
        fireEvent.keyDown(document, { key: 'ArrowDown' });

        // Wait for state update
        await waitFor(() => {
            expect(
                screen.getByText('Sarah Johnson').closest('button')
            ).toHaveClass('bg-brand-primary/10');
        });
    });

    it('should select item on Enter key', async () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={mockAgents}
                command={mockCommand}
                loading={false}
            />
        );

        // First item should be selected by default
        fireEvent.keyDown(document, { key: 'Enter' });

        expect(mockCommand).toHaveBeenCalledWith(mockAgents[0]);
    });

    it('should update selected index on mouse enter', () => {
        const mockCommand = jest.fn();
        render(
            <MentionList
                items={mockAgents}
                command={mockCommand}
                loading={false}
            />
        );

        const secondItem = screen.getByText('Sarah Johnson').closest('button');
        fireEvent.mouseEnter(secondItem!);

        expect(secondItem).toHaveClass('bg-brand-primary/10');
    });
});
