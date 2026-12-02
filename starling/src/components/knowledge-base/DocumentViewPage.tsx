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
import type { ArticleLink, DocumentDetails } from "@/types/articles";
import { handleInPageAnchorClick, stripNoscript, withLightBackground } from "./kbHtml";
import { KbDetailsRow } from "./KbDetailsRow";
import { getDocumentTypeVariant } from "./articleFormat";

// Same full-page empty states as the article view, not an inline alert.
const DOCUMENT_ERROR_STATES = {
  notFound: {
    icon: FileQuestion,
    heading: "Document Not Found",
    message: "This document doesn't exist or the link is incorrect.",
  },
  missingId: {
    icon: FileQuestion,
    heading: "Document Not Found",
    message: "No document id was provided in the link.",
  },
  failed: {
    icon: FileWarning,
    heading: "Couldn't Load Document",
    message: "Something went wrong while loading this document. Please try again later.",
  },
} as const;

type DocumentError = keyof typeof DOCUMENT_ERROR_STATES;

// The raw HTML's <a href> for internal cross-references points at the source
// CMS's own paths, which mean nothing inside a srcDoc iframe (no real base
// URL to resolve relative links against) — clicking them silently does
// nothing. The /links endpoint tells us which anchors are internal KB
// references and what document they point to, so rewrite those to our own
// route. They open in place (see handleInternalLinkClick) unless the source
// anchor itself asked for a new tab, which reuses the popups permission
// already granted to the sandbox.
const INTERNAL_LINK_ATTR = "data-kb-internal";

function rewriteInternalLinks(html: string, links: ArticleLink[]) {
  if (!html || !links?.length) return html;

  const doc = new DOMParser().parseFromString(html, "text/html");
  let changed = false;

  doc.querySelectorAll("a[href]").forEach((anchor) => {
    const href = anchor.getAttribute("href");
    const match = links.find((link) => link.href === href && link.target_view_id);
    if (match?.target_view_id) {
      anchor.setAttribute("href", `/knowledge-base/documents/${match.target_view_id}`);
      if (anchor.getAttribute("target")?.toLowerCase() === "_blank") {
        anchor.setAttribute("rel", "noopener noreferrer");
      } else {
        anchor.removeAttribute("target");
        anchor.setAttribute(INTERNAL_LINK_ATTR, "true");
      }
      changed = true;
    }
  });

  return changed ? doc.documentElement.outerHTML : html;
}

// Clicking a plain link inside the sandboxed iframe would load the app inside the
// iframe itself. Route same-tab internal links through the app router instead;
// modifier/middle clicks fall through so "open in new tab" still works.
function handleInternalLinkClick(event: MouseEvent, navigate: (href: string) => void) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const anchor = (event.target as Element | null)?.closest?.(`a[${INTERNAL_LINK_ATTR}]`);
  const href = anchor?.getAttribute("href");
  if (!href) return;
  event.preventDefault();
  navigate(href);
}

// Placeholder <title>s that are just a file name (e.g. WebWorks "wwparcel.htm").
const FILENAME_TITLE_RE = /^[\w.\-]+\.html?$/i;

// The document's own <title>: fallback for when the details request fails.
function htmlDocumentTitle(html: string) {
  const title = new DOMParser().parseFromString(html, "text/html").title.replace(/\s+/g, " ").trim();
  return FILENAME_TITLE_RE.test(title) ? "" : title;
}

