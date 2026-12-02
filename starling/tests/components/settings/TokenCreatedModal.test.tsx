import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import TokenCreatedModal from '../../../src/components/settings/TokenCreatedModal';
import { TokenDetails } from '@/types/artifactoryTokenTypes';

describe('TokenCreatedModal', () => {
    const onCreateToken = jest.fn();
    const onClose = jest.fn();

    beforeEach(() => {
        jest.clearAllMocks();
        jest.useRealTimers();
    });

    it('returns null when isOpen is false', () => {
        const { container } = render(
            <TokenCreatedModal
                isOpen={false}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );
        expect(container.firstChild).toBeNull();
    });

    it('validates token name on submit and re-validates on change when error exists', () => {
        render(
            <TokenCreatedModal
                isOpen={true}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        const input = screen.getByLabelText(/Token Name/i);
        const createBtn = screen.getByRole('button', { name: 'Create Token' });

        // Empty
        fireEvent.click(createBtn);
        expect(screen.getByText('Token name is required.')).toBeInTheDocument();

        // Too short (< 3) while error is active
        fireEvent.change(input, { target: { value: 'ab' } });
        expect(screen.getByText('Token name must be at least 3 characters.')).toBeInTheDocument();

        // Too long (> 50)
        fireEvent.change(input, { target: { value: 'a'.repeat(51) } });
        expect(screen.getByText('Token name must not exceed 50 characters.')).toBeInTheDocument();

        // Invalid characters
        fireEvent.change(input, { target: { value: 'bad@token!' } });
        expect(
            screen.getByText('Token name can only contain letters, numbers, spaces, hyphens, and underscores.')
        ).toBeInTheDocument();

        // Valid name clears error and submits trimmed value
        fireEvent.change(input, { target: { value: '  Valid_Token-1/a  ' } });
        expect(screen.queryByText(/Token name/i, { selector: 'p.text-red-600' })).not.toBeInTheDocument();

        fireEvent.click(createBtn);
        expect(onCreateToken).toHaveBeenCalledWith('Valid_Token-1/a');
    });

    it('submits on Enter key and ignores other keys', () => {
        render(
            <TokenCreatedModal
                isOpen={true}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        const input = screen.getByLabelText(/Token Name/i);
        fireEvent.change(input, { target: { value: 'CI Token' } });

        fireEvent.keyDown(input, { key: 'Escape' });
        expect(onCreateToken).not.toHaveBeenCalled();

        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onCreateToken).toHaveBeenCalledWith('CI Token');
    });

    it('shows creating state and prevents closing while isCreating is true', () => {
        render(
            <TokenCreatedModal
                isOpen={true}
                token={null}
                isCreating={true}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        expect(screen.getByText('Creating...')).toBeInTheDocument();
        expect(screen.getByLabelText(/Token Name/i)).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();

        // Calling onClick directly or attempting click does not trigger onClose
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(onClose).not.toHaveBeenCalled();
    });

    it('ignores handleClose when isCreating is true even from Done button', () => {
        render(
            <TokenCreatedModal
                isOpen={true}
                token={{ access_token: 'tok-1' }}
                isCreating={true}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).not.toHaveBeenCalled();
    });

    it('closes and resets state when Cancel or Close is clicked', () => {
        const { rerender } = render(
            <TokenCreatedModal
                isOpen={true}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        fireEvent.change(screen.getByLabelText(/Token Name/i), { target: { value: 'Temp' } });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onClose).toHaveBeenCalledTimes(1);

        // Transition isOpen to false and back to true to exercise useEffect reset
        rerender(
            <TokenCreatedModal
                isOpen={false}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );
        rerender(
            <TokenCreatedModal
                isOpen={true}
                token={null}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );
        expect(screen.getByLabelText(/Token Name/i)).toHaveValue('');
    });

    it('renders token created view with all optional details, show/hide toggle, copy success & timeout, and Done button', async () => {
        jest.useFakeTimers();
        const writeText = jest.fn().mockResolvedValue(undefined);
        Object.assign(navigator, { clipboard: { writeText } });

        const fullToken: TokenDetails = {
            access_token: 'secret-token-value',
            token_id: 'tok-123',
            subject: 'user@example.com',
            description: 'API token',
            scope: 'applied-permissions/user',
            issued_at: '2026-01-01T00:00:00Z',
            expires_at: '2026-12-31T00:00:00Z',
            refreshable: true,
        };

        render(
            <TokenCreatedModal
                isOpen={true}
                token={fullToken}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        expect(screen.getByText('Access Token Created')).toBeInTheDocument();
        expect(screen.getByText('tok-123')).toBeInTheDocument();
        expect(screen.getByText('user@example.com')).toBeInTheDocument();
        expect(screen.getByText('API token')).toBeInTheDocument();
        expect(screen.getByText('applied-permissions/user')).toBeInTheDocument();
        expect(screen.getByText('2026-01-01T00:00:00Z')).toBeInTheDocument();
        expect(screen.getByText('2026-12-31T00:00:00Z')).toBeInTheDocument();
        expect(screen.getByText('Yes')).toBeInTheDocument();

        // Toggle Show / Hide
        expect(screen.queryByText('secret-token-value')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Show' }));
        expect(screen.getByText('secret-token-value')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
        expect(screen.queryByText('secret-token-value')).not.toBeInTheDocument();

        // Copy token
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
        });
        expect(writeText).toHaveBeenCalledWith('secret-token-value');
        expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();

        act(() => {
            jest.advanceTimersByTime(2000);
        });
        expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();

        // Done button closes modal
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('handles refreshable=false, omitted optional fields, empty access_token copy, and clipboard error', async () => {
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const writeText = jest.fn().mockRejectedValue(new Error('Clipboard denied'));
        Object.assign(navigator, { clipboard: { writeText } });

        const { rerender } = render(
            <TokenCreatedModal
                isOpen={true}
                token={{ access_token: '', refreshable: false }}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );

        expect(screen.getByText('No')).toBeInTheDocument();
        expect(screen.queryByText('Token ID')).not.toBeInTheDocument();
        expect(screen.queryByText('Subject')).not.toBeInTheDocument();
        expect(screen.queryByText('Description')).not.toBeInTheDocument();
        expect(screen.queryByText('Scope')).not.toBeInTheDocument();
        expect(screen.queryByText('Issued At')).not.toBeInTheDocument();
        expect(screen.queryByText('Expires At')).not.toBeInTheDocument();

        // Empty access_token returns early without calling clipboard
        fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
        expect(writeText).not.toHaveBeenCalled();

        // Non-empty access_token with clipboard failure logs error
        rerender(
            <TokenCreatedModal
                isOpen={true}
                token={{ access_token: 'abc' }}
                onCreateToken={onCreateToken}
                onClose={onClose}
            />
        );
        expect(screen.queryByText('Refreshable')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
        await waitFor(() => {
            expect(consoleSpy).toHaveBeenCalledWith('Failed to copy token', expect.any(Error));
        });

        consoleSpy.mockRestore();
    });
});
