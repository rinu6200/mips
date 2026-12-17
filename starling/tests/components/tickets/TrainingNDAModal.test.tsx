import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TrainingNDAModal } from '@/components/tickets/TrainingNDAModal';
import { http } from '@/lib/http';

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
  },
}));

describe('TrainingNDAModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('fetches latest NDA content and displays agreement text and version', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        version: 'Dec 7, 2026',
        content: '<p><strong>1. PURPOSE.</strong> Confidential information terms.</p>',
      }),
    });

    const onClose = jest.fn();
    render(<TrainingNDAModal isOpen={true} onClose={onClose} />);

    expect(http.get).toHaveBeenCalledWith('/api/jira/training-nda-agreement');

    await waitFor(() => {
      expect(screen.getByText(/1\. PURPOSE\./i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Agreement Version:\s*Dec 7, 2026/i)).toBeInTheDocument();

    // View-only mode shows Close button
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('fetches specific version when version prop is provided', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        version: 'November 3, 2026',
        content: '<p><strong>1. PURPOSE.</strong> Historical NDA.</p>',
      }),
    });

    render(
      <TrainingNDAModal
        isOpen={true}
        onClose={jest.fn()}
        version="November 3, 2026"
      />
    );

    expect(http.get).toHaveBeenCalledWith(
      '/api/jira/training-nda-agreement?version=November%203%2C%202026'
    );

    await waitFor(() => {
      expect(screen.getByText(/Historical NDA/i)).toBeInTheDocument();
    });
  });

  it('enables Accept button after scrolling to bottom and invokes onAccept', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        version: 'Dec 7, 2026',
        content: '<p><strong>1. PURPOSE.</strong> Full NDA text.</p>',
      }),
    });

    const onAccept = jest.fn();
    render(
      <TrainingNDAModal
        isOpen={true}
        onClose={jest.fn()}
        onAccept={onAccept}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/Full NDA text/i)).toBeInTheDocument();
    });

    // JSDOM scrollHeight === clientHeight (0 <= 25), so after the 100ms scroll check Accept becomes enabled
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Accept' })).not.toBeDisabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledWith('Dec 7, 2026');
  });

  it('shows an error message with Retry when NDA fetch fails and recovers on retry', async () => {
    (http.get as jest.Mock)
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ detail: 'NDA service unavailable' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          version: 'Dec 15, 2026',
          content: '<p>Recovered NDA content.</p>',
        }),
      });

    const onAccept = jest.fn();
    render(
      <TrainingNDAModal
        isOpen={true}
        onClose={jest.fn()}
        onAccept={onAccept}
      />
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/NDA service unavailable/i);
    expect(screen.getByRole('button', { name: 'Accept' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Recovered NDA content\./i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Accept' })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(onAccept).toHaveBeenCalledWith('Dec 15, 2026');
  });
});