function DocumentViewContent() {
  const params = useParams();
  const id = params?.viewId as string;
  const router = useRouter();
  const [error, setError] = useState<DocumentError | null>(null);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState('');
  const [htmlTitle, setHtmlTitle] = useState('');
  // Migrated PDFs come back from /api/view-id as the raw file, not HTML.
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [documentDetails, setDocumentDetails] = useState<any>(null);
  // GET /api/documents/{id}: title, product, release and type for the header.
  const [metadata, setMetadata] = useState<DocumentDetails | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeHeight, setIframeHeight] = useState(500);

  const handleIframeLoad = () => {
    const iframeDoc = iframeRef.current?.contentDocument;
    if (iframeDoc?.documentElement) {
      setIframeHeight(iframeDoc.documentElement.scrollHeight);
    }
    // Each srcDoc change loads a fresh document, so this attaches once per document.
    iframeDoc?.addEventListener("click", handleInPageAnchorClick);
    iframeDoc?.addEventListener("click", (event) => handleInternalLinkClick(event, router.push));
  };

  useEffect(() => {
    if (!id) {
      setError("missingId");
      setLoading(false);
      return;
    }

    let isMounted = true;
    let objectUrl: string | null = null;
    setError(null);
    setContent('');
    setHtmlTitle('');
    setPdfUrl(null);
    setDocumentDetails(null);
    setMetadata(null);

    const fetchDocument = async () => {
      try {
        const response = await http.get(`${API_ENDPOINTS.VIEW_ARTICLE}${id}`);
        if (response.status === 404 || response.status === 400) {
          if (isMounted) {
            setError("notFound");
            setLoading(false);
          }
          return;
        }
        if (!response.ok) throw new Error("Failed to load");

        // Detect from the response (not the list) so direct/shared PDF links work too.
        if (response.headers.get("content-type")?.toLowerCase().includes("application/pdf")) {
          const blob = await response.blob();
          if (!isMounted) return;
          objectUrl = URL.createObjectURL(blob);
          setPdfUrl(objectUrl);
          setLoading(false);
          return;
        }

        const data = await response.text();
        if (isMounted) {
          setHtmlTitle(htmlDocumentTitle(data));
          setContent(withLightBackground(stripNoscript(data)));
          setLoading(false);
        }
        // Only HTML has cross-references to rewrite; a PDF has none.
        fetchDocumentLinks();
      } catch (err) {
        if (isMounted) {
          setError("failed");
          setLoading(false);
        }
      }
    };

    const fetchDocumentLinks = async () => {
      if (!id) return;
      try {
        const response = await http.get(`${API_ENDPOINTS.VIEW_ARTICLE}${id}/links`);
        if (!response.ok) throw new Error("Failed to load");
        const data = await response.json();
        if (isMounted) {
          setDocumentDetails(data);
        }
      } catch (err) {
        console.error("Failed to load document links:", err);
      }
    };

    const loadDocument = async () => {
      setLoading(true);
      // Fetch the details first: an unknown id 404s here before any content is requested.
      try {
        const response = await http.get(API_ENDPOINTS.DOCUMENT_DETAILS(id));
        if (response.status === 404 || response.status === 400) {
          if (isMounted) {
            setError("notFound");
            setLoading(false);
          }
          return;
        }
        if (!response.ok) throw new Error(`Request failed: ${response.status}`);
        const data: DocumentDetails = await response.json();
        if (isMounted) setMetadata(data);
      } catch (err) {
        // Optional: the document still renders, just without its details row.
        console.error("Failed to load document details:", err);
      }
      if (!isMounted) return;
      await fetchDocument();
    };

    loadDocument();

    return () => {
      isMounted = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  const displayTitle = metadata?.title || htmlTitle || documentDetails?.title;

  useEffect(() => {
    if (displayTitle) {
      document.title = `Atlas Portal ${displayTitle}`;
    }
  }, [displayTitle]);

  // Recomputed once the /links metadata arrives — it resolves independently
  // of the document content fetch and often lands after it.
  const finalContent = useMemo(
    () => rewriteInternalLinks(content, documentDetails?.links ?? []),
    [content, documentDetails]
  );

  if (error) {
    const { icon, heading, message } = DOCUMENT_ERROR_STATES[error];
    return (
      <Empty
        icon={icon}
        heading={heading}
        message={message}
        className="w-full"
        action={
          <Button variant="primary" onClick={() => router.push("/knowledge-base/documents")}>
            View All Documents
          </Button>
        }
      />
    );
  }

  return (
    <Card className="w-full lg:min-h-[800px]" flex fullHeight>
      <CardHeader withBorder className="justify-between items-start gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          {/* Wait for a real title (details or document HTML) so a file-name title doesn't flash first. */}
          {loading && !metadata?.title ? (
            <Skeleton className="h-6 w-64" />
          ) : (
            <CardTitle>{displayTitle || "Document View"}</CardTitle>
          )}
          {metadata ? (
            <KbDetailsRow
              items={[
                metadata.product && <span key="product">{metadata.product}</span>,
                metadata.release && <span key="release" className="whitespace-nowrap">{metadata.release}</span>,
                metadata.document_type && (
                  <Badge key="type" variant={getDocumentTypeVariant(metadata.document_type)}>
                    <span>{metadata.document_type}</span>
                  </Badge>
                ),
              ]}
            />
          ) : loading ? (
            <Skeleton className="h-5 w-64 max-w-full" />
          ) : null}
        </div>
        {/* A link (not router.back) so it works from direct/shared document URLs too. */}
        <Link
          href="/knowledge-base/documents"
          className="inline-flex shrink-0 items-center gap-2 h-9 px-3 rounded-lg border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to documents</span>
        </Link>
      </CardHeader>

      {id ? (
        <CardContent flex className="relative min-h-[500px] p-8">
          {loading && (
            <div className="absolute inset-0 flex justify-center items-center bg-card/80 z-10 w-full h-full min-h-[500px]">
              <Spin size="lg" />
            </div>
          )}
          {pdfUrl ? (
            // No sandbox: browsers refuse to run their built-in PDF viewer in a sandboxed frame.
            // The blob holds only the PDF bytes from our own backend, so there is no page script to contain.
            // toolbar=0 hides the viewer's download/print buttons (Chrome/Edge; Firefox ignores it).
            // That's presentation only: browser shortcuts like Ctrl+S / Ctrl+P still work.
            <iframe
              src={`${pdfUrl}#toolbar=0&navpanes=0`}
              title={displayTitle || "Document"}
              className="w-full border-0 block h-[80vh] min-h-[600px] rounded-lg"
            />
          ) : (
            <iframe
              ref={iframeRef}
              srcDoc={finalContent}
              onLoad={handleIframeLoad}
              // allow-scripts so documentation JS (e.g. Doxygen nav trees, tabs) works. Together with
              // allow-same-origin the document's scripts run with this app's origin — the sandbox no
              // longer contains them — which is acceptable only because these documents are our own
              // Artifactory content, not user-supplied HTML.
              sandbox="allow-same-origin allow-scripts allow-popups allow-popups-to-escape-sandbox"
              title={displayTitle || "Document"}
              className="w-full border-0 block"
              style={{ height: `${iframeHeight}px` }}
            />
          )}
        </CardContent>
      ) : null}
    </Card>
  );
}

export default function DocumentViewPage() {
  return (
    <PageContent className="px-4 md:px-8 py-8 w-full flex justify-center self-stretch">
      <Suspense fallback={<div className="flex justify-center p-20 w-full"><Spin size="lg" /></div>}>
        <DocumentViewContent />
      </Suspense>
    </PageContent>
  );
}
