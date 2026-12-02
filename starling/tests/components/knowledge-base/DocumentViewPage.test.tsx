import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import DocumentViewPage from '@/components/knowledge-base/DocumentViewPage';
import { useParams } from 'next/navigation';
import type { ArticleLink } from '@/types/articles';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: jest.fn(),
  useRouter: () => ({ push: mockPush }),
}));

// Mock Next.js Link to behave like a normal anchor tag for testing
jest.mock('next/link', () => {
  return ({ children, href, className }: any) => (
    <a href={href} className={className}>{children}</a>
  );
});

const DOCUMENT_HTML =
  '<html><head></head><body><noscript>This site works best with JavaScript enabled</noscript><p>Document body</p></body></html>';

const DOCUMENT_LINKS: { title: string; links: ArticleLink[] } = {
  title: 'Title From Links Endpoint',
  links: [],
};

const HTML_HEADERS = new Headers({ 'content-type': 'text/html; charset=utf-8' });

const DOCUMENT_DETAILS = {
  view_id: 'abc123',
  path: 'Knowledgebase/Documents/ASIP DESIGNER/U-2023.06/chkrs_cpp_api/index.html',
  title: 'Checkers C++ API reference documentation',
  product: 'ASIP DESIGNER',
  release: 'U-2023.06',
  document_type: 'HTML',
};

// Sets up a fetch mock that routes based on the endpoint the component hits:
// the document's details, its own HTML, or its /links metadata.
function mockFetchSequence({
  contentOk = true,
  linksOk = true,
  content = DOCUMENT_HTML,
  links = DOCUMENT_LINKS,
  detailsStatus = 200,
  details = DOCUMENT_DETAILS,
}: {
  contentOk?: boolean;
  linksOk?: boolean;
  content?: string;
  links?: typeof DOCUMENT_LINKS;
  detailsStatus?: number;
  details?: typeof DOCUMENT_DETAILS;
} = {}) {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    if (url.includes('/api/documents/')) {
      return Promise.resolve({
        ok: detailsStatus === 200,
        status: detailsStatus,
        json: () => Promise.resolve(details),
      });
    }
    if (url.includes('/links')) {
      return linksOk
        ? Promise.resolve({ ok: true, json: () => Promise.resolve(links) })
        : Promise.resolve({ ok: false });
    }
    return contentOk
      ? Promise.resolve({ ok: true, headers: HTML_HEADERS, text: () => Promise.resolve(content) })
      : Promise.resolve({ ok: false });
  });
}

