import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import ArticleViewPage from '@/components/knowledge-base/ArticleViewPage';
import { useParams } from 'next/navigation';
import type { ArticleData } from '@/types/articles';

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

const ARTICLE_HTML =
  '<html><head></head><body><noscript>This site works best with JavaScript enabled</noscript><p>Article body</p></body></html>';

const ARTICLE_LINKS: ArticleData = {
  view_id: 'abc123',
  path: '/some/path',
  article_number: 'ART-1',
  article_type: 'How To',
  title: 'My Article Title',
  count: 0,
  links: [],
};

const ARTICLE_DETAILS = {
  article_number: '000041248',
  product: 'DesignWare Cores ARC Tools',
  article_type: 'How To',
  path: 'Knowledgebase/Articles/DesignW_ Tools/000041248.html',
  view_id: '000041248',
  title: 'How to Translate RTT Nexus Raw Data into Human Readable Messages',
  published_date: '2025-12-24T01:14:42.000+0000',
  attachments: [],
};

// Sets up a fetch mock that routes based on the endpoint the component hits:
// the article's list metadata, its own HTML, or its /links metadata.
function mockFetchSequence({
  contentOk = true,
  linksOk = true,
  content = ARTICLE_HTML,
  links = ARTICLE_LINKS,
  detailsStatus = 200,
  details = ARTICLE_DETAILS,
}: {
  contentOk?: boolean;
  linksOk?: boolean;
  content?: string;
  links?: typeof ARTICLE_LINKS;
  detailsStatus?: number;
  details?: typeof ARTICLE_DETAILS;
} = {}) {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    if (url.includes('/api/articles/')) {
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
      ? Promise.resolve({ ok: true, text: () => Promise.resolve(content) })
      : Promise.resolve({ ok: false });
  });
}

const fetchedUrls = () => (global.fetch as jest.Mock).mock.calls.map(([url]) => String(url));

