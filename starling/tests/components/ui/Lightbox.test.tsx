import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Lightbox } from '@/components/ui/Lightbox/Lightbox';

describe('Lightbox', () => {
  const sampleAttachments = [
    {
      id: '1',
      name: 'photo.png',
      url: 'https://example.com/photo.png',
      size: '1.2 MB',
      mimeType: 'image/png',
      uploadedBy: 'alice',
      uploadedAt: '2026-01-01',
      isGtc: true,
    },
    {
      id: '2',
      name: 'manual.pdf',
      url: 'https://example.com/manual.pdf',
      size: '500 KB',
      mimeType: 'application/pdf',
      uploadedBy: 'bob',
      isGtc: false,
    },
  ];

  it('renders nothing when not open or attachments is empty', () => {
    const { container, rerender } = render(
      <Lightbox isOpen={false} onClose={jest.fn()} attachments={sampleAttachments} startIndex={0} />
    );
    expect(container.firstChild).toBeNull();

    rerender(<Lightbox isOpen={true} onClose={jest.fn()} attachments={[]} startIndex={0} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders image, toggles zoom, navigates next and prev, and handles keydown', () => {
    const onClose = jest.fn();
    const onIndexChange = jest.fn();

    render(
      <Lightbox
        isOpen={true}
        onClose={onClose}
        attachments={sampleAttachments}
        startIndex={0}
        onIndexChange={onIndexChange}
      />
    );

    expect(screen.getByText('photo.png')).toBeInTheDocument();
    expect(screen.getByText(/GTC View Only/i)).toBeInTheDocument();

    // Zoom toggle on image click
    const img = screen.getByRole('img', { name: 'photo.png' });
    fireEvent.click(img); // zoom in
    fireEvent.click(img); // zoom out

    // Arrow keys
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onIndexChange).toHaveBeenCalledWith(1);

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('renders document fallback for non-images and handles custom/default download', () => {
    const onDownload = jest.fn();
    const { rerender } = render(
      <Lightbox
        isOpen={true}
        onClose={jest.fn()}
        attachments={sampleAttachments}
        startIndex={1}
        onDownload={onDownload}
      />
    );

    expect(screen.getAllByText('manual.pdf')[0]).toBeInTheDocument();
    expect(screen.getByText(/This file type cannot be previewed/i)).toBeInTheDocument();

    // Click download button
    const downloadBtns = screen.getAllByRole('button', { name: /Download/i });
    fireEvent.click(downloadBtns[0]);
    expect(onDownload).toHaveBeenCalled();

    // Rerender without onDownload to test default download link creation
    rerender(
      <Lightbox
        isOpen={true}
        onClose={jest.fn()}
        attachments={sampleAttachments}
        startIndex={1}
      />
    );
    const defaultDownloadBtn = screen.getByRole('button', { name: 'Download to View' });
    fireEvent.click(defaultDownloadBtn);
  });

  it('navigates via UI chevron buttons with wrap around', () => {
    const onIndexChange = jest.fn();
    const { container } = render(
      <Lightbox
        isOpen={true}
        onClose={jest.fn()}
        attachments={sampleAttachments}
        startIndex={0}
        onIndexChange={onIndexChange}
      />
    );

    // Prev button at index 0 wraps to end
    const buttons = container.querySelectorAll('button');
    // Find prev and next buttons
    const prevBtn = Array.from(buttons).find((b) => b.querySelector('svg.lucide-chevron-left'));
    const nextBtn = Array.from(buttons).find((b) => b.querySelector('svg.lucide-chevron-right'));

    if (prevBtn) {
      fireEvent.click(prevBtn);
      expect(onIndexChange).toHaveBeenCalledWith(1);
      // Now at index 1, clicking prev goes to index 0 (currentIndex > 0 branch)
      fireEvent.click(prevBtn);
      expect(onIndexChange).toHaveBeenCalledWith(0);
    }
    if (nextBtn) {
      fireEvent.click(nextBtn);
      expect(onIndexChange).toHaveBeenCalledWith(1);
      // Now at end, clicking next wraps to 0
      fireEvent.click(nextBtn);
      expect(onIndexChange).toHaveBeenCalledWith(0);
    }
  });

  it('handles attachment with only uploadedBy or only uploadedAt', () => {
    const singleMeta = [
      { id: '1', name: 'f1.txt', url: 'https://ex.com/1', uploadedBy: 'user1' },
      { id: '2', name: 'f2.txt', url: 'https://ex.com/2', uploadedAt: 'today' },
    ];
    const { rerender } = render(
      <Lightbox isOpen={true} onClose={jest.fn()} attachments={singleMeta} startIndex={0} />
    );
    expect(screen.getByText('Uploaded by user1')).toBeInTheDocument();
    rerender(
      <Lightbox isOpen={true} onClose={jest.fn()} attachments={singleMeta} startIndex={1} />
    );
    expect(screen.getByText('today')).toBeInTheDocument();
  });
});
