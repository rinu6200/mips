"use client";

import React, { useEffect, useMemo, useRef, useState, Suspense } from "react";
import { PageContent } from "@/components/layout/PageContent";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card/Card";
import { Badge, Button, Empty, Skeleton, Spin } from "@/components/ui";
import { API_ENDPOINTS } from "@/config/api";
import { http } from "@/lib/http";
import Link from "next/link";
import { ArrowLeft, FileQuestion, FileWarning } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { ArticleData, ArticleDetails, ArticleLink } from "@/types/articles";
import { formatPublishedDate, getArticleTypeVariant } from "./articleFormat";
import { handleInPageAnchorClick, stripNoscript, withLightBackground } from "./kbHtml";
import { KbDetailsRow } from "./KbDetailsRow";

// Articles are addressed by number; a non-numeric id is a legacy path-hash view id
// (cross-references to non-article pages), which has no list metadata.
const ARTICLE_NUMBER_RE = /^\d+$/;

// Same full-page empty state as a missing support request, not an inline alert.
const ARTICLE_ERROR_STATES = {
  notFound: {
    icon: FileQuestion,
    heading: "Article Not Found",
    message: "This article doesn't exist or the link is incorrect. Check the article number in the link.",
  },
  missingId: {
    icon: FileQuestion,
    heading: "Article Not Found",
    message: "No article number was provided in the link.",
  },
  failed: {
    icon: FileWarning,
    heading: "Couldn't Load Article",
    message: "Something went wrong while loading this article. Please try again later.",
  },
} as const;

type ArticleError = keyof typeof ARTICLE_ERROR_STATES;

// The raw HTML's <a href> for internal cross-references points at the source
// CMS's own paths, which mean nothing inside a srcDoc iframe (no real base
// URL to resolve relative links against) — clicking them silently does
// nothing. The /links endpoint tells us which anchors are internal KB
// references and what article they point to, so rewrite those to our own
// route and open them in a new tab (reusing the popups permission already
// granted to the sandbox, rather than expanding it further).
// Articles are addressed by article number (shareable URLs); the backend still
// emits path-hash view ids for cross-references, so prefer the number when the
// target is a migrated article file (<folder>/<number>.html).
function internalLinkTargetId(link: ArticleLink) {
  const number = link.target_article_number;
  if (number && link.target_path?.endsWith(`/${number}.html`)) return number;
  return link.target_view_id;
}

function rewriteInternalLinks(html: string, links: ArticleLink[]) {
  if (!html || !links?.length) return html;

  const doc = new DOMParser().parseFromString(html, "text/html");
  let changed = false;

  doc.querySelectorAll("a[href]").forEach((anchor) => {
    const href = anchor.getAttribute("href");
    const match = links.find((link) => link.href === href && link.target_view_id);
    const targetId = match && internalLinkTargetId(match);
    if (targetId) {
      anchor.setAttribute("href", `/knowledge-base/articles/${targetId}`);
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
      changed = true;
    }
  });

  return changed ? doc.documentElement.outerHTML : html;
}

// Article Number · Product · [Article Type] · Published date, matching the list's columns.
function ArticleDetailsRow({ article }: { article: ArticleDetails }) {
  const published = formatPublishedDate(article.published_date);
  return (
    <KbDetailsRow
      items={[
        <span key="number">{article.article_number}</span>,
        article.product && <span key="product">{article.product}</span>,
        article.article_type && (
          <Badge key="type" variant={getArticleTypeVariant(article.article_type)}>
            <span>{article.article_type}</span>
          </Badge>
        ),
        published !== "—" && <span key="published" className="whitespace-nowrap">Published {published}</span>,
      ]}
    />
  );
}