describe('ArticleViewPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('shows a loading spinner while the article content is being fetched', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    let resolveContent: (value: any) => void = () => {};
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/links')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(ARTICLE_LINKS) });
      }
      return new Promise((resolve) => { resolveContent = resolve; });
    });

    const { container } = render(<ArticleViewPage />);

    expect(container.querySelector('.animate-spin')).toBeInTheDocument();

    await act(async () => {
      resolveContent({ ok: true, text: () => Promise.resolve(ARTICLE_HTML) });
    });
  });

  it('shows an error message when the article fails to load', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({ contentOk: false });

    const { container } = render(<ArticleViewPage />);

    expect(await screen.findByText("Couldn't Load Article")).toBeInTheDocument();
    expect(container.querySelector('iframe')).not.toBeInTheDocument();
  });

  it('shows a not-found message for an unknown article number', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '000000001' });
    (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 404 });

    render(<ArticleViewPage />);

    expect(await screen.findByText('Article Not Found')).toBeInTheDocument();
    expect(
      screen.getByText("This article doesn't exist or the link is incorrect. Check the article number in the link.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View All Articles' }));
    expect(mockPush).toHaveBeenCalledWith('/knowledge-base/articles');
  });

  it('shows the article number, product, type badge and published date from the article details', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '000041248' });
    mockFetchSequence();

    render(<ArticleViewPage />);

    expect(
      await screen.findByText('How to Translate RTT Nexus Raw Data into Human Readable Messages')
    ).toBeInTheDocument();
    expect(screen.getByText('000041248')).toBeInTheDocument();
    expect(screen.getByText('DesignWare Cores ARC Tools')).toBeInTheDocument();
    expect(screen.getByText('How To')).toBeInTheDocument();
    expect(screen.getByText('Published Dec 24, 2025')).toBeInTheDocument();
  });

  it('shows Not Found for an unknown article number without requesting the article content', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '999999999' });
    mockFetchSequence({ detailsStatus: 404 });

    render(<ArticleViewPage />);

    expect(await screen.findByText('Article Not Found')).toBeInTheDocument();
    expect(fetchedUrls().some((url) => url.includes('/api/view-id/'))).toBe(false);
  });

  it('still renders the article without the details row when the details request fails', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '000041248' });
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockFetchSequence({ detailsStatus: 500 });

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    expect(await screen.findByText('My Article Title')).toBeInTheDocument();
    expect(screen.queryByText('DesignWare Cores ARC Tools')).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it('does not request article details for a non-numeric (legacy hash) view id', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '1e3292c11fb3bfad' });
    mockFetchSequence();

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    expect(fetchedUrls().some((url) => url.includes('/api/articles/'))).toBe(false);
  });

  it('shows a "no document id" error when the route has no view id', async () => {
    (useParams as jest.Mock).mockReturnValue({});

    render(<ArticleViewPage />);

    expect(await screen.findByText('No article number was provided in the link.')).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('renders the article title from the /links response, replacing the fallback heading', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    render(<ArticleViewPage />);

    expect(await screen.findByText('My Article Title')).toBeInTheDocument();
    expect(screen.queryByText('Article View')).not.toBeInTheDocument();
  });

  it('shows a title skeleton while the article content has not resolved yet', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/links')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(ARTICLE_LINKS) });
      }
      return new Promise(() => { }); // article HTML never resolves during this test
    });

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => {
      expect(container.querySelector('.animate-pulse')).toBeInTheDocument();
    });
    expect(screen.queryByText('Article View')).not.toBeInTheDocument();
    expect(screen.queryByText('My Article Title')).not.toBeInTheDocument();
  });

  it("prefers the article HTML's <title> over the /links title (which is the article number)", async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({
      content: '<html><head><title>How to Translate RTT Nexus Raw Data</title></head><body>x</body></html>',
      links: { ...ARTICLE_LINKS, title: '000041248' },
    });

    render(<ArticleViewPage />);

    expect(await screen.findByText('How to Translate RTT Nexus Raw Data')).toBeInTheDocument();
    expect(screen.queryByText('000041248')).not.toBeInTheDocument();
  });

  it('falls back to the "Article View" heading once /links resolves without a title', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({ links: { ...ARTICLE_LINKS, title: '' } });

    const { container } = render(<ArticleViewPage />);

    expect(await screen.findByText('Article View')).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).not.toBeInTheDocument();
  });

  it('renders the article content in a sandboxed iframe that allows popups', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());

    const iframe = container.querySelector('iframe')!;
    expect(iframe).toHaveAttribute(
      'sandbox',
      'allow-same-origin allow-popups allow-popups-to-escape-sandbox'
    );
  });

  it('strips the <noscript> fallback and forces a light background before rendering the article', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).not.toContain('<noscript>');
    expect(srcDoc).not.toContain('This site works best with JavaScript enabled');
    expect(srcDoc).toContain('color-scheme: light');
  });

  it('rewrites internal cross-reference links to the app route and opens them in a new tab', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({
      content:
        '<html><head></head><body><a href="OtherArticle.html">See also</a></body></html>',
      links: {
        ...ARTICLE_LINKS,
        links: [
          {
            text: 'See also',
            href: 'OtherArticle.html',
            source_anchor: null,
            target_view_id: 'other-view-id',
            target_path: null,
            target_article_number: null,
            target_article_type: null,
            target_title: 'Other Article',
          },
        ],
      },
    });

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain('href="/knowledge-base/articles/other-view-id"');
    expect(srcDoc).toContain('target="_blank"');
    expect(srcDoc).toContain('rel="noopener noreferrer"');
  });

  it('links cross-references to migrated articles by article number, not the path hash', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '000041248' });
    mockFetchSequence({
      content: '<html><head></head><body><a href="000026013.html">See also</a></body></html>',
      links: {
        ...ARTICLE_LINKS,
        links: [
          {
            text: 'See also',
            href: '000026013.html',
            source_anchor: null,
            target_view_id: '1e3292c11fb3bfad',
            target_path: 'Knowledgebase/Articles/Design_ssors/000026013.html',
            target_article_number: '000026013',
            target_article_type: 'How To',
            target_title: 'Other Article',
          },
        ],
      },
    });

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain('href="/knowledge-base/articles/000026013"');
  });

  it('scrolls to in-page "#anchor" targets instead of navigating, and leaves external links alone', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: '000030706' });
    mockFetchSequence();

    const { container } = render(<ArticleViewPage />);
    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());

    // jsdom doesn't render srcDoc, so populate the iframe document and fire load ourselves.
    const iframe = container.querySelector('iframe')!;
    const doc = iframe.contentDocument!;
    // The iframe has its own window, so its elements use its own Element prototype.
    const scrollIntoView = jest.fn();
    (doc.defaultView as any).Element.prototype.scrollIntoView = scrollIntoView;
    doc.body.innerHTML =
      '<a href="#aom" id="in-page">Jump</a><a href="https://example.com" id="external">Ext</a><a name="aom">Target</a>';
    fireEvent.load(iframe);

    const inPageNotPrevented = fireEvent.click(doc.getElementById('in-page')!);
    expect(inPageNotPrevented).toBe(false);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(doc.getElementsByName('aom')[0]);

    const externalNotPrevented = fireEvent.click(doc.getElementById('external')!);
    expect(externalNotPrevented).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('leaves links with no matching internal reference untouched', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence({
      content:
        '<html><head></head><body><a href="https://example.com/external">External</a></body></html>',
      links: { ...ARTICLE_LINKS, links: [] },
    });

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    const srcDoc = container.querySelector('iframe')!.getAttribute('srcdoc') || '';

    expect(srcDoc).toContain('href="https://example.com/external"');
  });

  it('does not offer a Download button (article downloads were removed)', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    mockFetchSequence();

    const { container } = render(<ArticleViewPage />);

    await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /download/i })).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/download-id/'));
  });

  it('handles 404/400 from VIEW_ARTICLE content fetch, HTML without <head>, and /links fetch error', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/links')) {
        return Promise.reject(new Error('Links fetch failed'));
      }
      return Promise.resolve({
        ok: false,
        status: 404,
      });
    });

    render(<ArticleViewPage />);

    await waitFor(() => {
      expect(screen.getByText('Article Not Found')).toBeInTheDocument();
    });
  });

  it('adds style tag to HTML without <head> tag', async () => {
    (useParams as jest.Mock).mockReturnValue({ viewId: 'abc123' });
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (url.includes('/links')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(ARTICLE_LINKS),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve('<p>Just body without head</p>'),
      });
    });

    render(<ArticleViewPage />);
    await waitFor(() => {
      const iframe = document.querySelector('iframe');
      expect(iframe).toBeInTheDocument();
      expect(iframe?.srcdoc).toContain('<style>html, body { background: #ffffff !important;');
    });
  });
});