describe('DocumentViewPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('shows a loading spinner while the document content is being fetched', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    let resolveContent: (value: any) => void = () => {};
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/links')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(DOCUMENT_LINKS) });
      }
      return new Promise((resolve) => { resolveContent = resolve; });
    });

    const { container } = render(<DocumentViewPage />);

    expect(container.querySelector('.animate-spin')).toBeInTheDocument();

    await act(async () => {
      resolveContent({ ok: true, headers: HTML_HEADERS, text: () => Promise.resolve(DOCUMENT_HTML) });
    });
  });

  it('shows an error message when the document fails to load', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({ contentOk: false });

    render(<DocumentViewPage />);

    expect(await screen.findByText("Couldn't Load Document")).toBeInTheDocument();
  });

  it('shows a "no document id" error when the route has no view id', async () => {
    (useParams as jest.Mock).mockReturnValue({});

    render(<DocumentViewPage />);

    expect(await screen.findByText('No document id was provided in the link.')).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('never renders a Download button (unlike the article view)', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    render(<DocumentViewPage />);

    await screen.findByText('Checkers C++ API reference documentation');
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();
  });

  it('shows the title, product, release and type from the document details', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    render(<DocumentViewPage />);

    expect(await screen.findByText('Checkers C++ API reference documentation')).toBeInTheDocument();
    expect(screen.getByText('ASIP DESIGNER')).toBeInTheDocument();
    expect(screen.getByText('U-2023.06')).toBeInTheDocument();
    expect(screen.getByText('HTML')).toBeInTheDocument();
  });

  it('shows Not Found for an unknown document id without requesting the content', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({ detailsStatus: 404 });

    render(<DocumentViewPage />);

    expect(await screen.findByText('Document Not Found')).toBeInTheDocument();
    const urls = (global.fetch as jest.Mock).mock.calls.map(([url]) => String(url));
    expect(urls.some((url) => url.includes('/api/view-id/'))).toBe(false);
  });

  it("falls back to the document HTML's <title> when the details request fails", async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchSequence({
      detailsStatus: 500,
      content:
        '<html><head><title>Checkers C++ API reference documentation</title></head><body>x</body></html>',
    });

    const { container } = render(<DocumentViewPage />);

    expect(await screen.findByText('Checkers C++ API reference documentation')).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    expect(screen.queryByText('ASIP DESIGNER')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('ignores a placeholder <title> that is just a file name, using the /links title instead', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchSequence({
      detailsStatus: 500,
      content: '<html><head><title>wwparcel.htm</title></head><body>x</body></html>',
    });

    render(<DocumentViewPage />);

    expect(await screen.findByText('Title From Links Endpoint')).toBeInTheDocument();
    expect(screen.queryByText('wwparcel.htm')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('falls back to the "Document View" heading when no title is available anywhere', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchSequence({ detailsStatus: 500, links: {} as any });

    render(<DocumentViewPage />);

    expect(await screen.findByText('Document View')).toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('renders the document content in a sandboxed iframe that allows scripts and popups', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<DocumentViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());

    const iframe = container.querySelector('iframe')!;
    expect(iframe).toHaveAttribute(
      'sandbox',
      'allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox'
    );
  });

  it('strips the <noscript> fallback and forces a light background before rendering the document', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<DocumentViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).not.toContain('<noscript>');
    expect(srcDoc).not.toContain('This site works best with JavaScript enabled');
    expect(srcDoc).toContain('color-scheme: light');
  });

  const crossReferenceLinks = (target = '') => ({
    content: `<html><head></head><body><a href="OtherDoc.html"${target}>See also</a></body></html>`,
    links: {
      ...DOCUMENT_LINKS,
      links: [
        {
          text: 'See also',
          href: 'OtherDoc.html',
          source_anchor: null,
          target_view_id: 'other-view-id',
          target_path: null,
          target_article_number: null,
          target_article_type: null,
          target_title: 'Other Document',
        },
      ],
    },
  });

  it('rewrites internal cross-reference links to the app route, opening them in the same tab', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence(crossReferenceLinks());

    const { container } = render(<DocumentViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain(
      'href="/knowledge-base/documents/other-view-id"'
    );
    expect(srcDoc).not.toContain('target="_blank"');
  });

  it('keeps a new tab for cross-reference links the document marks target="_blank"', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence(crossReferenceLinks(' target="_blank"'));

    const { container } = render(<DocumentViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain('target="_blank"');
    expect(srcDoc).toContain('rel="noopener noreferrer"');
  });

  it('navigates in place through the app router when a same-tab internal link is clicked', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<DocumentViewPage />);
    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());

    // jsdom doesn't render srcDoc, so populate the iframe document and fire load ourselves.
    const iframe = container.querySelector('iframe')!;
    const doc = iframe.contentDocument!;
    doc.body.innerHTML =
      '<a id="internal" data-kb-internal="true" href="/knowledge-base/documents/other-view-id">Same tab</a>' +
      '<a id="new-tab" href="/knowledge-base/documents/other-view-id" target="_blank">New tab</a>';
    fireEvent.load(iframe);

    expect(fireEvent.click(doc.getElementById('internal')!)).toBe(false);
    expect(mockPush).toHaveBeenCalledWith('/knowledge-base/documents/other-view-id');

    mockPush.mockClear();
    fireEvent.click(doc.getElementById('internal')!, { ctrlKey: true });
    fireEvent.click(doc.getElementById('new-tab')!);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('leaves links with no matching internal reference untouched', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({
      content:
        '<html><head></head><body><a href="https://example.com/external">External</a></body></html>',
      links: { ...DOCUMENT_LINKS, links: [] },
    });

    const { container } = render(<DocumentViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain('href="https://example.com/external"');
  });

  it('handles HTML without <head> and handles /links fetch error', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/api/documents/')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(DOCUMENT_DETAILS) });
      }
      if (url.includes('/links')) {
        return Promise.reject(new Error('Document links error'));
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: HTML_HEADERS,
        text: () => Promise.resolve('<p>No head in this doc</p>'),
      });
    });

    render(<DocumentViewPage />);

    await waitFor(() => {
      const iframe = document.querySelector('iframe');
      expect(iframe).toBeInTheDocument();
      expect(iframe?.srcdoc).toContain('<style>html, body { background: #ffffff !important;');
    });
  });
});
