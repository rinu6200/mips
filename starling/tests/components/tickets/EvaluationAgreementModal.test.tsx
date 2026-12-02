import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EvaluationAgreementModal } from '@/components/tickets/EvaluationAgreementModal';
import { http } from '@/lib/http';

jest.mock('@/lib/http', () => ({
  http: {
    get: jest.fn(),
  },
}));

describe('EvaluationAgreementModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('fetches agreement with version, handles scroll, and accepts', async () => {
    const onAccept = jest.fn();
    const onClose = jest.fn();
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: '<p>Terms of agreement</p>', version: '2026-V2' }),
    });

    render(
      <EvaluationAgreementModal
        isOpen={true}
        onClose={onClose}
        onAccept={onAccept}
        version="2026-V2"
      />
    );

    await waitFor(() => {
      expect(http.get).toHaveBeenCalledWith('/api/jira/evaluation-agreement?version=2026-V2');
      expect(screen.getByText('Terms of agreement')).toBeInTheDocument();
    });

    const scrollBox = screen.getByText('Terms of agreement').closest('.overflow-y-auto')!;
    fireEvent.scroll(scrollBox);

    const acceptBtn = await screen.findByRole('button', { name: 'Accept' });
    fireEvent.click(acceptBtn);
    expect(onAccept).toHaveBeenCalled();
  });

  it('triggers checkScroll timer when content fits in container (lines 60-64)', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ content: '<p>Short agreement</p>', version: '2026-V1' }),
    });

    // Mock clientHeight and scrollHeight so scrollHeight <= clientHeight + 10
    const originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
    const originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');

    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 500 });
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, value: 500 });

    render(
      <EvaluationAgreementModal
        isOpen={true}
        onClose={jest.fn()}
        onAccept={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Short agreement')).toBeInTheDocument();
    });

    // Wait for 100ms timer to fire
    await new Promise((r) => setTimeout(r, 150));

    if (originalClientHeight) Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight);
    if (originalScrollHeight) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', originalScrollHeight);
  });

  it('handles non-ok fetch error and Close-only mode', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const onClose = jest.fn();
    (http.get as jest.Mock).mockResolvedValueOnce({ ok: false });

    render(<EvaluationAgreementModal isOpen={true} onClose={onClose} />);

    await waitFor(() => {
      expect(errSpy).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