function ArticleViewContent() {
  const params = useParams();
  // The article number (e.g. 000041248); the backend's view-id routes accept it directly.
  const id = params?.viewId as string;
  const router = useRouter();
  const [error, setError] = useState<ArticleError | null>(null);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  // The article HTML's own <title> is the real article title; the /links
  // response's `title` falls back to the file name (the article number).
  const [htmlTitle, setHtmlTitle] = useState('');
  const [articleDetails, setArticleDetails] = useState<ArticleData | null>(null);
  const [metadata, setMetadata] = useState<ArticleDetails | null>(null);
  const isArticleNumber = ARTICLE_NUMBER_RE.test(id ?? "");
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeHeight, setIframeHeight] = useState(500);

  const handleIframeLoad = () => {
    const iframeDoc = iframeRef.current?.contentDocument;
    if (iframeDoc?.documentElement) {
      setIframeHeight(iframeDoc.documentElement.scrollHeight);
    }
    // Each srcDoc change loads a fresh document, so this attaches once per document.
    iframeDoc?.addEventListener("click", handleInPageAnchorClick);
  };

  useEffect(() => {
    if (!id) {
      setError("missingId");
      setLoading(false);
      return;
    }

    let isMounted = true;
    setError(null);
    setMetadata(null);
    setHtmlTitle('');
    setArticleDetails(null);

    const fetchArticle = async () => {
      try {
        const response = await http.get(`${API_ENDPOINTS.VIEW_ARTICLE}${id}`);
        // Shared URLs are hand-editable now, so an unknown/mistyped number is a normal case.
        if (response.status === 404 || response.status === 400) {
          if (isMounted) {
            setError("notFound");
            setLoading(false);
          }
          return;
        }
        if (!response.ok) throw new Error("Failed to load");
        const data = await response.text();
        if (isMounted) {
          setHtmlTitle(new DOMParser().parseFromString(data, "text/html").title.trim());
          setContent(withLightBackground(stripNoscript(data)));
          setLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          setError("failed");
          setLoading(false);
        }
      }
    };
    const fetchArticleLinks = async () => {
      if (!id) return;
      try {
        const response = await http.get(`${API_ENDPOINTS.VIEW_ARTICLE}${id}/links`);
        if (!response.ok) throw new Error("Failed to load");
        const data = await response.json();
        if (isMounted) {
          setArticleDetails(data);
        }
      } catch (err) {
        console.error("Failed to load article links:", err);
      }
    };

    const loadArticle = async () => {
      setLoading(true);
      // Fetch the list metadata first: an unknown number 404s here at once, instead
      // of /api/view-id's slow catalog-scan fallback for ids it can't resolve.
      if (ARTICLE_NUMBER_RE.test(id)) {
        try {
          const response = await http.get(API_ENDPOINTS.ARTICLE_DETAILS(id));
          if (response.status === 404) {
            if (isMounted) {
              setError("notFound");
              setLoading(false);
            }
            return;
          }
          if (!response.ok) throw new Error(`Request failed: ${response.status}`);
          const data: ArticleDetails = await response.json();
          if (isMounted) setMetadata(data);
        } catch (err) {
          // Optional: the article still renders, just without its details row.
          console.error("Failed to load article details:", err);
        }
        if (!isMounted) return;
      }
      fetchArticleLinks();
      await fetchArticle();
    };

    loadArticle();

    return () => {
      isMounted = false;
    };
  }, [id]);

  // The list metadata title arrives first and matches the articles table.
  const articleTitle = metadata?.title || htmlTitle || articleDetails?.title || "";

  useEffect(() => {
    if (articleTitle) {
      document.title = `Atlas Portal ${articleTitle}`;
    }
  }, [articleTitle]);

  // Recomputed once the /links metadata arrives — it resolves independently
  // of the article content fetch and often lands after it.
  const finalContent = useMemo(
    () => rewriteInternalLinks(content, articleDetails?.links ?? []),
    [content, articleDetails]
  );

  if (error) {
    const { icon, heading, message } = ARTICLE_ERROR_STATES[error];
    return (
      <Empty
        icon={icon}
        heading={heading}
        message={message}
        className="w-full"
        action={
          <Button variant="primary" onClick={() => router.push("/knowledge-base/articles")}>
            View All Articles
          </Button>
        }
      />
    );
  }

  return (
    <Card className="w-full lg:min-h-[800px]" flex fullHeight>
      <CardHeader withBorder className="justify-between items-start gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          {/* Wait for a real title (metadata or article HTML) so the number doesn't flash first. */}
          {loading && !metadata?.title ? (
            <Skeleton className="h-6 w-64" />
          ) : (
            <CardTitle>{articleTitle || "Article View"}</CardTitle>
          )}
          {metadata ? (
            <ArticleDetailsRow article={metadata} />
          ) : loading && isArticleNumber ? (
            <Skeleton className="h-5 w-80 max-w-full" />
          ) : null}
        </div>
        {/* A link (not router.back) so it works from direct/shared article URLs too. */}
        <Link
          href="/knowledge-base/articles"
          className="inline-flex shrink-0 items-center gap-2 h-9 px-3 rounded-lg border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to articles</span>
        </Link>
      </CardHeader>

      {id ? (
        <CardContent flex className="relative min-h-[500px] p-8">
          {loading && (
            <div className="absolute inset-0 flex justify-center items-center bg-card/80 z-10 w-full h-full min-h-[500px]">
              <Spin size="lg" />
            </div>
          )}
          <iframe
            ref={iframeRef}
            srcDoc={finalContent}
            onLoad={handleIframeLoad}
            sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            title={articleTitle || "Article"}
            className="w-full border-0 block"
            style={{ height: `${iframeHeight}px` }}
          />
        </CardContent>
      ) : null}
    </Card>
  );
}

export default function ArticleViewPage() {
  return (
    <PageContent className="px-4 md:px-8 py-8 w-full flex justify-center self-stretch">
      <Suspense fallback={<div className="flex justify-center p-20 w-full"><Spin size="lg" /></div>}>
        <ArticleViewContent />
      </Suspense>
    </PageContent>
  );
}
